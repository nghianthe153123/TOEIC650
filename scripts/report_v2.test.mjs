import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {ROOT,copyCode} from './test_workspace.mjs'

const {buildReport,partsTable,PART_RULES} = await import('../mcp-app/report_v2.mjs')
const V1 = path.join(ROOT,'scripts/fixtures/memory-v1')
const fixture = name => JSON.parse(fs.readFileSync(path.join(V1,name+'.json'),'utf8'))
const DAY = '2026-12-31'
const VAULT = {srs_intervals_days:{1:1,2:3,3:7,4:14,5:30},items:[]}

let n = 0
const row = (part,correct,extra={}) => ({date:DAY,exam_id:'X',attempt_id:'a1',part,tag:'t',band:550,correct,uncertain:false,question_id:`Q-${n++}`,stimulus_id:null,...extra})
const rows = (part,right,wrong,extra) => [...Array(right).fill(true),...Array(wrong).fill(false)].map(ok=>row(part,ok,extra))
const sitting = (attempt_id,mode,conditions) => ({attempt_id,exam_id:'X',date:DAY,mode,conditions})
const VERIFIED = {timed:true,no_help:true,audio_once:true}
const report = (attempts,exam_attempts=[],vault=VAULT) => buildReport({ledger:{attempts,exam_attempts},vault,date:DAY})
const partOf = (section,part) => section.parts.find(p=>p.part===part)
const PARTS = Object.keys(PART_RULES)

// ---------- Từng Part có cửa sổ riêng ----------
test('ca P3-3012-L: sai thêm 3 câu Part 3 không đụng Part 2, không tăng Part 3 hay phần Nghe',()=>{
  const {attempts} = fixture('score_ledger')
  const before = report(attempts.filter(a=>a.exam_id!=='P3-3012-L')).mastery.listening
  const after = report(attempts).mastery.listening
  assert.deepEqual(partOf(after,'part2'),partOf(before,'part2'))
  assert.ok(partOf(after,'part3').accuracy<partOf(before,'part3').accuracy)
  assert.ok(after.weighted_accuracy<before.weighted_accuracy)
})

test('trả lời sai không bao giờ làm tăng tỷ lệ, kể cả khi cửa sổ đã đầy',()=>{
  for(const part of PARTS){
    const {window} = PART_RULES[part]
    const full = [...rows(part,0,3),...rows(part,window-3,0)] // câu cũ nhất là câu sai, sẽ bị đẩy ra trước
    const others = PARTS.filter(p=>p!==part).flatMap(p=>rows(p,3,1))
    const section = r => ['part1','part2','part3','part4'].includes(part)?r.mastery.listening:r.mastery.reading
    const before = section(report([...others,...full])), after = section(report([...others,...full,...rows(part,0,3)]))
    assert.equal(partOf(before,part).total,window)
    assert.equal(partOf(after,part).total,window)
    assert.ok(partOf(after,part).accuracy<=partOf(before,part).accuracy,part)
    assert.ok(after.weighted_accuracy<=before.weighted_accuracy,part)
  }
})

test('tỷ lệ phần Nghe và Đọc theo đúng trọng số từng Part',()=>{
  const perPart = {part1:[1,0],part2:[1,1],part3:[1,3],part4:[0,1],part5:[4,1],part6:[1,1],part7:[1,0]}
  const {mastery} = report(PARTS.flatMap(p=>rows(p,...perPart[p])))
  assert.equal(mastery.listening.weighted_accuracy,28.3) // 6 + 12,5 + 9,75 + 0
  assert.equal(mastery.reading.weighted_accuracy,86) // 24 + 8 + 54
})

test('thiếu một Part thì không có tỷ lệ chung, không dồn trọng số sang Part khác',()=>{
  const {listening} = report([...rows('part2',9,1),...rows('part3',5,5)]).mastery
  assert.equal(listening.weighted_accuracy,null)
  assert.deepEqual(listening.missing_parts,['part1','part4'])
  assert.equal(partOf(listening,'part2').accuracy,90)
  assert.equal(partOf(listening,'part1').accuracy,null)
})

test('đếm số đoạn nghe/đọc riêng, câu cũ không có mã đoạn thì nói là chưa rõ',()=>{
  const talk = id => rows('part3',2,1,{stimulus_id:id})
  const part3 = partOf(report([...talk('S-1'),...talk('S-2'),...rows('part3',1,0,{stimulus_id:undefined})]).mastery.listening,'part3')
  assert.deepEqual([part3.total,part3.stimuli,part3.unknown_stimuli],[7,2,1])
})

test('bảng Part chỉ ghi số đoạn cho các Part có đoạn dùng chung',()=>{
  const old = {stimulus_id:undefined}
  const {listening} = report([...rows('part2',1,0,old),...rows('part3',1,0,old),...rows('part4',3,0,{stimulus_id:'S-1'})]).mastery
  assert.deepEqual(partsTable(listening).map(cells=>cells[4]),['-','-','chưa rõ','1 đoạn'])
})

// ---------- Kiểm tra độc lập ----------
test('lượt cũ, lượt luyện và lượt chưa xác minh điều kiện đều không tính là kiểm tra độc lập, có nêu lý do',()=>{
  const attempts = [...rows('part5',5,0,{attempt_id:'clone'}),...rows('part5',2,0,{attempt_id:'old'}),...rows('part5',3,0,{attempt_id:'check'}),
    ...rows('part5',1,0,{attempt_id:'help'})]
  const {independent,mastery} = report(attempts,[sitting('clone','drill'),sitting('old','unknown'),sitting('check','check'),
    sitting('help','check',{...VERIFIED,no_help:false})])
  assert.equal(independent.status,'no_data')
  assert.equal(independent.message,'Chưa có dữ liệu kiểm tra độc lập')
  assert.deepEqual(Object.fromEntries(independent.excluded.map(e=>[e.reason,e.questions])),{practice:5,mode_unknown:2,unverified:3,not_met:1})
  assert.equal(partOf(independent.reading,'part5').total,0)
  assert.equal(partOf(mastery.reading,'part5').total,11)
  assert.equal(independent.toeic_estimate,null)
})

test('đúng 5/5 Clone chỉ cập nhật phần học tập',()=>{
  const checked = rows('part5',3,2,{attempt_id:'check'}), entries = [sitting('check','check',VERIFIED),sitting('clone','drill')]
  const before = report(checked,entries), after = report([...checked,...rows('part5',5,0,{attempt_id:'clone'})],entries)
  for(const key of ['listening','reading','status']) assert.deepEqual(after.independent[key],before.independent[key])
  assert.equal(partOf(after.mastery.reading,'part5').total,10)
})

test('kiểm tra độc lập tính trọn câu đúng dù phân vân, phần học tập mới điều chỉnh',()=>{
  const {independent,mastery} = report(rows('part5',4,0,{attempt_id:'check',uncertain:true}),[sitting('check','check',VERIFIED)])
  assert.equal(independent.status,'observed')
  assert.equal(partOf(independent.reading,'part5').accuracy,100)
  assert.equal(partOf(independent.reading,'part5').adjusted_accuracy,undefined)
  assert.deepEqual([partOf(mastery.reading,'part5').accuracy,partOf(mastery.reading,'part5').adjusted_accuracy],[100,55])
})

test('câu đã gặp ở lượt trước không được tính là câu mới',()=>{
  const seen = row('part5',false,{attempt_id:'clone',question_id:'Q-same'})
  const again = row('part5',true,{attempt_id:'check',question_id:'Q-same'})
  const {independent} = report([seen,again],[sitting('clone','drill'),sitting('check','check',VERIFIED)])
  assert.deepEqual(independent.excluded.map(e=>e.reason).sort(),['practice','repeated'])
})

// ---------- Phong độ ----------
test('phong độ kém chỉ là cảnh báo, không trừ vào tỷ lệ',()=>{
  const steady = Array.from({length:40},(_,i)=>row('part5',i%4!==0)), slump = rows('part5',3,9)
  const {recent_form,mastery} = report([...steady,...slump])
  assert.deepEqual(recent_form.reading,{correct:3,total:12,accuracy:25,expected:75,shortfall:50,warning:true})
  assert.equal(partOf(mastery.reading,'part5').accuracy,64) // 50 câu gần nhất: 32 đúng
  assert.equal(report(steady).recent_form.reading.warning,false)
  assert.equal(report(rows('part5',5,0)).recent_form.reading,null)
})

// ---------- Ghi nhớ ----------
test('tỷ lệ nhớ tính theo mốc ngày, bỏ lượt ôn sớm',()=>{
  const item = (created_at,...review_history) => ({id:'V',term:'t',created_at,review_history})
  const ev = (date,result,more) => ({date,result,new_stage:1,...more})
  const {retention} = report([],[],{...VAULT,items:[
    item('2026-12-01',ev('2026-12-01','pass_confident'),ev('2026-12-02','pass_confident'),ev('2026-12-05','fail')),
    item('2026-12-01',ev('2026-12-03','pass_hesitant'),ev('2026-12-10','pass_confident',{due:true}),ev('2026-12-12','pass_confident',{due:false}))
  ]})
  assert.deepEqual(retention.milestones.filter(m=>m.total).map(m=>[m.days,m.remembered,m.total,m.hesitant]),[[1,2,2,1],[3,0,1,0],[7,1,1,0]])
  assert.equal(retention.early_reviews,2)
})

// ---------- Hiển thị ----------
async function workspace(t){
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'toeic-report-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  copyCode(dir)
  fs.cpSync(V1,path.join(dir,'memory'),{recursive:true})
  const core = await import(pathToFileURL(path.join(dir,'mcp-app/memory_core.mjs')).href)
  assert.equal(core.MEMORY_DIR,path.join(dir,'memory'),'dừng lại: test sẽ ghi vào memory/ thật')
  const run = (...args) => {
    const res = spawnSync(process.execPath,[path.join(dir,'scripts/toeic_memory.mjs'),...args,'--date','2026-12-30'],{encoding:'utf8'})
    assert.equal(res.status,0,res.stderr)
    return res.stdout
  }
  const ledger = () => JSON.parse(fs.readFileSync(core.LEDGER_PATH,'utf8'))
  return {core,run,ledger,snapshot:()=>fs.readFileSync(core.SNAPSHOT_PATH,'utf8')}
}

test('mọi màn hình chữ hiện ba chỉ số, 685 chỉ còn trong dòng lịch sử V1',async t=>{
  const {run,snapshot} = await workspace(t)
  const status = JSON.parse(run('status'))
  assert.equal(status.report.independent.status,'no_data')
  assert.equal(status.history_v1.total_estimate,685)
  assert.equal(status.evaluation,undefined)
  for(const text of [run('roadmap'),snapshot()]){
    assert.match(text,/Chưa có dữ liệu kiểm tra độc lập/)
    assert.match(text,/Mức thành thạo/)
    assert.match(text,/Khả năng ghi nhớ/)
    assert.deepEqual(text.split('\n').filter(l=>l.includes('685')).map(l=>/V1/.test(l)),[true])
    assert.doesNotMatch(text,/null|undefined|NaN/)
  }
})

test('điểm V1 được chốt một lần vào lịch sử, xem lại V1 vẫn ra đúng phép tính cũ và không ghi gì',async t=>{
  const {core,run,ledger} = await workspace(t)
  run('score'); run('score')
  const [v1,...more] = ledger().history_snapshots
  assert.deepEqual([v1.model,v1.date,v1.total_estimate,more.length],['v1','2026-12-30',685,0])
  assert.equal(ledger().current_evaluation.model,'v2')
  const before = fs.readFileSync(core.LEDGER_PATH,'utf8')
  const old = JSON.parse(run('score','--model','v1'))
  assert.deepEqual([old.model,old.listening_estimate,old.reading_estimate,old.recent_form_penalty],['v1',335,350,{listening:0,reading:0}])
  assert.equal(fs.readFileSync(core.LEDGER_PATH,'utf8'),before)
})

test('session-review tách lượt vừa làm khỏi tổng cả ngày',async t=>{
  const {core,run} = await workspace(t)
  const record = (attemptId,ok) => core.recordExamSubmission({examId:'P3-X',attemptId,examTitle:'Đề X',curDate:'2026-12-30',about:{mode:'drill',blank_questions:[{num:3}]},
    records:[true,ok].map(correct=>({part:'part3',tag:'part3_4_gist_detail',band:550,correct,uncertain:false}))})
  record('lan-1',false); record('lan-2',true)
  const review = JSON.parse(run('session-review'))
  assert.deepEqual([review.session.correct,review.session.total],[95,136])
  assert.deepEqual(review.latest_attempt,{attempt_id:'lan-2',exam_id:'P3-X',title:'Đề X',mode:'drill',correct:2,total:2,blank:1})
  assert.deepEqual(review.session.exams.slice(-2).map(e=>[e.attempt_id,e.correct,e.total]),[['lan-1',1,2],['lan-2',2,2]])
  assert.equal(review.score,undefined)
  assert.ok(review.mastery_change.listening.before!==null&&review.mastery_change.listening.after!==null)
})

test('lượt ôn mới ghi rõ có đúng hạn hay không',async t=>{
  const {core} = await workspace(t)
  const last = id => JSON.parse(fs.readFileSync(core.VAULT_PATH,'utf8')).items.find(i=>i.id===id).review_history.at(-1)
  core.gradeSrsReview({id:'VOC-069',result:'pass_confident',curDate:'2026-12-30'})
  assert.equal(last('VOC-069').due,false)
  core.recordExamSubmission({examId:'S',records:[],srsOutcomes:[{srs_id:'VOC-070',result:'fail'}],curDate:'2026-12-31'})
  assert.equal(last('VOC-070').due,true)
})
