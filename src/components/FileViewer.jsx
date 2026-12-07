import { filePremiumMark, filePurchasePrice } from '../../lib/content-price.js';
import PageSkeleton from './PageSkeleton';
// src/components/FileViewer.jsx
// UPDATED - Handles preview mode from URL params + Ad Gate for free files

import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { getFileById } from '../services/fileService';
import PdfViewer from '../viewer/PdfViewer';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import {useHomepageAdAccess} from '../adsmanagerx/hooks/useHomepageAdAccess';
import { evaluateAccess, getFileDeliveryUrl } from '../services/subscriptionService';
import { logFileDownload } from '../services/loggerService';

function FileViewer() {
  const { fileId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isSubscribed, loading: authLoading } = useAuth();
  const adConfig=useAdsConfig();
  const adAccess=useHomepageAdAccess({user,loading:authLoading,isSubscribed,enabled:adConfig.enabled});
  const { addToCart, isInCart } = useCart();
  
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pdfUrl, setPdfUrl] = useState('');
  const [canView, setCanView] = useState(false);
  const [isPurchased, setIsPurchased] = useState(false);
  const [fileAccess, setFileAccess] = useState(null);
  const [checkingAccess, setCheckingAccess] = useState(true);

  
  // 🔥 Get preview mode from URL param
  const isPreviewMode = searchParams.get('preview') === 'true';
  const previewFileName = searchParams.get('fileName') || '';
  const price = filePurchasePrice(file);

  const actualFileId = fileId || searchParams.get('fileId');

  useEffect(() => {
    if (actualFileId) {
      loadFile();
    } else {
      setError('No file specified');
      setLoading(false);
    }
  }, [actualFileId, isSubscribed, user?.uid, isPreviewMode]);


  const loadFile = async () => {
    setLoading(true);
    setError(null);
    setCheckingAccess(true);
    setPdfUrl('');
    setCanView(false);
    setIsPurchased(false);
    setFileAccess(null);
    setFile(null);
    
    try {
      const fileData = await getFileById(actualFileId);
      
      if (!fileData) {
        setError('File not found');
        setLoading(false);
        setCheckingAccess(false);
        return;
      }
      
      setFile(fileData);
      
      try {
        const url = await getFileDeliveryUrl(fileData.id, 'view');
        setPdfUrl(url);
        setCanView(true);
      } catch (failure) {
        if (![401,403].includes(failure.status)) throw failure;
      }
      if (user) {
        const decision = await evaluateAccess({
          resourceType:'file', resourceId:fileData.originalId || fileData.id,
          category:fileData.category, folderId:fileData.folderId ?? fileData.folder_id
        });
        setFileAccess(decision);
        setIsPurchased(decision?.entitlementSource?.startsWith('individual:') === true);
      }
    } catch (err) {
      console.error('Error loading file:', err);
      setError('Failed to load file');
      setCheckingAccess(false);
    } finally {
      setLoading(false);
    }
  };


  const canDownload = canView && !isPreviewMode && fileAccess?.downloadAllowed === true;
  const handleDownload = async () => {
    if (!canDownload) {
      alert('📥 Download only for premium subscribers');
      navigate('/pricing', { state: { activeTab: 'subscription' } });
      return;
    }
    
    if (!file) return;
    
    let downloadUrl;
    try {
      downloadUrl = await getFileDeliveryUrl(file.id, 'download');
    } catch (failure) {
      alert(failure.message);
      return;
    }
    
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Onlibry.in_${file.name || 'document'}.pdf`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    logFileDownload(actualFileId || file.id, file.name || 'File', file.category);
  };

  // 🔥 Handle subscribe from masked page (add to cart and open cart)
  const handleSubscribeFromMasked = async () => {
    if (price === null || price === 0) return;
    if (!user) {
      navigate('/login', { state: { from: `/viewer/${actualFileId}` } });
      return;
    }
    
    // Add to cart
    
    const added = isInCart(actualFileId) || await addToCart({
      id: actualFileId,
      name: file?.name || previewFileName,
      price,
      type: 'file',
      originalName: file?.name || previewFileName,
      cloudflareKey: file?.cloudflareKey || actualFileId
    });
    
    if (!added) { alert('Could not add file to cart. Please retry.'); return; }
    // Redirect to cart tab
    navigate('/pricing', { state: { activeTab: 'cart' } });
  };

  const handleGoBack = () => {
    navigate(-1);
  };

  const handleRetry = () => {
    loadFile();
  };

  if (loading || checkingAccess) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <PageSkeleton/>
        <p className="mt-4 text-gray-600">Loading file...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-20">
        <div className="text-red-500 text-6xl mb-4">⚠️</div>
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Error</h2>
        <p className="text-gray-600 mb-6">{error}</p>
        <button onClick={handleRetry} className="px-6 py-2 bg-green-600 text-white rounded-lg mr-3">
          🔄 Retry
        </button>
        <button onClick={handleGoBack} className="px-6 py-2 bg-gray-500 text-white rounded-lg">
          Go Back
        </button>
      </div>
    );
  }

  // 🔥 Preview Mode Access Denied (user not logged in)
  if (isPreviewMode && !user) {
    return (
      <div className="text-center py-20 max-w-md mx-auto">
        <div className="text-yellow-500 text-6xl mb-4">🔒</div>
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Login Required</h2>
        <p className="text-gray-600 mb-4">
          Please login to view sample preview.
        </p>
        <div className="flex gap-3 justify-center">
          <button
            onClick={() => navigate('/login', { state: { from: `/viewer/${actualFileId}?preview=true` } })}
            className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold"
          >
            Login Now
          </button>
          <button onClick={handleGoBack} className="px-6 py-3 bg-gray-500 text-white rounded-lg">
            Go Back
          </button>
        </div>
      </div>
    );
  }

  // 🔥 Full Access Denied (not subscribed, not purchased)
  if (!canView) {
    if (!user) {
      return (
        <div className="text-center py-20 max-w-md mx-auto">
          <div className="text-yellow-500 text-6xl mb-4">🔒</div>
          <h2 className="text-xl font-semibold text-gray-800 mb-2">Login Required</h2>
          <p className="text-gray-600 mb-4">
            Please login to access this file.
          </p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={() => navigate('/login', { state: { from: `/viewer/${actualFileId}` } })}
              className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold"
            >
              Login Now
            </button>
            <button onClick={handleGoBack} className="px-6 py-3 bg-gray-500 text-white rounded-lg">
              Go Back
            </button>
          </div>
        </div>
      );
    }
    
    return (
      <div className="text-center py-20 max-w-md mx-auto">
        <div className="text-yellow-500 text-6xl mb-4">🔒</div>
        <h2 className="text-xl font-semibold text-gray-800 mb-2">Premium Content</h2>
        <p className="text-gray-600 mb-4">
          This file is only available for premium subscribers or individual purchase.
        </p>
        {price !== null && <p className="text-sm text-green-600 mb-4">₹{file.price}</p>}
        <div className="flex gap-3 justify-center flex-wrap">
          <button
            disabled={price === null || price === 0}
            onClick={handleSubscribeFromMasked}
            className="px-6 py-3 bg-gradient-to-r from-yellow-500 to-yellow-600 text-white rounded-lg font-semibold"
          >
            {price === null ? 'Price unavailable' : price === 0 ? 'Free' : `Buy Now (₹${price})`}
          </button>
          <button
            onClick={() => navigate('/pricing')}
            className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold"
          >
            Subscribe for Full Access
          </button>
          <button onClick={handleGoBack} className="px-6 py-3 bg-gray-500 text-white rounded-lg">
            Go Back
          </button>
        </div>
      </div>
    );
  }

  if (pdfUrl) {
    return (
      <div className="fixed inset-0 bg-white text-slate-900 z-50 flex flex-col">

        {/* PDF Viewer */}
        <div className="flex-1 min-h-0">
          <PdfViewer
            key={pdfUrl}
            pdfUrl={pdfUrl}
            adConfig={adConfig}
            adAccess={{...adAccess,isSubscribed:adAccess.isSubscribed || fileAccess?.adFree === true,isPaid:filePremiumMark(file) === true,isPurchased,isPreview:isPreviewMode}}
            fileName={file?.name || previewFileName}
            isSubscribed={isSubscribed}
            canDownload={canDownload}
            isPreviewMode={isPreviewMode}
            previewLimit={3}
            userEmail={user?.email}
            onDownload={handleDownload}
            onPageChange={(page) => console.log('Page changed:', page)}
            onClose={handleGoBack}
            onBuyFile={handleSubscribeFromMasked}
            onSubscribe={() => navigate('/pricing', { state: { activeTab: 'subscription' } })}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="text-center py-20">
      <button onClick={handleGoBack} className="px-6 py-2 bg-green-600 text-white rounded-lg">Go Back</button>
    </div>
  );
}

export default FileViewer;