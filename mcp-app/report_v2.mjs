/**
 * Scoring model V2: three separate measures, computed from the answer history. Pure functions.
 *
 * - independent: new questions under verified test conditions. The only evidence of test ability.
 * - mastery: everything practised, hints and repeats included. Guides what to study next.
 * - retention: scheduled reviews still remembered after so many days.
 *
 * Each part has its own window, so new answers in one part never change another part's result.
 * Nothing here is converted to the 10-990 scale; that waits until predictions have been checked.
 */

export const MODEL = 'v2';
export const LISTENING_PARTS = ['part1', 'part2', 'part3', 'part4'];
export const READING_PARTS = ['part5', 'part6', 'part7'];

/** `window`: latest answers that count. `weight`: percent of the section, from the real test's question counts. */
export const PART_RULES = {
  part1: { label: 'Part 1 (tả ảnh)', window: 20, weight: 6 },
  part2: { label: 'Part 2 (hỏi đáp)', window: 50, weight: 25 },
  part3: { label: 'Part 3 (hội thoại)', window: 60, weight: 39 },
  part4: { label: 'Part 4 (bài nói)', window: 45, weight: 30 },
  part5: { label: 'Part 5 (điền câu)', window: 50, weight: 30 },
  part6: { label: 'Part 6 (điền đoạn văn)', window: 32, weight: 16 },
  part7: { label: 'Part 7 (đọc hiểu)', window: 60, weight: 54 }
};
const SHARED_STIMULUS = ['part3', 'part4', 'part6', 'part7']; // several questions on one talk or text
export const FEW_ANSWERS = 10; // fewer than this says little about a part

const FORM = { window: 12, tolerance: 15 }; // latest answers per section; percentage points that are still normal variation
const UNSURE_VALUE = 0.55; // a correct but unsure answer, in the learning report only

const EXCLUDED = {
  mode_unknown: 'lượt cũ, không rõ điều kiện làm bài',
  practice: 'bài học hoặc củng cố',
  unverified: 'chưa xác minh được thời gian và hỗ trợ',
  not_met: 'có dùng gợi ý, nghe lại hoặc không bấm giờ',
  repeated: 'câu đã gặp trước đó'
};

const percent = share => Math.round(Number((share * 1000).toFixed(6))) / 10;
const countCorrect = rows => rows.filter(r => r.correct).length;

function reasonExcluded(row, sitting, seenElsewhere) {
  const mode = sitting?.mode ?? 'unknown';
  if (mode === 'unknown') return 'mode_unknown';
  if (mode === 'learn' || mode === 'drill') return 'practice';
  if (!sitting.conditions || !row.question_id) return 'unverified';
  const { timed, no_help, audio_once } = sitting.conditions;
  if (!(timed && no_help && audio_once)) return 'not_met';
  return seenElsewhere ? 'repeated' : null;
}

/** Splits off the answers that show what the learner can do alone, and counts why the rest do not. */
function independentRows(ledger) {
  const sittings = new Map((ledger.exam_attempts || []).map(e => [e.attempt_id, e]));
  const firstSeenIn = new Map();
  const counts = {};
  const rows = ledger.attempts.filter(row => {
    if (row.question_id && !firstSeenIn.has(row.question_id)) firstSeenIn.set(row.question_id, row.attempt_id);
    const seenElsewhere = firstSeenIn.get(row.question_id) !== row.attempt_id;
    const reason = reasonExcluded(row, sittings.get(row.attempt_id), seenElsewhere);
    if (reason) counts[reason] = (counts[reason] || 0) + 1;
    return !reason;
  });
  const excluded = Object.entries(counts).map(([reason, questions]) => ({ reason, label: EXCLUDED[reason], questions }));
  return { rows, excluded };
}

function latest(rows, part) {
  return rows.filter(r => r.part === part).slice(-PART_RULES[part].window);
}

function partReport(rows, part, { learning }) {
  const counted = latest(rows, part);
  const total = counted.length;
  const correct = countCorrect(counted);
  const uncertain = counted.filter(r => r.uncertain).length;
  const unsureCorrect = counted.filter(r => r.correct && r.uncertain).length;
  const share = value => (total ? percent(value / total) : null);
  return {
    part,
    ...PART_RULES[part],
    correct,
    total,
    uncertain,
    accuracy: share(correct),
    ...(learning && { adjusted_accuracy: share(correct - (1 - UNSURE_VALUE) * unsureCorrect) }),
    stimuli: new Set(counted.map(r => r.stimulus_id).filter(Boolean)).size,
    unknown_stimuli: counted.filter(r => r.stimulus_id === undefined).length // answered before these were recorded
  };
}

function sectionReport(rows, partNames, options) {
  const parts = partNames.map(part => partReport(rows, part, options));
  const missing = parts.filter(p => p.total === 0).map(p => p.part);
  return {
    // A missing part leaves no section figure: its weight is never handed to the other parts.
    weighted_accuracy: missing.length ? null : percent(parts.reduce((sum, p) => sum + (p.weight / 100) * (p.correct / p.total), 0)),
    missing_parts: missing,
    few_answers: parts.filter(p => p.total > 0 && p.total < FEW_ANSWERS).map(p => p.part),
    parts
  };
}

function bothSections(rows, options) {
  return { listening: sectionReport(rows, LISTENING_PARTS, options), reading: sectionReport(rows, READING_PARTS, options) };
}

/** Latest answers against the learner's own earlier level in the same parts. A warning only: nothing is deducted. */
function recentForm(rows, partNames) {
  const section = rows.filter(r => partNames.includes(r.part));
  const recent = section.slice(-FORM.window);
  const earlier = section.slice(0, -FORM.window);
  const usual = new Map(
    partNames.map(part => {
      const before = latest(earlier, part);
      return [part, before.length ? countCorrect(before) / before.length : null];
    })
  );
  if (recent.length < FORM.window || recent.some(r => usual.get(r.part) === null)) return null;

  const accuracy = percent(countCorrect(recent) / recent.length);
  const expected = percent(recent.reduce((sum, r) => sum + usual.get(r.part), 0) / recent.length);
  const shortfall = Math.max(0, Math.round((expected - accuracy) * 10) / 10);
  return { correct: countCorrect(recent), total: recent.length, accuracy, expected, shortfall, warning: shortfall > FORM.tolerance };
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

/** Share of reviews remembered, by how long the item had been left. Early reviews say nothing about memory. */
function retentionReport(vault) {
  const steps = [...new Set(Object.values(vault.srs_intervals_days))].sort((a, b) => a - b);
  const milestones = steps.map(days => ({ days, remembered: 0, hesitant: 0, total: 0 }));
  let early = 0;
  for (const item of vault.items) {
    let last = item.created_at;
    for (const review of item.review_history || []) {
      const gap = daysBetween(last, review.date);
      last = review.date;
      const milestone = milestones.findLast(m => m.days <= gap);
      if (review.due === false || !milestone) { // `due` is missing on older reviews; those go by the gap alone
        early += 1;
        continue;
      }
      milestone.total += 1;
      if (review.result !== 'fail') milestone.remembered += 1;
      if (review.result === 'pass_hesitant') milestone.hesitant += 1;
    }
  }
  return { milestones, early_reviews: early };
}

export function buildReport({ ledger, vault, date }) {
  const { rows, excluded } = independentRows(ledger);
  return {
    model: MODEL,
    date,
    independent: {
      status: rows.length ? 'observed' : 'no_data',
      message: rows.length ? `${rows.length} câu đủ điều kiện` : 'Chưa có dữ liệu kiểm tra độc lập',
      excluded,
      toeic_estimate: null, // off until predictions have been checked against full mock tests
      ...bothSections(rows, { learning: false })
    },
    mastery: bothSections(ledger.attempts, { learning: true }),
    recent_form: { listening: recentForm(ledger.attempts, LISTENING_PARTS), reading: recentForm(ledger.attempts, READING_PARTS) },
    retention: retentionReport(vault)
  };
}

/** Answers behind the mastery figures, for breakdowns that must match them. */
export function masteryRows(ledger) {
  return Object.keys(PART_RULES).flatMap(part => latest(ledger.attempts, part));
}

// ---------- Text shared by the snapshot and the roadmap ----------

const shown = value => `${String(value).replace('.', ',')}%`;
const shortName = part => part.replace('part', 'Part ');

function describeSection(name, section) {
  if (section.weighted_accuracy === null) {
    return `${name}: chưa có tỷ lệ chung vì thiếu ${section.missing_parts.map(shortName).join(', ')}`;
  }
  const few = section.few_answers.length ? ` (${section.few_answers.map(shortName).join(', ')} còn ít câu)` : '';
  return `${name}: đúng ${shown(section.weighted_accuracy)}${few}`;
}

export function describeIndependent({ independent }) {
  const why = independent.excluded.map(e => `${e.questions} câu ${e.label}`).join('; ');
  const results =
    independent.status === 'observed'
      ? ` ${describeSection('Nghe', independent.listening)}. ${describeSection('Đọc', independent.reading)}.`
      : '';
  return `${independent.message}.${results}${why ? ` Không tính: ${why}.` : ''}`;
}

export function describeMastery({ mastery }) {
  return `${describeSection('Nghe', mastery.listening)}. ${describeSection('Đọc', mastery.reading)}. Tính cả bài có gợi ý và bài làm lại, không phải điểm thi.`;
}

export function describeRetention({ retention }) {
  const measured = retention.milestones.filter(m => m.total > 0);
  if (!measured.length) return 'Chưa có lượt ôn đúng hạn nào.';
  const rates = measured.map(m => `${m.days} ngày: nhớ ${m.remembered}/${m.total} lượt`).join('; ');
  return `Sau ${rates}. Chưa tách riêng đọc, nghe và vận dụng.`;
}

export function describeForm({ recent_form: form }) {
  const low = [['Nghe', form.listening], ['Đọc', form.reading]].filter(([, f]) => f?.warning);
  if (!low.length) return 'Không có cảnh báo.';
  return low
    .map(([name, f]) => `${name}: ${f.total} câu gần nhất đúng ${shown(f.accuracy)}, thấp hơn mức thường ngày ${shown(f.expected)}. Chỉ là cảnh báo, không trừ vào kết quả.`)
    .join(' ');
}

export function describeV1(v1) {
  return `Mô hình cũ V1 (chốt ${v1.date}): ${v1.total_estimate}/990. Chỉ để xem lại lịch sử, không phải điểm hiện tại.`;
}

export function partsTable(section) {
  return section.parts.map(p => {
    let stimuli = '-';
    if (SHARED_STIMULUS.includes(p.part) && p.total) {
      const unknown = p.stimuli ? `${p.unknown_stimuli} câu chưa rõ` : 'chưa rõ';
      stimuli = [p.stimuli && `${p.stimuli} đoạn`, p.unknown_stimuli && unknown].filter(Boolean).join(' và ') || '-';
    }
    return [
      p.label,
      `${p.correct}/${p.total}${p.total < FEW_ANSWERS ? ' (ít câu)' : ''}`,
      p.accuracy === null ? '-' : shown(p.accuracy),
      p.adjusted_accuracy == null ? '-' : shown(p.adjusted_accuracy),
      stimuli,
      `${p.weight}%`
    ];
  });
}
