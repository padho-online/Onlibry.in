// src/App.jsx
// Onlibry Application
// CanonicalX V1 - Dynamic SEO Canonical Integration
// Blog CMS + Notifications + Admin Dashboard
// Page View Logging + Protected Routes

import React, { lazy, Suspense, useEffect } from 'react';
import PageSkeleton from './components/PageSkeleton';
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation
} from 'react-router-dom';

// Context Providers
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CartProvider } from './contexts/CartContext';

// SEO Engine
import CanonicalX from './seo/CanonicalX';
import MetaX from './seo/MetaX';
import SchemaX from './seo/SchemaX';
import { FileDiscovery } from './algorithmx/Discovery';

// Analytics and Logging
import { initPageViewLogger, logPageView, logSearch } from './services/loggerService';

// Layout and Route Protection
import MainLayout from './layouts/MainLayout';
import ProtectedRoute from './components/ProtectedRoute';
import AdminGuard from './components/AdminGuard';

// Public Pages
import HomePage from './pages/HomePage';
import { booksEnabled } from './booksenginex/client';
const PublicBooks = lazy(() => import('./booksenginex/PublicBooks'));
const BookAdmin = lazy(() => import('./booksenginex/BookAdmin'));
const BookBulkX = lazy(() => import('./booksenginex/BookBulkX'));
const SiteSearch = lazy(() => import('./pages/SiteSearch'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const UserManualPage = lazy(() => import('./pages/UserManualPage'));
const PricingPage = lazy(() => import('./pages/PricingPage'));
const SubscriptionXPage = lazy(() => import('./pages/SubscriptionXPage'));
const MySubscriptionsPage = lazy(() => import('./pages/MySubscriptionsPage'));
const FilesPage = lazy(() => import('./pages/FilesPage'));
const FoldersPage = lazy(() => import('./pages/FoldersPage'));
const SavedFilesPage = lazy(() => import('./pages/SavedFilesPage'));
const MockTestsPage = lazy(() => import('./pages/MockTestsPage'));
const ExamPage = lazy(() => import('./pages/ExamPage'));
const ExamResultsPage = lazy(() => import('./pages/ExamResultsPage'));
const QuizzesPage = lazy(() => import('./pages/QuizzesPage'));
const QuizExamPage = lazy(() => import('./pages/QuizExamPage'));
const QuizResultsPage = lazy(() => import('./pages/QuizResultsPage'));
const ViewerPage = lazy(() => import('./pages/ViewerPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

// Blog Pages
const BlogHome = lazy(() => import('./blogger/pages/BlogHome'));
const BlogPage = lazy(() => import('./blogger/pages/BlogPage'));
const BlogDashboard = lazy(() => import('./blogger/pages/BlogDashboard'));
const CreatePost = lazy(() => import('./blogger/pages/CreatePost'));
const EditPost = lazy(() => import('./blogger/pages/EditPost'));

// Notification Pages
const ExamUpdatesPage = lazy(() => import('./pages/ExamUpdatesPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const NotificationDetailPage = lazy(() => import('./pages/NotificationDetailPage'));

// Information Pages
const InfoHub = lazy(() => import('./Info/InfoHub'));

// Admin Pages
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminUserManual = lazy(() => import('./pages/admin/AdminUserManual'));
const UsersManager = lazy(() => import('./pages/admin/UsersManager'));
const UserActivity = lazy(() => import('./pages/admin/UserActivity'));
const IndexXDashboard = lazy(() => import('./pages/admin/IndexXDashboard'));
const RecruitFetchX = lazy(() => import('./pages/admin/RecruitFetchX'));
const CurrentAffairsPage = lazy(() => import('./pages/CurrentAffairsPage'));
const CurrentAffairsX = lazy(() => import('./pages/admin/CurrentAffairsX'));
const AdsManagerX = lazy(() => import('./pages/admin/AdsManagerX'));
import {AdsProvider} from './adsmanagerx/context/AdsContext';
const ExamEngineX = lazy(() => import('./pages/admin/ExamEngineX'));
const ExamBulkX = lazy(() => import('./pages/admin/ExamBulkX'));
const SubscriptionManager = lazy(() => import('./pages/admin/SubscriptionManager'));
const NoticeFeedback = lazy(() => import('./pages/admin/NoticeFeedback'));
const InstaPublishX = lazy(() => import('./pages/admin/InstaPublishX'));
const PdfBrandingPage = lazy(() => import('./pages/admin/PdfBrandingPage'));
const FileCollectionsAdmin = lazy(() => import('./pages/admin/FileCollectionsAdmin'));
const FileCollectionPage = lazy(() => import('./pages/FileCollections'));
const FilesManager = lazy(() => import('./pages/admin/FilesManager'));
const FileUploadManager = lazy(() => import('./pages/admin/FileUploadManager'));
const AlgorithmX = lazy(() => import('./pages/admin/AlgorithmX'));
const HomeEditor = lazy(() => import('./pages/admin/HomeEditor'));


// ========================================
// PAGE VIEW TRACKER
// ========================================

function RouteChangeTracker() {
  const location = useLocation();
  const { user, loading } = useAuth();
  const uid = user?.uid;

  useEffect(initPageViewLogger, []);
  useEffect(() => {
    if (!loading) logPageView(location.pathname);
  }, [location.pathname, uid, loading]);

  useEffect(() => {
    const path = location.pathname;
    if (loading || /^\/(?:admin|files|mock-tests|quizzes|books)(?:\/|$)/.test(path)) return;
    let timer;
    function onSearch(event) {
      const field = event.target;
      if (!(field instanceof HTMLInputElement) ||
          !field.matches('input[type="search"], input[role="searchbox"], input[type="text"][placeholder^="Search" i], input:not([type])[placeholder^="Search" i]')) return;
      clearTimeout(timer);
      const value = field.value.trim();
      if (value) timer = setTimeout(() => void logSearch(value, null, path), 800);
    }
    document.addEventListener('input', onSearch);
    return () => {
      document.removeEventListener('input', onSearch);
      clearTimeout(timer);
    };
  }, [location.pathname, loading]);

  return null;
}


// ========================================
// MAIN APPLICATION
// ========================================

function App() {

  return (
    <ThemeProvider>
      <AuthProvider><AdsProvider>
        <CartProvider>
          <Router>
  <CanonicalX />
  <MetaX />
  <SchemaX />
  <MainLayout>

              {/* Page View Tracking */}
              <RouteChangeTracker />

              <Suspense fallback={<PageSkeleton/>}>
              <Routes>

                {/* =========================
                    PUBLIC ROUTES
                ========================= */}

                <Route path="/" element={<HomePage />} />
                <Route path="/user-manual" element={<UserManualPage />} />
                <Route path="/current-affairs/*" element={<CurrentAffairsPage />} />

                <Route
                  path="/login"
                  element={<LoginPage />}
                />

                <Route
                  path="/pricing"
                  element={<PricingPage />}
                />

                <Route
                  path="/subscriptionx"
                  element={<SubscriptionXPage />}
                />

                <Route
                  path="/my-subscriptions"
                  element={
                    <ProtectedRoute>
                      <MySubscriptionsPage />
                    </ProtectedRoute>
                  }
                />


                {/* =========================
                    FILES AND FOLDERS
                ========================= */}

                <Route
                  path="/files"
                  element={<FileDiscovery><FilesPage /></FileDiscovery>}
                />

                {booksEnabled && <Route path="/books">
                  <Route index element={<PublicBooks />} />
                  <Route path=":bookSlug" element={<PublicBooks />} />
                  <Route path=":bookSlug/read/:unitId?/:topicId?/:questionId?" element={<PublicBooks reading />} />
                </Route>}
                {booksEnabled && <Route path="/search" element={<SiteSearch />} />}
                <Route path="/files/collections/:slug" element={<FileCollectionPage />} />

                <Route
                  path="/files/search/:mode/:query*"
                  element={<FilesPage />}
                />

                <Route
                  path="/files/search/:query*"
                  element={<FilesPage />}
                />

                <Route
                  path="/folders"
                  element={<FoldersPage />}
                />


                {/* =========================
                    MOCK TESTS
                ========================= */}

                <Route
                  path="/mock-tests"
                  element={<MockTestsPage />}
                />

                <Route
                  path="/mock-test/:examName"
                  element={<ExamPage />}
                />

                <Route
                  path="/mock-test-results"
                  element={<ExamResultsPage />}
                />


                {/* =========================
                    QUIZZES
                ========================= */}

                <Route
                  path="/quizzes"
                  element={<QuizzesPage />}
                />

                <Route
                  path="/quiz/:quizName"
                  element={<QuizExamPage />}
                />

                <Route
                  path="/quiz-results"
                  element={<QuizResultsPage />}
                />


                {/* =========================
                    PUBLIC BLOG ROUTES
                ========================= */}

                <Route
                  path="/blog"
                  element={<BlogHome />}
                />

                <Route
                  path="/blog/:slug"
                  element={<BlogPage />}
                />


                {/* =========================
                    EXAM AND NOTIFICATIONS
                ========================= */}

                <Route
                  path="/exam-updates"
                  element={<ExamUpdatesPage />}
                />

                <Route
                  path="/notifications"
                  element={<NotificationsPage />}
                />

                <Route
                  path="/notification/:id"
                  element={<NotificationDetailPage />}
                />


                {/* =========================
                    INFORMATION ROUTES
                ========================= */}

                <Route
                  path="/info"
                  element={<InfoHub />}
                />

                <Route
                  path="/info/:tab"
                  element={<InfoHub />}
                />


                {/* =========================
                    PROTECTED BLOG ROUTES
                ========================= */}

                <Route
                  path="/blog/dashboard"
                  element={
                    <ProtectedRoute>
                      <BlogDashboard />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/blog/create"
                  element={
                    <ProtectedRoute>
                      <CreatePost />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/blog/edit/:id"
                  element={
                    <ProtectedRoute>
                      <EditPost />
                    </ProtectedRoute>
                  }
                />


                {/* =========================
                    PROTECTED USER ROUTES
                ========================= */}

                <Route path="/saved-collections" element={<Navigate to="/saved-files?tab=collections" replace />} />
                <Route
                  path="/saved-files"
                  element={
                    <ProtectedRoute>
                      <SavedFilesPage />
                    </ProtectedRoute>
                  }
                />


                {/* =========================
                    FILE VIEWER
                ========================= */}

                <Route
                  path="/viewer/:fileId"
                  element={<ViewerPage />}
                />

                <Route
                  path="/viewer"
                  element={<ViewerPage />}
                />


                {/* =========================
                    ADMIN ROUTES
                ========================= */}

                <Route
                  path="/admin"
                  element={
                    <AdminGuard>
                      <AdminDashboard />
                    </AdminGuard>
                  }
                >

                  <Route
                    index
                    element={<FileUploadManager />}
                  />

                  <Route path="pdf-branding" element={<PdfBrandingPage />} />
                  {booksEnabled && <Route path="books">
                    <Route index element={<BookAdmin />} />
                    <Route path="create" element={<BookAdmin create />} />
                    <Route path="bulk" element={<BookBulkX />} />
                    <Route path=":bookId/edit" element={<BookAdmin />} />
                  </Route>}
                  <Route path="filecollectionsx" element={<FileCollectionsAdmin />} />
                  <Route
                    path="upload"
                    element={<FileUploadManager />}
                  />

                  <Route
                    path="files"
                    element={<FilesManager />}
                  />

                  <Route
                    path="home"
                    element={<HomeEditor />}
                  />

                  <Route path="users" element={<UsersManager />} />
                  <Route path="algorithmx" element={<AlgorithmX />} />
                  <Route path="user-activity" element={<UserActivity />} />
                  <Route path="seo" element={<IndexXDashboard />} />
                  <Route path="currentaffairsx" element={<CurrentAffairsX />} />
                  <Route path="recruitfetchx" element={<RecruitFetchX />} />
                  <Route path="bloggerx" element={<RecruitFetchX />} />
                  <Route path="adsmanagerx" element={<AdsManagerX />} />
                  <Route path="instagram" element={<InstaPublishX />} />
                  <Route path="examenginex" element={<ExamEngineX />} />
                  <Route path="examenginex/bulk" element={<ExamBulkX />} />
                  <Route path="subscriptionx" element={<SubscriptionManager />} />
                  <Route path="notice-feedback" element={<NoticeFeedback />} />
                  <Route path="user-manual" element={<AdminUserManual />} />

                </Route>


                {/* =========================
                    404 NOT FOUND
                ========================= */}

                <Route
                  path="*"
                  element={<NotFoundPage />}
                />

              </Routes>
              </Suspense>

            </MainLayout>

          </Router>
        </CartProvider>
      </AdsProvider></AuthProvider>
    </ThemeProvider>
  );
}

export default App;
