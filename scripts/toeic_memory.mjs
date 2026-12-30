#!/usr/bin/env node
/**
 * Persistent Memory, SRS Knowledge Vault & Psychometric Fair Scoring Engine
 * for the TOEIC 650 Adaptive Coach workspace (c:\TOEIC650).
 * Runs natively on Node.js with zero external dependencies.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const MEMORY_DIR = path.join(ROOT, 'memory');

const PROFILE_PATH = path.join(MEMORY_DIR, 'learner_profile.json');
const VAULT_PATH = path.join(MEMORY_DIR, 'knowledge_vault.json');
const LEDGER_PATH = path.join(MEMORY_DIR, 'score_ledger.json');
const SESSIONS_PATH = path.join(MEMORY_DIR, 'sessions_log.json');
const SNAPSHOT_PATH = path.join(MEMORY_DIR, 'STUDENT_SNAPSHOT.md');

const LISTENING_PARTS = ['part1', 'part2', 'part3', 'part4'];
const READING_PARTS = ['part5', 'part6', 'part7'];

function localTodayStr(overrideDate) {
  if (overrideDate) return overrideDate;
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function saveJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function computeTagStatus(attempts, correct, uncertain) {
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
      if (!it.correct) sumScore += 0.0;
      else if (it.uncertain) sumScore += 0.55;
      else sumScore += 1.0;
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

function recalculateScore(profile, ledger, currentDate) {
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
      listening_parts_covered: lPartsCov,
      reading_parts_covered: rPartsCov,
      listening_estimate: null,
      reading_estimate: null,
      total_estimate: null,
      confidence_band: null,
      reason: `Tạm thời chưa chấm điểm để đảm bảo công tâm. Hiện có ${lRecent.length}/${diagMinL} câu Listening (${lPartsCov}/3+ Part) và ${rRecent.length}/${diagMinR} câu Reading (${rPartsCov}/3 Part). Cần làm thêm ít nhất ${needL} câu Nghe và ${needR} câu Đọc.`
    };
    ledger.updated_at = currentDate;
    return ledger.current_evaluation;
  }

  const lWeights = {};
  for (const p of LISTENING_PARTS) lWeights[p] = profile.part_stats[p].weight_in_section;
  const rWeights = {};
  for (const p of READING_PARTS) rWeights[p] = profile.part_stats[p].weight_in_section;

  const lScore = estimateSectionTheta(lRecent, lWeights);
  const rScore = estimateSectionTheta(rRecent, rWeights);
  const totalScore = lScore + rScore;

  const isOfficial = lRecent.length >= offMinL && rRecent.length >= offMinR;
  const status = isOfficial ? 'OFFICIAL_ESTIMATE' : 'PRELIMINARY_DIAGNOSTIC';
  const sampleN = lRecent.length + rRecent.length;
  const margin = !isOfficial ? 40 : Math.max(20, Math.floor(45 - Math.min(25, (sampleN - 35) * 0.4)));

  ledger.current_evaluation = {
    status,
    listening_count: lRecent.length,
    reading_count: rRecent.length,
    listening_parts_covered: lPartsCov,
    reading_parts_covered: rPartsCov,
    listening_estimate: lScore,
    reading_estimate: rScore,
    total_estimate: totalScore,
    confidence_band: `${Math.max(10, totalScore - margin)} - ${Math.min(990, totalScore + margin)} (±${margin})`,
    gap_to_650: Math.max(0, 650 - totalScore),
    reason: isOfficial
      ? 'Điểm ước tính chính thức theo trọng số đề thi ETS, đã hiệu chỉnh độ khó và khấu trừ câu đoán mò (?).'
      : 'Khoảng điểm Chẩn đoán Sơ bộ. Luyện thêm để nâng cỡ mẫu lên 15 câu Nghe + 20 câu Đọc cho Điểm Chính thức.'
  };
  ledger.updated_at = currentDate;
  return ledger.current_evaluation;
}

function getDueSrs(vault, currentDate) {
  return vault.items.filter(
    item => (item.srs_stage ?? 1) < 5 && (item.next_review_date || currentDate) <= currentDate
  );
}

function refreshProfileAggregates(profile, currentDate) {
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

function writeSnapshot(profile, vault, ledger, sessions, currentDate) {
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
    const badge = ev.status === 'OFFICIAL_ESTIMATE' ? '🎯 ĐIỂM ƯỚC TÍNH CÔNG TÂM' : '🧭 KHOẢNG ĐIỂM CHẨN ĐOÁN SƠ BỘ';
    scoreBlock =
      `**${badge}: ${ev.total_estimate} / 990** (Khoảng tin cậy: \`${ev.confidence_band}\`)\n` +
      `  - Listening: \`${ev.listening_estimate} / 495\` (${ev.listening_count} câu) | Reading: \`${ev.reading_estimate} / 495\` (${ev.reading_count} câu)\n` +
      `  - Khoảng cách tới mục tiêu 650: \`${ev.gap_to_650}\` điểm`;
  }

  const strengthsMd = profile.strengths.length
    ? profile.strengths.map(s => `- ${s}`).join('\n')
    : '- *(Chưa đủ dữ liệu xác nhận điểm mạnh vững chắc)*';

  const weaknessesMd = profile.weaknesses.length
    ? profile.weaknesses.map(w => `- ${w}`).join('\n')
    : '- *(Chưa phát hiện lỗ hổng lớn — tiếp tục làm bài để phân hóa)*';

  const duePreview = due.length
    ? '\n' + due.slice(0, 8).map(it => `  - \`${it.id}\` **${it.term}** (${it.type}): ${it.meaning_vi}`).join('\n')
    : '';

  const handover = lastSess.handover_for_next_session || profile.next_session_plan.focus;

  const md = `# 📊 HỒ SƠ NĂNG LỰC & TRÍ NHỚ HỌC TẬP — TOEIC 650

- **Cập nhật lần cuối**: \`${currentDate}\`
- **Mục tiêu**: **TOEIC 650+** (Listening ~345 | Reading ~305) — Lộ trình thích ứng linh hoạt
- **Giai đoạn hiện tại**: \`${profile.student.current_phase}\`
- **Đánh giá điểm hiện tại**: ${scoreBlock}

## 🎯 Kế hoạch & Bàn giao cho Phiên học Tiếp theo
1. **Ôn tập SRS đến hạn hôm nay**: \`${due.length}\` mục cần đưa vào bài tập kiểm tra độ thuần thục.${duePreview}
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

function parseArgs(argv) {
  const opts = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[key] = next;
        i++;
      } else {
        opts[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { cmd: positionals[0], opts };
}

function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  const curDate = localTodayStr(opts.date);

  const profile = loadJson(PROFILE_PATH);
  const vault = loadJson(VAULT_PATH);
  const ledger = loadJson(LEDGER_PATH);
  const sessions = loadJson(SESSIONS_PATH);

  if (cmd === 'status') {
    recalculateScore(profile, ledger, curDate);
    writeSnapshot(profile, vault, ledger, sessions, curDate);
    const due = getDueSrs(vault, curDate);
    console.log(
      JSON.stringify(
        {
          date: curDate,
          phase: profile.student.current_phase,
          diagnostic: profile.diagnostic,
          evaluation: ledger.current_evaluation,
          due_srs_count: due.length,
          due_srs_items: due.slice(0, 10),
          weaknesses: profile.weaknesses,
          strengths: profile.strengths,
          last_handover: sessions.sessions.length
            ? sessions.sessions[sessions.sessions.length - 1].handover_for_next_session
            : null
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'score') {
    const ev = recalculateScore(profile, ledger, curDate);
    saveJson(LEDGER_PATH, ledger);
    writeSnapshot(profile, vault, ledger, sessions, curDate);
    console.log(JSON.stringify(ev, null, 2));
    return;
  }

  if (cmd === 'add-vocab') {
    if (!opts.term || !opts.meaning) {
      console.error('Missing --term or --meaning');
      process.exit(1);
    }
    const type = opts.type || 'vocab';
    const nextDay = addDays(curDate, 1);
    const termNorm = String(opts.term).trim().toLowerCase();
    let targetItem = vault.items.find(it => it.term.trim().toLowerCase() === termNorm);
    let action = '';

    if (targetItem) {
      targetItem.meaning_vi = String(opts.meaning).trim();
      if (opts.example) targetItem.example_toeic = String(opts.example).trim();
      if (opts.trap) targetItem.trap_note = String(opts.trap).trim();
      targetItem.srs_stage = 1;
      targetItem.next_review_date = nextDay;
      targetItem.updated_at = curDate;
      action = 'updated_and_scheduled_tomorrow';
    } else {
      const prefix = type === 'grammar' ? 'GRM' : 'VOC';
      const idx = vault.items.filter(x => x.id.startsWith(prefix)).length + 1;
      const newId = `${prefix}-${String(idx).padStart(3, '0')}`;
      targetItem = {
        id: newId,
        type,
        term: String(opts.term).trim(),
        meaning_vi: String(opts.meaning).trim(),
        example_toeic: opts.example ? String(opts.example).trim() : '',
        trap_note: opts.trap ? String(opts.trap).trim() : '',
        source: opts.source || 'user_saved',
        srs_stage: 1,
        next_review_date: nextDay,
        created_at: curDate,
        review_history: []
      };
      vault.items.push(targetItem);
      action = 'created_and_scheduled_tomorrow';
    }

    vault.updated_at = curDate;
    saveJson(VAULT_PATH, vault);
    writeSnapshot(profile, vault, ledger, sessions, curDate);
    console.log(JSON.stringify({ action, item: targetItem }, null, 2));
    return;
  }

  if (cmd === 'due-srs') {
    const items = opts.all ? vault.items : getDueSrs(vault, curDate);
    console.log(JSON.stringify({ date: curDate, count: items.length, items }, null, 2));
    return;
  }

  if (cmd === 'review-srs') {
    const target = vault.items.find(x => x.id.toUpperCase() === String(opts.id || '').toUpperCase());
    if (!target) {
      console.error(JSON.stringify({ error: `Item ${opts.id} not found` }));
      process.exit(1);
    }
    const curStage = Number(target.srs_stage || 1);
    let newStage = curStage;
    let daysAdd = 1;
    let pedagogy = '';

    if (opts.result === 'pass_confident') {
      newStage = Math.min(5, curStage + 1);
      daysAdd = Number(vault.srs_intervals_days[String(newStage)] || 30);
      pedagogy = 'Đã nắm chắc — nâng bậc SRS.';
    } else if (opts.result === 'pass_hesitant') {
      newStage = curStage;
      daysAdd = 1;
      pedagogy = 'Đúng nhưng chưa chắc — giữ nguyên bậc SRS, hẹn ngày mai kiểm tra lại bằng câu hỏi mới.';
    } else {
      newStage = 1;
      daysAdd = 1;
      pedagogy = 'Chưa thuộc/Sai — reset về Bậc 1, hẹn ngày mai ôn lại và giao ngay 1 câu tương tự.';
    }

    const nextRev = addDays(curDate, daysAdd);
    target.srs_stage = newStage;
    target.next_review_date = nextRev;
    target.review_history = target.review_history || [];
    target.review_history.push({ date: curDate, result: opts.result, new_stage: newStage });

    vault.updated_at = curDate;
    saveJson(VAULT_PATH, vault);
    writeSnapshot(profile, vault, ledger, sessions, curDate);
    console.log(
      JSON.stringify(
        {
          id: target.id,
          term: target.term,
          result: opts.result,
          new_stage: newStage,
          next_review_date: nextRev,
          pedagogy_action: pedagogy
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'log-attempt') {
    let records = [];
    if (opts.batch) {
      records = JSON.parse(opts.batch);
    } else {
      records = [
        {
          part: opts.part || 'part5',
          tag: opts.tag || 'pos_word_family',
          band: Number(opts.band || 550),
          correct: ['true', '1', 'yes'].includes(String(opts.correct ?? 'true').toLowerCase()),
          uncertain: ['true', '1', 'yes'].includes(String(opts.uncertain ?? 'false').toLowerCase())
        }
      ];
    }

    const needCloneTags = new Set();
    for (const rec of records) {
      const part = String(rec.part).toLowerCase();
      const tag = String(rec.tag);
      const band = Number(rec.band || 550);
      const correct = Boolean(rec.correct);
      const uncertain = Boolean(rec.uncertain);

      ledger.attempts.push({ date: curDate, part, tag, band, correct, uncertain });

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
      st.last_practiced = curDate;

      if (profile.diagnostic.parts_covered[part] !== undefined) {
        profile.diagnostic.parts_covered[part] += 1;
      }
      if (LISTENING_PARTS.includes(part)) profile.diagnostic.listening_completed += 1;
      else if (READING_PARTS.includes(part)) profile.diagnostic.reading_completed += 1;

      if (!correct || uncertain) needCloneTags.add(tag);
    }

    refreshProfileAggregates(profile, curDate);
    const ev = recalculateScore(profile, ledger, curDate);
    const cloneList = Array.from(needCloneTags).sort();
    profile.next_session_plan.pending_drill_tags = cloneList;

    saveJson(PROFILE_PATH, profile);
    saveJson(LEDGER_PATH, ledger);
    writeSnapshot(profile, vault, ledger, sessions, curDate);

    console.log(
      JSON.stringify(
        {
          logged_count: records.length,
          phase: profile.student.current_phase,
          need_immediate_clone_drill_for_tags: cloneList,
          evaluation: ev
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'save-session') {
    const sessId = `SESS-${curDate}-${String(sessions.sessions.length + 1).padStart(2, '0')}`;
    const entry = {
      session_id: sessId,
      date: curDate,
      type: 'study_session',
      summary: opts.summary || '',
      handover_for_next_session: opts.handover || ''
    };
    sessions.sessions.push(entry);
    if (opts.handover) profile.next_session_plan.focus = opts.handover;
    profile.updated_at = curDate;

    saveJson(SESSIONS_PATH, sessions);
    saveJson(PROFILE_PATH, profile);
    writeSnapshot(profile, vault, ledger, sessions, curDate);
    console.log(JSON.stringify({ saved_session: entry }, null, 2));
    return;
  }

  console.error('Unknown command. Available: status | score | add-vocab | due-srs | review-srs | log-attempt | save-session');
  process.exit(1);
}

main();
