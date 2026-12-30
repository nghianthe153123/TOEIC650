// Grading and the copy-paste result packet. Pure functions shared by the exam view, the MCP server
// and the CLI, so an answer is judged the same way whichever channel it arrives through.

const PACKET_VERSION = 2;

/** `answers` is { [num]: { choice: '' | 'A'..'D', uncertain } }. Blank questions are never scored. */
export function gradeExam(exam, answers) {
  const records = [];
  const blanks = [];
  const autoVocabItems = [];
  const srsOutcomes = [];

  for (const q of exam.questions || []) {
    const { choice = '', uncertain = false } = answers[q.num] || {};
    const about = { num: q.num, part: q.part, tag: q.tag, band: q.band || 550 };
    if (!choice) {
      blanks.push(about);
      continue;
    }
    const correct = choice === q.answer;
    records.push({ ...about, choice, answer: q.answer, correct, uncertain: Boolean(uncertain) });

    if ((!correct || uncertain) && q.key_vocab?.term) {
      autoVocabItems.push({
        type: q.key_vocab.type || 'vocab',
        term: q.key_vocab.term,
        meaning: q.key_vocab.meaning,
        example: q.key_vocab.example || q.prompt,
        trap: q.key_vocab.trap || '',
        source: correct ? 'uncertain_auto' : 'mistake_auto'
      });
    }
    if (q.srs_id) {
      srsOutcomes.push({ srs_id: q.srs_id, result: !correct ? 'fail' : uncertain ? 'pass_hesitant' : 'pass_confident' });
    }
  }
  return { records, blanks, autoVocabItems, srsOutcomes };
}

/** `[CBT v2 <exam> #<attempt>] 1B 2C? 3_`, where `?` marks an unsure answer and `_` a blank. */
export function formatPacket(exam, answers) {
  const attempt = exam.attempt_id ? ` #${exam.attempt_id}` : '';
  const marks = (exam.questions || []).map(q => {
    const { choice, uncertain } = answers[q.num] || {};
    return `${q.num}${choice || '_'}${uncertain ? '?' : ''}`;
  });
  return `[CBT v${PACKET_VERSION} ${exam.exam_id}${attempt}] ${marks.join(' ')}`;
}

/** Also reads the older `[CBT <exam>] 1B 3A(sai->D) | +SRS: a, b`. Its right/wrong notes are ignored: grading decides. */
export function parsePacket(text) {
  const head = /\[CBT(?:\s+v(\d+))?\s+([^\]]+?)(?:\s+#([^\s\]]+))?\]([^|]*)/.exec(String(text));
  if (!head) throw new Error('Không đọc được gói kết quả. Dạng đúng: [CBT <mã đề>] 1B 2C? 3_');
  const [, version, examId, attemptId, body] = head;
  if (Number(version || 1) > PACKET_VERSION) throw new Error(`Gói kết quả phiên bản ${version} chưa được hỗ trợ.`);

  const answers = {};
  for (const token of body.replace(/\([^)]*\)/g, '').trim().split(/\s+/).filter(Boolean)) {
    const mark = /^(\d+)([A-D_-])(\?)?$/i.exec(token);
    if (!mark) throw new Error(`Không hiểu "${token}" trong gói kết quả.`);
    const [, num, letter, unsure] = mark;
    if (answers[num]) throw new Error(`Câu ${num} xuất hiện hai lần trong gói kết quả.`);
    answers[num] = { choice: /[A-D]/i.test(letter) ? letter.toUpperCase() : '', uncertain: Boolean(unsure) };
  }
  const srs = /\+SRS:\s*([^|]*)/i.exec(String(text))?.[1] ?? '';
  return {
    version: Number(version || 1),
    examId,
    attemptId: attemptId || null,
    answers,
    srsTerms: srs.split(',').map(s => s.trim()).filter(Boolean)
  };
}
