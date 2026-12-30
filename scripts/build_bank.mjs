import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

const root = new URL('../',import.meta.url)
const read = path => readFile(new URL(path,root),'utf8')
const [template, bank, target, sample, ...sets] = await Promise.all([
  read('scripts/bank.template.html'),
  read('assets/part1/bank.json').then(JSON.parse),
  ...['target2_keys','st05','listening','grammar','reading','photos',
      'part2_extra','talks_extra','part5_extra','reading_extra','photos_extra'].map(name =>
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
  if (exam.audio_script) {
    audioPart = exam.questions[0].part
    assert(/^part[34]$/.test(audioPart) && exam.questions.length===3 && exam.audio_script.length &&
      exam.audio_script.every(line=>filled(line.text)),exam.exam_id)
    remaining = 3
  }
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
const photos = exams.flatMap(e=>e.questions).filter(q=>q.part==='part1')
const registry = new Map(bank.images.map(img=>[img.file,img]))
const files = [...new Set(photos.map(q=>q.image_path))]
const embedded = new Map(await Promise.all(files.map(async file=>{
  assert(registry.has(file) && /^assets\/part1\/[\w-]+\.jpg$/.test(file),file)
  const image = await readFile(new URL(file,root))
  assert.equal(image.readUInt16BE(),0xffd8,file)
  return [file,'data:image/jpeg;base64,'+image.toString('base64')]
})))
for(const q of photos){
  const photo=registry.get(q.image_path)
  if(photo.credit) q.credit=photo.credit
  q.image_path=embedded.get(q.image_path)
}
const data = JSON.stringify({exams,sample,target}).replaceAll('<','\\u003c')
const output = new URL('ngan-hang-toeic.html',root)
await writeFile(output,template.replace('/*BANK*/',()=>data))
console.log(fileURLToPath(output),exams.length,'đề,',exams.flatMap(e=>e.questions).length,'câu +',sample.questions.length,'lời giải ETS')
