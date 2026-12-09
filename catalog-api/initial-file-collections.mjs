// Candidate rules. The release preview confirms actual member counts before
// publishing clear matches. Abbreviations and contextual groups remain drafts.
const groups = {
  'Competitive Exams': [
    ['All Competitive Exams','Competitive Exam,Competitive Exams'],['CPGET','CPGET'],
    ['TG ICET','TG ICET,TS ICET'],['Previous Year Question Papers','PYQ,Previous Year Question Papers']
  ],
  'University & Courses': [
    ['MSc','MSc'],['MA','MA'],['BTech','BTech'],['MBA','MBA'],['JNTUH','JNTUH'],
    ['Masters','Masters'],['ECE','ECE'],['TU','TU'],['MLibSC','MLibSC'],['MPEd','MPEd']
  ],
  'Semester Collections': [
    ['R24 Year 1 Semester 2','R24,Year 1,Semester 2'],['ECE Year 2 Semester 1','ECE,Year 2,Semester 1'],
    ['BTech Year 1 Semester 1','BTech,Year 1,Semester 1'],['BTech Year 1 Semester 2','BTech,Year 1,Semester 2'],
    ['BTech Year 2 Semester 1','BTech,Year 2,Semester 1']
  ],
  'Subject Collections': [
    ['HRM','HRM'],['PTSP','PTSP'],['Applied Physics','Applied Physics'],['Urdu','Urdu'],
    ['DSD','DSD'],['C Programming','C Programming,C Language'],['BRM','BRM'],['FM','FM'],
    ['AIHCA','AIHCA'],['BEE','BEE'],['BLE','BLE'],['ED','ED'],['EDC','EDC'],['MM','MM'],['SS','SS']
  ],
  'Study Resources': [['Notes Collection','Notes,Class Notes']]
};
const publishedCandidates = new Set([
  'All Competitive Exams','CPGET','TG ICET','Previous Year Question Papers',
  'MSc','MA','BTech','MBA','JNTUH','Applied Physics','Urdu','C Programming','Notes Collection'
]);
const any = new Set(['All Competitive Exams','TG ICET','Previous Year Question Papers','C Programming','Notes Collection']);
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
export const candidates = Object.entries(groups).flatMap(([category,entries]) =>
  entries.map(([name,include_tags],position) => ({
    name,slug:slug(name),category,mode:'dynamic',include_tags,position,
    match_mode:any.has(name)?'any':'all',publishCandidate:publishedCandidates.has(name),
    featured:['CPGET','Previous Year Question Papers','Notes Collection'].includes(name)
  })));
export const suggestions = [
  ['CPGET MSc','CPGET,MSc'],['CPGET MA','CPGET,MA'],['CPGET Mathematics','CPGET,Mathematics'],
  ['CPGET Psychology','CPGET,Psychology'],['JNTUH BTech R18','JNTUH,BTech,R18'],
  ['MBA HRM','MBA,HRM'],['ECE Notes','ECE,Notes']
].map(([name,include_tags]) => ({
  name,slug:slug(name),category:name.startsWith('CPGET')?'Competitive Exams':'Study Resources',
  mode:'dynamic',match_mode:'all',include_tags
}));
