import { isPdf, publishUploadedDocument, uploadDocument } from '../../services/pdfUploadService';
import { PdfTemplatePicker, PdfUploadPreview, resolvePdfTemplate, usePdfTemplates } from './PdfTemplatePicker';
import { contentPrice, filePremiumMark } from '../../../lib/content-price.js';
import "./AdminResponsive.css";
// src/pages/admin/FilesManager.jsx
// FULLY FIXED - Only update fields that have values in Editor sheet
// FIXED: showOnWebsite FALSE now updates correctly

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../contexts/AuthContext';
import { catalogAdminFetch } from '../../services/catalogAdminService';

// Cloudflare Worker Config
const WORKER_URL = import.meta.env.VITE_CLOUDFLARE_WORKER_URL;
const ADMIN_SECRET_KEY = import.meta.env.VITE_CLOUDFLARE_ADMIN_KEY;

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
  const [editForm, setEditForm] = useState({
    name: '',
    price: '',
    isPremium: true,
    showOnWebsite: true,
    tags: ''
  });
  const [message, setMessage] = useState({ type: '', text: '' });

  // Load ALL files from Google Sheet
  const loadFiles = async () => {
    // Preserve the existing list during refresh; initial loading is already true.
    try {
      console.log('ðŸ“¡ Loading ALL files from sheet...');
      const response = await fetch(`${SHEET_API_URL}?admin=true&t=${Date.now()}`);
      const data = await response.json();
      
      console.log('âœ… Raw data received:', data);
      
      if (data.success && data.files) {
        const allFiles = data.files.map(file => ({
          ...file,
          id: file.id || file.cloudflareKey,
          downloadUrl: `${WORKER_URL}/${encodeURIComponent(file.cloudflareKey || file.id)}`,
          viewerUrl: `${WORKER_URL}/view/${encodeURIComponent(file.cloudflareKey || file.id)}`
        }));
        console.log(`ðŸ“Š Loaded ${allFiles.length} files`);
        setFiles(allFiles);
      } else {
        console.log('âš ï¸ No files found or API issue');
        setFiles([]);
      }
    } catch (error) {
      console.error('âŒ Error loading files:', error);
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
      console.log(`ðŸ“¥ Response for ${params.action}:`, result);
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
      console.log('ðŸ“¡ Fetching editor data from sheet...');
      const response = await fetch(`${SHEET_API_URL}?action=getEditorData&t=${Date.now()}`);
      const data = await response.json();
      console.log('ðŸ“Š Editor data:', data);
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
      console.log(`ðŸ—‘ï¸ Deleting from Cloudflare R2: ${fileId}`);
      const response = await fetch(`${WORKER_URL}/delete/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers: { 'X-Admin-Key': ADMIN_SECRET_KEY }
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
    setMessage({ type: 'info', text: 'ðŸ”„ Reading Editor sheet...' });
    
    try {
      const userIp = await getClientIP();
      
      // Get editor data using GET
      const editorData = await getEditorData();
      
      console.log('ðŸ“Š Full editor data:', editorData);
      
      if (!editorData.success) {
        throw new Error(editorData.error || 'Failed to read Editor sheet');
      }
      
      const rows = editorData.files || [];
      console.log(`ðŸ“‹ Total rows in editor: ${rows.length}`);
      
      if (rows.length === 0) {
        setMessage({ type: 'info', text: 'ðŸ“­ No data found in Editor sheet.' });
        setBulkUpdating(false);
        return;
      }
      
      let updated = 0;
      let deleted = 0;
      let failed = 0;
      let skipped = 0;
      
      // Process each row
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        
        // Find fileId
        const fileId = row.fileId || row.fileid || row.FileId;
        
        if (!fileId || fileId === '' || fileId === 'fileId') {
          console.log(`âš ï¸ Row ${i + 1}: No fileId found, skipping:`, row);
          skipped++;
          continue;
        }
        
        const status = (row.status || '').toLowerCase();
        console.log(`ðŸ“ Row ${i + 1}: Processing ${fileId}, status: ${status || 'update'}`);
        
        // DELETE operation
        if (status === 'deleted') {
          console.log(`ðŸ—‘ï¸ Deleting file: ${fileId}`);
          const cloudflareDeleted = await deleteFromCloudflare(fileId);
          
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
              console.log(`âœ… Deleted: ${fileId}`);
            } else {
              failed++;
              console.log(`âŒ Delete failed: ${fileId}`, result);
            }
          } else {
            failed++;
            console.log(`âŒ Cloudflare delete failed: ${fileId}`);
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
            console.log(`  ðŸ“ Updating name: ${updateParams.fileName}`);
          }
          
          // Price - ONLY if not empty and is valid number
          if (row.price !== undefined && row.price !== null && row.price.toString().trim() !== '') {
            const priceNum = contentPrice(row.price);
            if (priceNum !== null) {
              updateParams.price = priceNum;
              console.log(`  ðŸ’° Updating price: ${priceNum}`);
            }
          }
          
          // Tags - ONLY if not empty
          if (row.tags && row.tags.toString().trim() !== '') {
            updateParams.tags = row.tags.toString().trim();
            console.log(`  ðŸ·ï¸ Updating tags: ${updateParams.tags}`);
          }
          
          // Is Premium - ONLY if not empty
          if (row.isPremium !== undefined && row.isPremium !== null && row.isPremium.toString().trim() !== '') {
            const premiumStr = row.isPremium.toString().toLowerCase().trim();
            if (!['true','false','yes','no','1','0'].includes(premiumStr)) throw new Error('Unrecognized Free/Paid marking');
            updateParams.isPremium = (premiumStr === 'true' || premiumStr === 'yes' || premiumStr === '1');
            console.log(`  â­ Updating isPremium: ${updateParams.isPremium}`);
          }
          
          // ðŸ”¥ FIXED: Show On Website - Handle BOTH true AND false
          if (row.showOnWebsite !== undefined && row.showOnWebsite !== null && row.showOnWebsite.toString().trim() !== '') {
            const showStr = row.showOnWebsite.toString().toLowerCase().trim();
            // Handle both true and false cases
            if (showStr === 'true' || showStr === 'yes' || showStr === '1') {
              updateParams.showOnWebsite = true;
            } else {
              // "false", "FALSE", "no", "0", or any other value -> false
              updateParams.showOnWebsite = false;
            }
            console.log(`  ðŸ‘ï¸ Updating showOnWebsite: ${updateParams.showOnWebsite} (from: "${showStr}")`);
          }
          
          console.log(`ðŸ“¤ Sending update for ${fileId}:`, updateParams);
          
          const result = await sendToSheetGet(updateParams);
          
          if (result.success) {
            updated++;
            console.log(`âœ… Updated: ${fileId}, changes: ${result.changes?.join(', ') || 'none'}`);
          } else {
            failed++;
            console.log(`âŒ Update failed: ${fileId}`, result);
          }
        }
      }
      
      // Clear the editor sheet after processing
      console.log('ðŸ§¹ Clearing Editor sheet...');
      await sendToSheetGet({ action: 'clearEditor' });
      
      let resultText = '';
      if (updated > 0) resultText += `âœ… Updated: ${updated} files. `;
      if (deleted > 0) resultText += `ðŸ—‘ï¸ Deleted: ${deleted} files. `;
      if (skipped > 0) resultText += `âš ï¸ Skipped: ${skipped} (no fileId). `;
      if (failed > 0) resultText += `âŒ Failed: ${failed}. `;
      
      if (updated === 0 && deleted === 0 && skipped === 0 && failed === 0) {
        resultText = 'ðŸ“­ No changes were made. Make sure Editor sheet has data with fileId column.';
      } else {
        resultText += ' Refreshing files...';
      }
      
      setMessage({ type: 'success', text: resultText });
      setTimeout(() => loadFiles(), 2000);
      
    } catch (error) {
      console.error('Bulk update error:', error);
      setMessage({ type: 'error', text: 'âŒ Bulk update failed: ' + error.message });
    } finally {
      setBulkUpdating(false);
    }
  };

  // Clear Editor sheet
  const handleClearEditorSheet = async () => {
    if (!window.confirm('Clear all rows from "Editor" sheet? (Headers will remain)')) return;
    
    setMessage({ type: 'info', text: 'ðŸ”„ Clearing Editor sheet...' });
    try {
      const result = await sendToSheetGet({ action: 'clearEditor' });
      if (result.success) {
        setMessage({ type: 'success', text: 'âœ… Editor sheet cleared!' });
      } else {
        setMessage({ type: 'error', text: 'âŒ Failed to clear Editor sheet: ' + (result.error || 'Unknown error') });
      }
    } catch (error) {
      console.error('Clear editor error:', error);
      setMessage({ type: 'error', text: 'âŒ Failed to clear Editor sheet: ' + error.message });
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
      
      setMessage({ type: 'success', text: 'âœ… File uploaded successfully!' });
      
      setSelectedFile(null);
      setPreview(null);
      setEditForm({ name: '', price: '', isPremium: true, showOnWebsite: true, tags: '' });
      setShowUploadModal(false);
      loadFiles();
      
    } catch (error) {
      console.error('Upload error:', error);
      setMessage({ type: 'error', text: 'âŒ Upload failed: ' + error.message });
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
    setMessage({ type: 'info', text: 'Updating file metadata...' });

    try {
      const userIp = await getClientIP();
      
      await sendToSheetGet({
        action: 'update',
        fileId: file.id,
        fileName: editForm.name,
        price: editForm.isPremium ? editForm.price : 0,
        isPremium: editForm.isPremium ? 'true' : 'false',
        showOnWebsite: editForm.showOnWebsite ? 'true' : 'false',
        tags: editForm.tags,
        updatedBy: user?.email || 'admin',
        updatedByName: user?.displayName || 'Admin',
        userIp: userIp,
        userAgent: navigator.userAgent
      });
      
      setMessage({ type: 'success', text: 'âœ… File updated successfully!' });
      setEditingFile(null);
      loadFiles();
      
    } catch (error) {
      console.error('Update error:', error);
      setMessage({ type: 'error', text: 'âŒ Update failed: ' + error.message });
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

      setMessage({ type: 'success', text: 'File deleted permanently.' });
      loadFiles();
    } catch (error) {
      console.error('Delete error:', error);
      setMessage({ type: 'error', text: 'Delete failed: ' + error.message });
    }
  };

  const getFileUrl = (file) => {
    const key = file.cloudflareKey || file.id;
    return `${WORKER_URL}/${encodeURIComponent(key)}`;
  };

  const filteredFiles = files.filter(file =>
    file.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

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
    ? Number(file.size) >= 1048576 ? `${(Number(file.size)/1048576).toFixed(2)} MB` : `${(Number(file.size)/1024).toFixed(2)} KB` : 'â€”';
  const fileActions = (file, details = false) => (
    <div className="fm-actions">
      <a href={getFileUrl(file)} target="_blank" rel="noopener noreferrer">Open</a>
      <button type="button" onClick={() => startEdit(file)}>Edit</button>
      <button type="button" onClick={() => { if (details) setDetailsId(null); handleDeleteFile(file); }}>Delete</button>
      {!details && <button type="button" onClick={() => setDetailsId(file.id)} aria-label={`Preview details: ${file.name}`}>Details</button>}
    </div>
  );
  return (
    <div className="admin-responsive admin-files">
      <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
        <h2 className="text-xl font-bold text-gray-800 dark:text-white">
          ðŸ“ Files Manager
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
            {bulkUpdating ? 'â³ Updating...' : 'ðŸ“¥ Bulk Update from Sheet'}
          </button>
          <button
            onClick={handleClearEditorSheet}
            className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700"
          >
            ðŸ—‘ï¸ Clear Editor Sheet
          </button>
          <button
            onClick={loadFiles}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            ðŸ”„ Refresh
          </button>
        </div>
      </div>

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

      {/* Search */}
      <div className="mb-4">
        <input
          type="text"
          placeholder="Search files by name..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800"
        />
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
              {filteredFiles.map((file) => (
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
                        {(file.size / 1024).toFixed(2)} KB
                       </td>
                      <td data-label="Price" className="p-2">
                        <input
                          type="number"
                          value={editForm.price}
                          onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                          className="w-20 px-2 py-1 border rounded"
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
                          className="px-2 py-1 bg-green-500 text-white rounded text-xs mr-1"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => setEditingFile(null)}
                          className="px-2 py-1 bg-gray-500 text-white rounded text-xs"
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
                          <div className="fm-tags">{tagsToString(file.tags, file.tagsString) || 'â€”'}</div>
                        </div>
                        {fileActions(file)}
                      </td>
                      <td data-label="File Name" className="p-2">
                        <a 
                          href={getFileUrl(file)} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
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
                            <span className="text-gray-400 text-xs">â€”</span>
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
        </div>
      )}

      {detailFile && createPortal(
        <dialog ref={detailsRef} className="fm-detail-dialog" onCancel={() => setDetailsId(null)} onClick={e => { if (e.target === e.currentTarget) setDetailsId(null); }} aria-labelledby="fm-detail-title">
          <div className="fm-detail-inner">
            <header><h3 id="fm-detail-title">File details</h3><button type="button" onClick={() => setDetailsId(null)} aria-label="Close details">âœ•</button></header>
            <dl>
              {[["File name", detailFile.name], ["Size", sizeLabel(detailFile)], ["Price", filePremiumMark(detailFile) === false ? 'Free' : detailFile.price == null ? 'Price unavailable' : '₹'+detailFile.price], ["Premium", detailFile.isPremium ? 'Premium' : 'Free'], ["Visibility", detailFile.showOnWebsite ? 'Visible' : 'Hidden'], ["Tags", tagsToString(detailFile.tags, detailFile.tagsString)], ["File key", detailFile.cloudflareKey || detailFile.id], ...Object.entries(detailFile).filter(([key]) => !['name','size','price','isPremium','showOnWebsite','tags','tagsString','cloudflareKey','id'].includes(key)).map(([key,value]) => [key, typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')])].map(([label,value]) => <React.Fragment key={label}><dt>{label}</dt><dd>{value || 'â€”'}</dd></React.Fragment>)}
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
              <button onClick={() => setShowUploadModal(false)} className="text-gray-500 hover:text-gray-700">âœ•</button>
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
                  value={editForm.price}
                  onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                  className="w-full p-2 border rounded"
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
                {uploading ? 'Uploading...' : 'â¬†ï¸ Upload to Cloudflare'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default FilesManager;
