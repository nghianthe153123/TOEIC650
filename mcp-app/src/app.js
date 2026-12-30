import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';
import { progressKey, takeProgress, applyProgress } from './progress.js';

const app = new App({ name: 'TOEIC 650 Interactive CBT', version: '1.0.0' }, {});

const state = {
  connected: false,
  canMessage: false,
  canServerTools: false,
  activeTab: 'exam', // 'exam' | 'dashboard' | 'vault'
  viewAllQuestions: false,
  currentIndex: 0,
  exam: {
    exam_id: 'NONE',
    title: 'Phòng Thi Tương Tác TOEIC 650',
    instructions: '',
    time_limit_sec: 180,
    audio_script: [],
    passage: null,
    questions: []
  },
  answers: {}, // { [num]: { choice: 'A', uncertain: false, struck: { B: true } } }
  submitted: false,
  submitting: false,
  submitSummary: null,
  showTranscript: false,
  elapsedSec: 0,
  timerHandle: null,
  audioPlaying: false,
  audioPlays: 0,
  audioStatus: 'Sẵn sàng phát',
  audioAccent: 'en-US',
  audioRate: '1.0',
  selectedTextCandidate: '',
  toast: null,
  dashboard: null,
  flippedCards: {}, // { [id]: boolean }
  progressReady: false, // true once saved progress was read, so a blank exam never overwrites it
  saveFailed: false,
  hostTheme: 'light',
  themeChoice: null // picked in this view; wins over the saved choice
};

let audioCancelled = false;

const STATUS_VI = {
  weak: 'Yếu',
  developing: 'Đang lên',
  solid: 'Vững',
  mastered: 'Thành thạo',
  untested: 'Chưa kiểm tra'
};

function showToast(msg, kind = 'info') {
  state.toast = { msg, kind };
  render();
  setTimeout(() => {
    if (state.toast && state.toast.msg === msg) {
      state.toast = null;
      render();
    }
  }, 3500);
}

// The learner's choice wins; until they make one, follow the app.
function currentTheme() {
  return state.themeChoice || state.dashboard?.student?.ui_theme || state.hostTheme;
}

async function toggleTheme() {
  state.themeChoice = currentTheme() === 'dark' ? 'light' : 'dark';
  render();
  try {
    await callTool('app_set_theme', { theme: state.themeChoice });
  } catch (err) {
    console.error('Save theme failed:', err);
    showToast('Đã đổi nền, nhưng chưa nhớ được cho đề sau.', 'warn');
  }
}

async function callTool(name, args) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) throw new Error(res.content?.[0]?.text || `${name} không chạy được`);
  return res?.structuredContent || {};
}

let lastSaved = '';
let saveChain = Promise.resolve();

// The clock alone is not a change worth saving; it is written along with the next action or on leaving.
function progressFingerprint() {
  return JSON.stringify({ ...takeProgress(state), elapsedSec: 0 });
}

function saveProgress() {
  if (!state.progressReady) return saveChain;
  const key = progressKey(state.exam);
  const progress = takeProgress(state);
  lastSaved = progressFingerprint();
  saveChain = saveChain
    .then(() => callTool('app_save_progress', { key, progress }))
    .then(() => setSaveFailed(false), err => {
      console.error('Save progress failed:', err);
      setSaveFailed(true);
    });
  return saveChain;
}

function setSaveFailed(failed) {
  if (state.saveFailed === failed) return;
  state.saveFailed = failed;
  render();
}

async function restoreProgress() {
  const key = progressKey(state.exam);
  try {
    const { progress, dashboard } = await callTool('app_get_progress', { key });
    if (progressKey(state.exam) !== key) return;
    if (dashboard) state.dashboard = dashboard;
    const untouched = Object.keys(state.answers).length === 0;
    if (progress && untouched) applyProgress(state, progress);
    lastSaved = untouched ? progressFingerprint() : '';
    state.progressReady = true;
    render();
  } catch (err) {
    console.error('Restore progress failed:', err);
    setSaveFailed(true);
  }
}

function startTimer() {
  if (state.timerHandle) clearInterval(state.timerHandle);
  state.elapsedSec = 0;
  state.timerHandle = setInterval(() => {
    if (!state.submitted && state.activeTab === 'exam' && state.exam.questions.length > 0) {
      state.elapsedSec += 1;
      const el = document.getElementById('cbt-timer');
      if (el) el.textContent = formatTime(state.elapsedSec, state.exam.time_limit_sec);
    }
  }, 1000);
}

function formatTime(elapsed, limit) {
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');
  if (!limit) return `${mm}:${ss}`;
  const lm = String(Math.floor(limit / 60)).padStart(2, '0');
  const ls = String(limit % 60).padStart(2, '0');
  return `${mm}:${ss} / ${lm}:${ls}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadPayload(payload) {
  if (!payload) return;
  if (payload.dashboard) state.dashboard = payload.dashboard;
  if (payload.view) state.activeTab = payload.view;
  if (payload.exam) {
    const isNewExam = progressKey(payload.exam) !== progressKey(state.exam) || state.exam.questions.length === 0;
    state.exam = payload.exam;
    if (isNewExam) {
      state.answers = {};
      state.submitted = false;
      state.submitSummary = null;
      state.currentIndex = 0;
      state.showTranscript = false;
      state.audioPlays = 0;
      state.audioStatus = 'Sẵn sàng phát';
      state.progressReady = false;
      state.saveFailed = false;
      startTimer();
      if (payload.exam.questions?.length) restoreProgress();
    }
  }
  render();
}

// Selection listener for 1-click Highlight-to-Save Vocabulary!
document.addEventListener('mouseup', () => {
  const sel = window.getSelection ? window.getSelection().toString().trim() : '';
  if (sel && sel.length >= 2 && sel.length <= 65 && /[a-zA-Z]/.test(sel)) {
    if (state.selectedTextCandidate !== sel) {
      state.selectedTextCandidate = sel.replace(/\s+/g, ' ');
      const pill = document.getElementById('selection-pill-box');
      if (pill) {
        pill.innerHTML = renderSelectionPill();
        bindDynamicEvents();
      }
    }
  }
});

function renderSelectionPill() {
  if (!state.selectedTextCandidate) return '';
  return `
    <div class="sel-bar">
      <span>Đang bôi đen: <b>"${escapeHtml(state.selectedTextCandidate)}"</b></span>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-primary btn-xs" data-action="save-selected">Lưu vào SRS</button>
        <button class="btn btn-ghost btn-xs" data-action="clear-selected">Bỏ</button>
      </div>
    </div>
  `;
}

function chooseVoice(lang, speaker) {
  if (!window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const pool = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith(lang.toLowerCase()));
  const list = pool.length ? pool : voices.filter(v => v.lang && v.lang.toLowerCase().startsWith('en'));
  if (!list.length) return null;
  if (speaker === 'F') {
    return list.find(v => /female|zira|hazel|susan|samantha|libby|sonia|natasha|aria|jenny/i.test(v.name)) || list[0];
  }
  if (speaker === 'M') {
    return list.find(v => /male|david|mark|george|ryan|guy|daniel|william|christopher/i.test(v.name)) || list[list.length - 1];
  }
  return list[0];
}

function stopAudio() {
  audioCancelled = true;
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  state.audioPlaying = false;
  state.audioStatus = `Đã dừng · Nghe ${state.audioPlays} lần`;
  render();
}

function legacyCopyText(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) return true;
  } catch (_) {}
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  return false;
}

async function playLinesArray(lines, labelPrefix = '') {
  if (!lines || !lines.length || !window.speechSynthesis) return;
  stopAudio();
  audioCancelled = false;
  state.audioPlaying = true;
  state.audioPlays += 1;
  render();

  const lang = state.audioAccent;
  const rate = parseFloat(state.audioRate) || 1.0;

  for (let i = 0; i < lines.length; i++) {
    if (audioCancelled) break;
    const line = lines[i];
    state.audioStatus = `${labelPrefix}Đang phát (${i + 1}/${lines.length})...`;
    const stEl = document.getElementById('audio-status-label');
    if (stEl) stEl.textContent = state.audioStatus;

    await new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(line.text);
      u.lang = lang;
      const v = chooseVoice(lang, line.speaker);
      if (v) u.voice = v;
      u.rate = rate;
      u.pitch = line.speaker === 'F' ? 1.12 : line.speaker === 'M' ? 0.9 : 1.0;
      u.onend = () => setTimeout(resolve, line.pause_ms || 550);
      u.onerror = () => resolve();
      window.speechSynthesis.speak(u);
    });
  }

  if (!audioCancelled) {
    state.audioPlaying = false;
    state.audioStatus = `${labelPrefix}Đã phát xong`;
    render();
  }
}

async function playAudioScript() {
  await playLinesArray(state.exam.audio_script || [], '');
}

async function handleSaveVocab(term, meaning = '', type = 'vocab', trap = '', example = '') {
  const cleanTerm = String(term || '').trim();
  if (!cleanTerm) {
    showToast('Vui lòng nhập hoặc bôi đen từ/cấu trúc cần lưu!', 'warn');
    return;
  }
  if (!state.canServerTools) {
    showToast('Không kết nối được công cụ lưu trực tiếp.', 'warn');
    return;
  }
  try {
    const res = await app.callServerTool({
      name: 'app_save_vocab',
      arguments: {
        type,
        term: cleanTerm,
        meaning: meaning || 'Từ/cấu trúc lưu trực tiếp từ Phòng Thi CBT (kiểm tra vào ngày mai)',
        example,
        trap,
        source: 'user_saved'
      }
    });
    if (res?.structuredContent?.dashboard) {
      state.dashboard = res.structuredContent.dashboard;
    }
    state.selectedTextCandidate = '';
    showToast(`Đã lưu "${cleanTerm}" vào Kho SRS, sẽ đưa vào đề ngày mai.`, 'success');
  } catch (err) {
    showToast(`Lỗi lưu SRS: ${err.message || err}`, 'error');
  }
}

async function handleSubmitExam() {
  const qs = state.exam.questions || [];
  if (!qs.length || state.submitted || state.submitting) return;

  const unanswered = qs.filter(q => !state.answers[q.num]?.choice).length;
  if (unanswered > 0 && !state.confirmSubmitPending) {
    state.confirmSubmitPending = true;
    showToast(`Còn ${unanswered} câu chưa chọn. Bấm Nộp lần nữa để nộp; câu bỏ trống sẽ KHÔNG được tính vào điểm.`, 'warn');
    return;
  }
  state.confirmSubmitPending = false;

  state.submitting = true;
  render();

  const records = [];
  const autoVocab = [];
  const srsOutcomes = [];

  for (const q of qs) {
    const ans = state.answers[q.num] || { choice: '', uncertain: false };
    // Fair scoring: skipped questions carry no evidence of ability -> not logged, not auto-saved to SRS
    if (!ans.choice) continue;
    const isCorrect = ans.choice === q.answer;
    const isUncertain = Boolean(ans.uncertain);

    records.push({
      num: q.num,
      part: q.part,
      tag: q.tag,
      band: q.band || 550,
      correct: isCorrect,
      uncertain: isUncertain
    });

    if ((!isCorrect || isUncertain) && q.key_vocab && q.key_vocab.term) {
      autoVocab.push({
        type: q.key_vocab.type || 'vocab',
        term: q.key_vocab.term,
        meaning: q.key_vocab.meaning,
        example: q.key_vocab.example || q.prompt,
        trap: q.key_vocab.trap || '',
        source: !isCorrect ? 'mistake_auto' : 'uncertain_auto'
      });
    }

    if (q.srs_id) {
      const outcome = !isCorrect ? 'fail' : isUncertain ? 'pass_hesitant' : 'pass_confident';
      srsOutcomes.push({ srs_id: q.srs_id, result: outcome });
    }
  }

  try {
    if (state.canServerTools) {
      const { summary, dashboard } = await callTool('app_submit_exam', {
        exam_id: state.exam.exam_id,
        attempt_id: state.exam.attempt_id,
        exam_title: state.exam.title,
        records,
        auto_vocab_items: autoVocab,
        srs_outcomes: srsOutcomes
      });
      if (summary) state.submitSummary = summary;
      if (dashboard) state.dashboard = dashboard;
    }
    state.submitted = true;
    state.showTranscript = true;
    state.submitting = false;
    stopAudio();
    showToast(state.submitSummary?.duplicate ? 'Đề này đã nộp trước đó, lần này không tính vào điểm.' : 'Đã chấm điểm và lưu kết quả.', 'success');
  } catch (err) {
    state.submitting = false;
    showToast(`Lỗi khi lưu kết quả: ${err.message || err}`, 'error');
  }
}

async function handleRequestNextExam() {
  if (!state.canMessage) return;
  const qs = state.exam.questions || [];
  const details = qs.map(q => {
    const a = state.answers[q.num] || {};
    if (!a.choice) return `Câu ${q.num} (${q.part}/${q.tag}): BỎ TRỐNG (không tính điểm)`;
    const ok = a.choice === q.answer;
    return `Câu ${q.num} (${q.part}/${q.tag}): chọn ${a.choice}${a.uncertain ? '?' : ''} -> ${ok ? 'ĐÚNG' : 'SAI (Đáp án ' + q.answer + ')'}`;
  });
  const msg = `Tôi vừa nộp bài trên Phòng Thi Tương Tác "${state.exam.title}". Kết quả: ${details.join(' | ')}. Hãy nhận xét cực ngắn những lỗi/câu phân vân cốt lõi và mở ngay Đề Thi Tương Tác thích ứng tiếp theo cho tôi!`;
  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: msg }]
    });
  } catch (err) {
    showToast(`Không gửi tự động được: ${err.message || err}`, 'error');
  }
}

async function handleAskTutorAboutQuestion(q) {
  if (!state.canMessage) return;
  const a = state.answers[q.num] || {};
  const text = `Giải thích kỹ hơn giúp tôi Câu ${q.num} trong đề "${state.exam.title}": "${q.prompt}" (Tôi đang phân vân đáp án ${a.choice || 'chưa chọn'}) và lưu cấu trúc/từ vựng trọng tâm câu này vào SRS giúp tôi.`;
  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text }]
    });
  } catch (err) {
    showToast(`Lỗi gửi câu hỏi: ${err.message || err}`, 'error');
  }
}

async function handleSrsCardGrade(id, result) {
  if (!state.canServerTools) return;
  try {
    const res = await app.callServerTool({
      name: 'app_review_srs',
      arguments: { id, result }
    });
    if (res?.structuredContent?.dashboard) {
      state.dashboard = res.structuredContent.dashboard;
    }
    const label =
      result === 'pass_confident'
        ? 'Đã nâng bậc SRS.'
        : result === 'pass_hesitant'
        ? 'Giữ lịch ôn lại ngày mai.'
        : 'Đã đặt lịch rèn lại vào ngày mai.';
    showToast(label, 'success');
  } catch (err) {
    showToast(`Lỗi cập nhật SRS: ${err.message || err}`, 'error');
  }
}

function renderQuestionCard(q) {
  const ans = state.answers[q.num] || { choice: '', uncertain: false, struck: {} };
  const isCorrect = ans.choice === q.answer;
  const hideText = q.hide_option_text_until_submit && !state.submitted;

  const optionsHtml = q.options
    .map((optText, idx) => {
      const letter = ['A', 'B', 'C', 'D'][idx];
      const isPicked = ans.choice === letter;
      const isStruck = ans.struck && ans.struck[letter];
      const isRightAnswer = q.answer === letter;

      let cls = 'opt-row';
      if (!state.submitted) {
        if (isPicked) cls += ' opt-picked';
        if (isStruck) cls += ' opt-struck';
      } else {
        if (isRightAnswer) cls += ' opt-correct';
        else if (isPicked && !isRightAnswer) cls += ' opt-wrong';
      }

      const displayLabel = hideText ? `Đáp án ${letter}` : escapeHtml(optText.replace(/^\(?[A-D][.)]\s*/, ''));

      return `
        <div class="${cls}" data-action="pick-opt" data-qnum="${q.num}" data-letter="${letter}">
          <div class="opt-radio">${letter}</div>
          <div class="opt-text">${displayLabel}</div>
          ${
            !state.submitted
              ? `<button class="strike-btn" title="Gạch loại trừ đáp án nhiễu" data-action="strike-opt" data-qnum="${q.num}" data-letter="${letter}">×</button>`
              : isRightAnswer
              ? `<span class="opt-note">✓ ${isPicked ? 'Bạn chọn đúng' : 'Đáp án đúng'}</span>`
              : isPicked
              ? `<span class="opt-note">× Bạn chọn</span>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  let explanationBlock = '';
  if (state.submitted) {
    const statusHeader = !ans.choice
      ? 'Bạn bỏ trống câu này'
      : isCorrect && ans.uncertain
      ? 'Đúng, nhưng bạn đánh dấu phân vân nên ngày mai ôn lại'
      : isCorrect
      ? 'Đúng'
      : `Sai. Bạn chọn ${ans.choice}, đáp án đúng là ${q.answer}`;

    explanationBlock = `
      <div class="explain-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <b>${statusHeader}</b>
          ${
            q.key_vocab
              ? `<button class="btn btn-ghost btn-xs" data-action="save-q-vocab" data-qnum="${q.num}">Lưu vào SRS</button>`
              : ''
          }
        </div>
        <div><div class="explain-label">Vì sao</div>${escapeHtml(q.explanation_vi)}</div>
        ${
          q.full_sentence_vi
            ? `<div><div class="explain-label">Dịch nghĩa cả câu</div>${escapeHtml(q.full_sentence_vi)}</div>`
            : ''
        }
        ${
          q.options_vi && q.options_vi.length
            ? `<div><div class="explain-label">Nghĩa từng đáp án</div><ul>${q.options_vi
                .map(line => `<li>${escapeHtml(line)}</li>`)
                .join('')}</ul></div>`
            : ''
        }
        ${
          q.key_vocab
            ? `<div><div class="explain-label">Ghi nhớ</div><b>${escapeHtml(q.key_vocab.term)}</b>: ${escapeHtml(q.key_vocab.meaning)}${
                q.key_vocab.trap ? `<div>${escapeHtml(q.key_vocab.trap)}</div>` : ''
              }</div>`
            : ''
        }
      </div>
    `;
  }

  return `
    <div class="q-card">
      <div class="q-head">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="q-badge">Câu ${q.num}</span>
          <span class="muted">${escapeHtml(q.part.replace('part', 'Part '))} · Band ${q.band || 550}</span>
          ${q.srs_id ? `<span class="muted">· Ôn ${escapeHtml(q.srs_id)}</span>` : ''}
          ${
            q.audio_lines && q.audio_lines.length
              ? `<button class="btn btn-primary btn-xs" data-action="play-q-audio" data-qnum="${q.num}">Phát audio</button>
                 <button class="btn btn-ghost btn-xs" data-action="stop-audio">Dừng</button>`
              : ''
          }
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button class="btn btn-xs ${ans.uncertain ? 'btn-warn-active' : 'btn-ghost'}" data-action="toggle-uncertain" data-qnum="${q.num}" ${state.submitted ? 'disabled' : ''}>
            ${ans.uncertain ? 'Đã đánh dấu phân vân (?)' : 'Phân vân (?)'}
          </button>
          ${
            state.canMessage
              ? `<button class="btn btn-ghost btn-xs" data-action="ask-tutor" data-qnum="${q.num}" title="Hỏi gia sư về câu này">Hỏi</button>`
              : ''
          }
        </div>
      </div>
      ${
        q.image_data_uri
          ? `<div class="photo-frame"><img src="${q.image_data_uri}" alt="TOEIC Part 1 photograph" /></div>`
          : q.image_error
          ? `<div class="photo-frame" style="padding:16px;font-size:12px;">${escapeHtml(q.image_error)}</div>`
          : q.scene_svg
          ? `<div class="scene-frame">${q.scene_svg}</div>`
          : ''
      }
      <div class="q-prompt">${escapeHtml(q.prompt)}</div>
      ${
        state.submitted && q.audio_lines && q.audio_lines.length
          ? `<div class="transcript-box" style="margin-bottom:8px;"><b>Transcript câu ${q.num}</b><br/>${q.audio_lines
              .map(l => `<div><b>[${escapeHtml(l.speaker)}]:</b> ${escapeHtml(l.text)}</div>`)
              .join('')}</div>`
          : ''
      }
      <div class="opts-list${state.submitted ? ' opts-done' : ''}">${optionsHtml}</div>
      ${explanationBlock}
    </div>
  `;
}

function renderExamTab() {
  const qs = state.exam.questions || [];
  if (!qs.length) {
    return `
      <div class="empty-box">
        <div style="font-size:15px;font-weight:700;margin-bottom:6px;">Chưa có đề đang mở</div>
        <div style="opacity:0.8;margin-bottom:12px;">Bấm nút bên dưới để gia sư giao đề.</div>
        ${
          state.canMessage
            ? `<button class="btn btn-primary" data-action="request-first-exam">Bắt đầu làm đề</button>`
            : ''
        }
      </div>
    `;
  }

  const answeredCount = qs.filter(q => state.answers[q.num]?.choice).length;
  const currentQ = qs[Math.min(state.currentIndex, qs.length - 1)];

  // Audio bar if Listening exam (global script OR per-question voice controls)
  const hasPerQuestionAudio = qs.some(q => q.audio_lines && q.audio_lines.length > 0);
  let audioBarHtml = '';
  if ((state.exam.audio_script && state.exam.audio_script.length > 0) || hasPerQuestionAudio) {
    const hasGlobal = state.exam.audio_script && state.exam.audio_script.length > 0;
    audioBarHtml = `
      <div class="audio-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${
            hasGlobal
              ? `<button class="btn btn-primary btn-sm" data-action="play-audio">${state.audioPlays > 0 ? 'Nghe lại' : 'Phát audio'}</button>
                 <button class="btn btn-ghost btn-sm" data-action="stop-audio">Dừng</button>`
              : `<span class="muted">Mỗi câu có nút Phát audio riêng</span>`
          }
          <span id="audio-status-label" class="muted">${escapeHtml(state.audioStatus)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <select class="cbt-select" data-action="change-accent">
            <option value="en-US" ${state.audioAccent === 'en-US' ? 'selected' : ''}>Giọng Mỹ</option>
            <option value="en-GB" ${state.audioAccent === 'en-GB' ? 'selected' : ''}>Giọng Anh</option>
            <option value="en-AU" ${state.audioAccent === 'en-AU' ? 'selected' : ''}>Giọng Úc</option>
          </select>
          <select class="cbt-select" data-action="change-rate">
            <option value="0.9" ${state.audioRate === '0.9' ? 'selected' : ''}>0.9x</option>
            <option value="1.0" ${state.audioRate === '1.0' ? 'selected' : ''}>1.0x</option>
            <option value="1.1" ${state.audioRate === '1.1' ? 'selected' : ''}>1.1x</option>
          </select>
          ${
            hasGlobal
              ? `<button class="btn btn-xs" data-action="toggle-transcript">${
                  state.showTranscript ? 'Ẩn transcript' : 'Xem transcript'
                }</button>`
              : ''
          }
        </div>
      </div>
      ${
        hasGlobal && state.showTranscript
          ? `<div class="transcript-box">${state.exam.audio_script
              .map(l => `<div><b>[${escapeHtml(l.speaker)}]:</b> ${escapeHtml(l.text)}</div>`)
              .join('')}</div>`
          : ''
      }
    `;
  }

  // Question Palette
  const paletteHtml = qs
    .map((q, idx) => {
      const a = state.answers[q.num] || {};
      let cls = 'pal-btn';
      if (idx === state.currentIndex && !state.viewAllQuestions) cls += ' pal-active';
      if (!state.submitted) {
        if (a.choice) cls += ' pal-answered';
      } else {
        if (a.choice === q.answer && !a.uncertain) cls += ' pal-ok';
        else if (a.choice === q.answer && a.uncertain) cls += ' pal-ok-warn';
        else cls += ' pal-err';
      }
      return `<button class="${cls}" data-action="jump-q" data-idx="${idx}">${q.num}${a.uncertain ? '?' : ''}${state.submitted ? (a.choice === q.answer ? ' ✓' : ' ×') : ''}</button>`;
    })
    .join('');

  // Submit / Review Summary Banner
  let reviewBanner = '';
  if (state.submitted) {
    const rightCnt = qs.filter(q => state.answers[q.num]?.choice === q.answer).length;
    const uncCnt = qs.filter(q => state.answers[q.num]?.uncertain).length;
    const ev = state.dashboard?.evaluation;
    const scoreNote =
      ev?.status === 'INSUFFICIENT_DATA'
        ? `Điểm TOEIC: chưa chấm (${ev.listening_count}/12 câu Nghe, ${ev.reading_count}/16 câu Đọc)`
        : `Điểm ước tính: ${ev?.total_estimate}/990 (${ev?.confidence_band})`;

    reviewBanner = `
      <div class="result-banner">
        <div>
          <div class="result-title">
            Đúng ${rightCnt}/${qs.length} câu${uncCnt ? ` · Phân vân ${uncCnt} câu` : ''}
          </div>
          <div class="muted">
            ${escapeHtml(scoreNote)}
            ${
              state.submitSummary?.autoSavedTerms?.length
                ? ` · Ôn ngày mai: <b>${escapeHtml(state.submitSummary.autoSavedTerms.join(', '))}</b>`
                : ''
            }
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${
            state.canMessage
              ? `<button class="btn btn-primary" data-action="next-adaptive-exam">Sang đề tiếp</button>`
              : ''
          }
          <button class="btn btn-secondary btn-sm" data-action="copy-backup-summary" title="Copy chuỗi tóm tắt dự phòng">Copy mã kết quả</button>
        </div>
      </div>
    `;
  }

  // Main Exam Body (Split view if passage exists)
  const questionsHtml = state.viewAllQuestions
    ? `<div style="display:flex;flex-direction:column;gap:10px;">${qs.map(renderQuestionCard).join('')}</div>`
    : renderQuestionCard(currentQ);

  const bodyLayout = state.exam.passage
    ? `
      <div class="split-grid">
        <div class="passage-pane">
          ${state.exam.passage.label ? `<div class="passage-label">${escapeHtml(state.exam.passage.label)}</div>` : ''}
          <div class="passage-body">${escapeHtml(state.exam.passage.content).replace(/\n/g, '<br/>')}</div>
        </div>
        <div class="question-pane">${questionsHtml}</div>
      </div>
    `
    : questionsHtml;

  return `
    ${state.exam.instructions ? `<div class="inst-bar">${escapeHtml(state.exam.instructions)}</div>` : ''}
    ${audioBarHtml}
    ${reviewBanner}

    <div class="pal-bar">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="muted">Câu</span>
        ${paletteHtml}
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <button class="btn btn-ghost btn-xs" data-action="toggle-view-mode">
          ${state.viewAllQuestions ? 'Xem từng câu' : 'Xem toàn đề'}
        </button>
      </div>
    </div>

    <div id="selection-pill-box">${renderSelectionPill()}</div>

    ${bodyLayout}

    <!-- Bottom CBT Navigation & Submit Bar -->
    <div class="footer-bar">
      <div style="display:flex;align-items:center;gap:6px;">
        ${
          !state.viewAllQuestions
            ? `
          <button class="btn btn-ghost btn-sm" data-action="prev-q" ${state.currentIndex === 0 ? 'disabled' : ''}>← Câu trước</button>
          <button class="btn btn-ghost btn-sm" data-action="next-q" ${state.currentIndex >= qs.length - 1 ? 'disabled' : ''}>Câu tiếp →</button>
        `
            : ''
        }
        <span class="muted">Đã chọn ${answeredCount}/${qs.length}${state.saveFailed ? ' · Không tự lưu được bài làm, đừng rời tab trước khi nộp' : ''}</span>
      </div>

      <div>
        ${
          !state.submitted
            ? `<button class="btn btn-submit" data-action="submit-exam" ${state.submitting ? 'disabled' : ''}>
                ${state.submitting ? 'Đang chấm...' : 'Nộp bài'}
              </button>`
            : `<span class="muted">${state.submitSummary?.duplicate ? 'Đã nộp trước đó, không tính lại' : 'Đã lưu kết quả'}</span>`
        }
      </div>
    </div>

    <!-- Docked Quick-Save Vocab / Grammar Bar right inside Exam -->
    <div class="quick-save-dock">
      <input id="quick-term-input" class="cbt-input" placeholder="Bôi đen từ trên đề, hoặc gõ vào đây để lưu" />
      <input id="quick-meaning-input" class="cbt-input" style="max-width:190px;" placeholder="Nghĩa (tuỳ chọn)" />
      <button class="btn btn-secondary btn-sm" data-action="quick-save-input">Lưu vào SRS</button>
    </div>
  `;
}

function renderDashboardTab() {
  const dash = state.dashboard;
  if (!dash) return `<div class="empty-box">Đang tải hồ sơ năng lực...</div>`;
  const ev = dash.evaluation || {};

  let scoreCard = '';
  if (ev.status === 'INSUFFICIENT_DATA') {
    const lPct = Math.min(100, Math.round(((ev.listening_count || 0) / (ev.listening_required_prelim || 12)) * 100));
    const rPct = Math.min(100, Math.round(((ev.reading_count || 0) / (ev.reading_required_prelim || 16)) * 100));
    scoreCard = `
      <div class="dash-card">
        <div style="font-weight:700;font-size:14px;margin-bottom:4px;">Tạm thời chưa chấm điểm</div>
        <div style="font-size:12px;opacity:0.85;margin-bottom:10px;">${escapeHtml(ev.reason)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
              <span>Listening (cần ít nhất 12 câu)</span><b>${ev.listening_count || 0}/12</b>
            </div>
            <div class="prog-track"><div class="prog-fill" style="width:${lPct}%"></div></div>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
              <span>Reading (cần ít nhất 16 câu)</span><b>${ev.reading_count || 0}/16</b>
            </div>
            <div class="prog-track"><div class="prog-fill" style="width:${rPct}%"></div></div>
          </div>
        </div>
      </div>
    `;
  } else {
    const pct650 = Math.min(100, Math.round(((ev.total_estimate || 0) / 650) * 100));
    scoreCard = `
      <div class="dash-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <div>
            <div class="muted">
              ${ev.status === 'OFFICIAL_ESTIMATE' ? 'Điểm TOEIC ước tính' : 'Khoảng điểm chẩn đoán sơ bộ'}
            </div>
            <div style="font-size:26px;font-weight:600;">${ev.total_estimate} <span style="font-size:13px;font-weight:500;opacity:0.75;">/ 990 (Mục tiêu: 650)</span></div>
          </div>
          <div style="text-align:right;font-size:12px;">
            <div>Khoảng tin cậy: <b>${escapeHtml(ev.confidence_band)}</b></div>
            <div>Nghe: <b>${ev.listening_estimate}</b> · Đọc: <b>${ev.reading_estimate}</b></div>
          </div>
        </div>
        <div class="prog-track"><div class="prog-fill" style="width:${pct650}%"></div></div>
      </div>
    `;
  }

  const tags = Object.entries(dash.skill_tags || {}).filter(([, v]) => v.attempts > 0);
  const tagsHtml = tags.length
    ? tags
        .map(([, v]) => {
          // The level comes from the latest answers; a server started before that change sends totals only.
          const recent = v.recent ?? { correct: v.correct, total: v.attempts, uncertain: v.uncertain };
          const acc = Math.round((recent.correct / recent.total) * 100);
          return `
            <div class="tag-row">
              <span>${escapeHtml(v.label)} <small style="opacity:0.7;">(${recent.correct}/${recent.total}${recent.uncertain ? `, ?:${recent.uncertain}` : ''})</small></span>
              <span style="white-space:nowrap;">${STATUS_VI[v.status] || escapeHtml(v.status)} · ${acc}%</span>
            </div>
          `;
        })
        .join('')
    : `<div style="font-size:12px;opacity:0.75;">Chưa có dữ liệu. Hãy làm đề đầu tiên ở tab Phòng thi.</div>`;

  return `
    <div style="display:flex;flex-direction:column;gap:10px;">
      ${scoreCard}
      <div class="dash-card">
        <div style="font-weight:700;font-size:13px;margin-bottom:6px;">Năng lực theo kỹ năng (10 câu gần nhất)</div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto;">${tagsHtml}</div>
      </div>
    </div>
  `;
}

function renderVaultTab() {
  const dash = state.dashboard;
  const due = dash?.due_srs || [];
  const all = dash?.vault_items || [];

  const cardsHtml = (due.length ? due : all.slice(-8).reverse())
    .map(item => {
      const flipped = Boolean(state.flippedCards[item.id]);
      const isDue = due.some(d => d.id === item.id);
      return `
        <div class="srs-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <span class="muted">${escapeHtml(item.id)} · Bậc ${item.srs_stage}/5 · Ôn: ${escapeHtml(item.next_review_date)}</span>
            <button class="btn btn-ghost btn-xs" data-action="flip-card" data-id="${escapeHtml(item.id)}">
              ${flipped ? 'Úp thẻ' : 'Xem nghĩa'}
            </button>
          </div>
          <div style="font-size:14px;font-weight:700;margin-bottom:3px;">${escapeHtml(item.term)}</div>
          ${item.example_toeic ? `<div style="font-size:12px;opacity:0.85;font-style:italic;">"${escapeHtml(item.example_toeic)}"</div>` : ''}
          ${
            flipped
              ? `
            <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--c-border);font-size:13px;">
              <div><b>Nghĩa:</b> ${escapeHtml(item.meaning_vi)}</div>
              ${item.trap_note ? `<div><b>Bẫy hay gặp:</b> ${escapeHtml(item.trap_note)}</div>` : ''}
              <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">
                <button class="btn btn-primary btn-xs" data-action="grade-srs" data-id="${escapeHtml(item.id)}" data-res="pass_confident">Đã thuộc</button>
                <button class="btn btn-ghost btn-xs" data-action="grade-srs" data-id="${escapeHtml(item.id)}" data-res="pass_hesitant">Hơi phân vân</button>
                <button class="btn btn-ghost btn-xs" data-action="grade-srs" data-id="${escapeHtml(item.id)}" data-res="fail">Chưa nhớ</button>
              </div>
            </div>
          `
              : isDue
              ? `<div class="muted" style="margin-top:4px;">Đến hạn ôn hôm nay</div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  return `
    <div style="display:flex;flex-direction:column;gap:8px;">
      <div class="quick-save-dock" style="border-top:none;padding-top:0;">
        <input id="vault-term-input" class="cbt-input" placeholder="Thêm từ vựng / cấu trúc ngữ pháp mới..." />
        <input id="vault-meaning-input" class="cbt-input" placeholder="Nghĩa tiếng Việt / Bẫy TOEIC..." />
        <button class="btn btn-primary btn-sm" data-action="vault-add">Lưu vào SRS</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;opacity:0.85;">
        <span>Tổng kho: <b>${all.length}</b> mục · Đến hạn hôm nay: <b>${due.length}</b> mục</span>
        ${
          due.length > 0 && state.canMessage
            ? `<button class="btn btn-secondary btn-xs" data-action="request-srs-exam">Tạo đề ôn ${due.length} mục</button>`
            : ''
        }
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:300px;overflow-y:auto;">
        ${cardsHtml || `<div class="empty-box">Kho SRS chưa có từ nào. Khi làm đề, bôi đen từ mới để lưu.</div>`}
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  const dueCount = state.dashboard?.due_srs?.length || 0;
  const theme = currentTheme();
  applyDocumentTheme(theme);

  root.innerHTML = `
    <div class="cbt-shell">
      <!-- Top CBT Header -->
      <div class="top-bar">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button class="tab-btn ${state.activeTab === 'exam' ? 'tab-active' : ''}" data-action="switch-tab" data-tab="exam">
            Phòng thi
          </button>
          <button class="tab-btn ${state.activeTab === 'dashboard' ? 'tab-active' : ''}" data-action="switch-tab" data-tab="dashboard">
            Điểm
          </button>
          <button class="tab-btn ${state.activeTab === 'vault' ? 'tab-active' : ''}" data-action="switch-tab" data-tab="vault">
            Kho SRS${dueCount > 0 ? ` (${dueCount})` : ''}
          </button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;font-size:12px;">
          <span style="font-weight:600;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(state.exam.title)}">
            ${escapeHtml(state.exam.title)}
          </span>
          <span id="cbt-timer" class="timer-pill">${formatTime(state.elapsedSec, state.exam.time_limit_sec)}</span>
          <button class="btn btn-xs" data-action="toggle-theme">${theme === 'dark' ? 'Nền sáng' : 'Nền tối'}</button>
        </div>
      </div>

      ${
        state.toast
          ? `<div class="toast toast-${state.toast.kind}">${escapeHtml(state.toast.msg)}</div>`
          : ''
      }

      <div class="tab-body">
        ${
          state.activeTab === 'exam'
            ? renderExamTab()
            : state.activeTab === 'dashboard'
            ? renderDashboardTab()
            : renderVaultTab()
        }
      </div>
    </div>
  `;

  bindDynamicEvents();
  if (state.progressReady && progressFingerprint() !== lastSaved) saveProgress();
}

function bindDynamicEvents() {
  document.querySelectorAll('[data-action]').forEach(el => {
    const act = el.getAttribute('data-action');
    if (el.tagName === 'SELECT') {
      el.onchange = e => {
        if (act === 'change-accent') state.audioAccent = e.target.value;
        if (act === 'change-rate') state.audioRate = e.target.value;
      };
      return;
    }

    el.onclick = e => {
      e.stopPropagation();
      if (act === 'switch-tab') {
        state.activeTab = el.getAttribute('data-tab');
        render();
      } else if (act === 'toggle-theme') {
        toggleTheme();
      } else if (act === 'pick-opt') {
        if (state.submitted) return;
        const qnum = Number(el.getAttribute('data-qnum'));
        const letter = el.getAttribute('data-letter');
        state.answers[qnum] = state.answers[qnum] || { choice: '', uncertain: false, struck: {} };
        state.answers[qnum].choice = letter;
        render();
      } else if (act === 'strike-opt') {
        if (state.submitted) return;
        const qnum = Number(el.getAttribute('data-qnum'));
        const letter = el.getAttribute('data-letter');
        state.answers[qnum] = state.answers[qnum] || { choice: '', uncertain: false, struck: {} };
        state.answers[qnum].struck = state.answers[qnum].struck || {};
        state.answers[qnum].struck[letter] = !state.answers[qnum].struck[letter];
        render();
      } else if (act === 'toggle-uncertain') {
        if (state.submitted) return;
        const qnum = Number(el.getAttribute('data-qnum'));
        state.answers[qnum] = state.answers[qnum] || { choice: '', uncertain: false, struck: {} };
        state.answers[qnum].uncertain = !state.answers[qnum].uncertain;
        render();
      } else if (act === 'jump-q') {
        state.currentIndex = Number(el.getAttribute('data-idx'));
        state.viewAllQuestions = false;
        render();
      } else if (act === 'prev-q') {
        if (state.currentIndex > 0) {
          state.currentIndex -= 1;
          render();
        }
      } else if (act === 'next-q') {
        if (state.currentIndex < state.exam.questions.length - 1) {
          state.currentIndex += 1;
          render();
        }
      } else if (act === 'toggle-view-mode') {
        state.viewAllQuestions = !state.viewAllQuestions;
        render();
      } else if (act === 'play-audio') {
        playAudioScript();
      } else if (act === 'play-q-audio') {
        const qnum = Number(el.getAttribute('data-qnum'));
        const q = state.exam.questions.find(x => x.num === qnum);
        if (q && q.audio_lines) playLinesArray(q.audio_lines, `Câu ${q.num}: `);
      } else if (act === 'stop-audio') {
        stopAudio();
      } else if (act === 'toggle-transcript') {
        state.showTranscript = !state.showTranscript;
        render();
      } else if (act === 'submit-exam') {
        handleSubmitExam();
      } else if (act === 'save-selected') {
        handleSaveVocab(state.selectedTextCandidate);
      } else if (act === 'clear-selected') {
        state.selectedTextCandidate = '';
        render();
      } else if (act === 'quick-save-input') {
        const term = document.getElementById('quick-term-input')?.value;
        const meaning = document.getElementById('quick-meaning-input')?.value;
        handleSaveVocab(term, meaning);
      } else if (act === 'vault-add') {
        const term = document.getElementById('vault-term-input')?.value;
        const meaning = document.getElementById('vault-meaning-input')?.value;
        handleSaveVocab(term, meaning);
      } else if (act === 'save-q-vocab') {
        const qnum = Number(el.getAttribute('data-qnum'));
        const q = state.exam.questions.find(x => x.num === qnum);
        if (q?.key_vocab) {
          handleSaveVocab(q.key_vocab.term, q.key_vocab.meaning, q.key_vocab.type || 'vocab', q.key_vocab.trap || '', q.key_vocab.example || q.prompt);
        }
      } else if (act === 'next-adaptive-exam') {
        handleRequestNextExam();
      } else if (act === 'copy-backup-summary') {
        const qs = state.exam.questions || [];
        const pkt = `[CBT ${state.exam.exam_id}] ` + qs.map(q => {
          const a = state.answers[q.num] || {};
          return `${q.num}${a.choice || '_'}${a.uncertain ? '?' : ''}`;
        }).join(' ');
        const ok = legacyCopyText(pkt);
        showToast(ok ? `Đã copy: ${pkt}` : `Mã kết quả: ${pkt}`, 'info');
      } else if (act === 'request-first-exam') {
        app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: 'Hãy mở ngay Đề Thi Tương Tác tiếp theo phù hợp với lộ trình TOEIC 650 của tôi!' }]
        });
      } else if (act === 'request-srs-exam') {
        app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: 'Hãy tạo một Đề Thi Tương Tác lồng ghép các từ vựng và ngữ pháp SRS đến hạn hôm nay để kiểm tra độ thuần thục của tôi!' }]
        });
      } else if (act === 'ask-tutor') {
        const qnum = Number(el.getAttribute('data-qnum'));
        const q = state.exam.questions.find(x => x.num === qnum);
        if (q) handleAskTutorAboutQuestion(q);
      } else if (act === 'flip-card') {
        const id = el.getAttribute('data-id');
        state.flippedCards[id] = !state.flippedCards[id];
        render();
      } else if (act === 'grade-srs') {
        const id = el.getAttribute('data-id');
        const res = el.getAttribute('data-res');
        handleSrsCardGrade(id, res);
      }
    };
  });
}

// Register MCP App lifecycle handlers BEFORE connect()
app.ontoolinput = ({ arguments: args }) => {
  if (args && args.title) {
    state.exam.title = args.title;
    render();
  }
};

app.ontoolresult = result => {
  if (result?.structuredContent) {
    loadPayload(result.structuredContent);
  }
};

// Last chance to store the clock before the view goes away.
app.onteardown = async () => {
  await saveProgress();
  return {};
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveProgress();
});

app.onhostcontextchanged = ctx => {
  if (ctx?.theme) {
    state.hostTheme = ctx.theme;
    render();
  }
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function boot() {
  render();
  try {
    await app.connect();
    state.connected = true;
    const caps = app.getHostCapabilities() || {};
    state.canMessage = Boolean(caps.message);
    state.canServerTools = Boolean(caps.serverTools);

    const ctx = app.getHostContext();
    if (ctx?.theme) state.hostTheme = ctx.theme;
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    render();
  } catch (err) {
    console.error('MCP App connect error:', err);
  }
}

if (window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = () => {};
}

boot();
