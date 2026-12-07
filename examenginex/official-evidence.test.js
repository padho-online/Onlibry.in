import assert from 'node:assert/strict';
import {officialMatch} from './official-evidence.js';
import {applyPdfReview} from './pdf-review.js';

const questions = [
  {id:'226895668074',text:'What is 1 plus 1?',options:[{id:'1',text:'1'},{id:'2',text:'2'}],correctOptionId:'2'}
];
const key = {year:2025,final:true,page:4,answers:[{questionId:questions[0].id,optionId:'2'}]};
const pattern = {year:2025,page:15,allCompulsory:true,questionCount:1,durationSeconds:3600,
  correct:5,incorrect:1,unanswered:0,scoreFloor:'none'};
const urls = {key:'https://issuer.example/key.pdf',pattern:'https://issuer.example/bulletin.pdf'};
const match = officialMatch(questions,[key,key],[pattern,pattern],urls);
assert.equal(match.key.reference,urls.key+'#page=4');
assert.equal(match.pattern.scoreFloor,'none');
assert.equal(officialMatch(questions,[key,{...key,page:5}],[pattern,pattern],urls),null);
assert.equal(officialMatch(questions,[key,key],[pattern,{...pattern,allCompulsory:false}],urls),null);
assert.equal(officialMatch([{...questions[0],id:'1'}],[key,key],[pattern,pattern],urls),null);
const multiple = {...key,answers:[{...key.answers[0],optionId:'1,2'}]};
assert.equal(officialMatch(questions,[multiple,multiple],[pattern,pattern],urls),null);
assert.equal(officialMatch(questions,[key,key],[pattern,{...pattern,year:2026}],urls),null);

const manifest = {method:'official-documents',questions:[{id:questions[0].id,options:['1','2'],answer:'2'}]};
const row = {id:questions[0].id,page:1,status:'verified',printedAnswerId:null};
const solver = {questions:[{id:questions[0].id,status:'unique',optionIds:['2']}]};
assert.equal(applyPdfReview(questions,{questions:[row],paperFlags:[]},manifest,[],solver).questions[0].reviewStatus,'approved');
assert.equal(applyPdfReview(questions,{questions:[{...row,printedAnswerId:'1'}],paperFlags:[]},manifest,[],solver).questions[0].reviewStatus,'pending');
console.log('Official evidence checks passed');
