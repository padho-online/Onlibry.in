import { useMeaningfulActivity } from '../../algorithmx/activity';
import BlogArticleAds from '../../adsmanagerx/components/BlogArticleAds.jsx';
import {effectiveOgUrl} from '../utils/blogPresentation';

import useBlogPanels from '../hooks/useBlogPanels';
import PageSkeleton from '../../components/PageSkeleton';
import ShareDialog from '../components/ShareDialog';
import '../styles/blogger.css';
import 'katex/dist/katex.min.css';
import BlogCard from '../components/BlogCard';
import { sanitizeHtml } from '../utils/sanitizeHtml';

// src/blogger/pages/BlogPage.jsx
// Professional White Mode with Native Share API

import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  getBlogPostBySlug,
  getAllBlogPosts,
  calculateReadingTime
} from '../services/blogService';
import { formatDate } from '../services/blogService';
import { Calendar, Clock, User, Share2 } from 'lucide-react';
import { startBlogView } from '../../services/loggerService';

// SEO Engines
import MetaX from '../../seo/MetaX';
import SchemaX from '../../seo/SchemaX';

import SurfaceAd from '../../adsmanagerx/components/SurfaceAd';

function BlogPage() {
  const { slug } = useParams();

  const [sharing, setSharing] = useState(false);
  const [post, setPost] = useState(null);
  useMeaningfulActivity('blog', post?.id, 'article_read', 'algorithmx', post?.title);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [related, setRelated] = useState([]);
  const [progress, setProgress] = useState(0);
  const [headings, setHeadings] = useState([]);

  const panels = useBlogPanels(!loading && !!post && !error);

  useEffect(() => {
    let active = true;

    getAllBlogPosts(500).then(items => {
      if (active) {
        setRelated(items.filter(p => p.slug !== slug));
      }
    });

    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!post || loading || error) return;

    const root = document.getElementById('onlibry-article-body');
    const panel = panels.current?.querySelector('.blog-reading');

    if (!root || !panel) return;

    panel.scrollTop = 0;

    setHeadings(
      Array.from(root.querySelectorAll('h2,h3,h4')).map((el, i) => {
        el.id = 'article-section-' + i;

        return {
          id: el.id,
          text: el.textContent
        };
      })
    );

    const update = () => {
      const r = root.getBoundingClientRect();

      const bottom = window.matchMedia('(min-width: 901px)').matches
        ? panel.getBoundingClientRect().bottom
        : window.innerHeight;

      setProgress(
        Math.max(
          0,
          Math.min(
            100,
            100 * (bottom - r.top) / Math.max(1, r.height)
          )
        )
      );
    };

    update();

    panel.addEventListener('scroll', update, { passive: true });
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(update)
        : null;

    observer?.observe(root);

    return () => {
      panel.removeEventListener('scroll', update);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, [post, loading, error, panels]);

  useEffect(() => {
    loadPost();
    window.scrollTo(0, 0);
  }, [slug]);

  // Canonical view tracking starts only after a published article has loaded.
  useEffect(() => {
    if (!post || loading || error) return undefined;
    return startBlogView({
      id: post.id,
      slug: post.slug || slug,
      title: post.title,
      category: post.meta?.category || post.category || 'blog'
    });
  }, [post, loading, error, slug]);

  const loadPost = async () => {
    setLoading(true);
    setError(null);

    try {
      const data = await getBlogPostBySlug(slug);

      if (data) {
        setPost(data);
      } else {
        setPost(null);
        setError('Post not found');
      }
    } catch (err) {
      setPost(null);
      setError('Failed to load post');
    } finally {
      setLoading(false);
    }
  };

  const handleShare = async () => {
    const url = `https://onlibry.in/blog/${encodeURIComponent(post.slug)}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: post.title,
          text: post.meta?.description || post.excerpt || '',
          url
        });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
    setSharing(true);
  };

  // Loading State
  if (loading) {
    return (
      <div className="min-h-screen bg-white flex justify-center py-20">
        <PageSkeleton />
      </div>
    );
  }

  // Error State
  if (error || !post) {
    return (
      <div className="min-h-screen bg-white text-center py-20">

        <h1 className="text-2xl font-bold text-gray-800 mb-4">
          Post Not Found
        </h1>

        <p className="text-gray-500 mb-6">
          The blog post you're looking for doesn't exist.
        </p>

        <Link
          to="/blog"
          className="px-5 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition"
        >
          Back to Blog
        </Link>

      </div>
    );
  }

  return (
    <>

      {/* Share Dialog */}
      {sharing && (
        <ShareDialog
          post={post}
          onClose={() => setSharing(false)}
        />
      )}

      {/* MetaX SEO Engine */}
      <MetaX post={post} />

      {/* SchemaX Structured Data Engine */}
      <SchemaX post={post} />

      {/* Canonical URL */}
      <link
        rel="canonical"
        href={`https://onlibry.in/blog/${encodeURIComponent(post.slug)}`}
      />

      {/* Professional White Background */}
      <div className="min-h-screen bg-white">

        {/* Reading Progress Bar */}
        <div className="sticky top-0 z-10 h-1 bg-gray-100">

          <div
            className="h-full bg-green-600"
            style={{ width: progress + '%' }}
          />

        </div>

        {/* Independent Reading Panels */}
        <div
          ref={panels}
          className="blog-shell blog-layout blog-reading-layout blog-independent-panels"
        >

          {/* Main Article */}
          <article
            className="blog-reading"
            tabIndex={0}
            aria-label="Article content"
          >

            <Link
              to="/blog"
              className="text-green-700 text-sm"
            >
              ← All articles
            </Link>

            {/* Article Title */}
            <h1 className="text-3xl md:text-4xl lg:text-5xl font-bold text-gray-900 mb-8 text-center md:text-left leading-tight">
              {post.title}
            </h1>

            {/* Featured Image */}
            {effectiveOgUrl(post) && (
              <div className="mb-10">

                <img
                  src={effectiveOgUrl(post)}
                  alt={post.title}
                  className="blog-featured"
                />

              </div>
            )}

            {/* Table of Contents */}
            {headings.length > 0 && (
              <nav
                aria-label="Table of contents"
                className="border rounded-xl p-4 mb-6"
              >

                <h2 className="font-bold mb-2">
                  Contents
                </h2>

                {headings.map(h => (
                  <a
                    key={h.id}
                    href={'#' + h.id}
                    className="block text-green-700 py-1"
                  >
                    {h.text}
                  </a>
                ))}

              </nav>
            )}

            {/* Content - Professional Typography */}
            <div
              id="onlibry-article-body"
              className="blog-content prose prose-lg max-w-none break-words overflow-x-auto [&_img]:max-w-full [&_img]:h-auto [&_pre]:overflow-x-auto
                         prose-headings:text-gray-900
                         prose-headings:font-bold
                         prose-p:text-gray-700
                         prose-p:leading-relaxed
                         prose-a:text-green-600
                         prose-a:no-underline
                         prose-a:hover:text-green-700
                         prose-a:hover:underline
                         prose-strong:text-gray-900
                         prose-li:text-gray-700
                         prose-blockquote:text-gray-600
                         prose-blockquote:border-l-green-500
                         prose-code:text-gray-800
                         prose-pre:bg-gray-900
                         prose-pre:text-gray-100
                         mb-10"
              dangerouslySetInnerHTML={{
                __html: sanitizeHtml(post.content)
              }}
            />

            <BlogArticleAds key={post.slug} post={post} />

            {/* Divider */}
            <div className="border-t border-gray-200 my-8"></div>

            {/* Meta Info + Share Icon */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">

              <div className="flex flex-wrap items-center gap-5 text-sm text-gray-500">

                {/* Author */}
                <div className="flex items-center gap-2">

                  <User
                    size={15}
                    className="text-gray-400"
                  />

                  <span className="text-gray-700">
                    {post.authorName || 'Onlibry Team'}
                  </span>

                </div>

                {/* Published Date */}
                <div className="flex items-center gap-2">

                  <Calendar
                    size={15}
                    className="text-gray-400"
                  />

                  <span className="text-gray-700">
                    {formatDate(post.publishedAt || post.createdAt)}
                  </span>

                </div>

                {/* Reading Time */}
                <div className="flex items-center gap-2">

                  <Clock
                    size={15}
                    className="text-gray-400"
                  />

                  <span className="text-gray-700">
                    {
                      post.readingTime?.text ||
                      calculateReadingTime(post.content || '').text
                    }
                  </span>

                </div>

              </div>

              {/* Share Button - Native on Mobile, Copy on Desktop */}
              <button
                onClick={handleShare}
                className="flex items-center gap-2 px-4 py-2 bg-gray-50 hover:bg-gray-100 rounded-lg transition text-gray-600 hover:text-gray-800 border border-gray-200"
                title="Share this post"
              >

                <Share2 size={16} />

                <span className="text-sm">
                  Share
                </span>

              </button>

            </div>

            {/* Article Tags */}
            {post.meta?.tags && (
              <div className="flex flex-wrap gap-2 mt-4 pt-2">

                <span className="text-xs text-gray-400 mr-1">
                  Tags:
                </span>

                {post.meta.tags.split(',').map((tag, i) => (
                  <span
                    key={i}
                    className="px-3 py-1 bg-gray-50 text-gray-600 text-xs rounded-full border border-gray-200 hover:bg-gray-100 transition"
                  >
                    #{tag.trim()}
                  </span>
                ))}

              </div>
            )}

          </article>

          {/* Sidebar */}
          <aside
            className="blog-sidebar"
            tabIndex={0}
            aria-label="More and latest articles"
          >

            {/* More Articles (no view-count ordering) */}
            {(() => {
              const sorted = [...related].sort(
                (a, b) =>
                  new Date(b.publishedAt || b.createdAt) -
                  new Date(a.publishedAt || a.createdAt)
              );
              const more = sorted.slice(4, 8);
              return more.length > 0 ? (
                <section>
                  <h2>More articles</h2>
                  {more.map(item => (
                    <BlogCard key={item.id} post={item} />
                  ))}
                </section>
              ) : null;
            })()}

            <SurfaceAd placement="blog_sidebar" desktopMin={901} blocked={!!(post.isPremium || post.isPaid || post.is_premium || post.price)}/>

            {/* Latest Articles */}
            <section>

              <h2>Latest articles</h2>

              {[...related]
                .sort(
                  (a, b) =>
                    new Date(b.publishedAt || b.createdAt) -
                    new Date(a.publishedAt || a.createdAt)
                )
                .slice(0, 4)
                .map(item => (
                  <BlogCard
                    key={item.id}
                    post={item}
                  />
                ))}

            </section>

          </aside>

        </div>

      </div>

    </>
  );
}

export default BlogPage;
