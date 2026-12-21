import { useMemo, useState } from 'react';
import { layoutAt, validateBanner } from './model';
import { checkSourceSize, download, exportHtml, importHtml } from './formats';
import { Banner } from './Banner';

function highlighted(text, mode) {
  const tokens = mode === 'JSON' ? /("(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?)/g
    : /(<\/?[\w-]+|\bdata-[\w-]+=|&(?:amp|quot|lt|gt|#39);|\/?>)/g;
  return text.split(tokens).map((part, i) => i % 2 ? <span key={i} className={part.trimEnd().endsWith(':') ? 'hs-code-key' : 'hs-code-token'}>{part}</span> : part);
}

export default function SourceEditor({ mode, banner, apply, notify, device, sources, variables }) {
  const serialize = value => mode === 'JSON' ? JSON.stringify(value, null, 2) : exportHtml(value);
  const [code, setCode] = useState(() => serialize(banner));
  const [diagnostic, setDiagnostic] = useState('');
  const parsed = useMemo(() => {
    try { return { value: mode === 'JSON' ? validateBanner(JSON.parse(code)) : importHtml(code) }; }
    catch (error) { return { error: error.message }; }
  }, [mode, code]);
  const extension = mode.toLowerCase();
  return <div className="hs-source-editor">
    <div className="hs-actions">
      <button type="button" disabled={!parsed.value} onClick={() => { apply(parsed.value); setDiagnostic('Applied to the visual draft'); }}>Apply {mode} to draft</button>
      <button type="button" disabled={!parsed.value} onClick={() => setCode(serialize(parsed.value))}>Format {mode}</button>
      <button type="button" onClick={() => navigator.clipboard.writeText(code).then(() => setDiagnostic('Copied')).catch(error => notify(error.message))}>Copy source</button>
      <button type="button" onClick={() => download('banner.' + extension, code, 'text/' + extension)}>Export {mode}</button>
      <label className="hs-file">Import {mode}<input type="file" accept={mode === 'JSON' ? '.json,application/json' : '.html,text/html'} onChange={async event => {
        const file = event.currentTarget.files[0];
        if (!file) return;
        try {
          checkSourceSize(file.size, mode);
          setCode(await file.text());
          setDiagnostic('');
        } catch (error) { setDiagnostic(error.message); }
      }} /></label>
    </div>
    {mode === 'HTML' && <p>Use the exported article structure. Only supported elements, attributes and rich-text runs can be converted.</p>}
    <div className="hs-code">
      <pre aria-hidden="true">{highlighted(code, mode)}{'\n'}</pre>
      <textarea aria-label={mode + ' source code'} spellCheck={false} value={code} onChange={event => { setCode(event.target.value); setDiagnostic(''); }}
        onScroll={event => { const pre = event.currentTarget.previousSibling; pre.scrollTop = event.currentTarget.scrollTop; pre.scrollLeft = event.currentTarget.scrollLeft; }} />
    </div>
    <p role="status">{parsed.error ? parsed.error + ' Check the named field against the handbook schema or export a fresh example.' : diagnostic || 'Source is valid'}</p>
    {parsed.value && <div className="hs-template-preview" style={{ '--hs-preview-width': '640px' }}>
      <Banner banner={parsed.value} layout={layoutAt(parsed.value, device)} editor sources={sources} variables={variables} />
    </div>}
  </div>;
}
