#!/usr/bin/env node
/**
 * Command-line interface for the TOEIC 650 memory, SRS vault and scoring engine.
 * All logic lives in `mcp-app/memory_core.mjs`, shared with the CBT Exam MCP App, so both
 * always write the same files. This script only parses arguments and prints JSON (`roadmap` prints Markdown).
 * Runs natively on Node.js with zero external dependencies.
 */

import {
  PROFILE_PATH,
  VAULT_PATH,
  LEDGER_PATH,
  SESSIONS_PATH,
  localTodayStr,
  loadJson,
  saveJson,
  recalculateScore,
  refreshReport,
  refreshProfileAggregates,
  getDueSrs,
  writeSnapshot,
  saveVocabToVault,
  gradeSrsReview,
  recordExamSubmission,
  submitAnswers,
  findOpenedExam,
  getFullDashboardState,
  buildSessionReview,
  buildRoadmap,
  renderRoadmap
} from '../mcp-app/memory_core.mjs';
import { MODES } from '../mcp-app/attempt_log.mjs';
import { migrateMemory } from '../mcp-app/migrate.mjs';
import { parsePacket } from '../mcp-app/src/submission.js';

const PEDAGOGY = {
  pass_confident: 'Đã nắm chắc — nâng bậc SRS.',
  pass_hesitant: 'Đúng nhưng chưa chắc — giữ nguyên bậc SRS, hẹn ngày mai kiểm tra lại bằng câu hỏi mới.',
  fail: 'Chưa thuộc/Sai — reset về Bậc 1, hẹn ngày mai ôn lại và giao ngay 1 câu tương tự.'
};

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

function print(data) {
  console.log(JSON.stringify(data, null, 2));
}

function isTruthyFlag(value) {
  return ['true', '1', 'yes'].includes(String(value).toLowerCase());
}

/** An exam file holds one exam, or a bank of them to pick from by id. */
function readExamFile(file, examId) {
  const data = loadJson(file);
  const exam = [data].flat().find(e => e.exam_id === examId);
  if (!exam) throw new Error(`Không thấy đề ${examId} trong ${file}.`);
  return exam;
}

function refreshStoredReport(curDate) {
  const profile = loadJson(PROFILE_PATH);
  const ledger = loadJson(LEDGER_PATH);
  refreshProfileAggregates(profile, ledger, curDate);
  const vault = loadJson(VAULT_PATH);
  const report = refreshReport(ledger, vault, curDate);
  saveJson(PROFILE_PATH, profile);
  saveJson(LEDGER_PATH, ledger);
  writeSnapshot(profile, vault, ledger, loadJson(SESSIONS_PATH), curDate);
  return report;
}

const commands = {
  status(opts, curDate) {
    const dash = getFullDashboardState(curDate);
    const lastSession = loadJson(SESSIONS_PATH).sessions.at(-1);
    print({
      date: dash.date,
      phase: dash.phase,
      diagnostic: dash.diagnostic,
      report: dash.report,
      history_v1: dash.history_v1,
      due_srs_count: dash.due_srs.length,
      due_srs_items: dash.due_srs.slice(0, 10),
      weaknesses: dash.weaknesses,
      strengths: dash.strengths,
      last_handover: lastSession ? lastSession.handover_for_next_session : null
    });
  },

  /** `--model v1` recomputes the old score for review and writes nothing. */
  score(opts, curDate) {
    if (opts.model === 'v1') print({ model: 'v1', ...recalculateScore(loadJson(PROFILE_PATH), loadJson(LEDGER_PATH), curDate) });
    else print(refreshStoredReport(curDate));
  },

  'session-review'(opts, curDate) {
    refreshStoredReport(curDate);
    print(buildSessionReview(curDate));
  },

  roadmap(opts, curDate) {
    const roadmap = buildRoadmap(curDate);
    if (opts.json) print(roadmap);
    else console.log(renderRoadmap(roadmap));
  },

  'add-vocab'(opts, curDate) {
    if (!opts.term || !opts.meaning) {
      console.error('Missing --term or --meaning');
      process.exit(1);
    }
    const { action, item } = saveVocabToVault({
      type: opts.type,
      term: opts.term,
      meaning: String(opts.meaning),
      example: opts.example,
      trap: opts.trap,
      source: opts.source,
      curDate
    });
    print({ action, item });
  },

  'due-srs'(opts, curDate) {
    const vault = loadJson(VAULT_PATH);
    const items = opts.all ? vault.items : getDueSrs(vault, curDate);
    print({ date: curDate, count: items.length, items });
  },

  'review-srs'(opts, curDate) {
    const id = String(opts.id || '').toUpperCase();
    if (!loadJson(VAULT_PATH).items.some(item => item.id.toUpperCase() === id)) {
      console.error(JSON.stringify({ error: `Item ${opts.id} not found` }));
      process.exit(1);
    }
    const reviewed = gradeSrsReview({ id, result: opts.result, curDate });
    print({ ...reviewed, pedagogy_action: PEDAGOGY[opts.result] || PEDAGOGY.fail });
  },

  'log-attempt'(opts, curDate) {
    const records = opts.batch
      ? JSON.parse(opts.batch)
      : [
          {
            part: opts.part || 'part5',
            tag: opts.tag || 'pos_word_family',
            band: Number(opts.band || 550),
            correct: isTruthyFlag(opts.correct ?? 'true'),
            uncertain: isTruthyFlag(opts.uncertain ?? 'false')
          }
        ];
    const mode = opts.mode || 'unknown';
    if (!MODES.includes(mode)) throw new Error(`--mode phải là một trong: ${MODES.join(', ')}`);
    const summary = recordExamSubmission({
      examId: opts['exam-id'],
      attemptId: opts['attempt-id'],
      records,
      about: { mode, channel: 'cli', graded_by: 'client' },
      curDate
    });
    print({
      duplicate: summary.duplicate,
      conflict: summary.conflict,
      logged_count: summary.totalCount,
      phase: summary.phase,
      need_immediate_clone_drill_for_tags: summary.needCloneTags,
      report: summary.report
    });
  },

  /** Records the `[CBT ...]` string a learner pastes into the chat. */
  'submit-packet'(opts, curDate) {
    const { examId, attemptId, answers, srsTerms } = parsePacket(opts.packet);
    const opened = opts.exam ? null : findOpenedExam({ attemptId, examId });
    if (!opts.exam && !opened) throw new Error(`Không có đề ${examId} trên máy này. Thêm --exam <tệp đề .json> để chấm.`);
    const summary = submitAnswers({
      exam: opened ?? readExamFile(opts.exam, examId),
      attemptId: attemptId ?? opts['attempt-id'] ?? opened?.attempt_id,
      answers,
      channel: 'chat',
      gradedBy: opened ? 'stored_exam' : 'provided_exam',
      curDate
    });
    const saved = new Set(loadJson(VAULT_PATH).items.map(it => it.term.trim().toLowerCase()));
    print({ ...summary, srs_terms_to_add: srsTerms.filter(term => !saved.has(term.toLowerCase())) });
  },

  migrate(opts) {
    print(migrateMemory({ apply: Boolean(opts.apply) }));
  },

  'save-session'(opts, curDate) {
    const profile = loadJson(PROFILE_PATH);
    const sessions = loadJson(SESSIONS_PATH);
    const entry = {
      session_id: `SESS-${curDate}-${String(sessions.sessions.length + 1).padStart(2, '0')}`,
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
    writeSnapshot(profile, loadJson(VAULT_PATH), loadJson(LEDGER_PATH), sessions, curDate);
    print({ saved_session: entry });
  }
};

const { cmd, opts } = parseArgs(process.argv.slice(2));
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`Unknown command. Available: ${Object.keys(commands).join(' | ')}`);
  process.exit(1);
}
try {
  commands[cmd](opts, localTodayStr(opts.date));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
