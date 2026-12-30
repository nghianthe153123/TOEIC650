/** Moves `memory/score_ledger.json` to the current structure. Every other file is left as it is. */

import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { LEDGER_PATH, MEMORY_DIR, PROFILE_PATH, WORKSPACE_ROOT, loadJson, recalculateScore } from './memory_core.mjs';
import { upgradeLedger, withV1Score } from './attempt_log.mjs';

export const BACKUP_ROOT = path.join(WORKSPACE_ROOT, 'backups'); // ignored by Git

function check(ok, what) {
  if (!ok) throw new Error(`Dừng chuyển dữ liệu, chưa đổi gì: ${what}`);
}

function withoutAttemptIds(rows) {
  return rows.map(({ attempt_id, ...row }) => row);
}

/** Nothing lost, duplicated, reordered or rescored. */
function verify(before, after) {
  check(isDeepStrictEqual(withoutAttemptIds(after.attempts), withoutAttemptIds(before.attempts)), 'các câu đã chấm bị thay đổi');
  const { schema_version: _a, attempts: _b, exam_attempts: _c, history_snapshots: _d, ...restBefore } = before;
  const { schema_version: _e, attempts: _f, exam_attempts: _g, history_snapshots: history, ...restAfter } = after;
  check(isDeepStrictEqual(restAfter, restBefore), 'phần điểm hoặc quy tắc chấm bị thay đổi');
  check(isDeepStrictEqual(history, withV1Score(before)), 'lịch sử điểm bị thay đổi');

  const ids = after.exam_attempts.map(e => e.attempt_id);
  check(new Set(ids).size === ids.length, 'có lượt làm bị nhân đôi');
  check(after.attempts.every(a => ids.includes(a.attempt_id)), 'có câu không thuộc lượt làm nào');

  const profile = loadJson(PROFILE_PATH);
  const score = ledger => recalculateScore(profile, structuredClone(ledger), ledger.updated_at);
  check(isDeepStrictEqual(score(after), score(before)), 'điểm tính lại bị khác');
}

function backUp() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(BACKUP_ROOT, `memory-${stamp}`);
  fs.cpSync(MEMORY_DIR, dir, { recursive: true, errorOnExist: true, force: false });
  for (const file of fs.readdirSync(MEMORY_DIR)) {
    check(fs.readFileSync(path.join(MEMORY_DIR, file)).equals(fs.readFileSync(path.join(dir, file))), `bản sao của ${file} không khớp`);
  }
  return dir;
}

export function migrateMemory({ apply = false } = {}) {
  const original = fs.readFileSync(LEDGER_PATH, 'utf8');
  const before = JSON.parse(original);
  const after = upgradeLedger(before);
  verify(before, after);

  const report = {
    status: 'dry_run',
    schema: `${before.schema_version ?? 'chưa ghi'} -> ${after.schema_version}`,
    rows: after.attempts.length,
    attempts_added: after.exam_attempts.length - (before.exam_attempts?.length ?? 0),
    v1_score: after.history_snapshots.find(h => h.model === 'v1')?.total_estimate ?? null
  };
  if (isDeepStrictEqual(after, before)) return { ...report, status: 'up_to_date' };
  if (!apply) return report;

  const backup = backUp();
  const draft = `${LEDGER_PATH}.tmp`;
  fs.writeFileSync(draft, JSON.stringify(after, null, 2) + '\n', 'utf8');
  try {
    check(isDeepStrictEqual(loadJson(draft), after), 'tệp mới ghi ra không đọc lại được đúng');
    check(fs.readFileSync(LEDGER_PATH, 'utf8') === original, 'có bài vừa nộp trong lúc chuyển, hãy chạy lại');
    fs.renameSync(draft, LEDGER_PATH);
  } finally {
    fs.rmSync(draft, { force: true });
  }
  return { ...report, status: 'migrated', backup };
}
