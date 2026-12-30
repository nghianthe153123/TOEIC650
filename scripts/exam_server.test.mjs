import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'

const ROOT = fileURLToPath(new URL('../',import.meta.url))
const require = createRequire(path.join(ROOT,'mcp-app/package.json'))
const load = id => import(pathToFileURL(require.resolve(id)).href)

// Chạy server thật trên bản sao của mcp-app/ và memory/, không chạm vào dữ liệu thật.
async function startServer(t){
  const {Client} = await load('@modelcontextprotocol/sdk/client/index.js')
  const {StdioClientTransport} = await load('@modelcontextprotocol/sdk/client/stdio.js')
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'toeic-server-')))
  const modules = path.join(dir,'mcp-app/node_modules')
  fs.mkdirSync(path.join(dir,'mcp-app/src'),{recursive:true})
  for(const file of ['server.mjs','memory_core.mjs','attempt_log.mjs','src/submission.js','package.json'])
    fs.copyFileSync(path.join(ROOT,'mcp-app',file),path.join(dir,'mcp-app',file))
  fs.cpSync(path.join(ROOT,'memory'),path.join(dir,'memory'),{recursive:true})
  fs.symlinkSync(path.join(ROOT,'mcp-app/node_modules'),modules,'junction')
  const client = new Client({name:'test',version:'1.0.0'})
  t.after(async()=>{
    await client.close()
    fs.unlinkSync(modules) // gỡ liên kết trước, để không bao giờ xóa node_modules thật
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
  })
  await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(dir,'mcp-app/server.mjs')]}))
  const ledger = ()=>JSON.parse(fs.readFileSync(path.join(dir,'memory/score_ledger.json'),'utf8'))
  return {
    call:async(name,args)=>(await client.callTool({name,arguments:args})).structuredContent,
    ledger,
    attempts:id=>ledger().attempts.filter(a=>a.exam_id===id)
  }
}

const EXAM = {exam_id:'TEST-DEDUPE',title:'Đề thử',questions:[
  {num:1,part:'part5',tag:'pos_word_family',prompt:'?',options:['A. a','B. b','C. c'],answer:'A',explanation_vi:'.'}]}
const submit = exam => ({exam_id:exam.exam_id,exam_title:exam.title,attempt_id:exam.attempt_id,
  records:[{num:1,part:'part5',tag:'pos_word_family',band:550,correct:true,uncertain:false}]})

test('mỗi lần mở đề chỉ ghi điểm một lần, kể cả khi mở lại từ Studio',{timeout:30000},async t=>{
  const server = await startServer(t)
  const {exam} = await server.call('start_interactive_exam',EXAM)
  assert.ok(exam.attempt_id,'đề chưa có mã lần mở')
  assert.equal((await server.call('app_submit_exam',submit(exam))).summary.duplicate,false)

  const reopened = (await server.call('open_toeic_studio',{})).exam
  assert.equal(reopened.attempt_id,exam.attempt_id)
  assert.equal((await server.call('app_submit_exam',submit(reopened))).summary.duplicate,true)
  assert.equal(server.attempts(EXAM.exam_id).length,1)

  const second = (await server.call('start_interactive_exam',EXAM)).exam
  assert.notEqual(second.attempt_id,exam.attempt_id)
})

test('phòng thi được chấm theo đề đã lưu, không theo nhãn đúng/sai giao diện gửi lên',{timeout:30000},async t=>{
  const server = await startServer(t)
  const {exam} = await server.call('start_interactive_exam',{...EXAM,mode:'drill'})
  const sent = submit(exam)
  sent.records[0] = {...sent.records[0],choice:'B',correct:true} // đáp án đúng là A
  assert.equal((await server.call('app_submit_exam',sent)).summary.correctCount,0)
  const [row] = server.attempts(EXAM.exam_id)
  assert.deepEqual([row.choice,row.answer,row.correct],['B','A',false])
  const entry = server.ledger().exam_attempts.at(-1)
  assert.deepEqual([entry.mode,entry.channel,entry.graded_by,entry.started_at],['drill','mcp','stored_exam',exam.opened_at])
  assert.ok(entry.submitted_at>=entry.started_at)

  sent.records[0].choice = 'A'
  const {summary} = await server.call('app_submit_exam',sent)
  assert.deepEqual([summary.duplicate,summary.conflict],[true,true])
  assert.equal(server.attempts(EXAM.exam_id).length,1)
})

const PROGRESS = {answers:{1:{choice:'B',uncertain:true,struck:{C:true}}},currentIndex:0,viewAllQuestions:false,
  showTranscript:false,submitted:false,submitSummary:null,elapsedSec:42,audioPlays:1}

test('server giữ bài đang làm theo từng lần mở đề và trả kèm bảng điểm mới nhất',{timeout:30000},async t=>{
  const server = await startServer(t)
  const {exam} = await server.call('start_interactive_exam',EXAM)
  const key = exam.attempt_id
  assert.equal((await server.call('app_get_progress',{key})).progress,null)

  await server.call('app_save_progress',{key,progress:PROGRESS})
  await server.call('app_submit_exam',submit(exam))
  const back = await server.call('app_get_progress',{key})
  assert.deepEqual(back.progress,PROGRESS)
  assert.equal(back.dashboard.evaluation.reading_count,readingCount(server)) // điểm sau khi nộp, không phải lúc mở đề
  assert.equal((await server.call('app_get_progress',{key:'lan-mo-khac'})).progress,null)
})
function readingCount(server){ return server.ledger().attempts.filter(a=>/^part[567]$/.test(a.part)).slice(-80).length }

test('lựa chọn nền sáng/tối được nhớ cho các đề mở sau',{timeout:30000},async t=>{
  const server = await startServer(t)
  await server.call('app_set_theme',{theme:'dark'})
  assert.equal((await server.call('start_interactive_exam',EXAM)).dashboard.student.ui_theme,'dark')
  await server.call('app_set_theme',{theme:'light'})
  assert.equal((await server.call('app_get_progress',{key:'bat-ky'})).dashboard.student.ui_theme,'light')
  await server.call('app_set_theme',{theme:'hong'}) // giá trị lạ bị từ chối, giữ lựa chọn cũ
  assert.equal((await server.call('app_get_progress',{key:'bat-ky'})).dashboard.student.ui_theme,'light')
})
