const marks=new Intl.NumberFormat(undefined,{maximumFractionDigits:4});

export default function SectionMarks({sections}){
  if(!sections?.length)return null;
  return <section className="rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="section-marks-heading">
    <h2 id="section-marks-heading" className="mb-3 text-base font-semibold">Section-wise marks</h2>
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="border-b bg-gray-50 text-gray-700">
          <tr>{['Section','Correct','Incorrect','Unanswered','Earned','Deductions','Net / maximum'].map(label=>
            <th key={label} scope="col" className="px-2 py-2 font-medium">{label}</th>)}</tr>
        </thead>
        <tbody>
          {sections.map(section=><tr key={section.id} className="border-b last:border-0">
            <th scope="row" className="min-w-28 px-2 py-2">{section.title}</th>
            {[section.correct,section.incorrect,section.unanswered,section.earnedMarks,section.deductions].map((value,index)=>
              <td key={index} className="px-2 py-2">{marks.format(value)}</td>)}
            <td className="whitespace-nowrap px-2 py-2 font-semibold">{marks.format(section.netMarks)} / {marks.format(section.maxMarks)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}
