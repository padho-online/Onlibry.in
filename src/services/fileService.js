import { contentPrice } from '../../lib/content-price.js';
// src/services/fileService.js
// UPDATED for single file storage - WITH GOOGLE SHEET LOGS

import { db, auth } from '../config/firebase';
import {
  collection,
  query,
  where,
  getDocs,
  getDoc,
  doc,
  orderBy,
  limit,
  startAfter,
  updateDoc,
  arrayUnion,
  arrayRemove
} from 'firebase/firestore';
import { 
  getAllFilesFromSheet, 
  getFileByIdFromSheet, 
  searchFilesInSheet,
  getDownloadUrl,
  getViewerUrl,
  invalidateFileCache
} from './cloudflareFileService';

export async function getAllFiles(pageParam = null, pageSize = 20, forceRefresh = false) {
  try {
    let allFiles = await getAllFilesFromSheet(forceRefresh);
    allFiles = allFiles.filter(f => f.showOnWebsite === true);
    allFiles.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    const startIndex = pageParam || 0;
    const paginatedFiles = allFiles.slice(startIndex, startIndex + pageSize);
    
    const filesWithUrls = paginatedFiles.map(file => ({
      ...file,
      downloadUrl: getDownloadUrl(file),
      viewerUrl: getViewerUrl(file)
    }));
    
    return {
      files: filesWithUrls,
      lastVisible: startIndex + pageSize,
      hasMore: startIndex + pageSize < allFiles.length
    };
  } catch (error) {
    console.error('Error getting files:', error);
    return { files: [], lastVisible: null, hasMore: false };
  }
}

export async function loadAllFilesForAdmin(forceRefresh = false) {
  try {
    return await getAllFilesFromSheet(forceRefresh);
  } catch (error) {
    console.error('Error:', error);
    return [];
  }
}

export async function searchFiles(searchQuery) {
  try {
    const results = await searchFilesInSheet(searchQuery);
    return results.map(file => ({
      ...file,
      downloadUrl: getDownloadUrl(file),
      viewerUrl: getViewerUrl(file)
    }));
  } catch (error) {
    console.error('Error searching:', error);
    return [];
  }
}

export async function getFileById(fileId) {
  try {
    const file = await getFileByIdFromSheet(fileId);
    if (file) {
      return {
        ...file,
        downloadUrl: getDownloadUrl(file),
        viewerUrl: getViewerUrl(file)
      };
    }
    return null;
  } catch (error) {
    console.error('Error:', error);
    return null;
  }
}

export async function saveFile(fileId) {
  const user = auth.currentUser;
  if (!user) throw new Error('Please login to save files');
  
  try {
    // 1. Update Firestore (primary - for quick access)
    const userRef = doc(db, 'users', user.uid);
    await updateDoc(userRef, { savedFiles: arrayUnion(fileId) });
    
    // 2. Get file details for logging
    const file = await getFileByIdFromSheet(fileId);
    const fileName = file?.name || 'Unknown';
    
    // 3. Save to D1 (for cross-device sync)
    const { saveFileToD1 } = await import('./d1Service');
    const d1Result = await saveFileToD1(user.uid, fileId, fileName);
    console.log('📦 D1 save result:', d1Result);
    
    // 4. Record the successful save in LoggerX (after D1 succeeded).
    const { logSavedFile, syncSingleSavedFileState } = await import('./loggerService');
    logSavedFile({ fileId, fileName, category: file?.category }, 'saved');
    syncSingleSavedFileState({ fileId, fileName, category: file?.category, isSaved: true });
    console.log(`✅ File saved and logged to LoggerX: ${fileName}`);
    
    return { success: true };
  } catch (error) {
    console.error('Error saving:', error);
    return { success: false, error: error.message };
  }
}

export async function unsaveFile(fileId) {
  const user = auth.currentUser;
  if (!user) throw new Error('Please login to unsave files');
  
  try {
    // 1. Update Firestore (primary)
    const userRef = doc(db, 'users', user.uid);
    await updateDoc(userRef, { savedFiles: arrayRemove(fileId) });
    
    // 2. Get file details for logging
    const file = await getFileByIdFromSheet(fileId);
    const fileName = file?.name || 'Unknown';
    
    // 3. Remove from D1 (mark as unsave)
    const { removeSavedFileFromD1 } = await import('./d1Service');
    const d1Result = await removeSavedFileFromD1(user.uid, fileId, fileName);
    console.log('📦 D1 unsave result:', d1Result);
    
    // 4. Record the successful unsave in LoggerX (after D1 succeeded).
    const { logSavedFile, syncSingleSavedFileState } = await import('./loggerService');
    logSavedFile({ fileId, fileName, category: file?.category }, 'unsaved');
    syncSingleSavedFileState({ fileId, fileName, category: file?.category, isSaved: false });
    console.log(`✅ File unsaved and logged to LoggerX: ${fileName}`);
    
    return { success: true };
  } catch (error) {
    console.error('Error unsaving:', error);
    return { success: false, error: error.message };
  }
}

export async function isFileSaved(fileId) {
  const user = auth.currentUser;
  if (!user) return false;
  
  try {
    const userDoc = await getDoc(doc(db, 'users', user.uid));
    return userDoc.exists() ? (userDoc.data().savedFiles || []).includes(fileId) : false;
  } catch (error) {
    console.error('Error:', error);
    return false;
  }
}

export async function canAccessFile(fileId) {
  const user = auth.currentUser;
  
  if (!user) {
    const file = await getFileByIdFromSheet(fileId);
    return !file?.isPremium;
  }
  
  try {
    const userDoc = await getDoc(doc(db, 'users', user.uid));
    const userData = userDoc.data() || {};
    
    // Premium user has access to all files
    if (userData.subscription?.isActive === true) return true;
    // User purchased this specific file
    if ((userData.purchasedFiles || []).includes(fileId)) return true;
    
    const file = await getFileByIdFromSheet(fileId);
    return !file?.isPremium;
  } catch (error) {
    console.error('Error:', error);
    return false;
  }
}

export async function getFilePrice(fileId) {
  try {
    const file = await getFileByIdFromSheet(fileId);
    return contentPrice(file?.price);
  } catch (error) {
    return null;
  }
}

// NOTE: client-side purchase grants were removed. Purchases are created and
// verified by /api/payments (see src/services/paymentService.js) so a browser
// can no longer unlock paid files by writing Firestore directly.

export async function updateFileMetadata(fileId, updates) {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required');
  
  const userDoc = await getDoc(doc(db, 'users', user.uid));
  if (!userDoc.data()?.isAdmin) throw new Error('Admin access required');
  
  invalidateFileCache();
  return { success: true };
}

export async function refreshFilesCache() {
  invalidateFileCache();
  return await getAllFilesFromSheet(true);
}