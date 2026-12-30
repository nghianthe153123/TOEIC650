import test from 'node:test'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import grammar from '../assets/exams/grammar.json' with {type:'json'}
import reading from '../assets/exams/reading.json' with {type:'json'}
import listening from '../assets/exams/listening.json' with {type:'json'}
import photos from '../assets/exams/photos.json' with {type:'json'}
import sample from '../assets/exams/st05.json' with {type:'json'}
import profile from '../memory/learner_profile.json' with {type:'json'}

test('STUDY4 có 57 mã đề riêng, đúng thứ tự từng bộ',async()=>{
  const html = await readFile(new URL('bank.template.html',import.meta.url),'utf8')
  const links = [...html.matchAll(/href="https:\/\/study4\.com\/tests\/(\d+)\/([a-z0-9-]+)\/"/g)]
  assert.equal(links.length,57)
  assert.equal(new Set(links.map(m=>m[1])).size,57)
  for(const [i,link] of links.entries()){
    const series = i<40 ? 'toeic-lr-collection-'+(1+Math.floor(i/10)) : i<50 ? 'sample-toeic' : 'old-format-sample-toeic'
    assert.equal(link[2],series+'-test-'+(1+i%10))
  }
})

test('Đề theo band, không trùng nội dung, đúng nhãn kỹ năng',()=>{
  const seen = new Set()
  for(const sets of [grammar,reading,listening,photos]){
    if(sets!==photos) assert.deepEqual(sets.map(e=>e.questions[0].band),[450,550,650,750])
    for(const exam of sets){
      for(const [i,q] of exam.questions.entries()){
        assert.equal(q.num,i+1)
        assert.ok(Object.hasOwn(profile.skill_tags,q.tag),q.tag)
        const id = JSON.stringify([exam.passage?.content,q.prompt,q.audio_lines,q.image_path])
        assert.ok(!seen.has(id),exam.exam_id+' '+q.num)
        seen.add(id)
        assert.equal(q.options_vi.length,q.options.length)
        assert.equal(new Set(q.options.map(s=>s.slice(2).trim())).size,q.options.length)
        assert.ok(q.options['ABCD'.indexOf(q.answer)].startsWith(q.answer))
      }
    }
  }
})
test('ST-05 khớp số câu và khóa đáp án ETS',()=>{
  const keys = new Map(sample.questions.map(q=>[q.num,q.answer]))
  assert.equal(keys.size,60)
  for(const [start,key] of [[1,'AD'],[7,'ABAC'],[32,'BDAACDADCABC'],[71,'BBDABCDDBDBC'],
    [101,'DCDDB'],[131,'CADB'],[147,'ADBACCC'],[161,'ADBA'],[176,'ABDBD'],[196,'BDACA']]){
    for(const [i,letter] of [...key].entries())assert.equal(keys.get(start+i),letter,String(start+i))
  }
})
