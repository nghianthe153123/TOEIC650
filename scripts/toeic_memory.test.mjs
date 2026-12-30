import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'

const ROOT = fileURLToPath(new URL('../',import.meta.url))

// Bản sao riêng của workspace, để test không bao giờ chạm vào memory/ thật.
function makeWorkspace(t){
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'toeic-memory-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  for(const file of ['scripts/toeic_memory.mjs','mcp-app/memory_core.mjs','mcp-app/attempt_log.mjs','mcp-app/migrate.mjs','mcp-app/src/submission.js']){
    fs.mkdirSync(path.join(dir,path.dirname(file)),{recursive:true})
    fs.copyFileSync(path.join(ROOT,file),path.join(dir,file))
  }
  return dir
}
const loadCore = dir => import(pathToFileURL(path.join(dir,'mcp-app/memory_core.mjs')).href)

test('memory_core dùng memory/ của chính workspace chứa nó',async t=>{
  const dir = makeWorkspace(t)
  const core = await loadCore(dir)
  assert.equal(core.MEMORY_DIR,path.join(dir,'memory'))
})

const DAY = '2030-01-10'
const NOTE = 'Luôn dịch nghĩa cả câu sau khi nộp bài'
const part = weight => ({weight_in_section:weight,attempts:0,correct:0,uncertain:0})

function seedMemory(dir){
  const files = {
    learner_profile:{
      student:{current_phase:'ADAPTIVE_TRAINING',learner_notes:[NOTE]},
      diagnostic:{completed:true,listening_completed:0,listening_required:12,reading_completed:0,reading_required:16,
        parts_covered:{part1:0,part2:0,part3:0,part4:0,part5:0,part6:0,part7:0}},
      part_stats:{part1:part(.06),part2:part(.25),part3:part(.39),part4:part(.3),part5:part(.3),part6:part(.16),part7:part(.54)},
      skill_tags:{},strengths:[],weaknesses:[],
      next_session_plan:{focus:'Luyện Part 2',pending_drill_tags:[]}
    },
    knowledge_vault:{
      srs_intervals_days:{1:1,2:3,3:7,4:14,5:30},
      items:[{id:'VOC-001',type:'vocab',term:'vacant',meaning_vi:'còn trống',example_toeic:'',trap_note:'',
        srs_stage:1,next_review_date:DAY,review_history:[]}]
    },
    score_ledger:{
      scoring_policy:{min_listening_items:15,min_listening_parts:3,min_reading_items:20,min_reading_parts:3,
        preliminary_diagnostic_min_listening:12,preliminary_diagnostic_min_reading:16,recent_window_size:80},
      current_evaluation:{},attempts:[]
    },
    sessions_log:{sessions:[]}
  }
  fs.mkdirSync(path.join(dir,'memory'),{recursive:true})
  for(const [name,data] of Object.entries(files))
    fs.writeFileSync(path.join(dir,'memory',name+'.json'),JSON.stringify(data))
}

async function setup(t){
  const dir = makeWorkspace(t)
  const core = await loadCore(dir)
  assert.equal(core.MEMORY_DIR,path.join(dir,'memory'),'dừng lại: test sẽ ghi vào memory/ thật')
  seedMemory(dir)
  return {
    core,
    run:(...args)=>spawnSync(process.execPath,[path.join(dir,'scripts/toeic_memory.mjs'),...args,'--date',DAY],{encoding:'utf8'}),
    snapshot:()=>fs.readFileSync(path.join(dir,'memory/STUDENT_SNAPSHOT.md'),'utf8')
  }
}

const WRITERS = {
  status:[],
  score:[],
  'add-vocab':['--term','lobby','--meaning','sảnh'],
  'review-srs':['--id','VOC-001','--result','pass_confident'],
  'log-attempt':['--part','part2','--tag','part2_indirect_responses','--correct','false'],
  'save-session':['--summary','xong','--handover','ôn tiếp']
}
for(const [cmd,args] of Object.entries(WRITERS)){
  test(cmd+' giữ ghi chú học viên trong snapshot',async t=>{
    const ws = await setup(t)
    const res = ws.run(cmd,...args)
    assert.equal(res.status,0,res.stderr)
    assert.ok(ws.snapshot().includes(NOTE),'snapshot mất ghi chú học viên')
  })
}

test('CLI và phòng thi tạo ra cùng một snapshot',async t=>{
  const ws = await setup(t)
  assert.equal(ws.run('status').status,0)
  const fromCli = ws.snapshot()
  ws.core.getFullDashboardState(DAY)
  assert.equal(fromCli,ws.snapshot())
})

// Khung đề có thể bị app tải lại sau khi nộp, rồi được nộp thêm lần nữa: chỉ lần đầu được tính.
const SUBMISSION = {
  examId:'L650-P4',examTitle:'Nghe Part 4',curDate:DAY,
  records:[
    {part:'part4',tag:'part3_4_gist_detail',band:650,correct:false,uncertain:false},
    {part:'part4',tag:'part3_4_gist_detail',band:650,correct:true,uncertain:false}
  ],
  autoVocabItems:[{term:'swap',meaning:'hoán đổi'}],
  srsOutcomes:[{srs_id:'VOC-001',result:'pass_confident'}]
}
function readMemory(core){
  const read = p => JSON.parse(fs.readFileSync(p,'utf8'))
  return {ledger:read(core.LEDGER_PATH),profile:read(core.PROFILE_PATH),vault:read(core.VAULT_PATH)}
}

test('nộp lại cùng một lần mở đề không đổi điểm, hồ sơ hay lịch SRS',async t=>{
  const {core} = await setup(t)
  core.recordExamSubmission({...SUBMISSION,attemptId:'open-1'})
  const before = readMemory(core)
  assert.equal(before.ledger.attempts.length,2)

  const retake = SUBMISSION.records.map(r=>({...r,correct:true}))
  const summary = core.recordExamSubmission({...SUBMISSION,attemptId:'open-1',records:retake})
  assert.equal(summary.duplicate,true)
  assert.deepEqual(readMemory(core),before)
})

test('mở đề mới trùng mã đề vẫn được tính điểm',async t=>{
  const {core} = await setup(t)
  core.recordExamSubmission({...SUBMISSION,attemptId:'open-1'})
  const summary = core.recordExamSubmission({...SUBMISSION,attemptId:'open-2'})
  assert.equal(summary.duplicate,false)
  assert.equal(readMemory(core).ledger.attempts.length,4)
})

test('khung đề cũ không có mã lần mở thì chặn trùng theo mã đề',async t=>{
  const {core} = await setup(t)
  core.recordExamSubmission(SUBMISSION)
  assert.equal(core.recordExamSubmission(SUBMISSION).duplicate,true)
  assert.equal(readMemory(core).ledger.attempts.length,2)
})

test('log-attempt không có mã đề thì ghi được nhiều lần',async t=>{
  const ws = await setup(t)
  assert.equal(ws.run('log-attempt',...WRITERS['log-attempt']).status,0)
  assert.equal(ws.run('log-attempt',...WRITERS['log-attempt']).status,0)
  assert.equal(readMemory(ws.core).ledger.attempts.length,2)
})

test('kho bài đang làm chỉ giữ các lần mở đề gần nhất',async t=>{
  const {core} = await setup(t)
  for(let i=0;i<=core.MAX_SAVED_PROGRESS;i++) core.saveExamProgress(`open-${i}`,{currentIndex:i})
  assert.equal(core.loadExamProgress('open-0'),null)
  assert.deepEqual(core.loadExamProgress(`open-${core.MAX_SAVED_PROGRESS}`),{currentIndex:core.MAX_SAVED_PROGRESS})
})

// Phong độ gần đây kém hơn năng lực ước tính thì bị trừ điểm.
const TAG_OF = {part1:'part1_action_state',part2:'part2_wh_questions',part3:'part3_4_gist_detail',part4:'part3_4_gist_detail',
  part5:'pos_word_family',part6:'part6_context_insertion',part7:'part7_scanning_detail'}
const attempt = (part,correct,date=DAY,tag=TAG_OF[part]) => ({date,exam_id:'X',part,tag,band:600,correct,uncertain:false})
const LISTENING = Array.from({length:40},(_,i)=>attempt(`part${i%4+1}`,i%4!==1||i%8===1))
const reading = results => results.map((ok,i)=>attempt(`part${i%3+5}`,ok))
function score(core,attempts){
  const {profile,ledger} = readMemory(core)
  return core.recalculateScore(profile,{...ledger,attempts},DAY)
}
// Cùng 48 câu với 12 câu sai, chỉ khác chỗ các câu sai nằm rải đều hay dồn vào cuối (giữ nguyên số sai mỗi Part).
const SPREAD = Array.from({length:48},(_,i)=>i%12<9)
const SLUMP = Array.from({length:48},(_,i)=>i<36)

test('kết quả gần đây kém thì trừ điểm đúng phần đó và nói rõ lý do',async t=>{
  const {core} = await setup(t)
  const steady = score(core,[...LISTENING,...reading(SPREAD)])
  const slump = score(core,[...LISTENING,...reading(SLUMP)])
  assert.deepEqual(steady.recent_form_penalty,{listening:0,reading:0})
  assert.equal(slump.recent_form_penalty.listening,0)
  assert.equal(slump.recent_form_penalty.reading,core.RECENT_FORM.maxPenalty)
  assert.equal(slump.reading_estimate,steady.reading_estimate-core.RECENT_FORM.maxPenalty)
  assert.equal(slump.total_estimate,slump.listening_estimate+slump.reading_estimate)
  assert.match(slump.reason,/trừ 25 điểm phần Đọc/)
})

test('làm tốt trở lại thì hết bị trừ',async t=>{
  const {core} = await setup(t)
  const recovered = score(core,[...LISTENING,...reading([...SLUMP,...Array(12).fill(true)])])
  assert.equal(recovered.recent_form_penalty.reading,0)
})

test('session-review chỉ ra điểm yếu, câu cần xem lại và thay đổi điểm trong ngày',async t=>{
  const ws = await setup(t)
  const {ledger,vault} = readMemory(ws.core)
  ledger.attempts = [...LISTENING,...reading(SPREAD)].map(a=>({...a,date:'2030-01-09'}))
  ledger.attempts.push(...[false,false,true].map(ok=>attempt('part5',ok,DAY,'relative_clauses_participles')))
  vault.items.push(
    {id:'GRM-001',type:'grammar',term:'whose + danh từ',meaning_vi:'của người đó',trap_note:'nhìn từ ngay sau',source:'mistake_auto',srs_stage:1,next_review_date:'2030-01-11',created_at:DAY,review_history:[]},
    {id:'VOC-002',type:'vocab',term:'portfolios',meaning_vi:'hồ sơ',trap_note:'',source:'user_saved',srs_stage:1,next_review_date:'2030-01-11',created_at:DAY,review_history:[]})
  fs.writeFileSync(ws.core.LEDGER_PATH,JSON.stringify(ledger))
  fs.writeFileSync(ws.core.VAULT_PATH,JSON.stringify(vault))

  const res = ws.run('session-review')
  assert.equal(res.status,0,res.stderr)
  const review = JSON.parse(res.stdout)
  assert.deepEqual(review.session,{correct:1,total:3,exams:[{exam_id:'X',correct:1,total:3}]})
  assert.equal(review.score.change,review.score.after-review.score.before)
  assert.equal(review.weak_skills[0].tag,'relative_clauses_participles')
  assert.deepEqual(review.weak_skills[0].session,{correct:1,total:3})
  assert.deepEqual(review.mistakes_to_review.map(i=>i.term),['whose + danh từ'])
  assert.deepEqual(review.words_to_learn.map(i=>i.term),['portfolios'])
  assert.equal(readMemory(ws.core).ledger.current_evaluation.total_estimate,review.score.after)
})

// Lệnh xem lộ trình chỉ đọc dữ liệu học, không được sửa.
function writeMemory(core,{attempts,profile:edit=()=>{}}){
  const {ledger,profile} = readMemory(core)
  ledger.attempts = attempts
  for(const a of attempts){
    const tag = profile.skill_tags[a.tag] ??= {label:a.tag,attempts:0,correct:0,uncertain:0}
    for(const stat of [tag,profile.part_stats[a.part]]){stat.attempts++;if(a.correct) stat.correct++}
  }
  edit(profile)
  fs.writeFileSync(core.LEDGER_PATH,JSON.stringify(ledger))
  fs.writeFileSync(core.PROFILE_PATH,JSON.stringify(profile))
}
const states = roadmap => Object.fromEntries(roadmap.milestones.map(m=>[m.key,m.state]))

test('roadmap khi chưa đủ dữ liệu thì đứng ở chặng chẩn đoán, không bịa điểm',async t=>{
  const ws = await setup(t)
  writeMemory(ws.core,{attempts:[],profile:p=>{p.diagnostic.completed=false}})
  const roadmap = ws.core.buildRoadmap(DAY)
  assert.deepEqual(states(roadmap),{diagnostic:'current',official_score:'todo',total:'todo',sections:'todo',secure:'todo'})
  assert.equal(roadmap.evaluation.total_estimate,null)
  const res = ws.run('roadmap')
  assert.equal(res.status,0,res.stderr)
  assert.match(res.stdout,/chưa chấm điểm/)
  assert.doesNotMatch(res.stdout,/null|undefined|NaN/)
})

test('roadmap chỉ ra chặng đang đứng và số điểm còn thiếu từng phần',async t=>{
  const {core} = await setup(t)
  const halfRight = Array.from({length:40},(_,i)=>attempt(`part${i%4+1}`,i%8<4))
  writeMemory(core,{attempts:[...halfRight,...reading(Array(48).fill(true))]})
  const {evaluation,milestones} = core.buildRoadmap(DAY)
  assert.ok(evaluation.total_estimate>=650&&evaluation.listening_estimate<345,'dữ liệu mẫu phải đủ 650 nhưng thiếu phần Nghe')
  assert.deepEqual(milestones.map(m=>m.state).slice(0,4),['done','done','done','current'])
  assert.match(milestones[3].now,new RegExp(`Nghe ${evaluation.listening_estimate}/345, thiếu ${345-evaluation.listening_estimate}`))
})

test('roadmap tính số câu đúng liên tiếp để kỹ năng lên mức kế tiếp',async t=>{
  const {core} = await setup(t)
  const skill = (tag,correct,wrong) => [...Array(wrong).fill(false),...Array(correct).fill(true)].map(ok=>attempt('part5',ok,DAY,tag))
  writeMemory(core,{attempts:[...skill('weak_tag',4,4),...skill('top_tag',10,0)]})
  const bySkill = Object.fromEntries(core.buildRoadmap(DAY).skills.map(s=>[s.tag,s]))
  assert.equal(bySkill.weak_tag.level,'weak')
  assert.deepEqual(bySkill.weak_tag.bands,[450,550])
  assert.equal(bySkill.weak_tag.correct_to_level_up,1) // 5/9 = 0,556 vượt ngưỡng 0,55
  assert.equal(bySkill.top_tag.level,'mastered')
  assert.equal(bySkill.top_tag.correct_to_level_up,null)
})

test('roadmap xếp bài nên làm: mục đến hạn, rồi lỗi vừa sai, rồi kỹ năng yếu',async t=>{
  const {core} = await setup(t)
  writeMemory(core,{
    attempts:[...LISTENING,...reading(SPREAD),...[false,false,true].map(ok=>attempt('part5',ok,DAY,'relative_clauses_participles'))],
    profile:p=>{p.next_session_plan.pending_drill_tags=['part2_wh_questions']}
  })
  const {next} = core.buildRoadmap(DAY)
  assert.deepEqual(next.slice(0,2).map(n=>n.kind),['srs','clone'])
  assert.ok(next.some(n=>n.kind==='weak'&&n.what.includes('relative_clauses_participles')))
})

test('lệnh roadmap không ghi gì vào memory/',async t=>{
  const ws = await setup(t)
  writeMemory(ws.core,{attempts:[...LISTENING,...reading(SPREAD)]})
  const before = readMemory(ws.core)
  const res = ws.run('roadmap')
  assert.equal(res.status,0,res.stderr)
  for(const heading of ['## Các chặng','## Năng lực hiện tại','## Kỹ năng','## Bài nên làm tiếp']) assert.ok(res.stdout.includes(heading),heading)
  assert.deepEqual(readMemory(ws.core),before)
  assert.equal(fs.existsSync(ws.core.SNAPSHOT_PATH),false)
  assert.equal(JSON.parse(ws.run('roadmap','--json').stdout).milestones.length,5)
})

// Mức kỹ năng chỉ tính 10 câu gần nhất: lỗi cũ đã sửa thì không kéo mức xuống nữa.
const answers = (tag,results) => results.map(ok=>attempt('part5',ok,DAY,tag))
const FIXED = [...Array(12).fill(false),...Array(8).fill(true)] // 10 câu cuối: 2 sai, 8 đúng

test('mức kỹ năng tính trên 10 câu gần nhất, không tính lỗi cũ',async t=>{
  const {core} = await setup(t)
  writeMemory(core,{attempts:[...answers('fixed_tag',FIXED),...answers('slipping_tag',[...Array(12).fill(true),...Array(6).fill(false)])]})
  const bySkill = Object.fromEntries(core.buildRoadmap(DAY).skills.map(s=>[s.tag,s]))
  assert.equal(bySkill.fixed_tag.level,'solid') // 8/10, dù từ đầu chỉ đúng 8/20
  assert.deepEqual(bySkill.fixed_tag.recent,{correct:8,total:10,uncertain:0})
  assert.equal(bySkill.fixed_tag.correct_to_level_up,1) // câu mới đẩy một câu sai cũ ra: 9/10
  assert.equal(bySkill.slipping_tag.level,'weak') // 4/10, dù từ đầu đúng 12/18
})

test('nộp bài thì hồ sơ, điểm mạnh và điểm yếu theo mức mới',async t=>{
  const {core} = await setup(t)
  writeMemory(core,{attempts:answers('fixed_tag',FIXED)})
  core.recordExamSubmission({...SUBMISSION,records:[{part:'part5',tag:'fixed_tag',band:550,correct:true,uncertain:false}]})
  const {profile} = readMemory(core)
  assert.equal(profile.skill_tags.fixed_tag.status,'mastered')
  assert.deepEqual(profile.strengths,['fixed_tag (9/10 câu gần nhất)'])
})

test('lệnh score sửa lại mức cũ còn lưu trong hồ sơ',async t=>{
  const ws = await setup(t)
  writeMemory(ws.core,{attempts:answers('fixed_tag',FIXED),profile:p=>{p.skill_tags.fixed_tag.status='weak';p.weaknesses=['cũ']}})
  assert.equal(ws.run('score').status,0)
  const {profile} = readMemory(ws.core)
  assert.equal(profile.skill_tags.fixed_tag.status,'solid')
  assert.deepEqual(profile.weaknesses,[])
  assert.match(ws.snapshot(),/fixed_tag \(8\/10 câu gần nhất\)/)
})

test('bảng điểm trong phòng thi nhận mức mới kể cả khi hồ sơ chưa cập nhật',async t=>{
  const {core} = await setup(t)
  writeMemory(core,{attempts:answers('fixed_tag',FIXED),profile:p=>{p.skill_tags.fixed_tag.status='weak'}})
  const {skill_tags} = core.getFullDashboardState(DAY)
  assert.equal(skill_tags.fixed_tag.status,'solid')
  assert.deepEqual(skill_tags.fixed_tag.recent,{correct:8,total:10,uncertain:0})
})
