import { filePremiumMark, filePurchasePrice } from '../../lib/content-price.js';
import PageSkeleton from './PageSkeleton';
// src/components/FileViewer.jsx
// UPDATED - Handles preview mode from URL params + Ad Gate for free files

import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import PdfViewer from '../viewer/PdfViewer';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import {useHomepageAdAccess} from '../adsmanagerx/hooks/useHomepageAdAccess';
import {
  createSubscriptionOrder,
  getFileDelivery,
  verifySubscriptionPayment
} from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import { logFileDownload } from '../services/loggerService';

function FileViewer() {
  const { fileId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isSubscribed, loading: authLoading } = useAuth();
  const adConfig=useAdsConfig();
  const adAccess=useHomepageAdAccess({user,loading:authLoading,isSubscribed,enabled:adConfig.enabled});
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pdfUrl, setPdfUrl] = useState('');
  const [canView, setCanView] = useState(false);
  const [isPurchased, setIsPurchased] = useState(false);
  const [fileAccess, setFileAccess] = useState(null);

  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseError, setPurchaseError] = useState('');

  
  // 🔥 Get preview mode from URL param
  const isPreviewMode = searchParams.get('preview') === 'true';
  const previewFileName = searchParams.get('fileName') || '';
  const price = filePurchasePrice(file);

  const actualFileId = fileId || searchParams.get('fileId');

  useEffect(() => {
    if (authLoading) return;
    if (actualFileId) {
      loadFile();
    } else {
      setError('No file specified');
      setLoading(false);
    }
  }, [actualFileId, authLoading, isSubscribed, user?.uid, isPreviewMode]);


  useEffect(() => {
    if (!pdfUrl.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const loadFile = async () => {
    setLoading(true);
    setError(null);

    setPdfUrl('');
    setCanView(false);
    setIsPurchased(false);
    setFileAccess(null);
    setFile(null);
    
    try {
      try {
        const {url, sample, decision, file:metadata} = await getFileDelivery(actualFileId, isPreviewMode ? 'preview' : 'view');
        setFile(metadata);
        if (sample) {
          const bytes = Uint8Array.from(atob(sample), char => char.charCodeAt(0));
          setPdfUrl(URL.createObjectURL(new Blob([bytes], {type:'application/pdf'})));
          setCanView(true);
          return;
        }
        const pdf = await fetch(url, {method:'HEAD', cache:'no-store'});
        if (pdf.status === 404) throw Error('This PDF is missing from storage. Please contact support.');
        if (pdf.status === 403 || pdf.status === 401) throw Error('The file server rejected this access link. Please retry.');
        if (!pdf.ok) throw Error('The PDF storage service is temporarily unavailable. Please retry.');
        setPdfUrl(url);
        setCanView(true);
        setFileAccess(decision);
        setIsPurchased(decision?.entitlementSource?.startsWith('individual:') === true);
      } catch (failure) {
        if (![401, 403].includes(failure.status)) throw failure;
        setFile(failure.file || null);
      }
    } catch (err) {
      console.error('Error loading file:', err);
      setError(err instanceof TypeError ? 'Could not connect to PDF storage. Check your connection and retry.' : err.message || 'The file request could not be completed. Please retry.');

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
      ({url:downloadUrl} = await getFileDelivery(file.id, 'download'));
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

  // Buy this single file through the server-verified SubscriptionX checkout.
  // The price is resolved on the server from the admin's Paid marking and the
  // configured content price; the browser never sends an amount.
  const handleBuyIndividual = async () => {
    if (price === null || price === 0 || purchaseBusy) return;
    if (!user) {
      navigate('/login', { state: { from: `/viewer/${actualFileId}` } });
      return;
    }

    setPurchaseBusy(true);
    setPurchaseError('');
    try {
      let order;
      try {
        order = await createSubscriptionOrder({
          itemType: 'individual',
          resourceType: 'file',
          itemId: file?.originalId || file?.id || actualFileId
        });
      } catch (orderError) {
        // Not sellable individually (Free/unpriced/not reviewed) or checkout is
        // paused: fall back to the full-access storefront instead of charging.
        setPurchaseError(orderError.message || 'This file cannot be purchased individually right now.');
        return;
      }

      if (order.free) {
        await loadFile();
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) throw new Error('Payment gateway could not be loaded. Please try again.');

      const razorpay = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: 'Onlibry',
        description: order.itemName,
        order_id: order.razorpayOrderId,
        prefill: { name: user.displayName || '', email: user.email || '' },
        notes: { itemType: 'individual', itemId: actualFileId },
        theme: { color: '#16a34a' },
        handler: async (response) => {
          try {
            await verifySubscriptionPayment({
              orderId: order.id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpayOrderId: response.razorpay_order_id,
              razorpaySignature: response.razorpay_signature
            });
            setPurchaseBusy(false);
            await loadFile();
          } catch (verificationError) {
            console.error('Individual purchase verification error:', verificationError);
            setPurchaseError(`Payment received (${response.razorpay_payment_id}). Activation is being verified. If the file stays locked within a minute, contact support with this payment id.`);
            setPurchaseBusy(false);
          }
        },
        modal: { ondismiss: () => setPurchaseBusy(false) }
      });

      razorpay.on('payment.failed', (response) => {
        setPurchaseError(response?.error?.description || 'Payment failed. No money should be deducted for a failed attempt.');
        setPurchaseBusy(false);
      });

      razorpay.open();
    } catch (checkoutError) {
      setPurchaseError(checkoutError.message || 'Checkout could not be started.');
      setPurchaseBusy(false);
    }
  };

  const handleGoBack = () => {
    navigate(-1);
  };

  const handleRetry = () => {
    loadFile();
  };

  if (authLoading || loading) {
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
            disabled={price === null || price === 0 || purchaseBusy}
            onClick={handleBuyIndividual}
            className="px-6 py-3 bg-gradient-to-r from-yellow-500 to-yellow-600 text-white rounded-lg font-semibold disabled:opacity-60"
          >
            {price === null ? 'Price unavailable' : price === 0 ? 'Free' : purchaseBusy ? 'Opening checkout…' : `Buy Now (₹${price})`}
          </button>
          <button
            onClick={() => navigate('/subscriptionx')}
            className="px-6 py-3 bg-green-600 text-white rounded-lg font-semibold"
          >
            Subscribe for Full Access
          </button>
          <button onClick={handleGoBack} className="px-6 py-3 bg-gray-500 text-white rounded-lg">
            Go Back
          </button>
        </div>
        {purchaseError && (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">{purchaseError}</p>
        )}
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
            isolatedSample={pdfUrl.startsWith('blob:')}
            userEmail={user?.email}
            onDownload={handleDownload}
            onPageChange={(page) => console.log('Page changed:', page)}
            onClose={handleGoBack}
            onBuyFile={handleBuyIndividual}
            onSubscribe={() => navigate('/subscriptionx')}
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