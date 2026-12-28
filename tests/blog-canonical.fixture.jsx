/* eslint-disable react-refresh/only-export-components */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../src/contexts/AuthContext';
import BlogHome from '../src/blogger/pages/BlogHome';
import BlogPage from '../src/blogger/pages/BlogPage';
import ContentAnalyticsPanel from '../src/components/admin/ContentAnalyticsPanel';
import { flushLoggerX } from '../src/services/loggerService';
import '../src/index.css';

const guest = { user: null, loading: false };
const admin = { loading: false, user: { uid: 'fixture-admin', getIdToken: async () => 'fixture-admin-token' } };

function Home() {
  return <BlogHome />;
}

function Analytics() {
  return <ContentAnalyticsPanel kind="blog" itemLabel="Post" />;
}

function Fixture() {
  return (
    <BrowserRouter>
      <nav aria-label="Fixture navigation">
        <Link id="nav-home" to="/">Home</Link>
        <Link id="nav-article" to="/blog/ibps-rrb-scale-2-3-admit-card">Article</Link>
        <Link id="nav-admin-analytics" to="/admin/analytics">Analytics</Link>
        <button id="flush-log" type="button" onClick={() => { void flushLoggerX(); }}>Flush log</button>
      </nav>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/blog/:slug" element={<BlogPage />} />
        <Route path="/admin/analytics" element={<AuthContext.Provider value={admin}><Analytics /></AuthContext.Provider>} />
      </Routes>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthContext.Provider value={guest}>
      <Fixture />
    </AuthContext.Provider>
  </StrictMode>
);
