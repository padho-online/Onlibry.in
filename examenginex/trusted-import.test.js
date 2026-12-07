import assert from 'node:assert/strict';
import {importExamSheet,spreadsheetId} from '../lib/exam-sheet-import.js';
import {approveExamQuestions,buildTrustedSheet,validateExamDraft} from './trusted-import.js';
import {gradePaper} from './scoring.js';

const id='1onlibry_staging_sheet_only';
const config=[
  [' ExamName ','ICET|2022'],[' Duration ','150'],['PositiveMark','1.25'],
  ['NegativeMark','-0.25'],['TotalQuestions','2'],['PassingPercent','45%'],['Instructions','3'],['Price','3'],
  ['Section 1 postive',''],['section 2 positive','0'],['section 3 positive',''],
  ['section 4 postive',''],['section 5 postive',''],['section 6 postive',''],
  ['Section 1 negative',''],['Section 2 negative','0'],['Section 3 negative',''],
  ['Section 4 negative',''],['Section 5 negative',''],['Section 6 negative','']
];
const header=['Question','Option A','Option B','Option C','Option D','Correct','Image'];
const questions=[
  header,
  ['ఒక సగం\n$\\frac{1}{2}$','1/2','3/4','4/5','2/5','A','https://res.cloudinary.com/onlibry/image/upload/question.png'],
  ['Choose the value','1','2','3','4','Option B','']
];
assert.equal(spreadsheetId('https://docs.google.com/spreadsheets/d/'+id+'/edit#gid=0'),id);
assert.equal(spreadsheetId('https://docs.google.com.evil.test/spreadsheets/d/'+id+'/edit'),null);
const originalFetch=globalThis.fetch;
try{
  let requests=0;
  globalThis.fetch=async(url,options)=>{
    requests++;
    assert.equal(url.hostname,'sheets.googleapis.com');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer test-authorized-google-token');
    const sheets=[['config',config],['exam data',questions]].map(([title,rows])=>({
      properties:{title},data:[{rowData:rows.map(row=>({values:row.map(formattedValue=>({formattedValue}))}))}]
    }));
    return Response.json({sheets});
  };
  const {draft,importErrors,validation}=await importExamSheet(id,{GOOGLE_SHEETS_ACCESS_TOKEN:'test-authorized-google-token'});
  assert.equal(requests,1,'Only Google Sheets is called');
  assert.deepEqual(importErrors,[]);
  assert.deepEqual(validation.errors,[]);
  assert.equal(validation.images,1);
  assert.equal(draft.title,'ICET|2022');
  assert.equal(draft.durationSeconds,9000);
  assert.equal(draft.scheme.metadata.instructions,'3');
  assert.equal(draft.scheme.metadata.passingPercent,45);
  assert.equal(draft.scheme.metadata.price,3);
  assert.equal(draft.free,true);
  assert.equal(draft.questions[0].text,questions[1][0]);
  assert.equal(draft.questions[0].options[0].text,'1/2');
  assert.equal(draft.questions[0].sourceAsset,'https://res.cloudinary.com/onlibry/image/upload/question.png');
  assert.equal(draft.questions[1].correctOptionId,'2');
  const flagged={...draft,questions:draft.questions.map(q=>({...q,conflicts:['Old key mismatch'],reviewFlags:['Obsolete review'],reviewStatus:'pending'}))};
  const approved=approveExamQuestions(flagged);
  assert.ok(approved.questions.every(q=>q.reviewStatus==='approved'&&!q.conflicts&&!q.reviewFlags));
  assert.deepEqual(approved.questions.map(q=>q.correctOptionId),draft.questions.map(q=>q.correctOptionId));
  assert.throws(()=>approveExamQuestions({...draft,questions:draft.questions.map(q=>({...q,correctOptionId:'missing'}))}),/Invalid answer mapping/);

  assert.deepEqual(draft.scheme.sections.map(s=>s.id),['general']);
  assert.deepEqual(draft.scheme.metadata.sectionRules['1'],{});
  assert.deepEqual(draft.scheme.metadata.sectionRules['2'],{correct:0,incorrect:0});
  assert.equal(draft.scheme.default.incorrect,0.25);
  assert.match(validateExamDraft({...draft,expectedQuestions:200}).errors.join(' '),/count/i);
  const withSections=questions.map((row,index)=>[...row,['Section','1','2'][index]]);
  const assigned=buildTrustedSheet(config,withSections,'sectioned').draft;
  assert.equal(gradePaper(assigned.scheme,assigned.questions,{'1':'1','2':'2'}).score,1.25);
  assert.equal(gradePaper(assigned.scheme,assigned.questions,{'1':'1','2':'1'}).score,1.25);
  const invalid=buildTrustedSheet(config,[header,['Question','α','α','β','γ','α','embedded-image']], 'invalid').draft;
  assert.match(validateExamDraft(invalid).errors.join(' '),/image.*correct answer/i);
  const withFormula=buildTrustedSheet(config,[header,[...questions[1].slice(0,6),'=IMAGE("https://example.test/image.png",1)'],questions[2]],'formula').draft;
  assert.equal(withFormula.questions[0].sourceAsset,'https://example.test/image.png');
}finally{
  globalThis.fetch=originalFetch;
}
console.log('Trusted sheet import passed');
