import React, { useEffect, useRef, useState } from 'react';
import { Jodit } from 'jodit';
import DOMPurify from 'dompurify';
import { Check, Code, Eraser, Highlighter, List, ListOrdered, Quote } from 'lucide-react';
import 'jodit/es2021/jodit.min.css';

const RICH_TAGS = ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'code', 'mark'];
const HTML_TAGS = [
  ...RICH_TAGS,
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'h4', 'h5', 'hr',
];
const HTML_ONLY_RE = /<\s*(?:ul|ol|li|dl|dt|dd|blockquote|pre|h4|h5|hr)\b/i;

function sanitizeBookHtml(raw, mode = 'html') {
  const normalized = String(raw ?? '')
    .replace(/<h[1-3]\b[^>]*>/gi, '<h4>')
    .replace(/<\/h[1-3]>/gi, '</h4>')
    .replace(/<h6\b[^>]*>/gi, '<h5>')
    .replace(/<\/h6>/gi, '</h5>');
  return DOMPurify.sanitize(normalized, {
    ALLOWED_TAGS: mode === 'rich-text' ? RICH_TAGS : HTML_TAGS,
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  }).trim();
}

export default function BookRichEditor({
  value = '',
  mode = 'html',
  onChange,
  onUpgradeToHtml,
  placeholder = 'Write formatted content here...',
  height = 280,
}) {
  const host = useRef(null);
  const instance = useRef(null);
  const latest = useRef(value);
  const emitted = useRef(value);
  const applying = useRef(false);
  const callbacks = useRef({ onChange, onUpgradeToHtml });
  callbacks.current = { onChange, onUpgradeToHtml };

  const [sourceMode, setSourceMode] = useState(false);
  const [sourceHtml, setSourceHtml] = useState(value);
  const sourceRef = useRef(false);
  const sourceValue = useRef(value);

  const emitCleaned = rawHtml => {
    const hasHtmlOnly = HTML_ONLY_RE.test(rawHtml);
    if (mode === 'rich-text' && hasHtmlOnly && callbacks.current.onUpgradeToHtml) {
      const upgraded = sanitizeBookHtml(rawHtml, 'html');
      latest.current = upgraded;
      emitted.current = upgraded;
      callbacks.current.onUpgradeToHtml(upgraded);
      return;
    }
    const clean = sanitizeBookHtml(rawHtml, mode);
    latest.current = clean;
    emitted.current = clean;
    callbacks.current.onChange?.(clean);
  };

  useEffect(() => {
    if (!host.current) return;
    const editor = Jodit.make(host.current, {
      height,
      minHeight: 180,
      width: '100%',
      theme: 'default',
      placeholder,
      toolbarAdaptive: false,
      toolbarButtonSize: 'small',
      buttons: ['undo', 'redo', 'bold', 'italic', 'underline', 'strikethrough', 'superscript', 'subscript', 'paragraph', 'ul', 'ol', 'outdent', 'indent', 'hr', 'eraser', 'fullsize'],
      toolbarSticky: false,
      spellcheck: true,
      showCharsCounter: true,
      showWordsCounter: true,
      showXPathInStatusbar: false,
      enter: 'p',
      useNativeTooltip: true,
      allowResizeX: false,
      allowResizeY: true,
      askBeforePasteHTML: false,
      askBeforePasteFromWord: false,
    });
    instance.current = editor;

    applying.current = true;
    const initial = sanitizeBookHtml(latest.current, mode);
    editor.value = initial;
    latest.current = editor.value;
    applying.current = false;

    const handleChange = () => {
      if (applying.current) return;
      emitCleaned(editor.value);
    };
    editor.events.on('change', handleChange);

    return () => {
      editor.events.off('change', handleChange);
      editor.destruct();
      instance.current = null;
    };
  }, [mode, height, placeholder]);

  useEffect(() => {
    if (!instance.current || value === emitted.current || value === latest.current) return;
    applying.current = true;
    const clean = sanitizeBookHtml(value, mode);
    instance.current.value = clean;
    latest.current = clean;
    emitted.current = value;
    setSourceHtml(clean);
    sourceValue.current = clean;
    applying.current = false;
  }, [value, mode]);

  const runCommand = (cmd, arg) => {
    const ed = instance.current;
    if (!ed) return;
    ed.editor.focus();
    if (cmd === 'insertUnorderedList' || cmd === 'insertOrderedList') {
      ed.execCommand(cmd);
    } else if (cmd === 'formatBlock') {
      ed.execCommand('formatBlock', false, arg);
    } else {
      ed.editor.ownerDocument.execCommand(cmd, false, arg);
    }
    ed.synchronizeValues();
    emitCleaned(ed.value);
  };

  const wrapSelection = (tag) => {
    const ed = instance.current;
    if (!ed) return;
    ed.editor.focus();
    const doc = ed.editor.ownerDocument;
    const sel = doc.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!ed.editor.contains(range.commonAncestorContainer)) return;
    const el = doc.createElement(tag);
    el.textContent = range.toString() || tag;
    range.deleteContents();
    range.insertNode(el);
    range.setStartAfter(el);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    ed.synchronizeValues();
    emitCleaned(ed.value);
  };

  const toggleSource = () => {
    const ed = instance.current;
    if (!ed) return;
    if (!sourceRef.current) {
      const current = sanitizeBookHtml(ed.value, mode);
      sourceValue.current = current;
      setSourceHtml(current);
      sourceRef.current = true;
      setSourceMode(true);
    } else {
      const targetMode = HTML_ONLY_RE.test(sourceValue.current) ? 'html' : mode;
      const clean = sanitizeBookHtml(sourceValue.current, targetMode);
      sourceRef.current = false;
      setSourceMode(false);
      applying.current = true;
      ed.value = clean;
      applying.current = false;
      emitCleaned(clean);
    }
  };

  const editSource = next => {
    sourceValue.current = next;
    setSourceHtml(next);
    latest.current = next;
    emitted.current = next;
    if (mode === 'rich-text' && HTML_ONLY_RE.test(next) && callbacks.current.onUpgradeToHtml) {
      callbacks.current.onUpgradeToHtml(sanitizeBookHtml(next, 'html'));
    } else {
      callbacks.current.onChange?.(next);
    }
  };

  return (
    <div className="books-rich-editor">
      <div className="books-rich-tools" role="group" aria-label="Visual formatting tools">
        <button
          type="button"
          title={sourceMode ? 'Apply HTML & return to visual editor' : 'Edit HTML source'}
          aria-pressed={sourceMode}
          onClick={toggleSource}
        >
          {sourceMode ? <Check size={15} /> : <Code size={15} />}
          <span>{sourceMode ? 'Visual' : 'HTML'}</span>
        </button>

        {!sourceMode && (
          <>
            <button type="button" title="Highlight (<mark>)" onMouseDown={e => e.preventDefault()} onClick={() => wrapSelection('mark')}>
              <Highlighter size={15} /><span>Highlight</span>
            </button>
            <button type="button" title="Inline code (<code>)" onMouseDown={e => e.preventDefault()} onClick={() => wrapSelection('code')}>
              <Code size={15} /><span>Code</span>
            </button>
            <button type="button" title="Bullet list" onMouseDown={e => e.preventDefault()} onClick={() => runCommand('insertUnorderedList')}>
              <List size={15} /><span>Bullets</span>
            </button>
            <button type="button" title="Numbered list" onMouseDown={e => e.preventDefault()} onClick={() => runCommand('insertOrderedList')}>
              <ListOrdered size={15} /><span>Numbering</span>
            </button>
            <button type="button" title="Blockquote" onMouseDown={e => e.preventDefault()} onClick={() => runCommand('formatBlock', 'blockquote')}>
              <Quote size={15} /><span>Quote</span>
            </button>
            <button type="button" title="Subheading (H4)" onMouseDown={e => e.preventDefault()} onClick={() => runCommand('formatBlock', 'h4')}>
              <strong>H4</strong>
            </button>
            <button type="button" title="Clear formatting" onMouseDown={e => e.preventDefault()} onClick={() => runCommand('removeFormat')}>
              <Eraser size={15} />
            </button>
          </>
        )}
      </div>

      <div style={{ display: sourceMode ? 'none' : undefined }}>
        <textarea ref={host} aria-label="Rich visual editor" />
      </div>

      {sourceMode && (
        <textarea
          aria-label="Block HTML source"
          className="books-json"
          style={{ minHeight: height }}
          value={sourceHtml}
          onChange={e => editSource(e.target.value)}
          spellCheck={false}
        />
      )}
    </div>
  );
}
