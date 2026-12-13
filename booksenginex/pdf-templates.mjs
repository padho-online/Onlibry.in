export const pdfTemplates = {
  textbook: { label: 'Textbook', accent: '#163b51', font: 'Georgia, serif' },
  'study-notes': { label: 'Study notes', accent: '#14664d', font: 'Arial, sans-serif' },
  'exam-practice': { label: 'Exam practice', accent: '#624c75', font: 'Arial, sans-serif' },
};

export const pdfVariables = ['title', 'category', 'slug', 'version', 'date', 'author', 'language', 'edition', 'page', 'pages'];

export function validPdfTemplateText(value) {
  const remainder = value.replace(/\{\{([a-z]+)\}\}/g, (match, name) => pdfVariables.includes(name) ? '' : match);
  return !remainder.includes('{{') && !remainder.includes('}}');
}
