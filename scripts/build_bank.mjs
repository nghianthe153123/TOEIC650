import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

const root = new URL('../',import.meta.url)
const read = path => readFile(new URL(path,root),'utf8')
const [template, sample, ...sets] = await Promise.all([
  read('scripts/bank.template.html'),
  ...['st05','listening','grammar','reading','photos'].map(name =>
    read('assets/exams/'+name+'.json').then(JSON.parse))
])
const exams = sets.flat()
const ids = new Set()
const bands = [450,550,650,750]
const filled = s => typeof s === 'string' && s.trim().length > 0
for (const exam of [...exams,sample]) {
  const external = exam === sample
  assert(filled(exam.title) && exam.questions?.length, 'Thiếu tiêu đề hoặc câu hỏi')
  if (!external) {
    assert(filled(exam.exam_id) && !ids.has(exam.exam_id),exam.exam_id)
    ids.add(exam.exam_id)
  }
  let last = 0
  let audioPart = ''
  let remaining = 0
  for (const q of exam.questions) {
    const where = exam.title+' #'+q.num
    assert(q.num > last && /^part[1-7]$/.test(q.part) && bands.includes(q.band),where)
    last = q.num
    assert(filled(q.explanation_vi) && /^[A-D]$/.test(q.answer),where)
    if (external) continue
    assert(q.band === exam.questions[0].band && [q.prompt,q.tag,q.full_sentence_vi].every(filled),where)
    const size = q.part === 'part2' ? 3 : 4
    assert(q.options?.length === size && q.options_vi?.length === size &&
      [...q.options,...q.options_vi].every(filled) && 'ABCD'.indexOf(q.answer)<size,where)
    if (q.audio_lines?.length) {
      assert(q.audio_lines.every(line => filled(line.text)),where)
      audioPart = q.part
      remaining = /part[34]/.test(q.part) ? 3 : 1
    }
    if (/part[1-4]/.test(q.part)) assert(audioPart === q.part && remaining-- > 0,where)
    if (/part[67]/.test(q.part)) assert(filled(exam.passage?.content),where)
  }
}
const image = await readFile(new URL('assets/part1/p1_bicycles_railing.jpg',root))
for (const q of exams.flatMap(e=>e.questions).filter(q=>q.part==='part1')) {
  assert.equal(q.image_path,'assets/part1/p1_bicycles_railing.jpg')
  q.image_path = 'data:image/jpeg;base64,'+image.toString('base64')
}
const data = JSON.stringify({exams,sample}).replaceAll('<','\\u003c')
const output = new URL('ngan-hang-toeic.html',root)
await writeFile(output,template.replace('/*BANK*/',()=>data))
console.log(fileURLToPath(output),exams.length,'đề,',exams.flatMap(e=>e.questions).length,'câu +',sample.questions.length,'lời giải ETS')
