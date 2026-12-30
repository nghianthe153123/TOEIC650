#!/usr/bin/env node
/**
 * TOEIC 650 Interactive CBT Exam MCP App Server
 * Renders an interactive Computer-Based TOEIC Exam UI inline in chat or in the Side Pane,
 * and persists answers, uncertain flags, SRS vocabulary, and IRT scores directly to c:\TOEIC650\memory\.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ACTIVE_EXAM_PATH,
  saveJson,
  loadJson,
  saveVocabToVault,
  gradeSrsReview,
  recordExamSubmission,
  submitAnswers,
  saveOpenedExam,
  findOpenedExam,
  saveExamProgress,
  loadExamProgress,
  setUiTheme,
  getFullDashboardState
} from './memory_core.mjs';
import { MODES } from './attempt_log.mjs';

import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HTML_BUNDLE_PATH = path.join(__dirname, 'dist', 'exam.html');
const APP_URI = 'ui://toeic650/exam.html';
const WORKSPACE = 'c:\\TOEIC650';

/**
 * Convert local photo files (image_path) into compact grayscale JPEG data URIs,
 * mimicking printed TOEIC Part 1 photographs and staying well under the 1 MiB tool-result cap.
 */
async function hydrateImages(questions = []) {
  const out = [];
  for (const q of questions) {
    const copy = { ...q };
    if (q.image_path) {
      try {
        const abs = path.isAbsolute(q.image_path) ? q.image_path : path.join(WORKSPACE, q.image_path);
        const buf = await sharp(abs)
          .resize({ width: 720, withoutEnlargement: true })
          .grayscale()
          .jpeg({ quality: 72, mozjpeg: true })
          .toBuffer();
        copy.image_data_uri = `data:image/jpeg;base64,${buf.toString('base64')}`;
      } catch (err) {
        copy.image_error = `Không đọc được ảnh: ${q.image_path}`;
      }
    }
    out.push(copy);
  }
  return out;
}

const server = new McpServer({
  name: 'toeic650-cbt-exam',
  version: '1.0.0'
});

// 1. Register the self-contained HTML UI Resource (fetched dynamically so UI edits reload immediately)
server.registerResource(
  'toeic650-exam-ui',
  APP_URI,
  {
    title: 'Phòng Thi TOEIC 650 Tương Tác (CBT)',
    description: 'Interactive TOEIC 650 CBT Exam Simulator, SRS Flashcards & Fair Score Dashboard',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: true
      }
    }
  },
  async uri => {
    const html = fs.readFileSync(HTML_BUNDLE_PATH, 'utf8');
    return {
      contents: [
        {
          uri: typeof uri === 'string' ? uri : uri.href,
          mimeType: 'text/html;profile=mcp-app',
          text: html
        }
      ]
    };
  }
);

const AudioLineSchema = z.object({
  speaker: z.enum(['M', 'F', 'N']).default('N'),
  text: z.string(),
  pause_ms: z.number().optional().default(550)
});

const QuestionSchema = z.object({
  num: z.number(),
  part: z.enum(['part1', 'part2', 'part3', 'part4', 'part5', 'part6', 'part7']),
  tag: z.string(),
  band: z.number().default(550),
  srs_id: z.string().optional(),
  hide_option_text_until_submit: z.boolean().optional(),
  image_path: z
    .string()
    .optional()
    .describe('Ảnh chụp Part 1 (đường dẫn tương đối từ c:\\TOEIC650, ví dụ assets/part1/p1_meeting_pointing.png). BẮT BUỘC dùng cho Part 1 thay vì SVG.'),
  scene_svg: z.string().optional().describe('Chỉ dùng cho bảng biểu/sơ đồ Part 3/4 (KHÔNG dùng vẽ tranh Part 1)'),
  audio_lines: z.array(AudioLineSchema).optional().describe('Audio riêng của từng câu (dùng cho Part 1 và Part 2)'),
  prompt: z.string(),
  options: z.array(z.string()).min(3).max(4),
  answer: z.enum(['A', 'B', 'C', 'D']),
  explanation_vi: z.string(),
  full_sentence_vi: z
    .string()
    .optional()
    .describe('BẮT BUỘC: Dịch nghĩa tiếng Việt đầy đủ cả câu sau khi ghép đáp án đúng (hoặc dịch câu hỏi + câu trả lời/câu chốt trong bài nghe/đọc).'),
  options_vi: z
    .array(z.string())
    .optional()
    .describe('BẮT BUỘC: Giải nghĩa ngắn gọn từng phương án A/B/C/D hoặc các từ mới dễ gây hoang mang trong câu để học viên biết rõ vì sao chọn/loại.'),
  key_vocab: z
    .object({
      type: z.enum(['vocab', 'collocation', 'grammar']).optional(),
      term: z.string(),
      meaning: z.string(),
      example: z.string().optional(),
      trap: z.string().optional()
    })
    .optional()
});

// 2. Inline Interactive Exam Tool (Agent calls this to drop an interactive CBT test directly into chat)
server.registerTool(
  'start_interactive_exam',
  {
    title: 'Mở Đề Thi TOEIC Tương Tác',
    description:
      'Hiển thị giao diện Phòng Thi TOEIC 650 Tương Tác (CBT) trực tiếp ngay trên khung chat. Dùng cho MỌI bài tập Reading (Part 5, 6, 7), Listening (Part 1-4 có phát giọng đọc AI), bài Chẩn đoán và ôn tập SRS.',
    inputSchema: {
      exam_id: z.string().optional().describe('Mã đề thi, ví dụ DIAG-STAGE-1 hoặc DRILL-01'),
      title: z.string().describe('Tiêu đề phòng thi hiển thị cho học viên'),
      initial_tab: z.enum(['exam', 'dashboard', 'vault']).optional().default('exam'),
      instructions: z.string().optional().describe('Hướng dẫn ngắn gọn đầu đề thi'),
      mode: z
        .enum(MODES)
        .optional()
        .default('unknown')
        .describe('Chế độ, chọn trước khi làm: learn = học có gợi ý, drill = Clone hoặc ôn SRS, check = câu mới, không gợi ý, mock = thi thử đủ đề. Bỏ trống thì ghi là unknown.'),
      source: z.string().optional().describe('Nguồn câu hỏi, ví dụ assets/exams/part5_extra.json hoặc ai_generated'),
      time_limit_sec: z.number().optional().describe('Thời gian khuyến nghị làm bài (giây), ví dụ 180'),
      audio_script: z
        .array(
          z.object({
            speaker: z.enum(['M', 'F', 'N']).default('N'),
            text: z.string(),
            pause_ms: z.number().optional().default(550)
          })
        )
        .optional()
        .describe('Kịch bản lời thoại phát âm thanh TTS cho bài Listening Part 1-4'),
      passage: z
        .object({
          label: z.string().optional(),
          content: z.string()
        })
        .optional()
        .describe('Đoạn văn Email / Thông báo / Bài báo cho Part 6 hoặc Part 7 (hiển thị chia đôi màn hình CBT)'),
      questions: z.array(QuestionSchema).optional().default([])
    },
    _meta: {
      ui: {
        resourceUri: APP_URI
      }
    }
  },
  async args => {
    const dash = getFullDashboardState();
    const examPayload = {
      exam_id: args.exam_id || `EXAM-${Date.now()}`,
      attempt_id: randomUUID(),
      opened_at: new Date().toISOString(),
      mode: args.mode || 'unknown',
      source: args.source || null,
      title: args.title,
      initial_tab: args.initial_tab || 'exam',
      instructions: args.instructions || '',
      time_limit_sec: args.time_limit_sec || Math.max(90, (args.questions?.length || 4) * 35),
      audio_script: args.audio_script || [],
      passage: args.passage || null,
      questions: args.questions || []
    };

    if (examPayload.questions.length > 0) {
      saveJson(ACTIVE_EXAM_PATH, examPayload);
      saveOpenedExam(examPayload);
    }
    const hydratedExam = { ...examPayload, questions: await hydrateImages(examPayload.questions) };

    return {
      content: [
        {
          type: 'text',
          text: `Đã mở giao diện Phòng Thi Tương Tác "${examPayload.title}" (${examPayload.questions.length} câu). Học viên đang làm bài trực tiếp trên giao diện CBT (có thể chọn đáp án, đánh dấu Phân vân, bôi đen lưu từ vựng vào SRS và bấm Nộp bài ngay trên màn hình).`
        }
      ],
      structuredContent: {
        view: examPayload.initial_tab,
        exam: hydratedExam,
        dashboard: dash
      }
    };
  }
);

// 3. Side-Pane & Sidebar Studio Entrypoint (all arguments optional for `{}` entrypoint launches)
server.registerTool(
  'open_toeic_studio',
  {
    title: 'Phòng Thi & Bảng Điểm TOEIC 650',
    description:
      'Mở giao diện toàn màn hình / khung bên (Side Pane) gồm Phòng thi TOEIC CBT, Bảng điểm công tâm IRT và Kho thẻ Flashcard SRS.',
    inputSchema: {
      tab: z.enum(['exam', 'dashboard', 'vault']).optional().describe('Tab mặc định cần mở')
    },
    _meta: {
      ui: {
        resourceUri: APP_URI
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Phòng Thi TOEIC 650' },
          { type: 'global', title: 'Phòng Thi TOEIC 650' }
        ]
      }
    }
  },
  async args => {
    const dash = getFullDashboardState();
    const lastExam = loadJson(ACTIVE_EXAM_PATH, {
      exam_id: 'WELCOME',
      title: 'Phòng Thi Tương Tác TOEIC 650',
      initial_tab: 'dashboard',
      instructions: 'Bấm yêu cầu Gia sư giao đề hoặc chuyển sang tab Bảng Điểm / Kho Từ Vựng SRS.',
      time_limit_sec: 180,
      audio_script: [],
      passage: null,
      questions: []
    });
    const view = args?.tab || (lastExam.questions?.length ? 'exam' : 'dashboard');

    return {
      content: [
        {
          type: 'text',
          text: `Đã mở TOEIC 650 Studio ở tab "${view}". Điểm hiện tại: ${dash.evaluation.status} (${dash.evaluation.total_estimate ?? 'Chưa đủ dữ liệu'}). Số mục SRS đến hạn hôm nay: ${dash.due_srs.length}.`
        }
      ],
      structuredContent: {
        view,
        exam: { ...lastExam, questions: await hydrateImages(lastExam.questions || []) },
        dashboard: dash
      }
    };
  }
);

/** The saved exam decides what is right; the view's own labels only count when there is nothing to check against. */
function submitFromView(args) {
  const submittedAt = new Date().toISOString();
  const exam = args.attempt_id ? findOpenedExam({ attemptId: args.attempt_id }) : null;
  if (exam && args.records.every(r => r.choice && r.num !== undefined)) {
    const chosen = new Map(args.records.map(r => [r.num, { choice: r.choice, uncertain: r.uncertain }]));
    const answers = Object.fromEntries(exam.questions.map(q => [q.num, chosen.get(q.num) ?? { choice: '', uncertain: false }]));
    return submitAnswers({ exam, attemptId: args.attempt_id, answers, channel: 'mcp', gradedBy: 'stored_exam', submittedAt });
  }
  return recordExamSubmission({
    examId: args.exam_id,
    attemptId: args.attempt_id,
    examTitle: args.exam_title,
    records: args.records,
    autoVocabItems: args.auto_vocab_items || [],
    srsOutcomes: args.srs_outcomes || [],
    about: { mode: exam?.mode ?? 'unknown', channel: 'mcp', graded_by: 'client', submitted_at: submittedAt }
  });
}

// 4. App-only tool: Submit Exam directly from UI -> saves to memory/*.json immediately!
server.registerTool(
  'app_submit_exam',
  {
    title: 'Submit CBT Exam Results',
    description: 'Lưu kết quả nộp bài từ giao diện Phòng Thi Tương Tác xuống bộ nhớ liên phiên',
    inputSchema: {
      exam_id: z.string(),
      attempt_id: z.string().optional(),
      exam_title: z.string(),
      records: z.array(
        z.object({
          num: z.number().optional(),
          part: z.string(),
          tag: z.string(),
          band: z.number(),
          choice: z.enum(['A', 'B', 'C', 'D']).optional(),
          correct: z.boolean(),
          uncertain: z.boolean()
        })
      ),
      auto_vocab_items: z
        .array(
          z.object({
            type: z.string().optional(),
            term: z.string(),
            meaning: z.string(),
            example: z.string().optional(),
            trap: z.string().optional(),
            source: z.string().optional()
          })
        )
        .optional(),
      srs_outcomes: z
        .array(
          z.object({
            srs_id: z.string(),
            result: z.enum(['pass_confident', 'pass_hesitant', 'fail'])
          })
        )
        .optional()
    },
    _meta: {
      ui: {
        visibility: ['app']
      }
    }
  },
  async args => {
    const summary = submitFromView(args);
    const dash = getFullDashboardState();
    return {
      content: [{ type: 'text', text: JSON.stringify(summary) }],
      structuredContent: { summary, dashboard: dash }
    };
  }
);

// 5. App-only tool: Quick-Save Vocab/Grammar directly from inside the Exam UI!
server.registerTool(
  'app_save_vocab',
  {
    title: 'Quick-Save Vocabulary or Grammar to SRS Vault',
    description: 'Lưu nhanh từ vựng hoặc cấu trúc ngữ pháp ngay trong lúc làm bài thi',
    inputSchema: {
      type: z.enum(['vocab', 'collocation', 'grammar']).optional().default('vocab'),
      term: z.string(),
      meaning: z.string().optional().default('Từ/cấu trúc đánh dấu từ phòng thi — cần kiểm tra lại ngày mai'),
      example: z.string().optional().default(''),
      trap: z.string().optional().default(''),
      source: z.string().optional().default('user_saved')
    },
    _meta: {
      ui: {
        visibility: ['app']
      }
    }
  },
  async args => {
    const res = saveVocabToVault(args);
    const dash = getFullDashboardState();
    return {
      content: [{ type: 'text', text: JSON.stringify(res) }],
      structuredContent: { saved: res, dashboard: dash }
    };
  }
);

// 6. App-only tool: Grade SRS Flashcard review directly from UI
server.registerTool(
  'app_review_srs',
  {
    title: 'Review SRS Flashcard',
    description: 'Cập nhật bậc SRS khi học viên ôn thẻ Flashcard trên giao diện',
    inputSchema: {
      id: z.string(),
      result: z.enum(['pass_confident', 'pass_hesitant', 'fail'])
    },
    _meta: {
      ui: {
        visibility: ['app']
      }
    }
  },
  async args => {
    const res = gradeSrsReview(args);
    const dash = getFullDashboardState();
    return {
      content: [{ type: 'text', text: JSON.stringify(res) }],
      structuredContent: { reviewed: res, dashboard: dash }
    };
  }
);

// 7. App-only tool: Refresh Dashboard & SRS Vault
server.registerTool(
  'app_get_dashboard',
  {
    title: 'Get Full Learner Dashboard',
    description: 'Đọc dữ liệu năng lực, điểm công tâm và kho SRS mới nhất',
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app']
      }
    }
  },
  async () => {
    const dash = getFullDashboardState();
    return {
      content: [{ type: 'text', text: 'OK' }],
      structuredContent: { dashboard: dash }
    };
  }
);

// 8. App-only tools: keep the exam in progress on disk, because the host rebuilds the view from scratch
const ProgressSchema = z.object({
  answers: z.record(
    z.string(),
    z.object({
      choice: z.enum(['', 'A', 'B', 'C', 'D']),
      uncertain: z.boolean(),
      struck: z.record(z.string(), z.boolean()).optional()
    })
  ),
  currentIndex: z.number().int().min(0),
  viewAllQuestions: z.boolean(),
  showTranscript: z.boolean(),
  submitted: z.boolean(),
  submitSummary: z.record(z.string(), z.unknown()).nullable(),
  elapsedSec: z.number().min(0),
  audioPlays: z.number().int().min(0)
});

server.registerTool(
  'app_save_progress',
  {
    title: 'Save Exam Progress',
    description: 'Tự lưu bài đang làm để khôi phục khi học viên quay lại',
    inputSchema: { key: z.string().min(1), progress: ProgressSchema },
    _meta: { ui: { visibility: ['app'] } }
  },
  async ({ key, progress }) => {
    saveExamProgress(key, progress);
    return { content: [{ type: 'text', text: 'OK' }], structuredContent: { saved: true } };
  }
);

server.registerTool(
  'app_get_progress',
  {
    title: 'Restore Exam Progress',
    description: 'Đọc lại bài đang làm và bảng điểm mới nhất khi giao diện được dựng lại',
    inputSchema: { key: z.string().min(1) },
    _meta: { ui: { visibility: ['app'] } }
  },
  async ({ key }) => ({
    content: [{ type: 'text', text: 'OK' }],
    structuredContent: { progress: loadExamProgress(key), dashboard: getFullDashboardState() }
  })
);

// 9. App-only tool: remember the light/dark choice for every exam opened later
server.registerTool(
  'app_set_theme',
  {
    title: 'Set Exam Theme',
    description: 'Nhớ lựa chọn nền sáng hoặc tối của học viên',
    inputSchema: { theme: z.enum(['light', 'dark']) },
    _meta: { ui: { visibility: ['app'] } }
  },
  async ({ theme }) => {
    setUiTheme(theme);
    return { content: [{ type: 'text', text: 'OK' }], structuredContent: { theme } };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
