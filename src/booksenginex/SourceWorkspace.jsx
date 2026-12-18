import React, { useRef, useState } from 'react';
import { answerToSource, bookToSource, downloadSource, nodeToSource, sourceFormat } from './authoring';
import schema from '../../booksenginex/content.schema.json';
import sample from '../../docs/booksenginex/sample-content.json';
import { columns } from '../../booksenginex/import.mjs';
import {
  applyAllSafeFixes,
  diagnoseJsonSyntaxError,
  inspectAndNormalizeHtmlSource,
  lineRangeOffsets,
  offsetToLineCol,
  repairJsonText,
  stripCodeFences,
  validateContentDiagnostics,
} from '../../booksenginex/smart-validator.mjs';
import { contentToHtml, htmlToContent, isStructuredBookHtml, scopedContentFromHtml } from './html';
import ValidationPanel from './ValidationPanel';

const sampleBook = { title: 'Algebra practice', slug: 'algebra-practice', content: sample };
const unit = sample.units[0];
const topic = unit.topics[0];
const question = topic.blocks.find(block => block.type === 'question') ??
  { id: 'practice-1', type: 'question', text: 'Solve 2x = 8.', answer: 'x = 4.' };
const mcq = { id: 'practice-2', type: 'mcq', text: 'What is 3²?', options: ['6', '9'], correct: 1 };
const richAnswer = [{ id: 'answer-1', type: 'equation', text: 'x=8/2=4' }];

export function SourceExamples({ format }) {
  const [example, setExample] = useState('book');
  const values = { chapter: ['chapter', unit], topic: ['topic', topic], question: ['question', question],
    mcq: ['question', mcq], questions: ['blocks', [question, mcq]] };
  const output = example === 'book' ? bookToSource(sampleBook, format) : example === 'spreadsheet' ? columns.join(',') :
    example === 'answer' ? answerToSource({ answer: 'Divide both sides by 2.', answerBlocks: richAnswer }, format) :
    nodeToSource(values[example][1], values[example][0], format);
  return <details className="books-source-examples">
    <summary>Examples &amp; schema</summary>
    <div className="books-actions">
      <select aria-label="Source example" value={example} onChange={event => setExample(event.target.value)}>
        {Object.entries({ book: 'Complete book', chapter: 'Chapter', topic: 'Topic', question: 'Question', mcq: 'Multiple choice',
          answer: 'Rich answer', questions: 'Question set', spreadsheet: 'Excel / CSV columns' }).map(([key, label]) =>
          <option key={key} value={key}>{label}</option>)}
      </select>
      <button type="button" onClick={() => downloadSource(JSON.stringify(schema, null, 2), 'book-content.schema', 'json')}>Download schema</button>
    </div>
    <textarea aria-label="Copyable source example" readOnly value={output} rows={6} />
  </details>;
}

function wrapScopedObject(obj, scope) {
  if (!obj || typeof obj !== 'object') return { wrapped: obj, unwrap: v => v, scopedKind: null };
  if (scope === 'book' || (!Array.isArray(obj) && (obj.content !== undefined || Array.isArray(obj.units)))) {
    return { wrapped: obj, unwrap: v => v, scopedKind: null };
  }
  if (scope === 'chapter' && !Array.isArray(obj)) {
    return {
      wrapped: { schemaVersion: 1, bookType: 'textbook', units: [obj] },
      unwrap: v => v.units?.[0] ?? obj,
      scopedKind: 'chapter',
    };
  }
  if (scope === 'topic' && !Array.isArray(obj)) {
    return {
      wrapped: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'scope-unit', title: 'Chapter', topics: [obj] }] },
      unwrap: v => v.units?.[0]?.topics?.[0] ?? obj,
      scopedKind: 'topic',
    };
  }
  if ((scope === 'question' || scope === 'answer') && !Array.isArray(obj)) {
    if (scope === 'answer' || (!('type' in obj) && ('answer' in obj || 'answerBlocks' in obj))) {
      return {
        wrapped: {
          schemaVersion: 1,
          bookType: 'textbook',
          units: [{ id: 'scope-unit', title: 'Chapter', topics: [{ id: 'scope-topic', title: 'Topic', blocks: [{ id: 'scope-q', type: 'question', text: 'Question', ...obj }] }] }],
        },
        unwrap: v => {
          const b = v.units?.[0]?.topics?.[0]?.blocks?.[0] ?? obj;
          return { ...('answer' in b ? { answer: b.answer } : {}), ...('answerBlocks' in b ? { answerBlocks: b.answerBlocks } : {}) };
        },
        scopedKind: 'answer',
      };
    }
    return {
      wrapped: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'scope-unit', title: 'Chapter', topics: [{ id: 'scope-topic', title: 'Topic', blocks: [obj] }] }] },
      unwrap: v => v.units?.[0]?.topics?.[0]?.blocks?.[0] ?? obj,
      scopedKind: 'question',
    };
  }
  if (scope === 'blocks' && Array.isArray(obj)) {
    return {
      wrapped: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'scope-unit', title: 'Chapter', topics: [{ id: 'scope-topic', title: 'Topic', blocks: obj }] }] },
      unwrap: v => v.units?.[0]?.topics?.[0]?.blocks ?? obj,
      scopedKind: 'blocks',
    };
  }
  return { wrapped: obj, unwrap: v => v, scopedKind: null };
}

function parseScopedStructuredHtml(htmlSource, scope) {
  if (scope === 'book') {
    let metadata;
    const content = htmlToContent(htmlSource, value => { metadata = value; });
    return {
      parsed: metadata ? { ...metadata, content } : content,
      serialize: value => {
        if (!value.content) return contentToHtml(value);
        const { content, ...bookMetadata } = value;
        return contentToHtml(content, bookMetadata);
      },
    };
  }
  const node = scopedContentFromHtml(htmlSource, scope);
  const { wrapped, unwrap } = wrapScopedObject(node, scope);
  return { parsed: wrapped, serialize: value => nodeToSource(unwrap(value), scope, 'html') };
}

function htmlParseIssue(source, problem, context) {
  const { offset, length, tag, blockId = context.blockId, unitName = context.unitName, topicName = context.topicName,
    questionNumber = context.questionNumber, questionId = context.questionId } = problem;
  const { line, column } = offset === undefined
    ? { line: problem.line ?? 1, column: problem.column ?? 1 } : offsetToLineCol(source, offset);
  const start = offset ?? lineRangeOffsets(source, line).start + column - 1;
  const location = [unitName, topicName, questionId && ('Question ' + (questionNumber || questionId)),
    blockId && blockId !== questionId && ('Block ' + blockId), tag && '<' + tag + '>'].filter(Boolean).join(' → ');
  return {
    id: 'html-structure', code: 'HTML_STRUCTURE_ERROR', name: problem.message,
    severity: 'error', category: 'structure', line, column, start, end: Math.min(source.length, start + (length ?? 1)),
    path: tag || 'html', location: location || 'HTML source', blockId, unitName, topicName, questionNumber,
    explanation: problem.message, suggestion: 'Check the indicated element or load the source example for this scope.',
    autoFixable: false,
  };
}

const htmlSourceFixes = new Set(['strip-fence', 'strip-html-comments', 'decode-named-entities', 'escape-ampersands',
  'strip-extra-attrs', 'normalize-table-tags', 'escape-svg', 'escape-nested-p', 'insert-missing-p', 'alias-block-type',
  'restore-expected-id', 'repair-unsupported-markup', 'generate-missing-id']);

export default function SourceWorkspace({
  format,
  value,
  change,
  parse,
  serialize,
  apply,
  preview,
  name,
  onPaste,
  importing = false,
  existingBook = null,
  expectedId = null,
  scope = 'book',
  operation = 'replace',
  sourceContext = {},
}) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [candidate, setCandidate] = useState(null);
  const [validationMode, setValidationMode] = useState('smart');
  const [report, setReport] = useState(null);
  const [activeLine, setActiveLine] = useState(null);
  const [fixHistory, setFixHistory] = useState([]);
  const [originalSource, setOriginalSource] = useState(null);
  const [diffPreview, setDiffPreview] = useState(null);
  const lines = useRef(null);
  const textareaRef = useRef(null);

  const update = nextValue => {
    setError('');
    setMessage('');
    setCandidate(null);
    setActiveLine(null);
    change(nextValue);
  };

  function runDiagnostics(sourceText, modeOverride = validationMode) {
    const activeFormat = sourceFormat(sourceText) ?? format;
    const raw = sourceText || '';
    const extraIssues = [];

    if (!raw.trim()) {
      const emptyReport = {
        valid: false,
        strictValid: false,
        mode: modeOverride,
        status: 'invalid',
        summary: { errors: 1, warnings: 0, formatting: 0, autoFixable: 0, manualReview: 1 },
        usage: null,
        issues: [{
          id: 'empty-source',
          code: 'EMPTY_SOURCE',
          name: 'Empty source',
          severity: 'error',
          category: 'syntax',
          line: 1,
          column: 1,
          start: 0,
          end: 0,
          path: 'source',
          location: 'Editor',
          current: '(empty)',
          expected: `${activeFormat.toUpperCase()} content`,
          explanation: 'Paste or upload book content before validating.',
          suggestion: 'Paste valid JSON or HTML, or load an example below.',
          autoFixable: false,
        }],
        strictError: 'Empty source',
      };
      setReport(emptyReport);
      return emptyReport;
    }

    if (activeFormat === 'json') {
      const fenced = stripCodeFences(raw);
      if (fenced.changed) {
        extraIssues.push({
          id: 'json-code-fence',
          code: 'CODE_FENCE',
          name: 'Markdown code fence around JSON',
          severity: 'warning',
          category: 'formatting',
          line: 1,
          column: 1,
          start: 0,
          end: Math.min(raw.length, 20),
          path: 'source',
          location: 'JSON wrapper',
          current: '```json ... ```',
          expected: 'Raw JSON without code fences',
          explanation: 'AI tools often wrap JSON in triple-backtick code fences.',
          suggestion: 'Remove the surrounding ``` code fences.',
          autoFixable: true,
          fixKind: 'repair-json',
        });
      }

      let parsedObj;
      const toParse = fenced.changed ? fenced.text : raw;
      try {
        parsedObj = JSON.parse(toParse);
      } catch (err) {
        if (modeOverride === 'strict') {
          const diag = diagnoseJsonSyntaxError(toParse, err);
          diag.autoFixable = false;
          const strictReport = {
            valid: false,
            strictValid: false,
            mode: modeOverride,
            status: 'invalid',
            summary: { errors: 1, warnings: 0, formatting: 0, autoFixable: 0, manualReview: 1 },
            usage: null,
            issues: [diag],
            strictError: diag.explanation,
          };
          setReport(strictReport);
          return strictReport;
        }
        const repaired = repairJsonText(raw);
        if (!repaired.valid) {
          const diag = repaired.error || diagnoseJsonSyntaxError(toParse, err);
          const brokenReport = {
            valid: false,
            strictValid: false,
            mode: modeOverride,
            status: 'invalid',
            summary: { errors: 1, warnings: extraIssues.length, formatting: extraIssues.length, autoFixable: 0, manualReview: 1 },
            usage: null,
            issues: [...extraIssues, diag],
            strictError: diag.explanation,
          };
          setReport(brokenReport);
          return brokenReport;
        }
        try {
          parsedObj = JSON.parse(repaired.text);
          repaired.fixes.forEach((f, idx) => {
            extraIssues.push({
              id: `json-repair-${idx}-${f.code}`,
              code: f.code,
              name: f.message,
              severity: 'warning',
              category: 'syntax',
              line: 1,
              column: 1,
              start: 0,
              end: 0,
              path: 'source',
              location: 'JSON syntax',
              current: 'Recoverable JSON syntax issue',
              expected: 'Strict RFC 8259 JSON',
              explanation: f.message,
              suggestion: 'Click Fix All Safe Issues to apply this syntax repair.',
              autoFixable: true,
              fixKind: 'repair-json',
            });
          });
        } catch (err2) {
          const diag = diagnoseJsonSyntaxError(repaired.text, err2);
          const brokenReport = {
            valid: false,
            strictValid: false,
            mode: modeOverride,
            status: 'invalid',
            summary: { errors: 1, warnings: 0, formatting: 0, autoFixable: 0, manualReview: 1 },
            usage: null,
            issues: [diag],
            strictError: diag.explanation,
          };
          setReport(brokenReport);
          return brokenReport;
        }
      }

      const { wrapped } = wrapScopedObject(parsedObj, scope);
      const diagReport = validateContentDiagnostics(wrapped, {
        mode: modeOverride,
        existingBook,
        expectedId,
        scope,
        sourceText: raw,
        format: 'json',
        operation,
        extraIssues,
      });
      setReport(diagReport);
      return diagReport;
    }

    const structured = isStructuredBookHtml(stripCodeFences(raw).text);
    let inspected = { source: raw, issues: [] };
    if (structured) {
      let parsedScoped;
      try {
        parsedScoped = parseScopedStructuredHtml(raw, scope);
      } catch (problem) {
        inspected = inspectAndNormalizeHtmlSource(raw, { expectedId, scope });
        const parseIssue = htmlParseIssue(raw, problem, sourceContext);
        if (problem.blockId) {
          inspected.issues = inspected.issues.map(issue => issue.blockId !== problem.blockId ? issue : {
            ...issue, unitName: parseIssue.unitName, topicName: parseIssue.topicName, questionNumber: parseIssue.questionNumber,
          });
        }
        if (modeOverride !== 'strict' && inspected.source !== raw) {
          try { parsedScoped = parseScopedStructuredHtml(inspected.source, scope); } catch { /* report the original source location */ }
        }
        if (!parsedScoped && !inspected.issues.some(issue => issue.category === 'security' ||
            (problem.blockId && issue.blockId === problem.blockId && !issue.autoFixable))) {
          inspected.issues.push(parseIssue);
        }
      }
      if (parsedScoped) {
        const diagReport = validateContentDiagnostics(parsedScoped.parsed, {
          mode: modeOverride, existingBook, expectedId, scope, sourceText: raw,
          format: 'html', operation, extraIssues: inspected.issues,
        });
        setReport(diagReport);
        return diagReport;
      }
    } else {
      inspected = inspectAndNormalizeHtmlSource(raw, { expectedId, scope });
    }
    if (!structured && inspected.issues.length === 0) {
      // Ordinary HTML article fragment — validate via existing parse()
      try {
        parse(raw);
        const okReport = {
          valid: true,
          strictValid: true,
          mode: modeOverride,
          status: 'valid',
          summary: { errors: 0, warnings: 0, formatting: 0, autoFixable: 0, manualReview: 0 },
          usage: {
            contentBytes: new TextEncoder().encode(raw).byteLength,
            maxContentBytes: 1000 * 1024,
            sourceBytes: new TextEncoder().encode(raw).byteLength,
            maxSourceBytes: 3 * 1024 * 1024,
            units: 0, maxUnits: 100,
            maxTopicsInUnit: 0, maxTopics: 100,
            maxBlocksInTopic: 0, maxBlocks: 150,
            maxAnswerBlocksInQuestion: 0, maxAnswerBlocks: 20,
          },
          issues: [],
          strictError: null,
        };
        setReport(okReport);
        return okReport;
      } catch (err) {
        inspected.issues.push({
          id: 'html-plain-error',
          code: 'HTML_PLAIN_ERROR',
          name: err.message,
          severity: 'error',
          category: 'structure',
          line: 1,
          column: 1,
          start: 0,
          end: 0,
          path: 'html',
          location: 'HTML source',
          current: '(unreadable HTML)',
          expected: 'Headings, paragraphs or lists with readable text',
          explanation: err.message,
          suggestion: 'Add readable headings, paragraphs or list items.',
          autoFixable: false,
        });
      }
    }

    const errors = inspected.issues.filter(i => i.severity === 'error').length;
    const warnings = inspected.issues.filter(i => i.severity === 'warning').length;
    const formatting = inspected.issues.filter(i => i.category === 'formatting').length;
    const autoFixable = inspected.issues.filter(i => i.autoFixable).length;
    const manualReview = inspected.issues.filter(i => i.severity === 'error' && !i.autoFixable).length;
    const htmlReport = {
      valid: errors === 0,
      strictValid: errors === 0,
      mode: modeOverride,
      status: errors === 0 ? (warnings ? 'warnings' : 'valid') : autoFixable > 0 && manualReview === 0 ? 'fixable' : 'invalid',
      summary: { errors, warnings, formatting, autoFixable, manualReview },
      usage: null,
      issues: inspected.issues,
      strictError: errors > 0 ? inspected.issues.find(i => i.severity === 'error')?.name : null,
    };
    setReport(htmlReport);
    return htmlReport;
  }

  function applySafeFixes(onlyIssue = null) {
    const activeFormat = sourceFormat(value) ?? format;
    const before = value;
    if (originalSource === null) setOriginalSource(before);
    setFixHistory(prev => [...prev.slice(-14), before]);
    setError('');
    setMessage('');

    let after = before;
    const allChanges = [];

    if (activeFormat === 'json') {
      const repaired = repairJsonText(before);
      repaired.fixes.forEach(f => allChanges.push({ kind: f.code.toLowerCase(), path: 'source', description: f.message }));
      let parsedObj;
      try {
        parsedObj = JSON.parse(repaired.text);
      } catch (err) {
        const diag = diagnoseJsonSyntaxError(repaired.text, err);
        setError(`Could not safely repair JSON syntax: ${diag.explanation}`);
        setReport(runDiagnostics(repaired.text));
        return;
      }
      if (onlyIssue?.fixKind === 'repair-json') {
        after = JSON.stringify(parsedObj, null, 2);
      } else {
        const { wrapped, unwrap } = wrapScopedObject(parsedObj, scope);
        const fixed = applyAllSafeFixes(wrapped, {
          expectedId,
          scope,
          fixFormatting: true,
          existingBook,
          operation,
          onlyIssue,
        });
        allChanges.push(...fixed.changes);
        after = JSON.stringify(unwrap(fixed.value), null, 2);
      }
    } else {
      let parsedScoped;
      let repairSource = Boolean(onlyIssue && htmlSourceFixes.has(onlyIssue.fixKind));
      try {
        parsedScoped = parseScopedStructuredHtml(before, scope);
      } catch {
        repairSource = !onlyIssue || htmlSourceFixes.has(onlyIssue.fixKind);
      }

      if (repairSource) {
        const inspected = inspectAndNormalizeHtmlSource(before, { expectedId, scope, onlyIssue });
        if (inspected.issues.some(issue => issue.category === 'security')) {
          const nextReport = runDiagnostics(before);
          setError('Resolve the reported unsafe markup before applying repairs.');
          return { after: before, nextReport, allChanges };
        }
        allChanges.push(...inspected.changes);
        after = inspected.source;
        if (!onlyIssue && after !== before) {
          try { parsedScoped = parseScopedStructuredHtml(after, scope); } catch { /* keep localized repairs for manual review */ }
        }
      }
      if (parsedScoped && (!onlyIssue || !htmlSourceFixes.has(onlyIssue.fixKind))) {
        const fixed = applyAllSafeFixes(parsedScoped.parsed, {
          expectedId, scope, fixFormatting: false, existingBook, operation, onlyIssue, fillEmptyTableHeaders: true,
        });
        if (fixed.changes.length > 0) {
          allChanges.push(...fixed.changes);
          after = parsedScoped.serialize(fixed.value);
        }
      }
    }

    change(after);
    setCandidate(null);
    setDiffPreview({ open: true, before, after, changes: allChanges });
    const nextReport = runDiagnostics(after);
    setMessage(allChanges.length
      ? `Applied ${allChanges.length} safe correction${allChanges.length === 1 ? '' : 's'}. ${nextReport.strictValid ? 'Source is now valid.' : 'Review remaining issues below.'}`
      : 'No automatic changes were needed.');
    return { after, nextReport, allChanges };
  }

  function handleUndoFix() {
    if (!fixHistory.length) return;
    const previous = fixHistory[fixHistory.length - 1];
    setFixHistory(prev => prev.slice(0, -1));
    change(previous);
    setCandidate(null);
    setDiffPreview(null);
    runDiagnostics(previous);
    setMessage('Reverted last automatic correction.');
  }

  function handleRestoreOriginal() {
    if (originalSource === null) return;
    change(originalSource);
    setFixHistory([]);
    setOriginalSource(null);
    setCandidate(null);
    setDiffPreview(null);
    runDiagnostics(originalSource);
    setMessage('Restored original source.');
  }

  function handleGoToError(issue) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const lineNum = Math.max(1, issue.line || 1);
    setActiveLine(lineNum);
    const range = issue.start != null && issue.end != null && issue.end > issue.start
      ? { start: issue.start, end: issue.end }
      : lineRangeOffsets(value, lineNum);
    textarea.focus();
    textarea.setSelectionRange(range.start, range.end);
    const lineHeight = parseFloat(window.getComputedStyle(textarea).lineHeight) || 20;
    const scrollTop = Math.max(0, (lineNum - 4) * lineHeight);
    textarea.scrollTop = scrollTop;
    if (lines.current) lines.current.scrollTop = scrollTop;
  }

  async function run(task) {
    setError('');
    setMessage('');
    try { await task(); } catch (problem) {
      setError(problem.message);
      runDiagnostics(value);
    }
  }

  function handleValidate() {
    setError('');
    setMessage('');
    if (validationMode === 'autofix') {
      const check = runDiagnostics(value, 'autofix');
      if (check.summary.autoFixable > 0) {
        applySafeFixes();
        return;
      }
      setMessage(check.strictValid ? 'Source is valid.' : 'Manual review required for remaining issues.');
      return;
    }
    const nextReport = runDiagnostics(value, validationMode);
    if (nextReport.strictValid) {
      try {
        parse(value);
        setMessage(nextReport.summary.warnings ? `Source is valid with ${nextReport.summary.warnings} warning(s).` : 'Source is valid.');
      } catch (err) {
        setError(err.message);
      }
    } else {
      setError(`${nextReport.summary.errors} error(s) found. Expand the diagnostics below for exact locations and fixes.`);
    }
  }

  function handleApply() {
    return run(() => {
      try {
        apply(parse(value));
      } catch (err) {
        if (validationMode === 'autofix') {
          const res = applySafeFixes(null);
          if (res?.nextReport?.strictValid) {
            apply(parse(res.after));
            return;
          }
        }
        throw err;
      }
    });
  }

  return <div className="books-source-workspace books-form">
    <div className="books-actions">
      <button type="button" onClick={() => run(() => update(serialize(parse(value))))}>Format {format.toUpperCase()}</button>
      <button type="button" onClick={handleValidate}>Validate</button>
      <button type="button" onClick={() => run(() => setCandidate(parse(value)))}>Preview content</button>
      <button type="button" onClick={() => run(async () => {
        await navigator.clipboard.writeText(value);
        setMessage('Copied to clipboard.');
      })}>Copy {format.toUpperCase()}</button>
      <button type="button" onClick={() => downloadSource(value, name, format)}>Download</button>
      <button type="button" className="books-primary" onClick={handleApply}>
        {importing ? 'Import content' : 'Apply changes'}
      </button>
    </div>
    {format === 'html' && <p>Paste an Onlibry HTML export or ordinary HTML with headings, paragraphs and lists.</p>}
    <ValidationPanel
      report={report}
      mode={validationMode}
      onModeChange={nextMode => { setValidationMode(nextMode); if (value.trim()) runDiagnostics(value, nextMode); }}
      onValidate={handleValidate}
      onFixAll={() => applySafeFixes(null)}
      onFixOne={issue => applySafeFixes(issue)}
      onGoToError={handleGoToError}
      onPreviewDiff={() => setDiffPreview(prev => prev ? { ...prev, open: !prev.open } : null)}
      onUndo={handleUndoFix}
      onRestoreOriginal={handleRestoreOriginal}
      onImportValidated={handleApply}
      canUndo={fixHistory.length > 0}
      canRestore={originalSource !== null && originalSource !== value}
      diffPreview={diffPreview}
      onCloseDiff={() => setDiffPreview(prev => prev ? { ...prev, open: false } : null)}
      importing={importing}
    />
    <div className="books-source-input">
      <div ref={lines} aria-hidden="true">
        {Array.from({ length: value.split('\n').length }, (_, index) => {
          const num = index + 1;
          return <div key={index} className={activeLine === num ? 'books-line-error' : undefined}>{num}</div>;
        })}
      </div>
      <textarea
        ref={textareaRef}
        className="books-json"
        aria-label={format === 'json' ? 'Canonical content JSON' : 'Structured book HTML'}
        wrap="off"
        spellCheck={false}
        value={value}
        onScroll={event => { lines.current.scrollTop = event.currentTarget.scrollTop; }}
        onPaste={onPaste}
        onChange={event => update(event.target.value)}
      />
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {candidate && preview(candidate)}
    <SourceExamples format={format} />
  </div>;
}
