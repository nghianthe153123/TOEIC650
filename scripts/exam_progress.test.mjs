import test from 'node:test'
import assert from 'node:assert/strict'
import {progressKey,takeProgress,applyProgress} from '../mcp-app/src/progress.js'

const fresh = () => ({answers:{},currentIndex:0,viewAllQuestions:false,showTranscript:false,
  submitted:false,submitSummary:null,elapsedSec:0,audioPlays:0,activeTab:'exam',toast:null})

test('khung đề dựng lại từ đầu khôi phục đúng bài đang làm và kết quả đã nộp',()=>{
  const before = {...fresh(),currentIndex:2,elapsedSec:95,audioPlays:1,submitted:true,showTranscript:true,
    answers:{1:{choice:'C',uncertain:true,struck:{A:true}},2:{choice:'A',uncertain:false,struck:{}}},
    submitSummary:{duplicate:false,autoSavedTerms:['swap']}}
  const stored = JSON.parse(JSON.stringify(takeProgress(before)))
  const after = fresh()
  applyProgress(after,stored)
  assert.deepEqual(after,before)
})

test('khôi phục không đổi tab đang mở',()=>{
  const stored = takeProgress({...fresh(),activeTab:'vault'})
  const after = {...fresh(),activeTab:'dashboard'}
  applyProgress(after,stored)
  assert.equal(after.activeTab,'dashboard')
})

test('mỗi lần mở đề có tiến độ riêng, đề cũ chưa có mã thì dùng mã đề',()=>{
  assert.equal(progressKey({exam_id:'L650-P3',attempt_id:'open-1'}),'open-1')
  assert.equal(progressKey({exam_id:'L650-P3'}),'L650-P3')
})
