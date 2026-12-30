// The host destroys the exam iframe when the learner leaves the chat tab and builds a new one on
// return, so everything needed to pick up where they left off is saved through the server.
const FIELDS = [
  'answers',
  'currentIndex',
  'viewAllQuestions',
  'showTranscript',
  'submitted',
  'submitSummary',
  'elapsedSec',
  'audioPlays'
];

/** One opening of an exam. Exams opened before openings had an id fall back to the exam id. */
export function progressKey(exam) {
  return exam.attempt_id || exam.exam_id;
}

export function takeProgress(state) {
  return structuredClone(Object.fromEntries(FIELDS.map(f => [f, state[f]])));
}

export function applyProgress(state, saved) {
  for (const f of FIELDS) if (saved[f] !== undefined) state[f] = saved[f];
}
