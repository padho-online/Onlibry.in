import React, { useState } from 'react';
import { newId, questionTypes } from '../../booksenginex/content.mjs';
import { BookDialog } from './BookDialogs';
import BulkImport from './BulkImport';
import SourceWorkspace from './SourceWorkspace';
import { bookFromSource, bookToSource, checkedDraft, importedBlocks, nodeFromSource, nodeToSource, selectedNode, sourceFormat, updateNode } from './authoring';

export function SourceSummary({ book }) {
  const units = book.content.units;
  const topics = units.flatMap(unit => unit.topics);
  const questions = topics.flatMap(topic => topic.blocks).filter(block => block.type === 'question' || block.type === 'mcq');
  return <div className="books-panel">
    <strong>{book.title}</strong>
    <p>{units.length} chapters · {topics.length} topics · {questions.length} questions</p>
    <ul>{units.slice(0, 10).map(unit => <li key={unit.id}>{unit.title}</li>)}</ul>
  </div>;
}

export default function ImportWorkspace({ book, selection = {}, creating, onClose, onApply }) {
  const [mode, setMode] = useState('json');
  const [scope, setScope] = useState(creating ? 'book' : selection.topicId ? 'blocks' : selection.unitId ? 'topic' : 'book');
  const [unitId, setUnitId] = useState(selection.unitId || book.content.units[0]?.id || '');
  const [topicId, setTopicId] = useState(selection.topicId || '');
  const [blockId, setBlockId] = useState(selection.blockId || '');
  const [operation, setOperation] = useState('append');
  const [source, setSource] = useState('');
  const [fileError, setFileError] = useState('');
  const [reading, setReading] = useState(false);
  const { unit, topic, block } = selectedNode(book.content, { unitId, topicId, blockId });
  const replacing = !creating && operation === 'replace';
  function parse(text) {
    const format = sourceFormat(text) ?? mode;
    if (scope === 'book') {
      const input = checkedDraft(bookFromSource(text, format, book, replacing ? 'replace' : 'new'));
      return { input, draft: creating || replacing ? input :
        checkedDraft({ ...book, content: { ...book.content, units: [...book.content.units, ...input.content.units] } }) };
    }
    const target = { chapter: unit, topic, question: block, blocks: topic }[scope];
    if (replacing && (!target || (scope === 'question' && !questionTypes.includes(target.type)))) {
      throw Error('Select a destination ' + (scope === 'blocks' ? 'topic' : scope) + '.');
    }
    const input = scope === 'blocks' ? importedBlocks(nodeFromSource(text, scope, format), replacing ? topic.blocks : undefined) :
      nodeFromSource(text, scope, format, replacing ? target : undefined);
    let content = book.content;
    if (scope === 'chapter') {
      const units = [...content.units];
      const index = units.indexOf(unit);
      if (replacing) units[index] = input;
      else units.splice(operation === 'insert' && unit ? index : units.length, 0, input);
      content = { ...content, units };
    } else if (!unit) throw Error('Select a destination chapter.');
    else if (scope === 'topic') {
      const topics = [...unit.topics];
      if (replacing) topics[topics.indexOf(topic)] = input;
      else topics.splice(operation === 'insert' && topic ? topics.indexOf(topic) : topics.length, 0, input);
      content = updateNode(content, { unitId }, { ...unit, topics });
    } else {
      const incoming = scope === 'question' ? [input] : input;
      if (!Array.isArray(incoming)) throw Error('Enter an array of blocks.');
      if (scope === 'question' && !questionTypes.includes(input?.type)) throw Error('Enter a question or multiple choice block.');
      if (scope === 'question' && replacing) {
        return { input, draft: checkedDraft({ ...book, content: updateNode(content, { unitId, topicId, blockId }, input) }) };
      }
      const destination = topic ?? { id: newId(), title: 'Imported questions', blocks: [] };
      const blocks = operation === 'replace' ? incoming : operation === 'insert' ?
        [...incoming, ...destination.blocks] : [...destination.blocks, ...incoming];
      content = topic ? updateNode(content, { unitId, topicId }, { ...topic, blocks }) :
        updateNode(content, { unitId }, { ...unit, topics: [...unit.topics, { ...destination, blocks }] });
    }
    return { input, draft: checkedDraft({ ...book, content }) };
  }
  function close() {
    if (!source || window.confirm('Discard the unapplied import source?')) onClose();
  }
  return <BookDialog title="Import content" onClose={close}>
    <div className="books-form">
      <div className="books-field-grid">
        <label>Format<select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="json">JSON</option><option value="html">HTML</option>
          {!creating && <option value="spreadsheet">Spreadsheet or delimited text</option>}
        </select></label>
        {!creating && mode !== 'spreadsheet' && <>
          <label>Scope<select value={scope} onChange={event => setScope(event.target.value)}>
            <option value="book">Book or chapters</option><option value="chapter">Single chapter</option>
            <option value="topic">Single topic</option><option value="question">Single question</option>
            <option value="blocks">Questions or content blocks</option>
          </select></label>
          <label>Operation<select value={operation} onChange={event => setOperation(event.target.value)}>
            <option value="append">Append</option><option value="insert" disabled={scope === 'book'}>Insert before selection</option>
            <option value="replace">Replace destination</option>
          </select></label>
          {scope !== 'book' && <label>Destination chapter<select value={unitId} onChange={event => { setUnitId(event.target.value); setTopicId(''); setBlockId(''); }}>
            <option value="">Choose chapter</option>
            {book.content.units.map(unit => <option key={unit.id} value={unit.id}>{unit.title}</option>)}
          </select></label>}
          {unit && ['topic', 'question', 'blocks'].includes(scope) && <label>Destination topic<select value={topicId} onChange={event => { setTopicId(event.target.value); setBlockId(''); }}>
            <option value="">{replacing ? 'Choose topic' : 'New topic'}</option>
            {unit.topics.map(topic => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
          </select></label>}
          {topic && scope === 'question' && replacing && <label>Destination question<select value={blockId} onChange={event => setBlockId(event.target.value)}>
            <option value="">Choose question</option>
            {topic.blocks.filter(item => questionTypes.includes(item.type)).map(item =>
              <option key={item.id} value={item.id}>{item.text || item.id}</option>)}
          </select></label>}
        </>}
      </div>
      {mode === 'spreadsheet' ? <BulkImport book={book} structured={false} onApply={content => onApply({ ...book, content })} /> : <>
        <label>Upload a file or paste source below<input type="file" accept=".json,.html,.xhtml,.htm" disabled={reading}
          onChange={async event => {
            const file = event.target.files[0];
            event.target.value = '';
            if (!file) return;
            setReading(true);
            setFileError('');
            try {
              if (file.size > 2 * 1024 * 1024) throw Error('File exceeds the 2 MiB import limit.');
              const text = await file.text();
              setMode(sourceFormat(text) ?? mode);
              setSource(text);
            } catch (problem) { setFileError(problem.message); }
            finally { setReading(false); }
          }} /></label>
        {fileError && <p role="alert">{fileError}</p>}
        <SourceWorkspace key={[mode, scope, unitId, topicId, blockId, operation].join(':')} format={mode} name={book.slug || 'book'} value={source}
          existingBook={book} scope={scope} operation={creating ? 'new' : operation}
          onPaste={event => {
            const input = event.currentTarget;
            if (source.trim() && (input.selectionStart !== 0 || input.selectionEnd !== source.length)) return;
            const text = event.clipboardData.getData('text/plain');
            const format = sourceFormat(text);
            if (!format || format === mode) return;
            event.preventDefault();
            setMode(format);
            setSource(text);
          }}
          change={setSource} parse={parse} serialize={({ input }) => scope === 'book' ? bookToSource(input, mode) : nodeToSource(input, scope, mode)}
          preview={({ draft }) => <SourceSummary book={draft} />} importing apply={({ draft }) => {
            if (!creating && operation === 'replace' && !window.confirm('Replace the selected draft content?')) return;
            onApply(draft);
          }} />
      </>}
    </div>
  </BookDialog>;
}
