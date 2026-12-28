import { effectiveOgUrl, canonicalBlogUrl } from '../utils/blogPresentation';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Share2 } from 'lucide-react';
import { formatDate } from '../utils/readingTime';
import ShareDialog from './ShareDialog';
import '../styles/blogger.css';

export default function BlogCard({ post }) {
  const title = useRef(null);
  const [lines, setLines] = useState(2);
  const [failed, setFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  useLayoutEffect(() => {
    const el = title.current;
    if (!el) return;
    const measure = () => setLines(el.getBoundingClientRect().height > 21 ? 2 : 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [post.title]);

  const handleShare = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const url = canonicalBlogUrl(post.slug);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: post.title,
          text: post.meta?.description || post.excerpt || '',
          url
        });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    setSharing(true);
  };

  return (
    <article className="blog-card">
      <Link to={`/blog/${post.slug}`} className="blog-card-copy">
        <h3 ref={title}>{post.title}</h3>
        <p style={{ WebkitLineClamp: 4 - lines }}>{post.meta?.description || post.excerpt || post.content?.replace(/<[^>]*>/g, ' ')}</p>
        <footer><span>{formatDate(post.publishedAt || post.createdAt)}</span></footer>
      </Link>
      <button
        type="button"
        className="blog-card-share"
        aria-label={`Share ${post.title || 'article'}`}
        title="Share article"
        onClick={handleShare}
      >
        <Share2 size={14} aria-hidden="true" />
      </button>
      {effectiveOgUrl(post) && !failed && (
        <img src={effectiveOgUrl(post)} alt="" loading="lazy" onError={() => setFailed(true)} />
      )}
      {sharing && <ShareDialog post={post} onClose={() => setSharing(false)} />}
    </article>
  );
}
