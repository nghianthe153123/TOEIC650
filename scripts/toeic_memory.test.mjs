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
  for(const file of ['scripts/toeic_memory.mjs','mcp-app/memory_core.mjs']){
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
