function delimited(text) {
  const separator = text.slice(0,text.search(/[\r\n]/) < 0 ? undefined : text.search(/[\r\n]/)).includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i=0;i<text.length;i++) {
    const character = text[i];
    if (character === '"') {
      if (quoted && text[i+1] === '"') { cell += '"'; i++; }
      else if (quoted || cell === '') quoted = !quoted;
      else cell += character;
    } else if (!quoted && character === separator) {
      row.push(cell);
      cell = '';
    } else if (!quoted && ['\n','\r'].includes(character)) {
      if (character === '\r' && text[i+1] === '\n') i++;
      rows.push([...row,cell]);
      row = [];
      cell = '';
    } else cell += character;
  }
  if (quoted) throw Error('An import cell has an unclosed quote');
  if (row.length || cell) rows.push([...row,cell]);
  return rows;
}

const headers = {
  'collection name':'name','collection type':'mode','type':'mode','file ids':'include_ids',
  'include tags':'include_tags','required tags':'required_tags','exclude tags':'exclude_tags',
  'match mode':'match_mode','published':'published','access':'access_filter'
};
const keyFor = value => headers[String(value).toLowerCase().trim()] || String(value).toLowerCase().trim().replace(/ +/g,'_');
const slugFor = name => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const enabled = value => ['1','yes','true','published'].includes(String(value).trim().toLowerCase());

export async function parseCollectionImport(text, file) {
  let rows;
  if (file?.name.toLowerCase().endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser');
    rows = await readSheet(file);
  } else {
    const value = (file ? await file.text() : text).replace(/^\uFEFF/,'').trim();
    if (!value) throw Error('Enter collection rows');
    rows = value.startsWith('[') ? JSON.parse(value) : delimited(value);
  }
  if (!Array.isArray(rows) || !rows.length) throw Error('Enter collection rows');
  if (Array.isArray(rows[0])) {
    const [head,...data] = rows;
    rows = data.filter(row => row.some(value => value !== null && value !== '')).map(row =>
      Object.fromEntries(head.map((column,i) => [keyFor(column),row[i] ?? ''])));
  }
  if (!rows.length || rows.length > 10) throw Error('Import between 1 and 10 collections per batch');
  return rows.map(input => {
    const row = Object.fromEntries(Object.entries(input).map(([key,value]) => [keyFor(key),value]));
    const name = String(row.name || '').trim();
    return {
      ...row,name,slug:String(row.slug || slugFor(name)),
      mode:String(row.mode || 'manual').toLowerCase(),
      match_mode:['or','any'].includes(String(row.match_mode).toLowerCase()) ? 'any' : 'all',
      published:enabled(row.published),featured:enabled(row.featured),pinned:enabled(row.pinned)
    };
  });
}
