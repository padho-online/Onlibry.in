import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Download } from 'lucide-react';
import DOMPurify from 'dompurify';
import { chapters, content, revision } from 'virtual:onlibry-admin-manual';
import manualPdf from '../../../docs/manuals/Onlibry_Complete_Admin_User_Manual.pdf?url&no-inline';
import { adminTabs } from './adminNavigation';
import './AdminUserManual.css';

const moduleChapters = new Map(chapters.flatMap(chapter => chapter.routes.map(path => [path, chapter.key])));
const handbook = DOMPurify.sanitize(content, { USE_PROFILES: { html: true } });

export default function AdminUserManual() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <section className="admin-manual" aria-labelledby="admin-manual-title">
      <header className="admin-manual-toolbar">
        <div>
          <h1 id="admin-manual-title">User Manual</h1>
          <p>Onlibry Admin Panel · Handbook revision <code>{revision.slice(0, 12)}</code></p>
        </div>
        <a
          className="admin-manual-download"
          href={manualPdf}
          download="Onlibry_Complete_Admin_User_Manual.pdf"
        >
          <Download size={18} aria-hidden="true" /> Download PDF
        </a>
      </header>

      <nav className="admin-manual-index" aria-label="Admin modules in the user manual">
        <h2>Admin modules</h2>
        <ul>
          {adminTabs.filter(tab => tab.id !== 'user-manual').map(tab => {
            const chapter = moduleChapters.get(tab.path);
            return (
              <li key={tab.id}>
                {chapter ? <a href={'#' + chapter}>{tab.name}</a> : <Link to={tab.path}>{tab.name}</Link>}
              </li>
            );
          })}
        </ul>
      </nav>

      <article className="admin-manual-content" dangerouslySetInnerHTML={{ __html: handbook }} />
    </section>
  );
}
