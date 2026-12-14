import React, { useState } from 'react';
import { summarizeChanges } from '../../booksenginex/smart-validator.mjs';

const formatBytes = bytes => {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
};

const statusLabel = status => ({
  valid: 'Valid',
  warnings: 'Valid with warnings',
  fixable: 'Auto-fixable',
  invalid: 'Needs review',
}[status] || 'Unchecked');

export default function ValidationPanel({
  report,
  mode,
  onModeChange,
  onValidate,
  onFixAll,
  onFixOne,
  onGoToError,
  onPreviewDiff,
  onUndo,
  onRestoreOriginal,
  onImportValidated,
  canUndo,
  canRestore,
  diffPreview,
  onCloseDiff,
  importing = false,
}) {
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set());

  const toggle = id => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const issues = report?.issues || [];
  const filtered = issues.filter(issue => {
    if (filter === 'errors') return issue.severity === 'error';
    if (filter === 'warnings') return issue.severity === 'warning';
    if (filter === 'formatting') return issue.category === 'formatting';
    if (filter === 'fixable') return issue.autoFixable;
    if (filter === 'manual') return issue.severity === 'error' && !issue.autoFixable;
    return true;
  });

  const summary = report?.summary || { errors: 0, warnings: 0, formatting: 0, autoFixable: 0, manualReview: 0 };
  const usage = report?.usage;
  const changeSummary = diffPreview?.changes ? summarizeChanges(diffPreview.changes) : null;

  return (
    <section className="books-validator" aria-label="Smart Import Validator">
      <div className="books-validator-head">
        <div className="books-validator-title">
          <strong>Smart Validator</strong>
          {report && (
            <span className="books-badge" data-tone={report.status}>
              {statusLabel(report.status)}
            </span>
          )}
        </div>
        <div className="books-validator-modes" role="group" aria-label="Validation mode">
          {[
            ['strict', 'Strict'],
            ['smart', 'Smart'],
            ['autofix', 'Auto-Fix'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => onModeChange(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {report && (
        <div className="books-validator-metrics">
          <button type="button" className="books-metric" data-active={filter === 'all'} onClick={() => setFilter('all')}>
            <span>All</span><strong>{issues.length}</strong>
          </button>
          <button type="button" className="books-metric" data-tone="error" data-active={filter === 'errors'} onClick={() => setFilter('errors')}>
            <span>Errors</span><strong>{summary.errors}</strong>
          </button>
          <button type="button" className="books-metric" data-tone="warning" data-active={filter === 'warnings'} onClick={() => setFilter('warnings')}>
            <span>Warnings</span><strong>{summary.warnings}</strong>
          </button>
          <button type="button" className="books-metric" data-tone="info" data-active={filter === 'formatting'} onClick={() => setFilter('formatting')}>
            <span>Formatting</span><strong>{summary.formatting}</strong>
          </button>
          <button type="button" className="books-metric" data-tone="fixable" data-active={filter === 'fixable'} onClick={() => setFilter('fixable')}>
            <span>Auto-fixable</span><strong>{summary.autoFixable}</strong>
          </button>
          <button type="button" className="books-metric" data-tone="manual" data-active={filter === 'manual'} onClick={() => setFilter('manual')}>
            <span>Manual review</span><strong>{summary.manualReview}</strong>
          </button>
        </div>
      )}

      <div className="books-actions books-validator-actions">
        <button type="button" onClick={onValidate}>{report ? 'Revalidate' : 'Validate Source'}</button>
        {summary.autoFixable > 0 && (
          <button type="button" className="books-fix-btn" onClick={onFixAll}>
            Fix All Safe Issues ({summary.autoFixable})
          </button>
        )}
        {diffPreview && (
          <button type="button" onClick={onPreviewDiff}>
            {diffPreview.open ? 'Hide Preview' : 'Preview Corrections'}
          </button>
        )}
        {canUndo && <button type="button" onClick={onUndo}>Undo Corrections</button>}
        {canRestore && <button type="button" onClick={onRestoreOriginal}>Restore Original</button>}
        {report?.strictValid && (
          <button type="button" className="books-primary" onClick={onImportValidated}>
            {importing ? 'Import Validated Content' : 'Apply Validated Content'}
          </button>
        )}
      </div>

      {usage && (usage.contentBytes > 0 || usage.units > 0) && (
        <div className="books-limit-row" aria-label="Structural limit usage">
          <span className={usage.contentBytes > usage.maxContentBytes ? 'books-limit-over' : usage.contentBytes > usage.maxContentBytes * 0.75 ? 'books-limit-warn' : ''}>
            Size: {formatBytes(usage.contentBytes)} / {formatBytes(usage.maxContentBytes)}
          </span>
          <span className={usage.units > usage.maxUnits ? 'books-limit-over' : ''}>
            Units: {usage.units}/{usage.maxUnits}
          </span>
          <span className={usage.maxTopicsInUnit > usage.maxTopics ? 'books-limit-over' : ''}>
            Max topics/unit: {usage.maxTopicsInUnit}/{usage.maxTopics}
          </span>
          <span className={usage.maxBlocksInTopic > usage.maxBlocks ? 'books-limit-over' : ''}>
            Max blocks/topic: {usage.maxBlocksInTopic}/{usage.maxBlocks}
          </span>
          {usage.maxAnswerBlocksInQuestion > 0 && (
            <span className={usage.maxAnswerBlocksInQuestion > usage.maxAnswerBlocks ? 'books-limit-over' : ''}>
              Max answer blocks: {usage.maxAnswerBlocksInQuestion}/{usage.maxAnswerBlocks}
            </span>
          )}
        </div>
      )}

      {diffPreview?.open && (
        <div className="books-diff-panel">
          <div className="books-validator-head">
            <strong>Correction Preview ({diffPreview.changes.length} change{diffPreview.changes.length === 1 ? '' : 's'})</strong>
            <button type="button" onClick={onCloseDiff}>Close preview</button>
          </div>
          {changeSummary && (
            <div className="books-diff-summary">
              {changeSummary.idChanges.length > 0 && <span>ID changes: {changeSummary.idChanges.length}</span>}
              {changeSummary.typeChanges.length > 0 && <span>Block types: {changeSummary.typeChanges.length}</span>}
              {changeSummary.formattingChanges.length > 0 && <span>Formatting: {changeSummary.formattingChanges.length}</span>}
              {changeSummary.structuralChanges.length > 0 && <span>Structural: {changeSummary.structuralChanges.length}</span>}
            </div>
          )}
          <ul className="books-change-list">
            {diffPreview.changes.slice(0, 40).map((change, idx) => (
              <li key={idx}>
                <code>{change.path || change.kind}</code> — {change.description}
              </li>
            ))}
            {diffPreview.changes.length > 40 && (
              <li>…and {diffPreview.changes.length - 40} more change(s).</li>
            )}
          </ul>
          <div className="books-diff-grid">
            <div>
              <small>Before</small>
              <pre>{diffPreview.before.slice(0, 6000)}{diffPreview.before.length > 6000 ? '\n…(truncated in preview)' : ''}</pre>
            </div>
            <div>
              <small>After</small>
              <pre>{diffPreview.after.slice(0, 6000)}{diffPreview.after.length > 6000 ? '\n…(truncated in preview)' : ''}</pre>
            </div>
          </div>
        </div>
      )}

      {report && filtered.length === 0 && (
        <p className="books-validator-empty">
          {issues.length === 0
            ? 'All checks passed. Source matches the canonical BooksEngineX schema.'
            : 'No issues match the selected filter.'}
        </p>
      )}

      {filtered.length > 0 && (
        <ul className="books-diag-list">
          {filtered.map(issue => {
            const isOpen = expanded.has(issue.id);
            return (
              <li key={issue.id} className="books-diag-card" data-severity={issue.severity}>
                <div className="books-diag-top">
                  <button
                    type="button"
                    className="books-diag-toggle"
                    aria-expanded={isOpen}
                    onClick={() => toggle(issue.id)}
                  >
                    <span className="books-diag-sev" data-severity={issue.severity}>{issue.severity}</span>
                    <strong>{issue.name}</strong>
                    {issue.line != null && (
                      <span className="books-diag-loc">L{issue.line}{issue.column != null ? `:${issue.column}` : ''}</span>
                    )}
                    <span className="books-diag-crumb">{issue.location}</span>
                  </button>
                  <div className="books-diag-actions">
                    {issue.line != null && (
                      <button type="button" onClick={() => onGoToError(issue)}>Go to Error</button>
                    )}
                    {issue.autoFixable && (
                      <button type="button" className="books-fix-btn" onClick={() => onFixOne(issue)}>
                        Fix This Issue
                      </button>
                    )}
                  </div>
                </div>
                {isOpen && (
                  <dl className="books-diag-details">
                    {issue.path && <><dt>Path</dt><dd><code>{issue.path}</code></dd></>}
                    {issue.unitName && <><dt>Unit</dt><dd>{issue.unitName}</dd></>}
                    {issue.topicName && <><dt>Topic</dt><dd>{issue.topicName}</dd></>}
                    {issue.questionNumber && <><dt>Question</dt><dd>#{issue.questionNumber}</dd></>}
                    {issue.blockId && <><dt>Block ID</dt><dd><code>{issue.blockId}</code></dd></>}
                    {issue.current && <><dt>Current</dt><dd><code>{issue.current}</code></dd></>}
                    {issue.expected && <><dt>Expected</dt><dd>{issue.expected}</dd></>}
                    {issue.explanation && <><dt>Why</dt><dd>{issue.explanation}</dd></>}
                    {issue.suggestion && <><dt>Suggested fix</dt><dd>{issue.suggestion}</dd></>}
                    <dt>Auto-fix</dt>
                    <dd>{issue.autoFixable ? 'Yes — safe deterministic fix available' : 'No — requires manual review'}</dd>
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
