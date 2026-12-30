import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'

const ROOT = fileURLToPath(new URL('../',import.meta.url))
const FIXTURE = path.join(ROOT,'scripts/fixtures/memory-v1') // dữ liệu thật ngày 30/12/2026, trước khi đổi cấu trúc
const CODE = ['scripts/toeic_memory.mjs','mcp-app/memory_core.mjs','mcp-app/attempt_log.mjs','mcp-app/migrate.mjs','mcp-app/src/submission.js']
const DAY = '2026-12-31'

async function setup(t){
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'toeic-v2-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  for(const file of CODE.filter(f=>fs.existsSync(path.join(ROOT,f)))){
    fs.mkdirSync(path.join(dir,path.dirname(file)),{recursive:true})
    fs.copyFileSync(path.join(ROOT,file),path.join(dir,file))
  }
  fs.writeFileSync(path.join(dir,'mcp-app/package.json'),'{"type":"module"}')
  fs.cpSync(FIXTURE,path.join(dir,'memory'),{recursive:true})
  const core = await import(pathToFileURL(path.join(dir,'mcp-app/memory_core.mjs')).href)
  assert.equal(core.MEMORY_DIR,path.join(dir,'memory'),'dừng lại: test sẽ ghi vào memory/ thật')
  const read = name => JSON.parse(fs.readFileSync(path.join(dir,'memory',name+'.json'),'utf8'))
  const run = (...args) => spawnSync(process.execPath,[path.join(dir,'scripts/toeic_memory.mjs'),...args,'--date',DAY],{encoding:'utf8'})
  const json = (...args) => {
    const res = run(...args)
    assert.equal(res.status,0,res.stderr)
    return JSON.parse(res.stdout)
  }
  return {dir,core,read,run,json}
}
/** Nội dung từng tệp trong memory/, để so từng byte. */
function files(dir){
  return Object.fromEntries(fs.readdirSync(dir).sort().map(f=>[f,fs.readFileSync(path.join(dir,f),'latin1')]))
}

// ---------- Đối chứng V1: lượt P3-3012-L ----------
function p3Case(core,read){
  const ledger = read('score_ledger'), profile = read('learner_profile')
  const estimate = attempts => core.recalculateScore(profile,{...structuredClone(ledger),attempts},'2026-12-30').listening_estimate
  return {before:estimate(ledger.attempts.filter(a=>a.exam_id!=='P3-3012-L')),after:estimate(ledger.attempts)}
}
test('đối chứng V1: sai cả 3 câu P3-3012-L mà điểm Nghe tăng từ 330 lên 335',async t=>{
  const {core,read} = await setup(t)
  assert.deepEqual(read('score_ledger').attempts.slice(-3).map(a=>[a.exam_id,a.correct]),Array(3).fill(['P3-3012-L',false]))
  assert.deepEqual(p3Case(core,read),{before:330,after:335})
})
test('sai thêm 3 câu thì điểm Nghe không được tăng',{todo:'PR 2 sửa cách tính theo từng Part'},async t=>{
  const {core,read} = await setup(t)
  const {before,after} = p3Case(core,read)
  assert.ok(after<=before,`${before} -> ${after}`)
})

// ---------- Ghi nhận lượt làm ----------
const EXAM = {exam_id:'T-01',attempt_id:'open-1',opened_at:'2026-12-31T01:00:00.000Z',mode:'drill',title:'Đề thử',
  audio_script:[{speaker:'M',text:'The copier is out of service.'}],passage:null,
  questions:[
    {num:1,part:'part3',tag:'part3_4_gist_detail',band:550,prompt:'What is the problem?',options:['A. a','B. b','C. c','D. d'],answer:'B',srs_id:'VOC-069',explanation_vi:'.'},
    {num:2,part:'part3',tag:'part3_4_gist_detail',band:650,prompt:'What will he do?',options:['A. a','B. b','C. c','D. d'],answer:'A',explanation_vi:'.',
      key_vocab:{term:'toner cartridge',meaning:'hộp mực'}},
    {num:3,part:'part3',tag:'part3_4_gist_detail',band:550,prompt:'Who is she?',options:['A. a','B. b','C. c','D. d'],answer:'C',explanation_vi:'.'}
  ]}
const PACKET = '[CBT v2 T-01 #open-1] 1B 2C? 3_'

test('gói CBT mới được chấm theo đề đã lưu và ghi đủ thông tin lượt làm',async t=>{
  const {core,read,json} = await setup(t)
  core.saveOpenedExam(EXAM)
  const stage = read('knowledge_vault').items.find(i=>i.id==='VOC-069').srs_stage
  const summary = json('submit-packet','--packet',PACKET)
  assert.deepEqual([summary.duplicate,summary.correctCount,summary.totalCount],[false,1,2])

  const ledger = read('score_ledger')
  const rows = ledger.attempts.slice(200)
  assert.deepEqual(rows.map(r=>[r.attempt_id,r.num,r.choice,r.answer,r.correct,r.uncertain,r.band]),
    [['open-1',1,'B','B',true,false,550],['open-1',2,'C','A',false,true,650]])
  assert.equal(new Set(rows.map(r=>r.question_id)).size,2)
  assert.equal(new Set(rows.map(r=>r.stimulus_id)).size,1)
  assert.ok(rows[0].stimulus_id)

  const [entry] = ledger.exam_attempts
  assert.deepEqual([entry.attempt_id,entry.exam_id,entry.mode,entry.channel,entry.graded_by,entry.started_at,entry.submitted_at],
    ['open-1','T-01','drill','chat','stored_exam',EXAM.opened_at,null])
  assert.ok(entry.recorded_at&&entry.rules_version)
  assert.deepEqual(entry.blank_questions.map(q=>q.num),[3])

  const vault = read('knowledge_vault').items
  assert.equal(vault.find(i=>i.id==='VOC-069').srs_stage,stage+1)
  assert.ok(vault.some(i=>i.term==='toner cartridge'))
})

test('gửi trùng gói CBT, kể cả gói kiểu cũ, chỉ ghi một lần',async t=>{
  const {dir,core,json} = await setup(t)
  core.saveOpenedExam(EXAM)
  json('submit-packet','--packet',PACKET)
  const before = files(path.join(dir,'memory'))
  for(const packet of [PACKET,'[CBT T-01] 1B 2C?(sai->A) 3_ | +SRS: toner cartridge']){
    const again = json('submit-packet','--packet',packet)
    assert.deepEqual([again.duplicate,again.conflict],[true,false],packet)
  }
  assert.deepEqual(files(path.join(dir,'memory')),before)
})

test('cùng mã lượt nhưng đáp án khác thì báo xung đột, không ghi',async t=>{
  const {dir,core,json} = await setup(t)
  core.saveOpenedExam(EXAM)
  json('submit-packet','--packet',PACKET)
  const before = files(path.join(dir,'memory'))
  for(const packet of ['[CBT v2 T-01 #open-1] 1B 2A? 3_','[CBT v2 T-01 #open-1] 1B 2C? 3C']){
    const again = json('submit-packet','--packet',packet)
    assert.deepEqual([again.duplicate,again.conflict],[true,true],packet)
  }
  assert.deepEqual(files(path.join(dir,'memory')),before)
})

test('nộp lại một lượt cũ chưa có lựa chọn thì so theo đúng/sai',async t=>{
  const {core} = await setup(t)
  const records = ok => Array.from({length:3},()=>({part:'part3',tag:'part3_4_gist_detail',band:650,correct:ok,uncertain:false}))
  const resend = ok => core.recordExamSubmission({examId:'P3-3012-L',records:records(ok),curDate:DAY})
  assert.deepEqual([resend(false).duplicate,resend(false).conflict],[true,false])
  assert.deepEqual([resend(true).duplicate,resend(true).conflict],[true,true])
})

test('nộp lại khi không còn đề gốc vẫn so đúng theo lựa chọn',async t=>{
  const {core} = await setup(t)
  const send = choice => core.recordExamSubmission({examId:'T-08',attemptId:'gone-1',curDate:DAY,
    records:[{num:4,part:'part5',tag:'pos_word_family',band:550,choice,correct:false,uncertain:false}]})
  assert.equal(send('B').duplicate,false)
  assert.equal(send('B').conflict,false)
  assert.equal(send('C').conflict,true)
})

test('gói CBT của đề không lưu trên máy cần tệp đề, và chấm được theo tệp đó',async t=>{
  const {dir,read,run,json} = await setup(t)
  const {attempt_id,opened_at,...exam} = EXAM
  const missing = run('submit-packet','--packet','[CBT T-01] 1B 2C? 3_')
  assert.equal(missing.status,1)
  assert.match(missing.stderr,/--exam/)
  const file = path.join(dir,'bank.json')
  fs.writeFileSync(file,JSON.stringify([{...exam,exam_id:'KHAC'},exam]))
  const args = ['submit-packet','--packet','[CBT T-01] 1B 2C? 3_','--exam',file]
  assert.equal(json(...args).correctCount,1)
  assert.equal(json(...args).duplicate,true)
  const entry = read('score_ledger').exam_attempts.at(-1)
  assert.deepEqual([entry.graded_by,entry.started_at],['provided_exam',null])
  assert.ok(entry.attempt_id)
})

test('gói CBT hỏng thì báo lỗi, không ghi gì',async t=>{
  const {dir,core,run} = await setup(t)
  core.saveOpenedExam(EXAM)
  const before = files(path.join(dir,'memory'))
  for(const packet of ['1B 2C','[CBT T-01] 1B 2C?','[CBT T-01] 1B 2C 3X','[CBT T-01] 1B 1C 2A 3_','[CBT T-01] 1B 2C 3_ 9A']){
    const res = run('submit-packet','--packet',packet)
    assert.equal(res.status,1,packet)
    assert.ok(res.stderr.trim()&&!/\n\s+at /.test(res.stderr),packet)
  }
  assert.deepEqual(files(path.join(dir,'memory')),before)
})

test('mã câu ổn định giữa các lần mở, đổi nội dung thì đổi mã',async t=>{
  const {dir} = await setup(t)
  const {contentIds} = await import(pathToFileURL(path.join(dir,'mcp-app/attempt_log.mjs')).href)
  const reopened = {...structuredClone(EXAM),attempt_id:'open-2',exam_id:'T-02',questions:EXAM.questions.toReversed()}
  assert.deepEqual(contentIds(reopened).get(2),contentIds(EXAM).get(2))
  const edited = structuredClone(EXAM)
  edited.questions[1].prompt = 'What will she do?'
  assert.notEqual(contentIds(edited).get(2).question_id,contentIds(EXAM).get(2).question_id)
  assert.equal(contentIds({questions:[EXAM.questions[0]]}).get(1).stimulus_id,null)
})

test('log-attempt ghi kèm mã đề và chặn trùng khi có mã lượt',async t=>{
  const {read,json} = await setup(t)
  const args = ['log-attempt','--exam-id','T-09','--attempt-id','cli-1','--part','part5','--tag','pos_word_family','--correct','true']
  assert.equal(json(...args).duplicate,false)
  assert.equal(json(...args).duplicate,true)
  const entry = read('score_ledger').exam_attempts.at(-1)
  assert.deepEqual([entry.attempt_id,entry.exam_id,entry.channel,entry.mode,entry.graded_by],['cli-1','T-09','cli','unknown','client'])
})

test('kho đề đã mở chỉ giữ các lần gần nhất',async t=>{
  const {core} = await setup(t)
  for(let i=0;i<=core.MAX_SAVED_PROGRESS;i++) core.saveOpenedExam({...EXAM,attempt_id:`open-${i}`})
  assert.equal(core.findOpenedExam({attemptId:'open-0'}),null)
  assert.equal(core.findOpenedExam({examId:'T-01'}).attempt_id,`open-${core.MAX_SAVED_PROGRESS}`)
})

// ---------- Chuyển dữ liệu cũ ----------
test('migrate mặc định chỉ chạy thử, không đổi tệp nào',async t=>{
  const {dir,json} = await setup(t)
  const before = files(path.join(dir,'memory'))
  const report = json('migrate')
  assert.deepEqual([report.status,report.rows,report.attempts_added],['dry_run',200,50])
  assert.deepEqual(files(path.join(dir,'memory')),before)
  assert.equal(fs.existsSync(path.join(dir,'backups')),false)
})

test('migrate --apply giữ nguyên câu, điểm, lịch ôn, phiên và bài đang làm; bản sao phục hồi được',async t=>{
  const {dir,core,read,json} = await setup(t)
  const memory = path.join(dir,'memory')
  const before = files(memory), old = read('score_ledger')
  const report = json('migrate','--apply')
  assert.equal(report.status,'migrated')

  const after = files(memory), ledger = read('score_ledger')
  assert.deepEqual({...after,'score_ledger.json':''},{...before,'score_ledger.json':''}) // chỉ sổ điểm đổi
  assert.deepEqual(ledger.attempts.map(({attempt_id,...row})=>row),old.attempts)
  const {schema_version,attempts,exam_attempts,...rest} = ledger
  const {schema_version:_,attempts:__,...oldRest} = old
  assert.deepEqual(rest,oldRest)
  assert.equal(schema_version,'2.0.0')
  assert.equal(core.recalculateScore(read('learner_profile'),ledger,'2026-12-30').total_estimate,685)

  assert.equal(exam_attempts.length,50)
  assert.deepEqual(new Set(exam_attempts.map(e=>e.attempt_id)),new Set(attempts.map(a=>a.attempt_id)))
  assert.equal(exam_attempts.filter(e=>e.exam_id==='ADAPT-03').length,2) // cùng mã đề, làm hai ngày
  for(const e of exam_attempts) // không bịa điều kiện làm bài
    assert.deepEqual([e.mode,e.channel,e.started_at,e.submitted_at,e.recorded_at],['unknown','unknown',null,null,null])

  assert.deepEqual(files(report.backup),before)
  fs.cpSync(report.backup,memory,{recursive:true})
  assert.deepEqual(files(memory),before)
})

test('chuyển dữ liệu lần hai cho cùng kết quả và không tạo thêm bản sao',async t=>{
  const {dir,json} = await setup(t)
  json('migrate','--apply')
  const before = files(path.join(dir,'memory')), backups = fs.readdirSync(path.join(dir,'backups'))
  assert.equal(json('migrate','--apply').status,'up_to_date')
  assert.deepEqual(files(path.join(dir,'memory')),before)
  assert.deepEqual(fs.readdirSync(path.join(dir,'backups')),backups)
})

test('câu do server cũ ghi sau khi chuyển vẫn được bổ sung ở lần chạy sau',async t=>{
  const {core,read,json} = await setup(t)
  json('migrate','--apply')
  const ledger = read('score_ledger'), kept = structuredClone(ledger.exam_attempts)
  const row = {date:DAY,part:'part5',tag:'pos_word_family',band:550,correct:true,uncertain:false}
  ledger.attempts.push({...row,exam_id:'OLD-1',attempt_id:'old-server-1'},{...row,exam_id:'P3-3012-L'})
  core.saveJson(core.LEDGER_PATH,ledger)
  assert.equal(json('migrate','--apply').attempts_added,2)
  const now = read('score_ledger')
  assert.deepEqual(now.exam_attempts.slice(0,50),kept)
  assert.equal(now.exam_attempts[50].attempt_id,'old-server-1')
  assert.equal(new Set(now.exam_attempts.map(e=>e.attempt_id)).size,52)
})

test('đề cũ đang mở vẫn mở lại và nộp được sau khi chuyển',async t=>{
  const {core,read,json} = await setup(t)
  json('migrate','--apply')
  const exam = read('last_exam_state')
  assert.equal(exam.attempt_id,undefined) // khóa tiến độ của đề cũ là mã đề, không được đổi
  assert.equal(core.loadExamProgress(exam.exam_id).elapsedSec,30)
  assert.equal(core.findOpenedExam({examId:exam.exam_id}).questions.length,3)
  assert.equal(json('submit-packet','--packet',`[CBT ${exam.exam_id}] 1B 2A 3A`).duplicate,true)
})
