import test from 'node:test'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import grammar from '../assets/exams/grammar.json' with {type:'json'}
import reading from '../assets/exams/reading.json' with {type:'json'}
import listening from '../assets/exams/listening.json' with {type:'json'}
import photos from '../assets/exams/photos.json' with {type:'json'}
import newPhotos from '../assets/exams/photos_extra.json' with {type:'json'}
import registry from '../assets/part1/bank.json' with {type:'json'}
import sample from '../assets/exams/st05.json' with {type:'json'}
import profile from '../memory/learner_profile.json' with {type:'json'}
import target from '../assets/exams/target2_keys.json' with {type:'json'}
import responses from '../assets/exams/part2_extra.json' with {type:'json'}
import talks from '../assets/exams/talks_extra.json' with {type:'json'}
import sentences from '../assets/exams/part5_extra.json' with {type:'json'}
import texts from '../assets/exams/reading_extra.json' with {type:'json'}

test('Khóa Target TOEIC Second Edition đủ 6 đề và đúng giới hạn Part 2',()=>{
  assert.deepEqual(target.partEnds,[10,40,70,100,140,152,200])
  assert.equal(new Set(target.tests).size,6)
  for(const key of target.tests) assert.match(key,/^[ABCD]{10}[ABC]{30}[ABCD]{160}$/)
})

test('Gói mới đủ 216 câu, có bản dịch, giải thích, từ khóa và bài nghe',()=>{
  const extra = [...responses,...talks,...sentences,...texts]
  const qs = extra.flatMap(e=>e.questions)
  assert.equal(qs.length,216)
  for(const e of extra){
    assert.equal(new Set(e.questions.map(q=>q.part)).size,1)
    const part = e.questions[0].part
    if(/^part[34]$/.test(part)){
      assert.equal(e.questions.length,3)
      assert.ok(e.audio_script.length)
    }
    for(const q of e.questions){
      assert.ok([q.explanation_vi,q.full_sentence_vi,q.key_vocab?.term,q.key_vocab?.meaning,...q.options_vi].every(s=>s?.trim()),e.exam_id)
      if(part==='part2'){
        assert.equal(q.hide_option_text_until_submit,true)
        assert.deepEqual(q.audio_lines.slice(1).map(l=>l.text),q.options)
      }
    }
  }
})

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

test('Part 1 có 40 ảnh riêng kèm nguồn, lời đọc và một đáp án đúng theo kho ảnh',async()=>{
  const imgs=new Map(registry.images.map(img=>[img.file,img]))
  const qs=newPhotos.flatMap(e=>e.questions)
  assert.equal(qs.length,40)
  assert.equal(new Set(qs.map(q=>q.image_path)).size,40)
  const files=await Promise.all(qs.map(q=>readFile(new URL('../'+q.image_path,import.meta.url))))
  assert.equal(new Set(files.map(buf=>buf.toString('base64'))).size,40)
  for(const q of qs){
    const img=imgs.get(q.image_path)
    assert.equal(q.hide_option_text_until_submit,true)
    assert.deepEqual(q.audio_lines.map(l=>l.text),q.options)
    assert.match(img.credit.url,/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
    assert.ok(img.credit.author && img.credit.license)
    if(img.credit.license!=='Public domain')assert.match(img.credit.license_url,/^https:\/\/creativecommons\.org\//)
    assert.ok(q.key_vocab.term && q.key_vocab.meaning)
    for(const option of q.options){
      const expected=option[0]===q.answer?img.true_statements:img.trap_ideas
      assert.ok(expected.includes(option.slice(3)))
    }
  }
})

test('Đề theo band, không trùng nội dung, đúng nhãn kỹ năng',()=>{
  const seen = new Set()
  for(const sets of [grammar,reading,listening,photos,responses,talks,sentences,texts,newPhotos]){
    if(sets!==photos) assert.deepEqual([...new Set(sets.map(e=>e.questions[0].band))],[450,550,650,750])
    for(const exam of sets){
      for(const [i,q] of exam.questions.entries()){
        assert.equal(q.num,i+1)
        assert.ok(Object.hasOwn(profile.skill_tags,q.tag),q.tag)
        const id = JSON.stringify([exam.passage?.content,q.prompt,q.audio_lines?.[0]?.text,exam.audio_script?.[0]?.text,q.image_path])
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
