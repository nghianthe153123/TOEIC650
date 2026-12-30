/**
 * Shared core: persistent memory, SRS vault, exam records, roadmap and the old V1 score.
 * The current scoring model is in `report_v2.mjs`.
 * Used by both CLI (`scripts/toeic_memory.mjs`) and the Interactive CBT Exam MCP App (`mcp-app/server.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { attemptEntry, contentIds, findPreviousAttempt, sameAnswers, withV1Score } from './attempt_log.mjs';
import {
  FEW_ANSWERS,
  LISTENING_PARTS,
  PART_RULES,
  READING_PARTS,
  buildReport,
  describeForm,
  describeIndependent,
  describeMastery,
  describeRetention,
  describeV1,
  masteryRows,
  partsTable
} from './report_v2.mjs';
import { gradeExam } from './src/submission.js';

export const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MEMORY_DIR = path.join(WORKSPACE_ROOT, 'memory');
export const PROFILE_PATH = path.join(MEMORY_DIR, 'learner_profile.json');
export const VAULT_PATH = path.join(MEMORY_DIR, 'knowledge_vault.json');
export const LEDGER_PATH = path.join(MEMORY_DIR, 'score_ledger.json');
export const SESSIONS_PATH = path.join(MEMORY_DIR, 'sessions_log.json');
export const SNAPSHOT_PATH = path.join(MEMORY_DIR, 'STUDENT_SNAPSHOT.md');
export const ACTIVE_EXAM_PATH = path.join(MEMORY_DIR, 'last_exam_state.json');
export const PROGRESS_PATH = path.join(MEMORY_DIR, 'exam_progress.json');
export const OPENED_EXAMS_PATH = path.join(MEMORY_DIR, 'opened_exams.json');
export const MAX_SAVED_PROGRESS = 30;

// V1 only. Deduction when the latest answers fall short of the learner's own estimated level. It only ever
// lowers the score, and disappears once recent results are back at that level.
export const RECENT_FORM = {
  window: 12, // latest answers per section
  tolerance: 0.15, // shortfall that is still normal variation in 12 answers
  maxPenalty: 25 // points per section
};

export function localTodayStr(overrideDate) {
  if (overrideDate) return overrideDate;
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function loadJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath) && fallback !== null) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function saveJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

// Skill levels, lowest first. `min` is the share of effective correct answers; `bands` is how hard the
// next questions should be (.agents/skills/toeic-adaptive-coach/SKILL.md, section 3).
const LEVELS = [
  { key: 'weak', label: 'Yếu', min: 0, bands: [450, 550] },
  { key: 'developing', label: 'Đang lên', min: 0.55, bands: [550, 650] },
  { key: 'solid', label: 'Khá', min: 0.75, bands: [650, 750] },
  { key: 'mastered', label: 'Vững', min: 0.88, bands: [750] }
];
const [, DEVELOPING, SOLID, MASTERED] = LEVELS;
const MASTERED_MIN_ATTEMPTS = 5;

export function computeTagStatus(attempts, correct, uncertain) {
  if (attempts === 0) return 'untested';
  const eff = (correct - 0.45 * uncertain) / Math.max(attempts, 1);
  if (attempts < 2) return eff >= 0.5 ? 'developing' : 'weak';
  if (eff < DEVELOPING.min) return 'weak';
  if (eff < SOLID.min) return 'developing';
  if (eff < MASTERED.min || attempts < MASTERED_MIN_ATTEMPTS) return 'solid';
  return 'mastered';
}

const REVIEW_RECENT = 10; // latest answers per skill that decide its level, and whether it is weak now

function levelOf(answers) {
  return computeTagStatus(answers.length, answers.filter(a => a.correct).length, answers.filter(a => a.uncertain).length);
}

/** Only the latest answers set a skill's level, so a mistake stops counting once it has been fixed. */
function latestAnswers(ledger, tag) {
  return ledger.attempts.filter(a => a.tag === tag).slice(-REVIEW_RECENT);
}

function irtProb(theta, band) {
  const d = band / 2.0;
  const k = 55.0;
  const g = 0.20;
  const z = Math.max(-15.0, Math.min(15.0, (theta - d) / k));
  return g + (1.0 - g) / (1.0 + Math.exp(-z));
}

function answerValue(attempt) {
  if (!attempt.correct) return 0;
  return attempt.uncertain ? 0.55 : 1;
}

/** One point per percentage point of shortfall beyond the tolerance, in steps of 5. */
function recentFormPenalty(attempts, theta) {
  const recent = attempts.slice(-RECENT_FORM.window);
  if (recent.length < RECENT_FORM.window) return 0;
  const mean = valueOf => recent.reduce((sum, a) => sum + valueOf(a), 0) / recent.length;
  const shortfall = mean(a => irtProb(theta, a.band || 550)) - mean(answerValue) - RECENT_FORM.tolerance;
  const points = Math.round((shortfall * 100) / 5) * 5;
  return Math.min(RECENT_FORM.maxPenalty, Math.max(0, points));
}

function estimateSectionTheta(attemptsList, partWeights) {
  const byPart = {};
  for (const a of attemptsList) {
    if (!byPart[a.part]) byPart[a.part] = [];
    byPart[a.part].push(a);
  }

  let activeWeightSum = 0;
  for (const p of Object.keys(byPart)) {
    if (partWeights[p]) activeWeightSum += partWeights[p];
  }
  if (activeWeightSum <= 0) return 250;

  let empWeighted = 0;
  let meanBand = 0;
  let totalN = 0;

  for (const [p, items] of Object.entries(byPart)) {
    const w = (partWeights[p] || 0) / activeWeightSum;
    let sumScore = 0;
    for (const it of items) {
      sumScore += answerValue(it);
      meanBand += it.band || 550;
      totalN += 1;
    }
    empWeighted += w * (sumScore / items.length);
  }
  meanBand = meanBand / Math.max(totalN, 1);

  const priorStrength = 2.0;
  const regEmp = (empWeighted * totalN + 0.55 * priorStrength) / (totalN + priorStrength);

  let bestTheta = 5;
  let bestDiff = 999.0;

  for (let theta = 5; theta <= 495; theta += 5) {
    let expWeighted = 0;
    for (const [p, items] of Object.entries(byPart)) {
      const w = (partWeights[p] || 0) / activeWeightSum;
      let sumProb = 0;
      for (const it of items) sumProb += irtProb(theta, it.band || 550);
      expWeighted += w * (sumProb / items.length);
    }
    const regExp = (expWeighted * totalN + irtProb(theta, meanBand) * priorStrength) / (totalN + priorStrength);
    const diff = Math.abs(regExp - regEmp);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestTheta = theta;
    }
  }
  return bestTheta;
}

/** The old V1 score, kept so its history can be reviewed. Nothing shows it as the learner's current level. */
export function recalculateScore(profile, ledger, currentDate) {
  const policy = ledger.scoring_policy;
  const windowSize = policy.recent_window_size || 80;
  const allAttempts = ledger.attempts;

  const lAll = allAttempts.filter(a => LISTENING_PARTS.includes(a.part));
  const rAll = allAttempts.filter(a => READING_PARTS.includes(a.part));
  const lRecent = lAll.slice(-windowSize);
  const rRecent = rAll.slice(-windowSize);

  const lPartsCov = new Set(lRecent.map(a => a.part)).size;
  const rPartsCov = new Set(rRecent.map(a => a.part)).size;

  const diagMinL = policy.preliminary_diagnostic_min_listening;
  const diagMinR = policy.preliminary_diagnostic_min_reading;
  const offMinL = policy.min_listening_items;
  const offMinR = policy.min_reading_items;

  if (
    lRecent.length < diagMinL ||
    rRecent.length < diagMinR ||
    lPartsCov < policy.min_listening_parts ||
    rPartsCov < policy.min_reading_parts
  ) {
    const needL = Math.max(0, diagMinL - lRecent.length);
    const needR = Math.max(0, diagMinR - rRecent.length);
    ledger.current_evaluation = {
      status: 'INSUFFICIENT_DATA',
      listening_count: lRecent.length,
      reading_count: rRecent.length,
      listening_required_prelim: diagMinL,
      reading_required_prelim: diagMinR,
      listening_required_official: offMinL,
      reading_required_official: offMinR,
      listening_parts_covered: lPartsCov,
      reading_parts_covered: rPartsCov,
      listening_estimate: null,
      reading_estimate: null,
      total_estimate: null,
      confidence_band: null,
      reason: `Tạm thời chưa chấm điểm TOEIC để đảm bảo công tâm. Hiện có ${lRecent.length}/${diagMinL} câu Nghe (${lPartsCov}/3+ Part) và ${rRecent.length}/${diagMinR} câu Đọc (${rPartsCov}/3 Part). Cần thêm ít nhất ${needL} câu Nghe và ${needR} câu Đọc.`
    };
    ledger.updated_at = currentDate;
    return ledger.current_evaluation;
  }

  const lWeights = {};
  for (const p of LISTENING_PARTS) lWeights[p] = profile.part_stats[p].weight_in_section;
  const rWeights = {};
  for (const p of READING_PARTS) rWeights[p] = profile.part_stats[p].weight_in_section;

  const lTheta = estimateSectionTheta(lRecent, lWeights);
  const rTheta = estimateSectionTheta(rRecent, rWeights);
  const penalty = { listening: recentFormPenalty(lRecent, lTheta), reading: recentFormPenalty(rRecent, rTheta) };
  const penaltyNote = [
    ['Nghe', penalty.listening],
    ['Đọc', penalty.reading]
  ]
    .filter(([, points]) => points > 0)
    .map(([name, points]) => ` Đã trừ ${points} điểm phần ${name} vì ${RECENT_FORM.window} câu gần nhất kém hơn mức năng lực ước tính.`)
    .join('');
  const lScore = Math.max(5, lTheta - penalty.listening);
  const rScore = Math.max(5, rTheta - penalty.reading);
  const totalScore = lScore + rScore;

  const isOfficial = lRecent.length >= offMinL && rRecent.length >= offMinR;
  const status = isOfficial ? 'OFFICIAL_ESTIMATE' : 'PRELIMINARY_DIAGNOSTIC';
  const sampleN = lRecent.length + rRecent.length;
  const margin = !isOfficial ? 40 : Math.max(20, Math.floor(45 - Math.min(25, (sampleN - 35) * 0.4)));

  ledger.current_evaluation = {
    status,
    listening_count: lRecent.length,
    reading_count: rRecent.length,
    listening_required_prelim: diagMinL,
    reading_required_prelim: diagMinR,
    listening_required_official: offMinL,
    reading_required_official: offMinR,
    listening_parts_covered: lPartsCov,
    reading_parts_covered: rPartsCov,
    listening_estimate: lScore,
    reading_estimate: rScore,
    total_estimate: totalScore,
    confidence_band: `${Math.max(10, totalScore - margin)} - ${Math.min(990, totalScore + margin)} (±${margin})`,
    gap_to_650: Math.max(0, 650 - totalScore),
    recent_form_penalty: penalty,
    reason:
      (isOfficial
        ? 'Điểm ước tính chính thức theo trọng số ETS, đã hiệu chỉnh độ khó câu hỏi và khấu trừ câu phân vân/đoán (?).'
        : 'Khoảng điểm Chẩn đoán Sơ bộ. Làm thêm để đạt 15 câu Nghe + 20 câu Đọc cho Điểm Chính thức.') + penaltyNote
  };
  ledger.updated_at = currentDate;
  return ledger.current_evaluation;
}

export function getDueSrs(vault, currentDate) {
  return vault.items.filter(
    item => (item.srs_stage ?? 1) < 5 && (item.next_review_date || currentDate) <= currentDate
  );
}

export function refreshProfileAggregates(profile, ledger, currentDate) {
  const strengths = [];
  const weaknesses = [];

  for (const [tag, info] of Object.entries(profile.skill_tags)) {
    const latest = latestAnswers(ledger, tag);
    const recent = { ...tally(latest), uncertain: latest.filter(a => a.uncertain).length };
    const st = levelOf(latest);
    info.status = st;
    info.recent = recent;
    if (st === 'solid' || st === 'mastered') {
      strengths.push(`${info.label} (${recent.correct}/${recent.total} câu gần nhất)`);
    } else if (st === 'weak' || (recent.total >= 2 && recent.uncertain / recent.total >= 0.5)) {
      weaknesses.push(`${info.label} (Đúng ${recent.correct}/${recent.total} câu gần nhất, Phân vân ${recent.uncertain})`);
    }
  }

  for (const pInfo of Object.values(profile.part_stats)) {
    pInfo.mastery = computeTagStatus(pInfo.attempts, pInfo.correct, pInfo.uncertain);
  }

  const diag = profile.diagnostic;
  if (!diag.completed) {
    if (diag.listening_completed >= diag.listening_required && diag.reading_completed >= diag.reading_required) {
      diag.completed = true;
      profile.student.current_phase = 'ADAPTIVE_TRAINING';
    }
  }

  profile.strengths = strengths;
  profile.weaknesses = weaknesses;
  profile.updated_at = currentDate;
}

/** Recomputes the V2 report from the answers and stores it, keeping the last V1 score as history. */
export function refreshReport(ledger, vault, currentDate) {
  ledger.history_snapshots = withV1Score(ledger);
  ledger.current_evaluation = buildReport({ ledger, vault, date: currentDate });
  ledger.updated_at = currentDate;
  return ledger.current_evaluation;
}

export function v1History(ledger) {
  return withV1Score(ledger).find(h => h.model === 'v1') ?? null;
}

export function writeSnapshot(profile, vault, ledger, sessions, currentDate) {
  const report = buildReport({ ledger, vault, date: currentDate });
  const due = getDueSrs(vault, currentDate);
  const masteredCnt = vault.items.filter(x => (x.srs_stage ?? 0) >= 5).length;
  const lastSess = sessions.sessions.length ? sessions.sessions[sessions.sessions.length - 1] : {};

  const v1 = v1History(ledger);
  const v1Line = v1 ? `\n  - ${describeV1(v1)}` : '';

  const strengthsMd = profile.strengths.length
    ? profile.strengths.map(s => `- ${s}`).join('\n')
    : '- *(Chưa đủ dữ liệu xác nhận điểm mạnh vững chắc)*';

  const weaknessesMd = profile.weaknesses.length
    ? profile.weaknesses.map(w => `- ${w}`).join('\n')
    : '- *(Chưa phát hiện lỗ hổng lớn — tiếp tục làm đề tương tác để phân hóa)*';

  const duePreview = due.length
    ? '\n' + due.slice(0, 8).map(it => `  - \`${it.id}\` **${it.term}** (${it.type}): ${it.meaning_vi}`).join('\n')
    : '';

  const handover = lastSess.handover_for_next_session || profile.next_session_plan.focus;
  const notesList = profile.student?.learner_notes || [];
  const notesMd = notesList.length
    ? `\n## 🧠 Đặc điểm & Yêu cầu Giải thích của Học viên\n${notesList.map(n => `- ${n}`).join('\n')}\n`
    : '';

  const md = `# 📊 HỒ SƠ NĂNG LỰC & TRÍ NHỚ HỌC TẬP — TOEIC 650

- **Cập nhật lần cuối**: \`${currentDate}\`
- **Mục tiêu**: **TOEIC 650+** (Listening ~345 | Reading ~305) — Giao diện Phòng Thi Tương Tác Trực Tiếp (CBT)
- **Giai đoạn hiện tại**: \`${profile.student.current_phase}\`
- **Đánh giá theo mô hình V2** (ba chỉ số riêng, chưa quy đổi sang thang 990):
  - **Kiểm tra độc lập**: ${describeIndependent(report)}
  - **Mức thành thạo**: ${describeMastery(report)}
  - **Khả năng ghi nhớ**: ${describeRetention(report)}
  - **Phong độ gần đây**: ${describeForm(report)}${v1Line}
${notesMd}
## 🎯 Kế hoạch & Bàn giao cho Phiên học Tiếp theo
1. **Ôn tập SRS đến hạn hôm nay**: \`${due.length}\` mục cần đưa vào đề thi kiểm tra độ thuần thục.${duePreview}
2. **Trọng tâm bàn giao từ phiên trước**: ${handover}

## 💪 Điểm mạnh đã xác nhận
${strengthsMd}

## ⚠️ Điểm yếu & Lỗ hổng ưu tiên rèn luyện
${weaknessesMd}

## 📌 Kho Từ vựng & Ngữ pháp cần ôn (SRS Vault)
- Tổng số mục đã lưu: \`${vault.items.length}\` | Đến hạn ôn hôm nay: \`${due.length}\` | Đã thành thạo: \`${masteredCnt}\`
`;

  fs.writeFileSync(SNAPSHOT_PATH, md, 'utf8');
}

export function saveVocabToVault({ type = 'vocab', term, meaning, example = '', trap = '', source = 'user_saved', curDate }) {
  const date = localTodayStr(curDate);
  const vault = loadJson(VAULT_PATH);
  const profile = loadJson(PROFILE_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);

  const nextDay = addDays(date, 1);
  const termNorm = String(term).trim().toLowerCase();
  let targetItem = vault.items.find(it => it.term.trim().toLowerCase() === termNorm);
  let action = '';

  if (targetItem) {
    if (meaning && meaning.trim()) targetItem.meaning_vi = String(meaning).trim();
    if (example) targetItem.example_toeic = String(example).trim();
    if (trap) targetItem.trap_note = String(trap).trim();
    targetItem.srs_stage = 1;
    targetItem.next_review_date = nextDay;
    targetItem.updated_at = date;
    action = 'updated_and_scheduled_tomorrow';
  } else {
    const prefix = type === 'grammar' ? 'GRM' : 'VOC';
    const idx = vault.items.filter(x => x.id.startsWith(prefix)).length + 1;
    const newId = `${prefix}-${String(idx).padStart(3, '0')}`;
    targetItem = {
      id: newId,
      type,
      term: String(term).trim(),
      meaning_vi: String(meaning || 'Cần ôn tập trong ngữ cảnh TOEIC').trim(),
      example_toeic: String(example || '').trim(),
      trap_note: String(trap || '').trim(),
      source,
      srs_stage: 1,
      next_review_date: nextDay,
      created_at: date,
      review_history: []
    };
    vault.items.push(targetItem);
    action = 'created_and_scheduled_tomorrow';
  }

  vault.updated_at = date;
  saveJson(VAULT_PATH, vault);
  writeSnapshot(profile, vault, ledger, sessions, date);
  return { action, item: targetItem, totalVaultItems: vault.items.length };
}

function applyReview(vault, item, result, date) {
  const stage = Number(item.srs_stage || 1);
  const newStage = result === 'pass_confident' ? Math.min(5, stage + 1) : result === 'pass_hesitant' ? stage : 1;
  const days = result === 'pass_confident' ? Number(vault.srs_intervals_days[String(newStage)] || 30) : 1;
  const due = (item.next_review_date || date) <= date;
  item.srs_stage = newStage;
  item.next_review_date = addDays(date, days);
  item.review_history = [...(item.review_history || []), { date, result, new_stage: newStage, due }];
}

export function gradeSrsReview({ id, result, curDate }) {
  const date = localTodayStr(curDate);
  const vault = loadJson(VAULT_PATH);
  const profile = loadJson(PROFILE_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);

  const target = vault.items.find(x => x.id.toUpperCase() === String(id || '').toUpperCase());
  if (!target) throw new Error(`SRS item ${id} not found`);

  applyReview(vault, target, result, date);

  vault.updated_at = date;
  saveJson(VAULT_PATH, vault);
  writeSnapshot(profile, vault, ledger, sessions, date);
  return { id: target.id, term: target.term, result, new_stage: target.srs_stage, next_review_date: target.next_review_date };
}

/**
 * Every channel records through here, and one opening of an exam counts once. `attemptId` identifies the
 * opening; exams opened before it existed fall back to the exam id. Records with neither are always logged.
 * `about` is what is known of the sitting (see `attemptEntry`).
 */
export function recordExamSubmission({
  examId,
  attemptId,
  examTitle,
  records,
  autoVocabItems = [],
  srsOutcomes = [],
  about = {},
  curDate
}) {
  const date = localTodayStr(curDate);
  const profile = loadJson(PROFILE_PATH);
  const vault = loadJson(VAULT_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);

  const previous = findPreviousAttempt(ledger, { attemptId, examId });
  if (previous) {
    return {
      duplicate: true,
      conflict: !sameAnswers(previous, records),
      report: buildReport({ ledger, vault, date }),
      totalVaultItems: vault.items.length
    };
  }
  const recordedId = attemptId || randomUUID();
  ledger.exam_attempts = ledger.exam_attempts || [];
  ledger.exam_attempts.push(
    attemptEntry({
      attemptId: recordedId,
      examId,
      date,
      title: examTitle || null,
      recorded_at: new Date().toISOString(),
      ...about
    })
  );

  const needCloneTags = new Set();
  let correctCount = 0;
  let uncertainCount = 0;

  for (const rec of records) {
    const part = String(rec.part || 'part5').toLowerCase();
    const tag = String(rec.tag || 'vocab_business_collocation');
    const band = Number(rec.band || 550);
    const correct = Boolean(rec.correct);
    const uncertain = Boolean(rec.uncertain);

    if (correct) correctCount += 1;
    if (uncertain) uncertainCount += 1;

    ledger.attempts.push({
      date,
      exam_id: examId || null,
      attempt_id: recordedId,
      ...(rec.num !== undefined && { num: rec.num }),
      ...(rec.question_id && { question_id: rec.question_id, stimulus_id: rec.stimulus_id }),
      part,
      tag,
      band,
      ...(rec.choice && { choice: rec.choice, answer: rec.answer }),
      correct,
      uncertain
    });

    if (profile.part_stats[part]) {
      profile.part_stats[part].attempts += 1;
      if (correct) profile.part_stats[part].correct += 1;
      if (uncertain) profile.part_stats[part].uncertain += 1;
    }

    if (!profile.skill_tags[tag]) {
      profile.skill_tags[tag] = {
        label: tag,
        category: 'custom',
        attempts: 0,
        correct: 0,
        uncertain: 0,
        status: 'untested',
        last_practiced: null
      };
    }
    const st = profile.skill_tags[tag];
    st.attempts += 1;
    if (correct) st.correct += 1;
    if (uncertain) st.uncertain += 1;
    st.last_practiced = date;

    if (profile.diagnostic.parts_covered[part] !== undefined) {
      profile.diagnostic.parts_covered[part] += 1;
    }
    if (LISTENING_PARTS.includes(part)) profile.diagnostic.listening_completed += 1;
    else if (READING_PARTS.includes(part)) profile.diagnostic.reading_completed += 1;

    if (!correct || uncertain) needCloneTags.add(tag);
  }

  // Auto-save key vocabulary/grammar points from wrong or uncertain questions
  const nextDay = addDays(date, 1);
  const autoSavedTerms = [];
  for (const v of autoVocabItems) {
    if (!v || !v.term) continue;
    const termNorm = String(v.term).trim().toLowerCase();
    let existing = vault.items.find(it => it.term.trim().toLowerCase() === termNorm);
    if (existing) {
      existing.srs_stage = 1;
      existing.next_review_date = nextDay;
      if (v.meaning) existing.meaning_vi = v.meaning;
      if (v.trap) existing.trap_note = v.trap;
    } else {
      const type = v.type || 'vocab';
      const prefix = type === 'grammar' ? 'GRM' : 'VOC';
      const idx = vault.items.filter(x => x.id.startsWith(prefix)).length + 1;
      existing = {
        id: `${prefix}-${String(idx).padStart(3, '0')}`,
        type,
        term: String(v.term).trim(),
        meaning_vi: String(v.meaning || 'Điểm kiến thức cần củng cố từ bài thi').trim(),
        example_toeic: String(v.example || '').trim(),
        trap_note: String(v.trap || '').trim(),
        source: v.source || 'mistake_auto',
        srs_stage: 1,
        next_review_date: nextDay,
        created_at: date,
        review_history: []
      };
      vault.items.push(existing);
    }
    autoSavedTerms.push(existing.term);
  }

  // Grade any SRS items tested in this exam
  for (const so of srsOutcomes) {
    if (!so || !so.srs_id) continue;
    const target = vault.items.find(x => x.id.toUpperCase() === String(so.srs_id).toUpperCase());
    if (!target) continue;
    applyReview(vault, target, so.result, date);
  }

  refreshProfileAggregates(profile, ledger, date);
  const report = refreshReport(ledger, vault, date);
  const cloneList = Array.from(needCloneTags).sort();
  profile.next_session_plan.pending_drill_tags = cloneList;

  if (examTitle) {
    profile.next_session_plan.focus = cloneList.length
      ? `Vừa hoàn thành "${examTitle}" (${correctCount}/${records.length}). Lượt tới cần giao bài tương tự củng cố: ${cloneList.join(', ')}.`
      : `Vừa hoàn thành xuất sắc "${examTitle}" (${correctCount}/${records.length}). Lượt tới nâng độ khó hoặc sang chặng tiếp theo.`;
  }

  vault.updated_at = date;
  saveJson(VAULT_PATH, vault);
  saveJson(PROFILE_PATH, profile);
  saveJson(LEDGER_PATH, ledger);
  writeSnapshot(profile, vault, ledger, sessions, date);

  return {
    duplicate: false,
    conflict: false,
    correctCount,
    totalCount: records.length,
    uncertainCount,
    phase: profile.student.current_phase,
    diagnostic: profile.diagnostic,
    needCloneTags: cloneList,
    autoSavedTerms,
    report,
    totalVaultItems: vault.items.length
  };
}

/** Exams as they were opened, oldest first, so answers from any channel are graded against the original. */
export function saveOpenedExam(exam) {
  const others = loadJson(OPENED_EXAMS_PATH, []).filter(e => e.attempt_id !== exam.attempt_id);
  saveJson(OPENED_EXAMS_PATH, [...others, exam].slice(-MAX_SAVED_PROGRESS));
}

/** The exam behind an attempt id, or the latest opening of an exam id when there is no attempt id. */
export function findOpenedExam({ attemptId, examId }) {
  const last = loadJson(ACTIVE_EXAM_PATH, {});
  const opened = [...(last.exam_id ? [last] : []), ...loadJson(OPENED_EXAMS_PATH, [])];
  return opened.findLast(e => (attemptId ? e.attempt_id === attemptId : e.exam_id === examId)) ?? null;
}

function assertAnswersFit(exam, answers) {
  const questions = exam.questions || [];
  const missing = questions.filter(q => !answers[q.num]).map(q => q.num);
  if (missing.length) throw new Error(`Gói kết quả thiếu câu ${missing.join(', ')}. Câu bỏ trống phải ghi là ${missing[0]}_.`);
  const unknown = Object.keys(answers).filter(num => !questions.some(q => String(q.num) === num));
  if (unknown.length) throw new Error(`Đề ${exam.exam_id} không có câu ${unknown.join(', ')}.`);
}

/** Grades the choices against the exam itself and records them. `answers` must cover every question. */
export function submitAnswers({ exam, attemptId, answers, channel, gradedBy, submittedAt = null, curDate }) {
  assertAnswersFit(exam, answers);
  const { records, blanks, autoVocabItems, srsOutcomes } = gradeExam(exam, answers);
  const ids = contentIds(exam);
  const identify = q => ({ ...q, ...ids.get(q.num) });
  return recordExamSubmission({
    examId: exam.exam_id,
    attemptId,
    examTitle: exam.title,
    records: records.map(identify),
    autoVocabItems,
    srsOutcomes,
    about: {
      mode: exam.mode || 'unknown',
      channel,
      graded_by: gradedBy,
      question_source: exam.source ?? null,
      started_at: exam.opened_at ?? null,
      submitted_at: submittedAt,
      blank_questions: blanks.map(identify)
    },
    curDate
  });
}

/** Answers and results of recently opened exams, oldest first, so a rebuilt exam view can restore them. */
export function saveExamProgress(key, progress) {
  const others = loadJson(PROGRESS_PATH, []).filter(e => e.key !== key);
  saveJson(PROGRESS_PATH, [...others, { key, progress }].slice(-MAX_SAVED_PROGRESS));
}

export function loadExamProgress(key) {
  return loadJson(PROGRESS_PATH, []).find(e => e.key === key)?.progress ?? null;
}

const REVIEW_TARGET = 0.75;

function tally(attempts) {
  return { correct: attempts.filter(a => a.correct).length, total: attempts.length };
}

/** Evidence for the end-of-session review: what went wrong today, where the learner is weak, what to reread. */
export function buildSessionReview(curDate) {
  const date = localTodayStr(curDate);
  const profile = loadJson(PROFILE_PATH);
  const vault = loadJson(VAULT_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const today = ledger.attempts.filter(a => a.date === date);

  const earlier = ledger.attempts.filter(a => a.date < date);
  const report = buildReport({ ledger, vault, date });
  const reportBefore = buildReport({ ledger: { ...ledger, attempts: earlier }, vault, date });
  const change = section => ({
    before: reportBefore.mastery[section].weighted_accuracy,
    after: report.mastery[section].weighted_accuracy
  });

  const sittings = new Map((ledger.exam_attempts || []).map(e => [e.attempt_id, e]));
  // Rows from before attempts had an id fall back to the exam id.
  const exams = [...Map.groupBy(today, a => a.attempt_id ?? a.exam_id).values()].map(rows => ({
    attempt_id: rows[0].attempt_id ?? null,
    exam_id: rows[0].exam_id,
    ...tally(rows)
  }));
  const last = exams.at(-1);
  const lastSitting = sittings.get(last?.attempt_id);

  const weakSkills = [...new Set(ledger.attempts.map(a => a.tag))]
    .map(tag => {
      const recent = latestAnswers(ledger, tag);
      return {
        tag,
        label: profile.skill_tags[tag]?.label || tag,
        session: tally(today.filter(a => a.tag === tag)),
        recent: tally(recent),
        accuracy: Math.round((recent.reduce((sum, a) => sum + answerValue(a), 0) / recent.length) * 100)
      };
    })
    .filter(s => s.accuracy < REVIEW_TARGET * 100)
    .sort((a, b) => a.accuracy - b.accuracy);

  const learnedToday = vault.items
    .filter(
      it =>
        it.srs_stage === 1 &&
        (it.created_at === date || (it.review_history || []).some(h => h.date === date && h.result !== 'pass_confident'))
    )
    .map(({ id, term, meaning_vi, trap_note, source }) => ({ id, term, meaning_vi, trap_note, source }));
  const isMistake = it => String(it.source).endsWith('_auto');

  return {
    date,
    session: {
      ...tally(today),
      exams
    },
    latest_attempt: last
      ? {
          ...last,
          title: lastSitting?.title ?? null,
          mode: lastSitting?.mode ?? 'unknown',
          blank: lastSitting?.blank_questions?.length ?? null
        }
      : null,
    mastery_change: { listening: change('listening'), reading: change('reading') },
    report,
    weak_skills: weakSkills,
    mistakes_to_review: learnedToday.filter(isMistake),
    words_to_learn: learnedToday.filter(it => !isMistake(it)),
    due_tomorrow: getDueSrs(vault, addDays(date, 1)).length,
    parts_needing_more_data: Object.entries(profile.part_stats)
      .filter(([, p]) => p.attempts < FEW_ANSWERS)
      .map(([part, p]) => ({ part, attempts: p.attempts }))
  };
}

const DEFAULT_TARGET = 650;
const FEW_ATTEMPTS = 5; // fewer answers than this and a skill level is only a guess
const sectionName = part => (LISTENING_PARTS.includes(part) ? 'Nghe' : 'Đọc');

/** Correct answers in a row that lift a skill to its next level; null when it is already at the top. */
function correctToLevelUp(latest) {
  const right = { correct: true, uncertain: false };
  const rankAfter = extra => {
    const level = levelOf([...latest, ...Array(extra).fill(right)].slice(-REVIEW_RECENT));
    return LEVELS.findIndex(l => l.key === level);
  };
  const current = rankAfter(0);
  if (current === LEVELS.length - 1) return null;
  let extra = 1;
  while (rankAfter(extra) <= current) extra += 1;
  return extra;
}

function buildMilestones({ diagnostic, report, target }) {
  const { mastery, independent } = report;
  const thin = [...mastery.listening.parts, ...mastery.reading.parts].filter(p => p.total < FEW_ANSWERS);
  const checked = [...independent.listening.parts, ...independent.reading.parts].filter(p => p.total > 0);
  const partCount = Object.keys(PART_RULES).length;

  const steps = [
    {
      key: 'diagnostic',
      name: 'Chẩn đoán đầu vào',
      goal: `${diagnostic.listening_required} câu Nghe, ${diagnostic.reading_required} câu Đọc`,
      now: `${diagnostic.listening_completed} câu Nghe, ${diagnostic.reading_completed} câu Đọc`,
      met: diagnostic.completed
    },
    {
      key: 'coverage',
      name: 'Luyện đủ cả 7 Part',
      goal: `mỗi Part từ ${FEW_ANSWERS} câu`,
      now: thin.length ? `còn thiếu ${thin.map(p => `${p.label}: ${p.total} câu`).join('; ')}` : 'đủ',
      met: thin.length === 0
    },
    {
      key: 'independent',
      name: 'Kiểm tra độc lập đủ 7 Part',
      goal: 'câu mới, bấm giờ, không gợi ý, nghe một lần',
      now: `${checked.length}/${partCount} Part. Phòng thi chưa đo được điều kiện này, sẽ có ở bản V2.1`,
      met: checked.length === partCount
    },
    {
      key: 'mock',
      name: `Sẵn sàng cho ${target}`,
      goal: `3 đề thi thử đủ 200 câu gần nhất, mỗi đề từ ${target}, trung bình từ ${target + 30}`,
      now: 'chưa có đề nào. Chức năng thi thử sẽ có ở bản V2.2',
      met: false
    }
  ];
  const current = steps.find(s => !s.met);
  return steps.map(({ met, ...step }) => ({ ...step, state: met ? 'done' : step.key === current.key ? 'current' : 'todo' }));
}

/** What to practise next, in the order the coaching rules set: due reviews, latest mistakes, weak skills, score gap. */
function buildNextSteps({ due, profile, review, skills }) {
  const skillOf = tag => skills.find(s => s.tag === tag);
  const next = [];
  if (due.length) next.push({ kind: 'srs', what: `Ôn ${due.length} mục đến hạn hôm nay, chia 4–6 câu mỗi đề` });

  const pending = profile.next_session_plan?.pending_drill_tags || [];
  if (pending.length) {
    next.push({ kind: 'clone', what: `Luyện lại dạng vừa sai: ${pending.map(tag => skillOf(tag)?.label || tag).join('; ')}` });
  }
  for (const weak of review.weak_skills.filter(s => !pending.includes(s.tag)).slice(0, 3)) {
    const bands = skillOf(weak.tag)?.bands.join('–');
    next.push({
      kind: 'weak',
      what: `${weak.label}: ${weak.recent.correct}/${weak.recent.total} câu gần nhất${bands ? `, giao mức ${bands}` : ''}`
    });
  }

  const lost = p => p.weight * (1 - p.correct / p.total); // share of the section lost to wrong answers
  const { listening, reading } = review.report.mastery;
  const [costliest] = [...listening.parts, ...reading.parts].filter(p => p.total >= FEW_ANSWERS).sort((a, b) => lost(b) - lost(a));
  if (costliest && lost(costliest) > 0) {
    next.push({
      kind: 'section',
      what: `Ưu tiên ${costliest.label}: đúng ${costliest.correct}/${costliest.total}, chiếm ${costliest.weight}% phần ${sectionName(costliest.part)}`
    });
  }
  if (review.parts_needing_more_data.length) {
    const parts = review.parts_needing_more_data.map(p => `${PART_RULES[p.part].label}: ${p.attempts} câu`).join('; ');
    next.push({ kind: 'data', what: `Làm thêm phần còn ít dữ liệu (${parts})` });
  }
  return next;
}

/** Where the learner stands on the way to the target, and what moves them forward. Reads memory, never writes it. */
export function buildRoadmap(curDate) {
  const date = localTodayStr(curDate);
  const review = buildSessionReview(date);
  const profile = loadJson(PROFILE_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const due = getDueSrs(loadJson(VAULT_PATH), date);
  const lastSession = loadJson(SESSIONS_PATH).sessions.at(-1);
  refreshProfileAggregates(profile, ledger, date); // in memory only
  const { report } = review;
  const target = profile.student.target_score ?? DEFAULT_TARGET;
  const skills = Object.entries(profile.skill_tags)
    .filter(([, s]) => s.recent.total > 0)
    .map(([tag, s]) => {
      const level = LEVELS.find(l => l.key === s.status);
      return {
        tag,
        label: s.label || tag,
        correct: s.correct,
        attempts: s.attempts,
        recent: s.recent,
        level: level.key,
        level_label: level.label,
        bands: level.bands,
        correct_to_level_up: correctToLevelUp(latestAnswers(ledger, tag))
      };
    })
    .sort((a, b) => a.recent.correct / a.recent.total - b.recent.correct / b.recent.total);

  const scoredAttempts = masteryRows(ledger);
  const byDifficulty = [...new Set(scoredAttempts.map(a => a.band))]
    .sort((a, b) => a - b)
    .map(band => ({ band, ...tally(scoredAttempts.filter(a => a.band === band)) }));

  return {
    date,
    target,
    milestones: buildMilestones({ diagnostic: profile.diagnostic, report, target }),
    report,
    history_v1: v1History(ledger),
    by_difficulty: byDifficulty,
    skills,
    next: buildNextSteps({ due, profile, review, skills }),
    due_today: due.length,
    due_tomorrow: review.due_tomorrow,
    saved_plan: lastSession?.handover_for_next_session || null
  };
}

const MILESTONE_STATE = { done: 'Xong', current: '**Đang ở đây**', todo: 'Chưa' };

export function renderRoadmap(roadmap) {
  const { report } = roadmap;
  const table = (head, rows) => [head, head.map(() => '---'), ...rows].map(cells => `| ${cells.join(' | ')} |`).join('\n');
  const ratio = t => `${t.correct}/${t.total ?? t.attempts}`;
  const percent = level => `${Math.round(level.min * 100)}%`;

  const difficulty = roadmap.by_difficulty.length
    ? `\nTheo độ khó, các câu đang tính ở trên: ${roadmap.by_difficulty.map(b => `mức ${b.band} đúng ${ratio(b)}`).join('; ')}.\n`
    : '';
  const skills = roadmap.skills.length
    ? `${table(
        ['Kỹ năng', '10 câu gần nhất', 'Mức', 'Độ khó giao', 'Cần đúng liên tiếp để lên mức'],
        roadmap.skills.map(s => [
          s.label,
          ratio(s.recent),
          s.attempts < FEW_ATTEMPTS ? `${s.level_label} (ít câu)` : s.level_label,
          s.bands.join('–'),
          s.correct_to_level_up === null ? 'đã cao nhất' : `${s.correct_to_level_up} câu`
        ])
      )}

Mức chỉ tính trên ${REVIEW_RECENT} câu gần nhất của kỹ năng đó: dưới ${percent(DEVELOPING)} là Yếu, từ ${percent(DEVELOPING)} là Đang lên, từ ${percent(SOLID)} là Khá, từ ${percent(MASTERED)} và ít nhất ${MASTERED_MIN_ATTEMPTS} câu là Vững. Câu đúng mà bấm Phân vân chỉ được tính 55%.`
    : 'Chưa có câu nào.';
  const next = roadmap.next.length
    ? roadmap.next.map((n, i) => `${i + 1}. ${n.what}.`).join('\n')
    : 'Chưa có gợi ý, hãy làm một đề mới.';

  return `# Lộ trình TOEIC ${roadmap.target} (${roadmap.date})

## Các chặng

${table(
    ['Trạng thái', 'Chặng', 'Điều kiện', 'Hiện tại'],
    roadmap.milestones.map(m => [MILESTONE_STATE[m.state], m.name, m.goal, m.now])
  )}

## Năng lực hiện tại

Mô hình V2, ba chỉ số riêng, chưa quy đổi sang thang 990.

- **Kiểm tra độc lập**: ${describeIndependent(report)}
- **Mức thành thạo**: ${describeMastery(report)}
- **Khả năng ghi nhớ**: ${describeRetention(report)}
- **Phong độ gần đây**: ${describeForm(report)}
${roadmap.history_v1 ? `- ${describeV1(roadmap.history_v1)}\n` : ''}
Mức thành thạo theo từng Part, mỗi Part có cửa sổ câu gần nhất riêng:

${table(
    ['Phần thi', 'Đúng', 'Tỷ lệ', 'Sau khi trừ phân vân', 'Số đoạn', 'Tỉ trọng trong phần'],
    [...partsTable(report.mastery.listening), ...partsTable(report.mastery.reading)]
  )}
${difficulty}
## Kỹ năng và cách lên mức

${skills}

## Bài nên làm tiếp

${next}

Mục cần ôn: hôm nay ${roadmap.due_today}, ngày mai ${roadmap.due_tomorrow}.${roadmap.saved_plan ? `\n\nKế hoạch đã lưu: ${roadmap.saved_plan}` : ''}
`;
}

export function setUiTheme(theme) {
  const profile = loadJson(PROFILE_PATH);
  profile.student.ui_theme = theme;
  saveJson(PROFILE_PATH, profile);
}

export function getFullDashboardState(curDate) {
  const date = localTodayStr(curDate);
  const profile = loadJson(PROFILE_PATH);
  const vault = loadJson(VAULT_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);
  refreshProfileAggregates(profile, ledger, date);
  writeSnapshot(profile, vault, ledger, sessions, date);
  const due = getDueSrs(vault, date);

  return {
    date,
    phase: profile.student.current_phase,
    student: profile.student,
    diagnostic: profile.diagnostic,
    part_stats: profile.part_stats,
    skill_tags: profile.skill_tags,
    strengths: profile.strengths,
    weaknesses: profile.weaknesses,
    report: buildReport({ ledger, vault, date }),
    history_v1: v1History(ledger),
    due_srs: due,
    vault_items: vault.items,
    next_session_plan: profile.next_session_plan
  };
}
