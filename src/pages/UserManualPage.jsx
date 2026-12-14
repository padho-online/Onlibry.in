import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Printer, Search } from 'lucide-react';
import './admin/AdminUserManual.css';
import './UserManualPage.css';

const sections = [
  {
    id: 'getting-started',
    title: 'Sign in and search',
    links: [['/login', 'Log in']],
    steps: [
      'Select Login in the header and choose your Google account. Use the same account to access your saved files, reading progress and purchases.',
      'Search for a topic on Home, then open a PDF, book, exam or article from the results. Use the filters in the library or exam catalog to narrow your results.',
      'If Continue Learning appears on Home, open a PDF or book from that section to pick up where you left off. Sign in to see activity associated with your account.',
    ],
  },
  {
    id: 'pdf-library',
    title: 'PDF Files and Collections',
    links: [['/files', 'PDF Files'], ['/files?tab=collections', 'Collections'], ['/saved-files', 'My Library']],
    steps: [
      'In PDF Files, choose For You, Collections or All Files. Search by title or topic and use the available filters. Open a collection to browse the files it contains.',
      'Open a PDF from its card. In the viewer, move between pages, zoom in or out, and search within the PDF when text search is available.',
      'Save a file or collection for later. Open My Library to find it under Saved Files or Saved Collections.',
      'For a restricted file, check the access details on its card. Downloads depend on the permissions for that file and your account.',
    ],
  },
  {
    id: 'books-reader',
    title: 'Books and SmartReaderX',
    links: [['/books', 'Explore Books'], ['/books?view=saved', 'My Books']],
    steps: [
      'Browse the For You, Collections and All Books tabs. Search by title or author, or use the available filters. Open a book’s details to see its contents, sample and access options.',
      'Choose Start reading or select a topic from the contents. Use the reader toolbar to open the contents, search the book, zoom, fit the page to the window or adjust its appearance. Find Reading mode under More reader options.',
      'Bookmark a topic from the toolbar. To highlight a passage, select the text and choose Highlight selection. Open Study tools to review your notes, bookmarks, highlights and progress. In Self study, practise questions and mark difficult ones for revision when that option is available.',
      'SmartReaderX saves your reading progress automatically. Sign in to resume from My Books or Continue Learning on Home.',
      'If your access includes a PDF, choose Prepare PDF, then Download PDF. If offline reading is available, choose Save for offline reading. Open the copy from Offline books on the same browser and device. Reconnect periodically to renew offline access.',
    ],
  },
  {
    id: 'mock-tests-quizzes',
    title: 'Mock Tests and Quizzes',
    links: [['/mock-tests', 'Mock Tests'], ['/quizzes', 'Quizzes']],
    steps: [
      'Use the category, topic and access filters to find a mock test or quiz. Read its instructions and check the time limit before you start.',
      'Use the timer to track your remaining time and the question palette to jump between questions. Select your answer and use Mark for Review to return to a question later. Switch languages if the test offers that option.',
      'After you confirm submission, check your score, accuracy and Detailed Question Review. Open any available explanation from its question row. If Generate explanation appears, select it to request an explanation for that question.',
      'If the catalog card shows Resume or a previous score, use it to reopen the attempt or result. Use the same account and browser to resume an unfinished attempt.',
    ],
  },
  {
    id: 'current-affairs-blog',
    title: 'Current Affairs, Articles and Notices',
    links: [['/current-affairs', 'Current Affairs'], ['/blog', 'Articles'], ['/exam-updates', 'Exam Updates'], ['/notifications', 'Notifications']],
    steps: [
      'Browse recent updates in Current Affairs. Open an entry to read the full summary.',
      'Browse study guides and in-depth posts in Articles. For university and exam notices, check Exam Updates or Notifications. Follow the source link when one is available.',
    ],
  },
  {
    id: 'pricing-subscriptions',
    title: 'Plans, Pricing and Purchases',
    links: [['/pricing', 'Pricing'], ['/subscriptionx', 'SubscriptionX'], ['/my-subscriptions', 'My Subscriptions']],
    steps: [
      'Compare plans on Pricing or SubscriptionX. Check what content each plan includes, how long access lasts, and whether reading, PDF downloads or offline access are included.',
      'When checkout is available, sign in, review your item and total, then complete checkout through Razorpay. Some items are also available to purchase individually.',
      'After payment, check your plan, purchase and access status in My Subscriptions. If you were charged and access is still pending, use Contact Us and include your order reference before trying to pay again.',
    ],
  },
  {
    id: 'support-feedback',
    title: 'Help and Issue Reporting',
    links: [['/info/contact', 'Contact Us'], ['/info/feedback', 'Send Feedback']],
    steps: [
      'To report a mistake in a book, sign in and select Report an issue in this topic in the reader. If a question in your exam results has a report option, use it to report that question.',
      'Use Feedback for suggestions or technical problems. For account or payment help, use Contact Us and include the page URL, error message or order reference as appropriate. Keep passwords and one-time codes private.',
    ],
  },
];

export default function UserManualPage() {
  const { hash } = useLocation();
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = sections.filter(section => {
    const searchableText = [section.title, ...section.steps, ...section.links.map(([, label]) => label)].join(' ').toLowerCase();
    return words.every(word => searchableText.includes(word));
  });

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [hash]);

  return (
    <section className="admin-manual user-manual" aria-labelledby="user-manual-title" lang="en">
      <header className="admin-manual-toolbar">
        <div>
          <h1 id="user-manual-title">Onlibry User Manual</h1>
          <p>Find study materials, pick up where you left off, and manage your access.</p>
        </div>
        <button type="button" className="admin-manual-download" onClick={() => window.print()}>
          <Printer size={18} aria-hidden="true" /> Print / Save PDF
        </button>
      </header>

      <div className="user-manual-search">
        <label htmlFor="manual-search">Search the guide</label>
        <div>
          <Search size={18} aria-hidden="true" />
          <input id="manual-search" type="search" placeholder="Try offline, mock test or payment"
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
      </div>

      {filtered.length > 0 && (
        <nav className="admin-manual-index" aria-label="User manual sections">
          <h2>Quick Contents</h2>
          <ul>
            {filtered.map(section => (
              <li key={section.id}>
                <Link to={'#' + section.id}>{section.title}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <div className="admin-manual-content">
        {filtered.length === 0 && <p role="status">No sections match your search. Try another keyword.</p>}
        {sections.map(section => (
          <section key={section.id} id={section.id} className="user-manual-section" data-filtered={!filtered.includes(section) || undefined}>
            <h2>{section.title}</h2>
            <ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol>
            <ul className="user-manual-links">
              {section.links.map(([to, label]) => <li key={to}><Link to={to}>{label}</Link></li>)}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
