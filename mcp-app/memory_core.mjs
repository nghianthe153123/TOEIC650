/**
 * Shared Core Engine for TOEIC 650 Persistent Memory, SRS Vault & Fair IRT Scoring.
 * Used by both CLI (`scripts/toeic_memory.mjs`) and the Interactive CBT Exam MCP App (`mcp-app/server.mjs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MEMORY_DIR = path.join(WORKSPACE_ROOT, 'memory');
export const PROFILE_PATH = path.join(MEMORY_DIR, 'learner_profile.json');
export const VAULT_PATH = path.join(MEMORY_DIR, 'knowledge_vault.json');
export const LEDGER_PATH = path.join(MEMORY_DIR, 'score_ledger.json');
export const SESSIONS_PATH = path.join(MEMORY_DIR, 'sessions_log.json');
export const SNAPSHOT_PATH = path.join(MEMORY_DIR, 'STUDENT_SNAPSHOT.md');
export const ACTIVE_EXAM_PATH = path.join(MEMORY_DIR, 'last_exam_state.json');
export const PROGRESS_PATH = path.join(MEMORY_DIR, 'exam_progress.json');
export const MAX_SAVED_PROGRESS = 30;

export const LISTENING_PARTS = ['part1', 'part2', 'part3', 'part4'];
export const READING_PARTS = ['part5', 'part6', 'part7'];

// Deduction when the latest answers fall short of the learner's own estimated level. It only ever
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

export function computeTagStatus(attempts, correct, uncertain) {
  if (attempts === 0) return 'untested';
  const eff = (correct - 0.45 * uncertain) / Math.max(attempts, 1);
  if (attempts < 2) return eff >= 0.5 ? 'developing' : 'weak';
  if (eff < 0.55) return 'weak';
  if (eff < 0.75) return 'developing';
  if (eff < 0.88 || attempts < 5) return 'solid';
  return 'mastered';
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

export function refreshProfileAggregates(profile, currentDate) {
  const strengths = [];
  const weaknesses = [];

  for (const info of Object.values(profile.skill_tags)) {
    const st = computeTagStatus(info.attempts, info.correct, info.uncertain);
    info.status = st;
    if (st === 'solid' || st === 'mastered') {
      strengths.push(`${info.label} (${info.correct}/${info.attempts})`);
    } else if (st === 'weak' || (info.attempts >= 2 && info.uncertain / info.attempts >= 0.5)) {
      weaknesses.push(`${info.label} (Đúng ${info.correct}/${info.attempts}, Phân vân ${info.uncertain})`);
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

export function writeSnapshot(profile, vault, ledger, sessions, currentDate) {
  const ev = ledger.current_evaluation;
  const due = getDueSrs(vault, currentDate);
  const masteredCnt = vault.items.filter(x => (x.srs_stage ?? 0) >= 5).length;
  const lastSess = sessions.sessions.length ? sessions.sessions[sessions.sessions.length - 1] : {};

  let scoreBlock = '';
  if (ev.status === 'INSUFFICIENT_DATA') {
    scoreBlock =
      `⏳ **CHƯA ĐỦ DỮ LIỆU CHẤM ĐIỂM** (\`INSUFFICIENT_DATA\`)\n` +
      `  - Tiến độ dữ liệu Listening: \`${ev.listening_count ?? 0} / 15\` câu (Chẩn đoán sơ bộ cần \`12\` câu qua ít nhất 3 Part nghe)\n` +
      `  - Tiến độ dữ liệu Reading: \`${ev.reading_count ?? 0} / 20\` câu (Chẩn đoán sơ bộ cần \`16\` câu qua đủ 3 Part đọc)`;
  } else {
    const form = ev.recent_form_penalty;
    const penalized = form && form.listening + form.reading > 0 ? form : null;
    const badge = ev.status === 'OFFICIAL_ESTIMATE' ? '🎯 ĐIỂM ƯỚC TÍNH CÔNG TÂM' : '🧭 KHOẢNG ĐIỂM CHẨN ĐOÁN SƠ BỘ';
    scoreBlock =
      `**${badge}: ${ev.total_estimate} / 990** (Khoảng tin cậy: \`${ev.confidence_band}\`)\n` +
      `  - Listening: \`${ev.listening_estimate} / 495\` (${ev.listening_count} câu) | Reading: \`${ev.reading_estimate} / 495\` (${ev.reading_count} câu)\n` +
      `  - Khoảng cách tới mục tiêu 650: \`${ev.gap_to_650}\` điểm` +
      (penalized ? `\n  - Đã trừ vì phong độ gần đây kém: Nghe \`-${penalized.listening}\` | Đọc \`-${penalized.reading}\` (hết trừ khi làm tốt trở lại)` : '');
  }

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
- **Đánh giá điểm hiện tại**: ${scoreBlock}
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

export function gradeSrsReview({ id, result, curDate }) {
  const date = localTodayStr(curDate);
  const vault = loadJson(VAULT_PATH);
  const profile = loadJson(PROFILE_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);

  const target = vault.items.find(x => x.id.toUpperCase() === String(id || '').toUpperCase());
  if (!target) throw new Error(`SRS item ${id} not found`);

  const curStage = Number(target.srs_stage || 1);
  let newStage = curStage;
  let daysAdd = 1;
  if (result === 'pass_confident') {
    newStage = Math.min(5, curStage + 1);
    daysAdd = Number(vault.srs_intervals_days[String(newStage)] || 30);
  } else if (result === 'pass_hesitant') {
    newStage = curStage;
    daysAdd = 1;
  } else {
    newStage = 1;
    daysAdd = 1;
  }

  const nextRev = addDays(date, daysAdd);
  target.srs_stage = newStage;
  target.next_review_date = nextRev;
  target.review_history = target.review_history || [];
  target.review_history.push({ date, result, new_stage: newStage });

  vault.updated_at = date;
  saveJson(VAULT_PATH, vault);
  writeSnapshot(profile, vault, ledger, sessions, date);
  return { id: target.id, term: target.term, result, new_stage: newStage, next_review_date: nextRev };
}

/**
 * One opening of an exam counts once. `attemptId` identifies the opening; exams opened before it
 * existed fall back to the exam id. CLI records carry neither and are always logged.
 */
function isAlreadySubmitted(attempts, { attemptId, examId }) {
  if (attemptId) return attempts.some(a => a.attempt_id === attemptId);
  return Boolean(examId) && attempts.some(a => a.exam_id === examId);
}

export function recordExamSubmission({ examId, attemptId, examTitle, records, autoVocabItems = [], srsOutcomes = [], curDate }) {
  const date = localTodayStr(curDate);
  const profile = loadJson(PROFILE_PATH);
  const vault = loadJson(VAULT_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);

  if (isAlreadySubmitted(ledger.attempts, { attemptId, examId })) {
    return { duplicate: true, evaluation: ledger.current_evaluation, totalVaultItems: vault.items.length };
  }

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
      ...(attemptId && { attempt_id: attemptId }),
      part,
      tag,
      band,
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
    const curStage = Number(target.srs_stage || 1);
    let newStage = curStage;
    let daysAdd = 1;
    if (so.result === 'pass_confident') {
      newStage = Math.min(5, curStage + 1);
      daysAdd = Number(vault.srs_intervals_days[String(newStage)] || 30);
    } else if (so.result === 'pass_hesitant') {
      newStage = curStage;
      daysAdd = 1;
    } else {
      newStage = 1;
      daysAdd = 1;
    }
    target.srs_stage = newStage;
    target.next_review_date = addDays(date, daysAdd);
    target.review_history = target.review_history || [];
    target.review_history.push({ date, result: so.result, new_stage: newStage });
  }

  refreshProfileAggregates(profile, date);
  const ev = recalculateScore(profile, ledger, date);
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
    correctCount,
    totalCount: records.length,
    uncertainCount,
    phase: profile.student.current_phase,
    diagnostic: profile.diagnostic,
    needCloneTags: cloneList,
    autoSavedTerms,
    evaluation: ev,
    totalVaultItems: vault.items.length
  };
}

/** Answers and results of recently opened exams, oldest first, so a rebuilt exam view can restore them. */
export function saveExamProgress(key, progress) {
  const others = loadJson(PROGRESS_PATH, []).filter(e => e.key !== key);
  saveJson(PROGRESS_PATH, [...others, { key, progress }].slice(-MAX_SAVED_PROGRESS));
}

export function loadExamProgress(key) {
  return loadJson(PROGRESS_PATH, []).find(e => e.key === key)?.progress ?? null;
}

const REVIEW_RECENT = 10; // latest answers per skill that decide whether it is weak now
const REVIEW_TARGET = 0.75;
const REVIEW_MIN_PART = 10; // fewer answers than this says little about a part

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
  const before = recalculateScore(profile, { ...ledger, attempts: earlier }, date).total_estimate;
  const evaluation = recalculateScore(profile, ledger, date);
  const after = evaluation.total_estimate;

  const weakSkills = [...new Set(ledger.attempts.map(a => a.tag))]
    .map(tag => {
      const recent = ledger.attempts.filter(a => a.tag === tag).slice(-REVIEW_RECENT);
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
      exams: [...new Set(today.map(a => a.exam_id))].map(id => ({ exam_id: id, ...tally(today.filter(a => a.exam_id === id)) }))
    },
    score: { before, after, change: before === null || after === null ? null : after - before },
    evaluation,
    weak_skills: weakSkills,
    mistakes_to_review: learnedToday.filter(isMistake),
    words_to_learn: learnedToday.filter(it => !isMistake(it)),
    due_tomorrow: getDueSrs(vault, addDays(date, 1)).length,
    parts_needing_more_data: Object.entries(profile.part_stats)
      .filter(([, p]) => p.attempts < REVIEW_MIN_PART)
      .map(([part, p]) => ({ part, attempts: p.attempts }))
  };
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
  const ev = recalculateScore(profile, ledger, date);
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
    evaluation: ev,
    due_srs: due,
    vault_items: vault.items,
    next_session_plan: profile.next_session_plan
  };
}
