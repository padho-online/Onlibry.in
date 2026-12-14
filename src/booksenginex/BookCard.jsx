import { ArrowRight, BookOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import './BookCard.css';

export default function BookCard({ book, resumeTo, onNavigate }) {
  const details = '/books/' + encodeURIComponent(book.slug);
  const access = book.reading_access === 'free' ? 'Free' : book.reading_access === 'restricted' ? 'Premium' : null;
  const value = book.progressPercent ?? (book.topics > 0 ? (book.readingPoints ?? (book.completedTopics ?? 0) * 100) / book.topics : 0);
  const percent = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  const destination = resumeTo || (book.resumeUnit && book.resumeTopic &&
    `${details}/read/${encodeURIComponent(book.resumeUnit)}/${encodeURIComponent(book.resumeTopic)}`);
  const action = destination ? 'Continue reading' : access === 'Free' ? 'Start reading' : 'View book';
  const category = book.category || book.subject;

  return <article className="books-card onlibry-book-card">
    <div className="onlibry-book-card-header">
      <div className="onlibry-book-card-row">
        <BookOpen size={17} aria-hidden="true" />
        {access && <span className="onlibry-book-card-access">{access}</span>}
      </div>
      <div className="onlibry-book-card-category" title={category}>{category}</div>
      <h3 className="onlibry-book-card-title">
        <Link to={details} title={book.title} onClick={onNavigate}>{book.title}</Link>
      </h3>
    </div>
    <div className="onlibry-book-card-body">
      <div className="onlibry-book-card-row"><span>Reading progress</span><strong>{Math.round(percent)}%</strong></div>
      <progress value={percent} max={100} aria-label={book.title + ' reading progress'} />
      <Link to={destination || (access === 'Free' ? details + '/read' : details)} onClick={onNavigate}
        className="books-resume-link" aria-label={action + ': ' + book.title}>
        {action}<ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  </article>;
}
