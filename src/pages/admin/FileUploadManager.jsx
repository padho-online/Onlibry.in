import { Link } from 'react-router-dom';
import { contentPrice } from '../../../lib/content-price.js';
import "./AdminResponsive.css";
// src/pages/admin/FileUploadManager.jsx

import React, { useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { isPdf, publishUploadedDocument, uploadDocument } from '../../services/pdfUploadService';
import { PdfTemplatePicker, PdfUploadPreview, resolvePdfTemplate, usePdfTemplates } from './PdfTemplatePicker';

function FileUploadManager() {
  const { user } = useAuth();
  const [filesList, setFilesList] = useState([]);
  const library = usePdfTemplates();
  const [defaultTemplate, setDefaultTemplate] = useState('default');
  const [preview, setPreview] = useState(null);
  const uploadLock = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const [message, setMessage] = useState({ type: '', text: '' });
  
  // Default metadata for all files
  const [defaultMetadata, setDefaultMetadata] = useState({
    price: '',
    isPremium: true,
    showOnWebsite: true,
    tags: ''
  });

  // Add files to upload queue
  const handleFileSelect = (e) => {
    const selectedFiles = Array.from(e.target.files);
    const newFiles = selectedFiles.map(file => ({
      id: Math.random().toString(36).substring(2, 10),
      file: file,
      name: file.name,
      size: file.size,
      type: file.type,
      status: 'pending',
      template: defaultTemplate,
      metadata: { ...defaultMetadata, name: file.name }
    }));
    
    setFilesList(prev => [...prev, ...newFiles]);
    setMessage({ type: 'info', text: `${newFiles.length} file(s) added to queue` });
  };

  // Remove file from queue
  const removeFile = (fileId) => {
    setFilesList(prev => prev.filter(f => f.id !== fileId));
    setUploadProgress(prev => {
      const newProgress = { ...prev };
      delete newProgress[fileId];
      return newProgress;
    });
  };

  // Update metadata for a specific file
  const updateFileMetadata = (fileId, field, value) => {
    setFilesList(prev => prev.map(file => 
      file.id === fileId 
        ? { ...file, metadata: { ...file.metadata, [field]: value } }
        : file
    ));
  };

  // Apply default metadata to all files
  const applyDefaultToAll = () => {
    setFilesList(prev => prev.map(file => (
      file.status === 'success'
        ? file
        : {
            ...file,
            metadata: { ...defaultMetadata, name: file.metadata?.name || file.name }
          }
    )));
    setMessage({ type: 'info', text: 'Default metadata applied to pending files' });
  };

  const clearCompletedFiles = () => {
    const completedIds = new Set(filesList.filter(f => f.status === 'success').map(f => f.id));
    setFilesList(prev => prev.filter(f => f.status !== 'success'));
    setUploadProgress(prev => {
      const next = { ...prev };
      completedIds.forEach(id => delete next[id]);
      return next;
    });
  };

  const copyViewerLink = async (fileId, rowId) => {
    const url = `${window.location.origin}/viewer/${encodeURIComponent(fileId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(rowId);
      setMessage({ type: 'success', text: `Link copied: ${url}` });
      setTimeout(() => setCopiedId(prev => prev === rowId ? null : prev), 2000);
    } catch {
      window.prompt('Copy viewer link:', url);
    }
  };

  // Clear all files from queue
  const clearAllFiles = () => {
    if (filesList.length > 0 && window.confirm(`Clear ${filesList.length} files from queue?`)) {
      setFilesList([]);
      setUploadProgress({});
      setMessage({ type: 'info', text: 'Queue cleared' });
    }
  };

  // Get client IP
  const getClientIP = async () => {
    try {
      const response = await fetch('https://api.ipify.org?format=json');
      const data = await response.json();
      return data.ip;
    } catch (error) {
      return 'unknown';
    }
  };

  const changeTemplate = (id, template) => {
    setPreview(null);
    setFilesList(previous => previous.map(item => item.id === id ? { ...item, template } : item));
  };

  const handleUploadAll = async () => {
    if (uploadLock.current) return;
    uploadLock.current = true;
    setPreview(null);
    setUploading(true);
    const userIp = await getClientIP();
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < filesList.length; i++) {
      const fileItem = filesList[i];
      if (fileItem.status === 'success') continue;
      
      setFilesList(prev => prev.map(f => 
        f.id === fileItem.id ? { ...f, status: 'uploading' } : f
      ));
      setUploadProgress(prev => ({ ...prev, [fileItem.id]: { status: 'uploading', stage: 'Preparing PDF' } }));
      
      try {
        const price = fileItem.metadata.isPremium ? contentPrice(fileItem.metadata.price) : 0;
        if (price === null) throw new Error('Enter a valid file price');
        const title = fileItem.metadata.name || fileItem.file.name;
        const template = isPdf(fileItem.file) ? resolvePdfTemplate(library.studio, fileItem.template) : null;
        const uploadResult = await uploadDocument(fileItem.file, { template, title, onProgress: (stage, current, total) => {
          setUploadProgress(previous => ({ ...previous, [fileItem.id]: { status: 'uploading', stage, current, total } }));
        } });
        setUploadProgress(previous => ({ ...previous, [fileItem.id]: { status: 'uploading', stage: 'Saving file record' } }));

        // Add to Google Sheet

        const showOnWebsiteValue = fileItem.metadata.showOnWebsite === true;
        
        const sheetData = {
          fileId: uploadResult.fileId,
          fileName: fileItem.metadata.name || fileItem.file.name,
          fileSize: uploadResult.fileSize,
          mimeType: uploadResult.mimeType,
          price,
          isPremium: fileItem.metadata.isPremium,
          showOnWebsite: showOnWebsiteValue,
          tags: fileItem.metadata.tags || '',
          cloudflareKey: uploadResult.fileId,
          uploadedBy: user?.email,
          uploadedByName: user?.displayName || user?.email?.split('@')[0],
          userIp: userIp,
          userAgent: navigator.userAgent
        };
        
        await publishUploadedDocument(fileItem.file, sheetData);
        
        setUploadProgress(prev => ({ ...prev, [fileItem.id]: { status: 'success', progress: 100 } }));
        setFilesList(prev => prev.map(f => 
          f.id === fileItem.id
            ? { ...f, status: 'success', error: '', uploadedFileId: uploadResult.fileId }
            : f
        ));
        
        successCount++;
        
      } catch (error) {
        console.error(`Failed to upload ${fileItem.name}:`, error);
        setUploadProgress(prev => ({ ...prev, [fileItem.id]: { status: 'failed', error: error.message } }));
        setFilesList(prev => prev.map(f => 
          f.id === fileItem.id ? { ...f, status: 'failed', error: error.message } : f
        ));
        failCount++;
      }
    }

    uploadLock.current = false;
    setUploading(false);
    setMessage({
      type: failCount > 0 ? 'error' : 'success',
      text: `Upload complete! ${successCount} succeeded, ${failCount} failed.`
    });
  };

  // Format file size
  const formatFileSize = (bytes) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  };

  // Get status badge
  const getStatusBadge = (fileItem) => {
    const progress = uploadProgress[fileItem.id];
    
    if (progress?.status === 'success' || fileItem.status === 'success') {
      return <span className="px-2 py-1 bg-green-100 text-green-700 rounded-full text-xs">✅ Uploaded</span>;
    }
    if (progress?.status === 'failed' || fileItem.status === 'failed') {
      return <span className="px-2 py-1 bg-red-100 text-red-700 rounded-full text-xs">❌ Failed</span>;
    }
    if (progress?.status === 'uploading' || fileItem.status === 'uploading') {
      return <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-full text-xs">⏳ Uploading...</span>;
    }
    return <span className="px-2 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">Pending</span>;
  };

  return (
    <div className="admin-responsive admin-files">
      {/* Header */}
      <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
        <h2 className="text-xl font-bold text-gray-800 dark:text-white">
          📤 Multiple Files Upload
        </h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/pdf-branding" className="text-green-700 underline">PDF templates</Link>
          {filesList.length > 0 && !uploading && (
            <>
              <button
                onClick={applyDefaultToAll}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Apply Default to All
              </button>
              {filesList.some(f => f.status === 'success') && (
                <button
                  onClick={clearCompletedFiles}
                  className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700"
                >
                  Clear Completed
                </button>
              )}
              <button
                onClick={clearAllFiles}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
              >
                Clear All
              </button>
              <button
                onClick={handleUploadAll}
                className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
              >
                Upload All ({filesList.length})
              </button>
            </>
          )}
        </div>
      </div>

      <PdfTemplatePicker library={library} value={defaultTemplate} onChange={setDefaultTemplate} disabled={uploading}/>
      {preview && <section className="my-4 space-y-2">
        <button type="button" className="underline" onClick={() => setPreview(null)}>Close PDF preview</button>
        <PdfUploadPreview key={preview.key} file={preview.file} title={preview.title} template={preview.template}/>
      </section>}
      {/* Message */}
      {message.text && (
        <div className={`mb-4 p-3 rounded-lg ${
          message.type === 'success' ? 'bg-green-100 text-green-700' :
          message.type === 'error' ? 'bg-red-100 text-red-700' :
          'bg-blue-100 text-blue-700'
        }`}>
          {message.text}
        </div>
      )}

      {/* Default Metadata Section */}
      <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-4 mb-6">
        <h3 className="font-semibold mb-3 text-gray-800 dark:text-white">Default Metadata (applies to all files)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1">Price (₹)</label>
            <input
              type="number"
              value={defaultMetadata.isPremium ? defaultMetadata.price : 0}
              disabled={!defaultMetadata.isPremium}
              onChange={(e) => setDefaultMetadata({ ...defaultMetadata, price: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg disabled:bg-gray-200 disabled:text-gray-400"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Tags</label>
            <input
              type="text"
              value={defaultMetadata.tags}
              onChange={(e) => setDefaultMetadata({ ...defaultMetadata, tags: e.target.value })}
              placeholder="subject:Maths, course:BCA"
              className="w-full px-3 py-2 border rounded-lg text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={defaultMetadata.isPremium}
                onChange={(e) => setDefaultMetadata({ ...defaultMetadata, isPremium: e.target.checked })}
              />
              Premium
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={defaultMetadata.showOnWebsite}
                onChange={(e) => setDefaultMetadata({ ...defaultMetadata, showOnWebsite: e.target.checked })}
              />
              Show on Website
            </label>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="file"
                multiple
                accept=".pdf"
                onChange={handleFileSelect}
                className="hidden"
                disabled={uploading}
              />
              <span className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 cursor-pointer">
                📁 Select Files
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Files Queue Table */}
      {filesList.length > 0 && (
        <div className="admin-table-wrap">
          <table className="w-full text-sm">
            <thead className="bg-gray-100 dark:bg-gray-700 sticky top-0">
              <tr>
                <th className="p-2 text-left">File Name</th>
                <th className="p-2 text-left">Size</th>
                <th className="p-2 text-left">Price</th>
                <th className="p-2 text-left">Premium</th>
                <th className="p-2 text-left">Visible</th>
                <th className="p-2 text-left">Tags</th>
                <th className="p-2 text-left">Status</th>
                <th className="p-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filesList.map((fileItem) => (
                <tr key={fileItem.id} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                  <td data-label="File Name" className="p-2">
                    <input
                      type="text"
                      value={fileItem.metadata.name ?? fileItem.name}
                      onChange={(e) => updateFileMetadata(fileItem.id, 'name', e.target.value)}
                      disabled={uploading || fileItem.status === 'success'}
                      className="w-full px-2 py-1 border rounded text-sm mb-1"
                    />
                    <div className="text-xs text-gray-400 break-words" title={fileItem.name}>
                      {fileItem.name}
                    </div>
                    {isPdf(fileItem.file) && fileItem.status !== 'success' && <>
                      <PdfTemplatePicker library={library} value={fileItem.template} disabled={uploading}
                        onChange={value => changeTemplate(fileItem.id, value)}/>
                      <button type="button" className="text-sm font-semibold text-green-700 underline" disabled={uploading}
                        onClick={() => {
                          try {
                            setPreview({ key: crypto.randomUUID(), file: fileItem.file, title: fileItem.metadata.name || fileItem.file.name,
                              template: resolvePdfTemplate(library.studio, fileItem.template) });
                          } catch (error) { setMessage({ type: 'error', text: error.message }); }
                        }}>Preview PDF</button>
                    </>}

                  </td>
                  <td data-label="Size" className="p-2 text-gray-500 text-xs">{formatFileSize(fileItem.size)}</td>
                  <td data-label="Price" className="p-2">
                    <input
                      type="number"
                      value={fileItem.metadata.isPremium ? fileItem.metadata.price : 0}
                      onChange={(e) => updateFileMetadata(fileItem.id, 'price', e.target.value)}
                      className="w-20 px-2 py-1 border rounded text-sm disabled:bg-gray-100 disabled:text-gray-400"
                      disabled={!fileItem.metadata.isPremium || uploading || fileItem.status === 'success'}
                    />
                  </td>
                  <td data-label="Premium" className="p-2">
                    <input
                      type="checkbox"
                      checked={fileItem.metadata.isPremium === true}
                      onChange={(e) => updateFileMetadata(fileItem.id, 'isPremium', e.target.checked)}
                      className="w-4 h-4"
                      disabled={uploading || fileItem.status === 'success'}
                    />
                  </td>
                  <td data-label="Visible" className="p-2">
                    <input
                      type="checkbox"
                      checked={fileItem.metadata.showOnWebsite === true}
                      onChange={(e) => updateFileMetadata(fileItem.id, 'showOnWebsite', e.target.checked)}
                      className="w-4 h-4"
                      disabled={uploading || fileItem.status === 'success'}
                    />
                  </td>
                  <td data-label="Tags" className="p-2">
                    <input
                      type="text"
                      value={fileItem.metadata.tags || ''}
                      onChange={(e) => updateFileMetadata(fileItem.id, 'tags', e.target.value)}
                      placeholder="subject:Maths"
                      className="w-32 px-2 py-1 border rounded text-xs"
                      disabled={uploading || fileItem.status === 'success'}
                    />
                  </td>
                  <td data-label="Status" className="p-2">
                    {getStatusBadge(fileItem)}
                    {uploadProgress[fileItem.id]?.stage && fileItem.status === 'uploading' && <p role="status" className="text-xs">
                      {uploadProgress[fileItem.id].stage}
                      {uploadProgress[fileItem.id].total && ' ' + uploadProgress[fileItem.id].current + ' / ' + uploadProgress[fileItem.id].total}
                    </p>}
                    {fileItem.status === 'failed' && fileItem.error && (
                      <p className="text-xs text-red-600 mt-1">{fileItem.error}</p>
                    )}
                   </td>
                  <td data-label="Actions" className="p-2">
                    {!uploading && fileItem.status !== 'success' && (
                      <button
                        onClick={() => removeFile(fileItem.id)}
                        className="text-red-500 hover:text-red-700"
                      >
                        ❌
                      </button>
                    )}
                    {fileItem.status === 'success' && fileItem.uploadedFileId && (
                      <div className="flex flex-wrap gap-2 items-center">
                        <a
                          href={`/viewer/${encodeURIComponent(fileItem.uploadedFileId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700"
                        >
                          Open
                        </a>
                        <button
                          type="button"
                          onClick={() => copyViewerLink(fileItem.uploadedFileId, fileItem.id)}
                          className="px-2 py-1 bg-white border border-gray-300 text-gray-700 rounded text-xs hover:bg-gray-100"
                        >
                          {copiedId === fileItem.id ? 'Copied!' : 'Copy Link'}
                        </button>
                      </div>
                    )}
                   </td>
                 </tr>
              ))}
            </tbody>
           </table>
        </div>
      )}

      {/* No Files */}
      {filesList.length === 0 && !uploading && (
        <div className="text-center py-16 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
          <div className="text-6xl mb-4">📁</div>
          <p className="text-gray-500 mb-4">No files selected</p>
          <label className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 cursor-pointer inline-block">
            Select Files to Upload
            <input
              type="file"
              multiple
              accept=".pdf"
              onChange={handleFileSelect}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Uploading Status */}
      {uploading && (
        <div className="mt-6 p-4 bg-blue-100 dark:bg-blue-900/30 rounded-lg text-center">
          <div className="flex items-center justify-center gap-3">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
            <span>Uploading {filesList.filter(f => f.status === 'uploading').length} files...</span>
          </div>
          <div className="mt-2 text-sm">
            Success: {filesList.filter(f => f.status === 'success').length} | 
            Failed: {filesList.filter(f => f.status === 'failed').length} |
            Pending: {filesList.filter(f => f.status === 'pending').length}
          </div>
        </div>
      )}
    </div>
  );
}

export default FileUploadManager;