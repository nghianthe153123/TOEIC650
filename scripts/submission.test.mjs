import test from 'node:test'
import assert from 'node:assert/strict'
import {formatPacket,parsePacket} from '../mcp-app/src/submission.js'

test('gói kết quả tạo ra thì đọc lại được đủ mã đề, mã lượt và lựa chọn',()=>{
  const exam = {exam_id:'T-01',attempt_id:'open-1',questions:[{num:1},{num:2},{num:3}]}
  const packet = formatPacket(exam,{1:{choice:'B',uncertain:false},2:{choice:'C',uncertain:true}})
  assert.equal(packet,'[CBT v2 T-01 #open-1] 1B 2C? 3_')
  assert.deepEqual(parsePacket(packet),{version:2,examId:'T-01',attemptId:'open-1',srsTerms:[],
    answers:{1:{choice:'B',uncertain:false},2:{choice:'C',uncertain:true},3:{choice:'',uncertain:false}}})
})

test('vẫn đọc được chuỗi CBT cũ',()=>{
  assert.deepEqual(parsePacket('[CBT DIAG-STAGE-1] 1B 2C? 3A(sai->D) | +SRS: tentative, despite'),
    {version:1,examId:'DIAG-STAGE-1',attemptId:null,srsTerms:['tentative','despite'],
      answers:{1:{choice:'B',uncertain:false},2:{choice:'C',uncertain:true},3:{choice:'A',uncertain:false}}})
})
