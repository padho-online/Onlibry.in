// src/blogger/pages/CreatePost.jsx

import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import HtmlEditor from '../components/HtmlEditor';
import SeoPanel from '../components/SeoPanel';
import PublishPanel from '../components/PublishPanel';
import { generateSlug, calculateReadingTime, createBlogPost } from '../services/blogService';

function CreatePost() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [contentState, setContent] = useState('');
  const editorRef = useRef(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [meta, setMeta] = useState({
    title: '',
    description: '',
    slug: '',
    ogImage: '',
    tags: '',
  });

  const handlePublish = async (postData) => {
    const content = editorRef.current?.getContent() ?? contentState;
    if (!user) {
      alert('Please login first');
      navigate('/login');
      return;
    }

    if (!title.trim()) {
      alert('Please enter a title');
      return;
    }

    if (!content.trim()) {
      alert('Please enter content');
      return;
    }

    setIsSaving(true);
    setSaveError('');
    try {
      const finalSlug = String(meta.slug || '').trim() || generateSlug(title);
      if (!finalSlug) {
        setSaveError('Slug must use lowercase letters, numbers and hyphens.');
        return;
      }
      const readingTime = calculateReadingTime(content);

      const newPost = {
        title: title.trim(),
        content: content,
        slug: finalSlug,
        meta: {
          slug: finalSlug,
          title: meta.title || title,
          description: meta.description || content.replace(/<[^>]*>/g, '').substring(0, 160),
          ogImage: meta.ogImage || '',
          tags: meta.tags || '',
        },
        readingTime,
        authorId: user.uid,
        authorName: user.displayName || user.email?.split('@')[0] || 'Anonymous',
        authorEmail: user.email,
        status: postData.status,
        publishedAt: postData.status === 'published' ? new Date().toISOString() : null,
        scheduledFor: postData.scheduledFor || null,
      };

      const result = await createBlogPost(newPost);

      if (result.success) {
        editorRef.current?.markSaved();
        alert('✅ Post published successfully!');
        navigate('/blog/dashboard');
      } else {
        setSaveError(result.code === 'SLUG_CONFLICT'
          ? 'This slug is already used by another post. Choose a different slug before publishing.'
          : ('Failed to publish: ' + (result.error || 'Unknown error')));
      }
    } catch (error) {
      console.error('Failed to publish:', error);
      setSaveError('Failed to publish post. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveDraft = async (draftData) => {
    const content = editorRef.current?.getContent() ?? contentState;
    if (!title.trim()) {
      alert('Please enter a title');
      return;
    }

    setIsSaving(true);
    setSaveError('');
    try {
      const finalSlug = String(meta.slug || '').trim() || generateSlug(title);
      if (!finalSlug) {
        setSaveError('Slug must use lowercase letters, numbers and hyphens.');
        return;
      }
      const readingTime = calculateReadingTime(content);

      const draftPost = {
        title: title.trim(),
        content: content,
        slug: finalSlug,
        meta: {
          slug: finalSlug,
          title: meta.title || title,
          description: meta.description || content.replace(/<[^>]*>/g, '').substring(0, 160),
          ogImage: meta.ogImage || '',
          tags: meta.tags || '',
        },
        readingTime,
        authorId: user.uid,
        authorName: user.displayName || user.email?.split('@')[0] || 'Anonymous',
        authorEmail: user.email,
        status: 'draft',
        publishedAt: null,
      };

      const result = await createBlogPost(draftPost);

      if (result.success) {
        editorRef.current?.markSaved();
        alert('✅ Draft saved successfully!');
        navigate('/blog/dashboard');
      } else {
        setSaveError(result.code === 'SLUG_CONFLICT'
          ? 'This slug is already used by another post. Choose a different slug before saving.'
          : ('Failed to save draft: ' + (result.error || 'Unknown error')));
      }
    } catch (error) {
      console.error('Failed to save draft:', error);
      setSaveError('Failed to save draft. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 py-3 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/blog/dashboard')} className="text-gray-600 hover:text-gray-800">
            ← Dashboard
          </button>
          <h1 className="text-xl font-bold text-gray-800">Create New Post</h1>
        </div>
      </div>

      {/* Title */}
      <div className="max-w-7xl mx-auto px-4 py-4">
        {saveError && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{saveError}</p>}
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Post Title..."
          className="w-full text-3xl md:text-4xl font-bold border-none outline-none bg-transparent placeholder-gray-300"
        />
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <HtmlEditor editorRef={editorRef} draftKey={`onlibry-editor:${user?.uid || "guest"}:new`} onSaveDraft={()=>handleSaveDraft({status:"draft"})} content={contentState} onChange={setContent} placeholder="Write your blog post here..." />
          </div>
          <div className="space-y-6">
            <SeoPanel postTitle={title} meta={meta} onUpdate={setMeta} previewUrl="https://onlibry.in/blog/" />
            <PublishPanel
              post={{ title, content: contentState, status: 'draft' }}
              onPublish={handlePublish}
              onSaveDraft={handleSaveDraft}
              isSaving={isSaving}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default CreatePost;