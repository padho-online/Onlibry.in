// src/pages/admin/AdminDashboard.jsx - Mobile optimized - White Theme
import React, { useState, useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { adminFetchInboxCount } from '../../services/subscriptionService';
import { Bell, LayoutDashboard, Upload, Files, Calendar, Home, Menu, X, BarChart3, Users, Camera as Instagram, CreditCard } from 'lucide-react';

function AdminDashboard() {
  const { user } = useAuth();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState('upload');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [attention, setAttention] = useState(0);

  useEffect(() => {
    if (!user?.uid) return;
    let active = true;
    const refresh = () => adminFetchInboxCount().then(data => {
      if (active) setUnread(data.unread);
    }).catch(() => {});
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener('onlibry-admin-inbox-changed', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('onlibry-admin-inbox-changed', refresh);
    };
  }, [user?.uid]);

  useEffect(() => {
    setAttention(0);
    if (!user) return;
    let active = true;
    let pending = false;
    let revision = 0;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      const requestedRevision = revision;
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/instagram-autorender?action=attention-count', {
          headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store'
        });
        if (!response.ok) return;
        const { data } = await response.json();
        if (active && requestedRevision === revision && Number.isSafeInteger(data?.count) && data.count >= 0) {
          setAttention(data.count);
        }
      } catch {
        // Keep the last verified count if a refresh fails.
      } finally {
        pending = false;
      }
    };
    const updateFromDashboard = ({ detail }) => {
      if (!Number.isSafeInteger(detail) || detail < 0) return;
      revision++;
      setAttention(detail);
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener('onlibry-instapublish-attention', updateFromDashboard);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('onlibry-instapublish-attention', updateFromDashboard);
    };
  }, [user]);

  const badgeStyle = 'absolute -right-2 -top-2 rounded-full bg-red-600 px-1 text-[9px] font-bold leading-4 text-white';
  const inboxBadge = unread > 0 && (
    <span aria-label={unread + ' unread notices'}
      className={badgeStyle}>
      {unread > 99 ? '99+' : unread}
    </span>
  );

  const attentionBadge = attention > 0 && (
    <>
      <span aria-hidden="true" className={badgeStyle}>{attention}</span>
      <span className="sr-only">{attention} posts need attention</span>
    </>
  );
  const navBadges = { 'notice-feedback': inboxBadge, instagram: attentionBadge };

  const tabs = [
    { id: 'upload', name: 'Upload', icon: Upload, path: '/admin/upload' },
    { id: 'notice-feedback', name: 'Notice & Feedback', icon: Bell, path: '/admin/notice-feedback' },
    { id: 'files', name: 'Files', icon: Files, path: '/admin/files' },
    { id: 'filecollectionsx', name: 'FileCollectionsX', icon: Files, path: '/admin/filecollectionsx' },
    { id: 'home', name: 'Home Editor', icon: Home, path: '/admin/home' },
    { id: 'users', name: 'Users', icon: Users, path: '/admin/users' },
    { id: 'algorithmx', name: 'AlgorithmX', icon: BarChart3, path: '/admin/algorithmx' },
    { id: 'user-activity', name: 'User activity', icon: BarChart3, path: '/admin/user-activity' },
    { id: 'seo', name: 'IndexX SEO', icon: BarChart3, path: '/admin/seo' },
    { id: 'currentaffairsx', name: 'CurrentAffairsX', icon: Calendar, path: '/admin/currentaffairsx' },
    { id: 'recruitfetchx', name: 'AutoBlogX', icon: Calendar, path: '/admin/recruitfetchx' },
    { id: 'adsmanagerx', name: 'AdsManagerX', icon: LayoutDashboard, path: '/admin/adsmanagerx' },
    { id: 'examenginex', name: 'ExamEngineX', icon: LayoutDashboard, path: '/admin/examenginex' },
    { id: 'subscriptionx', name: 'SubscriptionX', icon: CreditCard, path: '/admin/subscriptionx' },
    { id: 'instagram', name: 'InstaPublishX', icon: Instagram, path: '/admin/instagram' }
  ];

  useEffect(() => {
    const currentTab = tabs.find(tab => location.pathname === tab.path);
    if (currentTab) setActiveTab(currentTab.id);
    else if (location.pathname === '/admin') setActiveTab('upload');
  }, [location.pathname]);

  return (
    <div className="py-3 md:py-6">
      {/* Mobile Header */}
      <div className="lg:hidden flex items-center justify-between mb-4">
        <h1 className="text-lg font-bold text-gray-800">Admin Panel</h1>
        <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} aria-label="Admin menu" className="relative rounded-lg bg-gray-100 p-2">
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          {inboxBadge}
        </button>
      </div>

      <div className="flex flex-col lg:flex-row gap-4">
        {/* Sidebar - Mobile Drawer */}
        <div className={`fixed inset-0 z-50 bg-black/50 transition-all lg:hidden ${mobileMenuOpen ? 'visible opacity-100' : 'invisible opacity-0'}`} onClick={() => setMobileMenuOpen(false)}>
          <div className={`absolute left-0 top-0 bottom-0 w-64 max-w-[85vw] overflow-y-auto bg-white shadow-xl transition-transform ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`} onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-200">
              <h3 className="font-semibold text-gray-800">Admin Panel</h3>
              <p className="text-[10px] text-gray-500 mt-1 truncate">{user?.email}</p>
            </div>
            <nav className="p-2">
              {tabs.map(tab => (
                <Link
                  key={tab.id}
                  to={tab.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition ${
                    activeTab === tab.id
                      ? 'bg-green-600 text-white'
                      : 'text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <span className="relative shrink-0"><tab.icon size={16} />{navBadges[tab.id]}</span>
                  <span>{tab.name}</span>
                </Link>
              ))}
            </nav>
          </div>
        </div>

        {/* Sidebar - Desktop */}
        <div className="hidden lg:block w-56 xl:w-64 shrink-0">
          <div className="bg-white rounded-xl shadow-md p-4 sticky top-20 border border-gray-200">
            <div className="text-center mb-4 pb-3 border-b border-gray-200">
              <h3 className="font-semibold text-gray-800">Admin Panel</h3>
              <p className="text-[11px] text-gray-500 mt-1 break-all">{user?.email}</p>
            </div>
            <nav className="space-y-1">
              {tabs.map(tab => (
                <Link
                  key={tab.id}
                  to={tab.path}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition ${
                    activeTab === tab.id
                      ? 'bg-green-600 text-white'
                      : 'text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  <span className="relative shrink-0"><tab.icon size={16} />{navBadges[tab.id]}</span>
                  <span>{tab.name}</span>
                </Link>
              ))}
            </nav>
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 min-w-0">
          <div className="bg-white rounded-xl shadow-md min-w-0 p-3 sm:p-4 xl:p-6 border border-gray-200">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminDashboard;
