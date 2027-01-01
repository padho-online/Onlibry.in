import { sendToLoggerX } from '../services/loggerService';
import { useMeaningfulArticle } from '../algorithmx/activity';
import PageSkeleton from '../components/PageSkeleton';
// src/pages/NotificationDetailPage.jsx
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { examNoticeMetadata, getExamUpdates } from '../services/examFetchService';
import ExamNoticePdfViewer from '../components/ExamNoticePdfViewer';
import { downloadOriginalPdf } from '../utils/examNoticePdf';
import { getNotificationByIdFromD1 } from '../services/d1Service';
import { getCategoryColorClass } from '../services/categoryService';
import { ArrowLeft, Calendar, Download, ExternalLink, FileText, GraduationCap, Building2, Tag } from 'lucide-react';


function NotificationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ loadedId: null, notification: null, error: null });
  const loading = state.loadedId !== id;
  const notification = loading ? null : state.notification;
  const error = loading ? null : state.error;
  const resourceId=notification?.id==null?null:String(notification.id);
  useMeaningfulArticle('notice',resourceId);
  useEffect(()=>{
    if (!resourceId) return;
    sendToLoggerX('article_open','algorithmx',{resource_type:'notice',resource_id:resourceId});
    if (!id.startsWith('examfetch:')) {
      const key = `notif_viewed_${resourceId}`;
      try {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          const apiBase = import.meta.env.VITE_D1_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
          fetch(`${apiBase}/api/notifications/${encodeURIComponent(resourceId)}/view`, { method: 'POST', keepalive: true }).catch(() => {});
        }
      } catch {
        // Ignore storage errors in private browsing.
      }
    }
  },[id, resourceId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = id.startsWith('examfetch:') ? (await getExamUpdates()).find(r => String(r.id) === id.slice(10)) : await getNotificationByIdFromD1(id);
        if (active) {
          setState({ loadedId: id, notification: data || null, error: data ? null : 'Notification not found' });
        }
      } catch {
        if (active) setState({ loadedId: id, notification: null, error: 'Unable to load notification' });
      }
    })();
    return () => { active = false; };
  }, [id]);

  const formatDate = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    alert('Link copied to clipboard!');
  };

  const categoryColorClass = notification?.category_color ? 
    getCategoryColorClass(notification.category_color) : '';

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[60vh]">
        <PageSkeleton />
      </div>
    );
  }

  if (error || !notification) {
    return (
      <div className="text-center py-12">
        <div className="text-5xl mb-3">⚠️</div>
        <h2 className="text-xl font-semibold text-gray-800 mb-2">{error || 'Not Found'}</h2>
        <p className="text-gray-500 mb-4">The notification you're looking for doesn't exist.</p>
        <button
          onClick={() => navigate('/notifications')}
          className="px-5 py-2 bg-green-600 text-white rounded-lg text-sm"
        >
          Back to Notifications
        </button>
      </div>
    );
  }

  if (id.startsWith('examfetch:')) {
    const { title: metaTitle, description: metaDescription, canonical } = examNoticeMetadata(notification);
    const publishedLabel = notification.published
      ? `Published: ${notification.published}`
      : notification.examPeriod
        ? `Exam period (inferred): ${notification.examPeriod}`
        : 'Date unavailable';
    const courseLabel = [
      notification.courses,
      notification.semester ? `Semester ${notification.semester}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const categoryLabel = notification.type || 'Exam Notice';
    const viewerPdfUrl = notification.mirroredUrl
      || (notification.url ? `/api/exam-updates?mirror=${encodeURIComponent(String(notification.id))}` : '');

    return (
      <>
        <title>{metaTitle}</title>
        <meta name="description" content={metaDescription} />
        <link rel="canonical" href={canonical} />
        <div className="w-full min-w-0 space-y-4">
          <header className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 sm:px-5 sm:py-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <button
                type="button"
                onClick={() => navigate('/notifications')}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-green-700 hover:text-green-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 rounded"
              >
                <ArrowLeft size={15} />
                Back to Notifications
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {notification.url && (
                  <a
                    href={notification.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-green-800 hover:bg-green-50 transition"
                  >
                    <FileText size={14} />
                    Notice
                  </a>
                )}
                {notification.source && (
                  <a
                    href={notification.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                  >
                    <ExternalLink size={14} />
                    Source
                  </a>
                )}
                {viewerPdfUrl && (
                  <button
                    type="button"
                    onClick={() => downloadOriginalPdf(viewerPdfUrl, notification.title)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs sm:text-sm font-medium text-white hover:bg-green-700 transition"
                  >
                    <Download size={14} />
                    Download PDF
                  </button>
                )}
              </div>
            </div>

            <h1 className="!text-slate-900 text-lg sm:text-xl lg:text-2xl font-bold leading-snug break-words">
              {notification.title}
            </h1>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-slate-600">
              {notification.university && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-green-700">
                  <Building2 size={14} className="shrink-0" />
                  <span>{notification.university}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Calendar size={14} className="shrink-0 text-slate-400" />
                <span>{publishedLabel}</span>
              </span>
              {courseLabel && (
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap size={14} className="shrink-0 text-slate-400" />
                  <span>{courseLabel}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-0.5 text-xs font-medium text-green-800">
                <Tag size={12} className="shrink-0" />
                <span>{categoryLabel}</span>
              </span>
            </div>
          </header>

          <ExamNoticePdfViewer
            pdfUrl={viewerPdfUrl}
            originalUrl={notification.url}
            title={notification.title}
            sourceUrl={notification.source}
          />
        </div>
      </>
    );
  }

  return (
    <div className="bg-white rounded-xl p-4 md:p-6 max-w-3xl mx-auto">
      {/* Back Button */}
      <button
        onClick={() => navigate('/notifications')}
        className="mb-4 text-sm text-green-600 hover:text-green-700 flex items-center gap-1"
      >
        ← Back to Notifications
      </button>

      {/* Notification Card */}
      <div className="bg-white rounded-xl shadow-lg overflow-hidden border border-gray-200">
        {/* Header with Category */}
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center gap-3 mb-4 flex-wrap">
            <span className={`text-xs px-3 py-1 rounded-full ${categoryColorClass}`}>
              <span className="mr-1">{notification.category_icon}</span>
              {notification.category_name}
            </span>
            {notification.is_pinned === 1 && (
              <span className="text-xs bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full">
                📌 Pinned
              </span>
            )}
            <span className="text-xs text-gray-400">
              👁️ {notification.views || 0} views
            </span>
          </div>
          
          <h1 className="text-xl md:text-2xl font-bold text-gray-800 mb-3">
            {notification.title}
          </h1>
          
          <div className="flex items-center gap-4 text-xs text-gray-500">
            <span>📅 {formatDate(notification.published_at)}</span>
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          <div className="prose prose-sm max-w-none">
            {notification.content.split('\n').map((paragraph, idx) => (
              <p key={idx} className="text-gray-700 mb-3 leading-relaxed">
                {paragraph}
              </p>
            ))}
          </div>
        </div>

        {/* Footer with Actions */}
        <div className="p-6 bg-white border-t border-gray-200">
          <div className="flex flex-wrap gap-3">
            {notification.link && (
              <a
                href={notification.link}
                target="_blank"
                rel="noopener noreferrer"
                className="px-5 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition"
              >
                🔗 Visit Link
              </a>
            )}
            <button
              onClick={handleShare}
              className="px-5 py-2 bg-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-300 transition"
            >
              📢 Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default NotificationDetailPage;