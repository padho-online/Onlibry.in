import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Printer, Search } from 'lucide-react';
import './admin/AdminUserManual.css';
import './UserManualPage.css';

const sections = [
  {
    id: 'getting-started',
    title: 'Sign in aur search',
    links: [['/login', 'Log in']],
    steps: [
      'Header mein Login kholein aur Google account select karein. Saved files, book progress aur purchases ke liye wahi account use karein.',
      'Home par study topic search karein, phir results mein PDFs, Books, exams ya articles se relevant item kholein. Library ya exam catalog mein filters se results kam karein.',
      'Home par Continue Learning dikhe toh saved PDF ya book kholkar padhna resume karein. Sign in karne par account se judi activity dikh sakti hai.',
    ],
  },
  {
    id: 'pdf-library',
    title: 'PDF Files aur Collections',
    links: [['/files', 'PDF Files'], ['/files?tab=collections', 'Collections'], ['/saved-files', 'My Library']],
    steps: [
      'PDF Files mein For You, Collections aur All Files dekhein. Title ya topic search karein aur available filters lagayein. Collection kholkar uski files browse kar sakte hain.',
      'PDF card se viewer kholein. Viewer mein page badlein, zoom karein aur file dhoondhne ke liye PDF text search use karein jahan available ho.',
      'Kisi file ya collection ko baad ke liye save karein. My Library mein Saved Files aur Saved Collections alag tabs mein milte hain.',
      'Restricted file ke liye card par dikhaya gaya access dekhein. Download tabhi milega jab file aur aapke access mein download allowed ho.',
    ],
  },
  {
    id: 'books-reader',
    title: 'Books aur SmartReaderX',
    links: [['/books', 'Explore Books'], ['/books?view=saved', 'My Books']],
    steps: [
      'Books mein For You, Collections aur All Books tabs dekhein. Title, author ya available filters se book dhoondhein. Book details mein contents, sample aur access options dekhein.',
      'Start reading ya contents se ek topic kholein. Reader toolbar se contents, Search this book, zoom, Fit width aur appearance controls use karein. More reader options mein Reading mode milta hai.',
      'Toolbar se topic bookmark karein. Passage select karke Highlight selection chunein. Study tools mein notes, bookmarks, highlights aur progress review karein. Self study mein questions practice karein aur difficult questions revision ke liye mark karein, jahan option mile.',
      'Padhne ki progress automatically save hoti hai. Sign in karke My Books ya Home ke Continue Learning se wapas kholein.',
      'PDF permission ho toh Prepare PDF ke baad Download PDF chunein. Offline permission ho toh alag se Save for offline reading chunein aur isi browser/device par Offline books se copy kholein. Offline access renew karne ke liye samay-samay par internet se connect karein.',
    ],
  },
  {
    id: 'mock-tests-quizzes',
    title: 'Mock Tests aur Quizzes',
    links: [['/mock-tests', 'Mock Tests'], ['/quizzes', 'Quizzes']],
    steps: [
      'Catalog mein category, topic aur available access filters se test ya quiz chunein. Paper ki instructions aur duration check karke start karein.',
      'Player mein timer aur question palette dekhein. Question jump karein, answer select karein aur baad mein lautne ke liye Mark for Review use karein. Language option mile toh wahi se switch karein.',
      'Submit confirm karne ke baad score, accuracy aur Detailed Question Review dekhein. Kisi question ki available explanation uski row se kholein. Agar us question par Generate explanation ka action mile, use wahi se request karein.',
      'Jab catalog par Resume ya last score dikhe, us card se saved attempt ya result kholein. Pending attempt ke liye wahi account aur browser use karein.',
    ],
  },
  {
    id: 'current-affairs-blog',
    title: 'Current Affairs, Articles aur notices',
    links: [['/current-affairs', 'Current Affairs'], ['/blog', 'Articles'], ['/exam-updates', 'Exam Updates'], ['/notifications', 'Notifications']],
    steps: [
      'Current Affairs mein latest updates browse karein aur complete summary padhne ke liye entry kholein.',
      'Articles mein study guides aur detailed posts browse karein. University aur exam notices ke liye Exam Updates aur Notifications dekhein, phir notice ka source link kholein jab available ho.',
    ],
  },
  {
    id: 'pricing-subscriptions',
    title: 'Plans, pricing aur purchases',
    links: [['/pricing', 'Pricing'], ['/subscriptionx', 'SubscriptionX'], ['/my-subscriptions', 'My Subscriptions']],
    steps: [
      'Pricing ya SubscriptionX par plans compare karein. Included content, validity, reading, PDF download aur offline access jaise benefits plan ke details mein check karein.',
      'Checkout available ho toh sign in karke item aur total verify karein, phir Razorpay checkout complete karein. Kuch items par individual purchase ka option bhi mil sakta hai.',
      'Payment ke baad My Subscriptions mein plan, purchase aur access status check karein. Payment debit hua ho aur access pending ho toh dobara pay karne se pehle order reference ke saath Contact Us use karein.',
    ],
  },
  {
    id: 'support-feedback',
    title: 'Help aur issue reporting',
    links: [['/info/contact', 'Contact Us'], ['/info/feedback', 'Send Feedback']],
    steps: [
      'Book ke topic mein galti ho toh sign in karke reader mein Report an issue in this topic use karein. Exam result mein question report ka option dikhe toh usi question se report bhejein.',
      'Suggestion ya technical problem ke liye Feedback use karein. Account aur payment help ke liye Contact Us par page URL, error message ya order reference share karein. Password aur OTP apne paas rakhein.',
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
    <section className="admin-manual user-manual" aria-labelledby="user-manual-title" lang="hi-Latn">
      <header className="admin-manual-toolbar">
        <div>
          <h1 id="user-manual-title">Onlibry User Manual</h1>
          <p>Study material dhoondhein, padhai resume karein aur apna access manage karein.</p>
        </div>
        <button type="button" className="admin-manual-download" onClick={() => window.print()}>
          <Printer size={18} aria-hidden="true" /> Print / Save PDF
        </button>
      </header>

      <div className="user-manual-search">
        <label htmlFor="manual-search">Guide mein search karein</label>
        <div>
          <Search size={18} aria-hidden="true" />
          <input id="manual-search" type="search" placeholder="Jaise offline, mock test, payment"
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
        {filtered.length === 0 && <p role="status">Koi matching section nahi mila. Dusra keyword try karein.</p>}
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
