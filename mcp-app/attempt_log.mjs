/**
 * Structure of the attempt history in `score_ledger.json`, version 2. Pure functions, no file access.
 *
 * `attempts` holds one row per answered question, as in version 1. `exam_attempts` holds one entry per
 * sitting, linked by `attempt_id`: which exam, in what mode, through which channel, when, graded by what.
 * Anything not known is stored as 'unknown' or null, never guessed.
 */

import { createHash } from 'node:crypto';

export const LEDGER_SCHEMA = '2.0.0';
export const RULES_VERSION = 'v1'; // scoring rules in force when an attempt is recorded
export const MODES = ['learn', 'drill', 'check', 'mock', 'unknown'];

function digest(prefix, value) {
  return `${prefix}-${createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12)}`;
}
const spoken = lines => (lines || []).map(line => line.text);

/** Map of question number -> { question_id, stimulus_id }, derived from content so a reused question keeps its id. */
export function contentIds(exam) {
  const script = spoken(exam.audio_script);
  const passage = exam.passage?.content || '';
  const stimulus = script.length || passage ? digest('S', [script, passage]) : null;
  return new Map(
    (exam.questions || []).map(q => [
      q.num,
      {
        question_id: digest('Q', [stimulus, q.part, q.prompt, q.options, q.image_path || '', spoken(q.audio_lines)]),
        stimulus_id: stimulus
      }
    ])
  );
}

export function attemptEntry({ attemptId, examId, date, ...known }) {
  return {
    attempt_id: attemptId,
    exam_id: examId ?? null,
    date,
    title: null,
    mode: 'unknown',
    channel: 'unknown',
    graded_by: 'unknown',
    question_source: null,
    started_at: null,
    submitted_at: null,
    recorded_at: null,
    rules_version: RULES_VERSION,
    blank_questions: null,
    ...known
  };
}

/** The sitting this submission repeats, or null. Without an attempt id, the exam id is all there is to match on. */
export function findPreviousAttempt(ledger, { attemptId, examId }) {
  if (!attemptId && !examId) return null;
  const matches = attemptId ? a => a.attempt_id === attemptId : a => a.exam_id === examId;
  const last = ledger.attempts.findLast(matches);
  const entry = (ledger.exam_attempts || []).findLast(matches);
  if (!last && !entry) return null;
  const sitting = last ?? entry;
  return ledger.attempts.filter(a => matches(a) && a.attempt_id === sitting.attempt_id && a.date === sitting.date);
}

/** Version 1 rows have no question number or choice, so those are compared by result, in order. */
export function sameAnswers(previous, records) {
  return (
    previous.length === records.length &&
    previous.every((old, i) => {
      const now = records[i];
      const sameChoice =
        old.choice && now.choice ? old.num === now.num && old.choice === now.choice : old.correct === Boolean(now.correct);
      return sameChoice && old.uncertain === Boolean(now.uncertain);
    })
  );
}

/** Adds what version 2 needs around the existing rows. Running it on its own output changes nothing. */
export function upgradeLedger(ledger) {
  const entries = [...(ledger.exam_attempts || [])];
  const known = new Set([...entries, ...ledger.attempts].map(a => a.attempt_id).filter(Boolean));
  const recorded = new Set(entries.map(e => e.attempt_id));
  let sitting = null; // consecutive rows without an id, same exam and day

  const attempts = ledger.attempts.map(row => {
    let { attempt_id: id } = row;
    if (!id) {
      const { date, exam_id } = row;
      if (sitting?.date !== date || sitting?.exam_id !== exam_id) {
        const base = `legacy-${date}-${exam_id ?? 'no-exam'}`;
        let unique = base;
        for (let n = 2; known.has(unique); n += 1) unique = `${base}-${n}`;
        known.add(unique);
        sitting = { date, exam_id, id: unique };
      }
      id = sitting.id;
    } else sitting = null;

    if (!recorded.has(id)) {
      recorded.add(id);
      entries.push(attemptEntry({ attemptId: id, examId: row.exam_id, date: row.date }));
    }
    return row.attempt_id ? row : { ...row, attempt_id: id };
  });
  return { ...ledger, schema_version: LEDGER_SCHEMA, attempts, exam_attempts: entries };
}
