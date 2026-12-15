import { invalidateAllFileCaches, isPdf, normalizeFileForD1, publishUploadedDocument, uploadDocument } from '../../services/pdfUploadService';
import { PdfTemplatePicker, PdfUploadPreview, resolvePdfTemplate, usePdfTemplates } from './PdfTemplatePicker';
import { contentPrice, filePremiumMark } from '../../../lib/content-price.js';
import "./AdminResponsive.css";
// src/pages/admin/FilesManager.jsx

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../contexts/AuthContext';
import { catalogAdminFetch } from '../../services/catalogAdminService';
import { syncFilesToD1 } from '../../services/d1Service';
import { requestFileAdmin } from '../../services/fileAdminTransport';

// Google Sheet API URL
const SHEET_API_URL = import.meta.env.VITE_SHEET_API_URL;

function FilesManager() {
  const { user } = useAuth();
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [detailsId, setDetailsId] = useState(null);
  const detailsRef = useRef(null);
  const [editingFile, setEditingFile] = useState(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const pdfTemplates = usePdfTemplates();
  const [pdfTemplate, setPdfTemplate] = useState('default');
  const [preview, setPreview] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [syncingD1, setSyncingD1] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [lastUploaded, setLastUploaded] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [editForm, setEditForm] = useState({
    name: '',
    price: '',
    isPremium: true,
    showOnWebsite: true,
    tags: ''
  });
  const [message, setMessage] = useState({ type: '', text: '' });

  const fileTimestamp = (file) => {
    if (file?.createdAt) {
      const parsed = Date.parse(file.createdAt);
      if (Number.isFinite(parsed)) return parsed;
    }
    const rawId = String(file?.id || file?.cloudflareKey || '');
    const prefix = Number(rawId.split('_')[0]);
    return Number.isFinite(prefix) ? prefix : 0;
  };

  // Load ALL files from Google Sheet
  const loadFiles = async () => {
    // Preserve the existing list during refresh; initial loading is already true.
    try {
      console.log('📡 Loading ALL files from sheet...');
      const response = await fetch(`${SHEET_API_URL}?admin=true&t=${Date.now()}`);
      const data = await response.json();
      
      console.log('✅ Raw data received:', data);
      
      if (data.success && data.files) {
        const allFiles = data.files
          .map(file => {
            const id = file.id || file.cloudflareKey;
            return {
              ...file,
              id,
              viewerUrl: `/viewer/${encodeURIComponent(id)}`
            };
          })
          .sort((a, b) => fileTimestamp(b) - fileTimestamp(a));
        console.log(`📊 Loaded ${allFiles.length} files`);
        setFiles(allFiles);
      } else {
        console.log('⚠️ No files found or API issue');
        setFiles([]);
      }
    } catch (error) {
      console.error('❌ Error loading files:', error);
      setMessage({ type: 'error', text: 'Failed to load files: ' + error.message });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadFiles();
  }, []);

  // Convert tags to string
  const tagsToString = (tags, tagsString) => {
    if (tagsString && typeof tagsString === 'string' && tagsString !== '') {
      return tagsString;
    }
    if (typeof tags === 'string' && tags !== '') {
      return tags;
    }
    if (tags && typeof tags === 'object') {
      const parts = [];
      for (const [key, values] of Object.entries(tags)) {
        if (values && Array.isArray(values) && values.length > 0) {
          parts.push(`${key}:${values.join(',')}`);
        } else if (values && typeof values === 'string') {
          parts.push(`${key}:${values}`);
        }
      }
      return parts.join(', ');
    }
    return '';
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

  // Send to Sheet using GET request (No CORS issues)
  const sendToSheetGet = async (params) => {
    try {
      const urlParams = new URLSearchParams(params);
      const response = await fetch(`${SHEET_API_URL}?${urlParams.toString()}&t=${Date.now()}`);
      const result = await response.json();
      console.log(`📥 Response for ${params.action}:`, result);
      if (!result.success) throw new Error(result.error || "Sheet rejected the change");
      return result;
    } catch (error) {
      console.error('Send to sheet error:', error);
      throw error;
    }
  };

  // Get Editor Data from Sheet
  const getEditorData = async () => {
    try {
      console.log('📡 Fetching editor data from sheet...');
      const response = await fetch(`${SHEET_API_URL}?action=getEditorData&t=${Date.now()}`);
      const data = await response.json();
      console.log('📊 Editor data:', data);
      return data;
    } catch (error) {
      console.error('Error fetching editor data:', error);
      return { success: false, files: [], error: error.message };
    }
  };

  // Delete from Cloudflare R2
  const deleteFromCloudflare = async (fileId) => {
    if (!fileId) return false;
    
    try {
      console.log(`🗑️ Deleting from Cloudflare R2: ${fileId}`);
      const response = await requestFileAdmin(`/delete/${encodeURIComponent(fileId)}`, {
        method: 'DELETE'
      });
      const result = await response.json();
      console.log(`Delete response:`, result);
      return result.success === true;
    } catch (error) {
      console.error('Cloudflare delete error:', error);
      return false;
    }
  };

  // BULK UPDATE - ONLY update fields that have values in Editor sheet
  const handleBulkUpdateFromSheet = async () => {
    if (!window.confirm('This will update files from "Editor" sheet. Only fields with values will be updated. Continue?')) return;
    
    setBulkUpdating(true);
    setMessage({ type: 'info', text: '🔄 Reading Editor sheet...' });
    
    try {
      const userIp = await getClientIP();
      
      // Get editor data using GET
      const editorData = await getEditorData();
      
      console.log('📊 Full editor data:', editorData);
      
      if (!editorData.success) {
        throw new Error(editorData.error || 'Failed to read Editor sheet');
      }
      
      const rows = editorData.files || [];
      console.log(`📋 Total rows in editor: ${rows.length}`);
      
      if (rows.length === 0) {
        setMessage({ type: 'info', text: '📭 No data found in Editor sheet.' });
        setBulkUpdating(false);
        return;
      }
      
      let updated = 0;
      let deleted = 0;
      let failed = 0;
      let skipped = 0;
      const updatedIds = new Set();
      
      // Process each row
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        
        // Find fileId
        const fileId = row.fileId || row.fileid || row.FileId;
        
        if (!fileId || fileId === '' || fileId === 'fileId') {
          console.log(`⚠️ Row ${i + 1}: No fileId found, skipping:`, row);
          skipped++;
          continue;
        }
        
        const status = (row.status || '').toLowerCase();
        console.log(`📝 Row ${i + 1}: Processing ${fileId}, status: ${status || 'update'}`);
        
        // DELETE operation
        if (status === 'deleted') {
          console.log(`🗑️ Deleting file: ${fileId}`);
          const catalogResponse = await catalogAdminFetch(`/api/admin/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
          const catalogResult = await catalogResponse.json().catch(() => ({}));
          if (!catalogResponse.ok || !catalogResult.deleted) {
            failed++;
            console.log(`❌ Catalog delete failed: ${fileId}`, catalogResult);
            continue;
          }
          const storageKey = catalogResult.cloudflareKey || fileId;
          const cloudflareDeleted = await deleteFromCloudflare(storageKey);
          
          if (cloudflareDeleted) {
            const result = await sendToSheetGet({
              action: 'delete',
              fileId: fileId,
              fileName: row.fileName || 'Unknown',
              deletedBy: user?.email || 'admin',
              deletedByName: user?.displayName || 'Admin',
              userIp: userIp,
              userAgent: navigator.userAgent,
              reason: 'Bulk delete from Editor sheet'
            });
            
            if (result.success) {
              deleted++;
              console.log(`✅ Deleted: ${fileId}`);
            } else {
              failed++;
              console.log(`❌ Delete failed: ${fileId}`, result);
            }
          } else {
            failed++;
            console.log(`❌ Cloudflare delete failed: ${fileId}`);
          }
        }
        // UPDATE operation - ONLY send fields that have values in Editor
        else {
          // Build update params - ONLY add fields that exist in Editor row
          const updateParams = {
            action: 'update',
            fileId: fileId,
            updatedBy: user?.email || 'admin',
            updatedByName: user?.displayName || 'Admin',
            userIp: userIp,
            userAgent: navigator.userAgent
          };
          
          // File Name - ONLY if not empty
          if (row.fileName && row.fileName.toString().trim() !== '') {
            updateParams.fileName = row.fileName.toString().trim();
            console.log(`  📝 Updating name: ${updateParams.fileName}`);
          }
          
          // Price - ONLY if not empty and is valid number
          if (row.price !== undefined && row.price !== null && row.price.toString().trim() !== '') {
            const priceNum = contentPrice(row.price);
            if (priceNum !== null) {
              updateParams.price = priceNum;
              console.log(`  💰 Updating price: ${priceNum}`);
            }
          }
          
          // Tags - ONLY if not empty
          if (row.tags && row.tags.toString().trim() !== '') {
            updateParams.tags = row.tags.toString().trim();
            console.log(`  🏷️ Updating tags: ${updateParams.tags}`);
          }
          
          // Is Premium - ONLY if not empty
          if (row.isPremium !== undefined && row.isPremium !== null && row.isPremium.toString().trim() !== '') {
            const premiumStr = row.isPremium.toString().toLowerCase().trim();
            if (!['true','false','yes','no','1','0'].includes(premiumStr)) throw new Error('Unrecognized Free/Paid marking');
            updateParams.isPremium = (premiumStr === 'true' || premiumStr === 'yes' || premiumStr === '1');
            console.log(`  ⭐ Updating isPremium: ${updateParams.isPremium}`);
          }
          
          // 🔥 FIXED: Show On Website - Handle BOTH true AND false
          if (row.showOnWebsite !== undefined && row.showOnWebsite !== null && row.showOnWebsite.toString().trim() !== '') {
            const showStr = row.showOnWebsite.toString().toLowerCase().trim();
            // Handle both true and false cases
            if (showStr === 'true' || showStr === 'yes' || showStr === '1') {
              updateParams.showOnWebsite = true;
            } else {
              // "false", "FALSE", "no", "0", or any other value -> false
              updateParams.showOnWebsite = false;
            }
            console.log(`  👁️ Updating showOnWebsite: ${updateParams.showOnWebsite} (from: "${showStr}")`);
          }
          
          console.log(`📤 Sending update for ${fileId}:`, updateParams);
          
          const result = await sendToSheetGet(updateParams);
          
          if (result.success) {
            updated++;
            updatedIds.add(String(fileId));
            console.log(`✅ Updated: ${fileId}, changes: ${result.changes?.join(', ') || 'none'}`);
          } else {
            failed++;
            console.log(`❌ Update failed: ${fileId}`, result);
          }
        }
      }
      
      // Clear the editor sheet after processing
      console.log('🧹 Clearing Editor sheet...');
      await sendToSheetGet({ action: 'clearEditor' });

      // Sync updated records to D1 immediately
      let d1Synced = 0;
      if (updatedIds.size > 0) {
        setMessage({ type: 'info', text: `🔄 Syncing ${updatedIds.size} updated file(s) to D1 catalog...` });
        const freshRes = await fetch(`${SHEET_API_URL}?admin=true&t=${Date.now()}`, { cache: 'no-store' });
        const freshData = await freshRes.json().catch(() => ({}));
        if (freshData.success && Array.isArray(freshData.files)) {
          const toSync = freshData.files
            .filter(item => updatedIds.has(String(item.id || item.cloudflareKey)))
            .map(normalizeFileForD1);
          for (let i = 0; i < toSync.length; i += 50) {
            const syncRes = await syncFilesToD1(toSync.slice(i, i + 50));
            if (!syncRes?.success) throw new Error(syncRes?.error || 'D1 sync failed after bulk update');
            d1Synced += Number(syncRes.synced || 0) + Number(syncRes.updated || 0);
          }
        }
      }
      invalidateAllFileCaches();
      
      let resultText = '';
      if (updated > 0) resultText += `✅ Updated: ${updated} files (D1 synced: ${d1Synced}). `;
      if (deleted > 0) resultText += `🗑️ Deleted: ${deleted} files. `;
      if (skipped > 0) resultText += `⚠️ Skipped: ${skipped} (no fileId). `;
      if (failed > 0) resultText += `❌ Failed: ${failed}. `;
      
      if (updated === 0 && deleted === 0 && skipped === 0 && failed === 0) {
        resultText = '📭 No changes were made. Make sure Editor sheet has data with fileId column.';
      } else {
        resultText += ' Refreshing files...';
      }
      
      setMessage({ type: 'success', text: resultText });
      setTimeout(() => loadFiles(), 1200);
      
    } catch (error) {
      console.error('Bulk update error:', error);
      setMessage({ type: 'error', text: '❌ Bulk update failed: ' + error.message });
    } finally {
      setBulkUpdating(false);
    }
  };

  // Sync all files from Google Sheet -> D1 catalog immediately
  const handleSyncAllToD1 = async () => {
    setSyncingD1(true);
    setMessage({ type: 'info', text: '🔄 Fetching Sheet catalog and syncing to D1...' });
    try {
      const response = await fetch(`${SHEET_API_URL}?admin=true&t=${Date.now()}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.files)) {
        throw new Error(data.error || 'Could not read files from Google Sheet');
      }
      const normalized = data.files.map(normalizeFileForD1).filter(item => item.id);
      let synced = 0;
      let updated = 0;
      let skipped = 0;
      const BATCH = 50;
      for (let i = 0; i < normalized.length; i += BATCH) {
        const batch = normalized.slice(i, i + BATCH);
        setMessage({ type: 'info', text: `🔄 Syncing to D1 (${Math.min(i + BATCH, normalized.length)}/${normalized.length})...` });
        const result = await syncFilesToD1(batch);
        if (!result?.success) throw new Error(result?.error || 'D1 sync rejected batch');
        synced += Number(result.synced || 0);
        updated += Number(result.updated || 0);
        skipped += Number(result.skipped || 0);
      }
      invalidateAllFileCaches();
      setMessage({ type: 'success', text: `✅ Sheet → D1 sync complete! +${synced} new, ~${updated} updated, ${skipped} suppressed/skipped.` });
      loadFiles();
    } catch (error) {
      console.error('Sheet -> D1 sync error:', error);
      setMessage({ type: 'error', text: '❌ Sheet → D1 sync failed: ' + error.message });
    } finally {
      setSyncingD1(false);
    }
  };

  // Clear Editor sheet
  const handleClearEditorSheet = async () => {
    if (!window.confirm('Clear all rows from "Editor" sheet? (Headers will remain)')) return;
    
    setMessage({ type: 'info', text: '🔄 Clearing Editor sheet...' });
    try {
      const result = await sendToSheetGet({ action: 'clearEditor' });
      if (result.success) {
        setMessage({ type: 'success', text: '✅ Editor sheet cleared!' });
      } else {
        setMessage({ type: 'error', text: '❌ Failed to clear Editor sheet: ' + (result.error || 'Unknown error') });
      }
    } catch (error) {
      console.error('Clear editor error:', error);
      setMessage({ type: 'error', text: '❌ Failed to clear Editor sheet: ' + error.message });
    }
  };

  // Upload file
  const handleUpload = async () => {
    if (!selectedFile) {
      setMessage({ type: 'error', text: 'Please select a file' });
      return;
    }

    setUploading(true);
    setMessage({ type: 'info', text: 'Uploading to Cloudflare...' });

    try {
      if (editForm.isPremium && contentPrice(editForm.price) === null) throw new Error('Enter a valid file price');
      const title = editForm.name || selectedFile.name;
      const template = isPdf(selectedFile) ? resolvePdfTemplate(pdfTemplates.studio, pdfTemplate) : null;
      const uploadResult = await uploadDocument(selectedFile, { title, template, onProgress: (stage, current, total) => {
        setMessage({ type: 'info', text: total ? stage + ' ' + current + ' / ' + total : stage });
      } });
      setMessage({ type: 'info', text: 'Saving file record…' });

      const userIp = await getClientIP();
      
      await publishUploadedDocument(selectedFile, {
        fileId: uploadResult.fileId,
        fileName: editForm.name || selectedFile.name,
        fileSize: uploadResult.fileSize,
        mimeType: uploadResult.mimeType,
        price: editForm.isPremium ? editForm.price : 0,
        isPremium: editForm.isPremium ? 'true' : 'false',
        showOnWebsite: editForm.showOnWebsite ? 'true' : 'false',
        tags: editForm.tags || '',
        cloudflareKey: uploadResult.fileId,
        uploadedBy: user?.email || 'admin',
        uploadedByName: user?.displayName || 'Admin',
        userIp: userIp,
        userAgent: navigator.userAgent
      });
      
      setMessage({ type: 'success', text: '✅ File uploaded and synced to catalog!' });
      setLastUploaded({
        id: uploadResult.fileId,
        name: editForm.name || selectedFile.name,
        showOnWebsite: editForm.showOnWebsite
      });
      
      setSelectedFile(null);
      setPreview(null);
      setEditForm({ name: '', price: '', isPremium: true, showOnWebsite: true, tags: '' });
      setShowUploadModal(false);
      loadFiles();
      
    } catch (error) {
      console.error('Upload error:', error);
      setMessage({ type: 'error', text: '❌ Upload failed: ' + error.message });
    } finally {
      setUploading(false);
    }
  };

  // Update file metadata
  const handleUpdateFile = async (file) => {
    if (editForm.isPremium === null) {
      setMessage({type:'error',text:'Select a Free or Paid marking for this file'});
      return;
    }
    if (editForm.isPremium && contentPrice(editForm.price) === null) {
      setMessage({ type: 'error', text: 'Enter a valid file price' });
      return;
    }
    setSavingId(file.id);
    setMessage({ type: 'info', text: 'Updating file metadata & syncing to D1...' });

    try {
      const userIp = await getClientIP();
      const nextPrice = editForm.isPremium ? Number(editForm.price) : 0;
      
      await sendToSheetGet({
        action: 'update',
        fileId: file.id,
        fileName: editForm.name,
        price: nextPrice,
        isPremium: editForm.isPremium ? 'true' : 'false',
        showOnWebsite: editForm.showOnWebsite ? 'true' : 'false',
        tags: editForm.tags,
        updatedBy: user?.email || 'admin',
        updatedByName: user?.displayName || 'Admin',
        userIp: userIp,
        userAgent: navigator.userAgent
      });

      const syncResult = await syncFilesToD1([normalizeFileForD1({
        ...file,
        name: editForm.name,
        price: nextPrice,
        isPremium: editForm.isPremium,
        showOnWebsite: editForm.showOnWebsite,
        tags: editForm.tags,
        tagsString: editForm.tags
      })]);
      if (!syncResult?.success) {
        throw new Error(syncResult?.error || 'Updated Sheet, but D1 catalog sync failed');
      }
      invalidateAllFileCaches();
      
      setMessage({ type: 'success', text: '✅ File updated and synced to catalog!' });
      setEditingFile(null);
      loadFiles();
      
    } catch (error) {
      console.error('Update error:', error);
      setMessage({ type: 'error', text: '❌ Update failed: ' + error.message });
    } finally {
      setSavingId(null);
    }
  };

  // Delete file manually
  const handleDeleteFile = async (file) => {
    if (!window.confirm(`Delete "${file.name}" permanently? Purchase records and shared assets are protected.`)) return;

    setMessage({ type: 'info', text: 'Deleting file...' });

    try {
      // The catalog Worker runs the authoritative purchase guard and records a
      // suppression marker so the Sheets sync cannot recreate this file.
      const response = await catalogAdminFetch(`/api/admin/files/${encodeURIComponent(file.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'The catalog refused permanent deletion');
      if (!result.deleted) throw new Error(result.message || 'File was not deleted');

      const fileId = result.cloudflareKey || file.cloudflareKey || file.id;
      const deleted = await deleteFromCloudflare(fileId);
      if (!deleted) {
        setMessage({ type: 'error', text: 'Catalog record deleted, but the stored file could not be removed. Retry asset cleanup.' });
        loadFiles();
        return;
      }

      await sendToSheetGet({
        action: 'delete',
        fileId: file.id,
        fileName: file.name,
        deletedBy: user?.email || 'admin',
        deletedByName: user?.displayName || 'Admin',
        userIp: await getClientIP(),
        userAgent: navigator.userAgent,
        reason: 'Manual permanent delete from admin panel'
      });

      invalidateAllFileCaches();
      setMessage({ type: 'success', text: 'File deleted permanently.' });
      loadFiles();
    } catch (error) {
      console.error('Delete error:', error);
      setMessage({ type: 'error', text: 'Delete failed: ' + error.message });
    }
  };

  const getViewerPath = (file) => {
    const id = file.id || file.cloudflareKey;
    return `/viewer/${encodeURIComponent(id)}`;
  };

  const getShareUrl = (file) => `${window.location.origin}${getViewerPath(file)}`;

  const copyViewerLink = async (file) => {
    const url = getShareUrl(file);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(file.id);
      setMessage({ type: 'success', text: `Link copied: ${url}` });
      setTimeout(() => setCopiedId(prev => prev === file.id ? null : prev), 2000);
    } catch {
      window.prompt('Copy viewer link:', url);
    }
  };

  const filteredFiles = files.filter(file => {
    if (statusFilter === 'visible' && !file.showOnWebsite) return false;
    if (statusFilter === 'hidden' && file.showOnWebsite) return false;
    if (statusFilter === 'premium' && !file.isPremium) return false;
    if (statusFilter === 'free' && file.isPremium) return false;
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase().trim();
    const haystack = [
      file.name || '',
      tagsToString(file.tags, file.tagsString),
      file.id || '',
      file.cloudflareKey || ''
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  });

  const totalPages = Math.max(1, Math.ceil(filteredFiles.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedFiles = filteredFiles.slice(startIndex, startIndex + pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, pageSize]);

  const detailFile = files.find(f => f.id === detailsId);
  useEffect(() => {
    const dialog = detailsRef.current;
    if (detailFile && dialog && !dialog.open) dialog.showModal();
  }, [detailFile]);
  const startEdit = file => {
    setDetailsId(null);
    setEditingFile(file.id);
    setEditForm({ name: file.name || '', price: file.price ?? '',
      isPremium: filePremiumMark(file), showOnWebsite: file.showOnWebsite !== false,
      tags: tagsToString(file.tags, file.tagsString) });
  };
  const sizeLabel = file => Number.isFinite(Number(file.size)) && file.size != null
    ? Number(file.size) >= 1048576 ? `${(Number(file.size)/1048576).toFixed(2)} MB` : `${(Number(file.size)/1024).toFixed(2)} KB` : '—';
  const fileActions = (file, details = false) => (
    <div className="fm-actions">
      <a
        href={getViewerPath(file)}
        target="_blank"
        rel="noopener noreferrer"
        title={file.showOnWebsite ? 'Open in Website Viewer' : 'Hidden from website — enable Visible to open publicly'}
      >
        Open
      </a>
      <button type="button" onClick={() => copyViewerLink(file)}>
        {copiedId === file.id ? 'Copied!' : 'Copy Link'}
      </button>
      <button type="button" onClick={() => startEdit(file)}>Edit</button>
      <button type="button" data-danger="true" onClick={() => { if (details) setDetailsId(null); handleDeleteFile(file); }}>Delete</button>
      {!details && <button type="button" onClick={() => setDetailsId(file.id)} aria-label={`Preview details: ${file.name}`}>Details</button>}
    </div>
  );
  return (
    <div className="admin-responsive admin-files">
      <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
        <h2 className="text-xl font-bold text-gray-800 dark:text-white">
          📁 Files Manager
        </h2>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setShowUploadModal(true)}
            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
          >
            + Upload New File
          </button>
          <button
            onClick={handleBulkUpdateFromSheet}
            disabled={bulkUpdating}
            className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50"
          >
            {bulkUpdating ? '⏳ Updating...' : '📥 Bulk Update from Sheet'}
          </button>
          <button
            onClick={handleClearEditorSheet}
            className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700"
          >
            🗑️ Clear Editor Sheet
          </button>
          <button
            onClick={handleSyncAllToD1}
            disabled={syncingD1 || bulkUpdating}
            className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50"
          >
            {syncingD1 ? '⏳ Syncing D1...' : '⚡ Sync Sheet → D1'}
          </button>
          <button
            onClick={loadFiles}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            🔄 Refresh
          </button>
        </div>
      </div>

      {lastUploaded && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <span className="font-semibold text-emerald-900">Ready: {lastUploaded.name}</span>
            {!lastUploaded.showOnWebsite && (
              <span className="ml-2 text-xs text-amber-700">(Hidden on website — toggle Visible to allow public opening)</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <a
              href={getViewerPath(lastUploaded)}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-700 text-xs font-medium"
            >
              Open in Viewer
            </a>
            <button
              type="button"
              onClick={() => copyViewerLink(lastUploaded)}
              className="px-3 py-1 bg-white border border-emerald-300 text-emerald-800 rounded hover:bg-emerald-100 text-xs font-medium"
            >
              {copiedId === lastUploaded.id ? 'Copied!' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={() => setLastUploaded(null)}
              className="text-gray-500 hover:text-gray-700 px-1"
              aria-label="Dismiss uploaded file link"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {message.text && (
        <div className={`mb-4 p-3 rounded-lg ${
          message.type === 'success' ? 'bg-green-100 text-green-700' :
          message.type === 'error' ? 'bg-red-100 text-red-700' :
          'bg-blue-100 text-blue-700'
        }`}>
          {message.text}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="bg-purple-100 dark:bg-purple-900/30 rounded-lg p-3 text-center">
          <div className="text-xl font-bold text-purple-600">{files.length}</div>
          <div className="text-xs text-gray-500">Total Files</div>
        </div>
        <div className="bg-green-100 dark:bg-green-900/30 rounded-lg p-3 text-center">
          <div className="text-xl font-bold text-green-600">{files.filter(f => f.showOnWebsite).length}</div>
          <div className="text-xs text-gray-500">Visible</div>
        </div>
        <div className="bg-yellow-100 dark:bg-yellow-900/30 rounded-lg p-3 text-center">
          <div className="text-xl font-bold text-yellow-600">{files.filter(f => f.isPremium).length}</div>
          <div className="text-xs text-gray-500">Premium</div>
        </div>
        <div className="bg-red-100 dark:bg-red-900/30 rounded-lg p-3 text-center">
          <div className="text-xl font-bold text-red-600">{files.filter(f => !f.showOnWebsite).length}</div>
          <div className="text-xs text-gray-500">Hidden</div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="mb-4 flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          placeholder="Search files by name, tags, or ID..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800"
        />
        <div className="flex flex-wrap gap-1">
          {[
            ['all', 'All'],
            ['visible', 'Visible'],
            ['hidden', 'Hidden'],
            ['premium', 'Premium'],
            ['free', 'Free']
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                statusFilter === key
                  ? 'bg-green-600 text-white border-green-600'
                  : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Files Table */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : (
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
                <th className="p-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedFiles.map((file) => (
                <tr key={file.id} className={`border-b hover:bg-gray-50 dark:hover:bg-gray-800 ${editingFile === file.id ? "fm-editing" : "fm-read"}`}>
                  {editingFile === file.id ? (
                    <>
                      <td data-label="File Name" className="p-2">
                        <input
                          type="text"
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          className="w-full px-2 py-1 border rounded"
                        />
                      </td>
                      <td data-label="Size" className="p-2 text-gray-500 text-xs">
                        {sizeLabel(file)}
                       </td>
                      <td data-label="Price" className="p-2">
                        <input
                          type="number"
                          value={editForm.isPremium ? editForm.price : 0}
                          disabled={!editForm.isPremium}
                          onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                          className="w-20 px-2 py-1 border rounded disabled:bg-gray-100 disabled:text-gray-400"
                        />
                       </td>
                      <td data-label="Premium" className="p-2">
                        <input
                          type="checkbox"
                          checked={editForm.isPremium}
                          onChange={(e) => setEditForm({ ...editForm, isPremium: e.target.checked })}
                          className="w-4 h-4"
                        />
                       </td>
                      <td data-label="Visible" className="p-2">
                        <input
                          type="checkbox"
                          checked={editForm.showOnWebsite}
                          onChange={(e) => setEditForm({ ...editForm, showOnWebsite: e.target.checked })}
                          className="w-4 h-4"
                        />
                       </td>
                      <td data-label="Tags" className="p-2">
                        <input
                          type="text"
                          value={editForm.tags}
                          onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                          placeholder="subject:Maths"
                          className="w-full px-2 py-1 text-xs border rounded"
                        />
                       </td>
                      <td data-label="Actions" className="p-2">
                        <button
                          onClick={() => handleUpdateFile(file)}
                          disabled={savingId === file.id}
                          className="px-2 py-1 bg-green-500 text-white rounded text-xs mr-1 disabled:opacity-50"
                        >
                          {savingId === file.id ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          onClick={() => setEditingFile(null)}
                          disabled={savingId === file.id}
                          className="px-2 py-1 bg-gray-500 text-white rounded text-xs disabled:opacity-50"
                        >
                          Cancel
                        </button>
                       </td>
                    </>
                  ) : (
                    <>
                      <td className="fm-mobile-card" colSpan={7}>
                        <div className="fm-compact-text">
                          <div className="fm-name">{file.name}</div>
                          <div className="fm-meta"><span>{sizeLabel(file)}</span><span>{filePremiumMark(file) === false ? 'Free' : file.price == null ? 'Price unavailable' : '₹'+file.price}</span><span>{filePremiumMark(file) === null || (filePremiumMark(file) && !(contentPrice(file.price) > 0)) ? 'Administrator review' : filePremiumMark(file) ? 'Paid' : 'Free'}</span><span>{file.showOnWebsite ? 'Visible' : 'Hidden'}</span></div>
                          <div className="fm-tags">{tagsToString(file.tags, file.tagsString) || '—'}</div>
                        </div>
                        {fileActions(file)}
                      </td>
                      <td data-label="File Name" className="p-2">
                        <a
                          href={getViewerPath(file)}
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
                          title={file.showOnWebsite ? 'Open in Website Viewer' : 'Hidden from website — enable Visible to open publicly'}
                        >
                          {file.name}
                        </a>
                        <div className="text-xs text-gray-400 font-mono mt-1">
                          {file.cloudflareKey?.slice(0, 30)}...
                        </div>
                        {!file.showOnWebsite && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded">Hidden</span>
                        )}
                       </td>
                      <td data-label="Size" className="p-2 text-gray-500 text-xs">
                        {(file.size / 1024).toFixed(2)} KB
                       </td>
                      <td data-label="Price" className="p-2 font-medium">{filePremiumMark(file) === false ? 'Free' : file.price == null ? 'Price unavailable' : '₹'+file.price}</td>
                      <td data-label="Premium" className="p-2">
                        {file.isPremium ? (
                          <span className="px-2 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs">Premium</span>
                        ) : (
                          <span className="px-2 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">Free</span>
                        )}
                       </td>
                      <td data-label="Visible" className="p-2">
                        {file.showOnWebsite ? (
                          <span className="px-2 py-1 bg-green-100 text-green-700 rounded-full text-xs">Visible</span>
                        ) : (
                          <span className="px-2 py-1 bg-red-100 text-red-700 rounded-full text-xs">Hidden</span>
                        )}
                       </td>
                      <td data-label="Tags" className="p-2 text-xs text-gray-500 max-w-[250px]">
                        {(() => {
                          const displayTags = tagsToString(file.tags, file.tagsString);
                          return displayTags ? (
                            <span className="px-1.5 py-0.5 bg-gray-100 dark:bg-gray-700 rounded text-xs break-words">
                              {displayTags}
                            </span>
                          ) : (
                            <span className="text-gray-400 text-xs">—</span>
                          );
                        })()}
                       </td>
                      <td data-label="Actions" className="p-2">
                        {fileActions(file)}
                       </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          
          {filteredFiles.length === 0 && (
            <div className="text-center py-12 text-gray-500">
              No files found. Click "Upload New File" to add files.
            </div>
          )}

          {filteredFiles.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600 dark:text-gray-300">
              <div className="flex items-center gap-2">
                <span>
                  Showing {startIndex + 1}–{Math.min(startIndex + pageSize, filteredFiles.length)} of {filteredFiles.length}
                </span>
                <select
                  aria-label="Files per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-xs"
                >
                  {[25, 50, 100].map(size => (
                    <option key={size} value={size}>{size} / page</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(1)}
                  className="px-2.5 py-1 border border-gray-300 dark:border-gray-600 rounded disabled:opacity-40"
                >
                  First
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="px-2.5 py-1 border border-gray-300 dark:border-gray-600 rounded disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="px-2 text-xs font-medium">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 border border-gray-300 dark:border-gray-600 rounded disabled:opacity-40"
                >
                  Next
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  className="px-2.5 py-1 border border-gray-300 dark:border-gray-600 rounded disabled:opacity-40"
                >
                  Last
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {detailFile && createPortal(
        <dialog ref={detailsRef} className="fm-detail-dialog" onCancel={() => setDetailsId(null)} onClick={e => { if (e.target === e.currentTarget) setDetailsId(null); }} aria-labelledby="fm-detail-title">
          <div className="fm-detail-inner">
            <header><h3 id="fm-detail-title">File details</h3><button type="button" onClick={() => setDetailsId(null)} aria-label="Close details">✕</button></header>
            <dl>
              {[["File name", detailFile.name], ["Size", sizeLabel(detailFile)], ["Price", filePremiumMark(detailFile) === false ? 'Free' : detailFile.price == null ? 'Price unavailable' : '₹'+detailFile.price], ["Premium", detailFile.isPremium ? 'Premium' : 'Free'], ["Visibility", detailFile.showOnWebsite ? 'Visible' : 'Hidden'], ["Tags", tagsToString(detailFile.tags, detailFile.tagsString)], ["File key", detailFile.cloudflareKey || detailFile.id], ...Object.entries(detailFile).filter(([key]) => !['name','size','price','isPremium','showOnWebsite','tags','tagsString','cloudflareKey','id'].includes(key)).map(([key,value]) => [key, typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')])].map(([label,value]) => <React.Fragment key={label}><dt>{label}</dt><dd>{value || '—'}</dd></React.Fragment>)}
            </dl>
            {fileActions(detailFile, true)}
          </div>
        </dialog>, document.body)}
      {/* Upload Modal */}
      {showUploadModal && (
        <div className="admin-modal fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl max-w-md w-full p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">Upload New File</h3>
              <button onClick={() => setShowUploadModal(false)} className="text-gray-500 hover:text-gray-700">✕</button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Select File:</label>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => { setSelectedFile(e.target.files[0]); setPreview(null); }}
                  className="w-full p-2 border rounded"
                />
              </div>

              {isPdf(selectedFile) && <div className="space-y-2">
              <PdfTemplatePicker library={pdfTemplates} value={pdfTemplate} disabled={uploading}
                onChange={value => { setPdfTemplate(value); setPreview(null); }}/>
              <button type="button" disabled={uploading} className="text-sm font-semibold text-green-700 underline"
                onClick={() => {
                  try {
                    setPreview({ key: crypto.randomUUID(), file: selectedFile, title: editForm.name || selectedFile.name,
                      template: resolvePdfTemplate(pdfTemplates.studio, pdfTemplate) });
                  } catch (error) { setMessage({ type: 'error', text: error.message }); }
                }}>Preview PDF</button>
              {preview && <PdfUploadPreview key={preview.key} file={preview.file} title={preview.title} template={preview.template}/>}
            </div>}
            <div>
                <label className="block text-sm font-medium mb-1">Display Name:</label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  placeholder="File display name"
                  className="w-full p-2 border rounded"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Price (₹):</label>
                <input
                  type="number"
                  value={editForm.isPremium ? editForm.price : 0}
                  disabled={!editForm.isPremium}
                  onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                  className="w-full p-2 border rounded disabled:bg-gray-100 disabled:text-gray-400"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Tags:</label>
                <input
                  type="text"
                  value={editForm.tags}
                  onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                  placeholder="subject:Maths, course:BCA"
                  className="w-full p-2 border rounded text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editForm.isPremium}
                    onChange={(e) => setEditForm({ ...editForm, isPremium: e.target.checked })}
                  />
                  Premium File
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editForm.showOnWebsite}
                    onChange={(e) => setEditForm({ ...editForm, showOnWebsite: e.target.checked })}
                  />
                  Show on Website
                </label>
              </div>

              <button
                onClick={handleUpload}
                disabled={uploading || !selectedFile}
                className="w-full py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
              >
                {uploading ? 'Uploading...' : '⬆️ Upload to Cloudflare'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default FilesManager;
