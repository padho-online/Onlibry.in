import React, { useState } from 'react';
import { newId, questionKinds, questionTypes } from '../../booksenginex/content.mjs';
import { duplicateBookNode } from '../../booksenginex/templates.mjs';
import { BookDialog } from './BookDialogs';
import BookBlock from './BookBlock';
import { selectedNode, updateNode } from './authoring';

export function ChapterDialog({ units, onClose, onAdd }) {
  const [title, setTitle] = useState('');
  const [number, setNumber] = useState('');
  const [description, setDescription] = useState('');
  const [introduction, setIntroduction] = useState('');
  const [position, setPosition] = useState(units.length);
  return <BookDialog title="Add chapter or unit" onClose={onClose}>
    <form className="books-form" onSubmit={event => {
      event.preventDefault();
      if (title.trim()) onAdd({ id: newId(), title: title.trim(), topics: [],
        ...(number.trim() ? { number: number.trim() } : {}), ...(description.trim() ? { description: description.trim() } : {}),
        ...(introduction.trim() ? { introduction: introduction.trim() } : {}) }, position);
    }}>
      <label>Title<input required maxLength={180} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>Chapter number<input maxLength={40} value={number} onChange={event => setNumber(event.target.value)} placeholder="Automatic" /></label>
      <details><summary>Description and introduction</summary><div className="books-form">
        <label>Description<textarea maxLength={1600} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <label>Introduction<textarea maxLength={5000} value={introduction} onChange={event => setIntroduction(event.target.value)} /></label>
      </div></details>
      <label>Position<select value={position} onChange={event => setPosition(Number(event.target.value))}>
        {units.map((unit, index) => <option key={unit.id} value={index}>Before {unit.title}</option>)}
        <option value={units.length}>At the end</option>
      </select></label>
      <button type="submit" className="books-primary">Add chapter</button>
    </form>
  </BookDialog>;
}

export function appendBlock(content, unitId, topicId, block) {
  const { unit, topic } = selectedNode(content, { unitId, topicId });
  if (!unit) throw Error('Add a chapter before adding content.');
  const target = topic ?? unit.topics.find(item => item.title === 'Overview');
  if (!target) {
    if (unit.topics.length >= 100) throw Error('This chapter already has 100 topics.');
    const overview = { id: newId(), title: 'Overview', blocks: [block] };
    return { content: updateNode(content, { unitId }, { ...unit, topics: [overview, ...unit.topics] }), topicId: overview.id };
  }
  if (target.blocks.length >= 150) throw Error('This topic already has 150 blocks.');
  return { content: updateNode(content, { unitId, topicId: target.id }, { ...target, blocks: [...target.blocks, block] }), topicId: target.id };
}

export function QuestionDialog({ content, selection, ExistingEditor, user, onClose, onSave }) {
  const initial = selectedNode(content, selection).block;
  const make = (kind = 'short') => ({
    id: newId(), text: '', type: ['mcq', 'boolean'].includes(kind) ? 'mcq' : 'question', questionMeta: { kind }, answer: '',
    ...(['mcq', 'boolean'].includes(kind) ? { options: kind === 'boolean' ? ['True', 'False'] : ['', ''], correct: 0 } : {}),
  });
  const [value, setValue] = useState(() => initial ?? make());
  const [unitId, setUnitId] = useState(selection.unitId || content.units[0]?.id || '');
  const [topicId, setTopicId] = useState(selection.topicId || '');
  const [error, setError] = useState('');
  const unit = content.units.find(unit => unit.id === unitId);
  const [preview, setPreview] = useState(false);
  function save(another) {
    try {
      if (!questionTypes.includes(value.type) || !value.text.trim()) throw Error('Enter a question prompt.');
      if (value.type === 'mcq' && value.options.some(option => !option.trim())) throw Error('Enter every multiple choice option.');
      const destination = onSave(value, unitId, topicId, another);
      if (another) {
        setValue(make(value.questionMeta?.kind ?? (value.type === 'mcq' ? 'mcq' : 'short')));
        setTopicId(destination);
        setPreview(false);
      }
      setError('');
    } catch (problem) { setError(problem.message); }
  }
  return <BookDialog title={initial ? 'Edit question' : 'Add question'} onClose={onClose}>
    <form className="books-form" onSubmit={event => { event.preventDefault(); save(false); }}>
      {!initial && <div className="books-field-grid">
        <label>Chapter<select value={unitId} onChange={event => { setUnitId(event.target.value); setTopicId(''); }}>
          {content.units.map(unit => <option value={unit.id} key={unit.id}>{unit.title}</option>)}
        </select></label>
        <label>Topic<select value={topicId} onChange={event => setTopicId(event.target.value)}>
          <option value="">Chapter overview</option>
          {unit?.topics.map(topic => <option value={topic.id} key={topic.id}>{topic.title}</option>)}
        </select></label>
      </div>}
      <ExistingEditor block={value} update={setValue} user={user} questionOnly />
      {preview && <BookBlock block={value} user={user} />}
      {error && <p role="alert">{error}</p>}
      <div className="books-actions">
        <button type="submit" className="books-primary">Save question</button>
        {!initial && <button type="button" onClick={() => save(true)}>Save &amp; add another</button>}
        <button type="button" onClick={() => setPreview(!preview)} aria-pressed={preview}>Preview</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  </BookDialog>;
}

export function ItemActions({ items, item, change, limit = 100, name, onDuplicate }) {
  const index = items.findIndex(row => row.id === item.id);
  function move(to) {
    const next = [...items];
    next.splice(to, 0, next.splice(index, 1)[0]);
    change(next);
  }
  return <div className="books-actions">
    <button type="button" disabled={!index} onClick={() => move(index - 1)}>Move up</button>
    <button type="button" disabled={index === items.length - 1} onClick={() => move(index + 1)}>Move down</button>
    <button type="button" disabled={items.length >= limit} onClick={() => {
      const duplicate = duplicateBookNode(item);
      change(items.toSpliced(index + 1, 0, duplicate));
      onDuplicate?.(duplicate.id);
    }}>Duplicate {name}</button>
    <button type="button" onClick={() => {
      if (window.confirm('Remove this ' + name + ' from the draft?')) change(items.filter(row => row !== item));
    }}>Remove {name}</button>
  </div>;
}

export function TopicBlocks({ topic, onSelect }) {
  const [query, setQuery] = useState('');
  let questionNo = 0;
  const blocks = topic.blocks.map(block => ({ block, number: questionTypes.includes(block.type) ? ++questionNo : null }));
  const matches = blocks.filter(({ block }) => (block.text + ' ' + block.type).toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="books-form" aria-label="Topic content">
    <input type="search" placeholder="Find a question or block" aria-label="Find a question or block" value={query} onChange={event => setQuery(event.target.value)} />
    {!matches.length && <p>{query ? 'No matching content.' : 'This topic is empty.'}</p>}
    <ul className="books-block-index">
      {matches.map(({ block, number }) => <li key={block.id}>
        <button type="button" onClick={() => onSelect(block.id)}>
          <strong>{number ? (block.questionMeta?.number || number) + '. ' : ''}{block.text || 'Untitled ' + block.type}</strong>
          <small>{questionKinds[block.questionMeta?.kind] || (block.type === 'mcq' ? 'Multiple choice' : block.type)}
            {block.questionMeta?.marks != null ? ' · ' + block.questionMeta.marks + ' marks' : ''}
            {block.questionMeta?.difficulty ? ' · ' + block.questionMeta.difficulty : ''}
            {number ? (block.answer || block.answerBlocks?.length || block.type === 'mcq' ? ' · Answer available' : ' · Answer needed') : ''}</small>
        </button>
      </li>)}
    </ul>
  </section>;
}
