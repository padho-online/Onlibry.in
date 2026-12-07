import { filePremiumMark, filePurchasePrice } from '../../lib/content-price.js';
import PageSkeleton from './PageSkeleton';
// src/components/FileViewer.jsx
// UPDATED - Handles preview mode from URL params + Ad Gate for free files

import React, { useState, useEffect, useRef } from 'react';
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
  const [sampleInfo, setSampleInfo] = useState(null);
  const [canView, setCanView] = useState(false);
  const [isPurchased, setIsPurchased] = useState(false);
  const [fileAccess, setFileAccess] = useState(null);
  const [signedExpiry, setSignedExpiry] = useState(null);
  const loadSequence = useRef(0);

  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseError, setPurchaseError] = useState('');

  
  // 🔥 Get preview mode from URL param
  const isPreviewMode = searchParams.get('preview') === 'true';
  const previewFileName = searchParams.get('fileName') || '';
  const individualOffer = sampleInfo?.options?.find(option => option.kind === 'individual');
  const price = sampleInfo ? individualOffer?.price ?? null : filePurchasePrice(file);

  const actualFileId = fileId || searchParams.get('fileId');

  useEffect(() => {
    if (authLoading) return;
    if (actualFileId) {
      loadFile();
    } else {
      setError('No file specified');
      setLoading(false);
    }
    return () => { loadSequence.current += 1; };
  }, [actualFileId, authLoading, isSubscribed, user?.uid, isPreviewMode]);


  useEffect(() => {
    if (!pdfUrl.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const loadFile = async ({ preserveReader = false } = {}) => {
    const sequence = ++loadSequence.current;
    if (!preserveReader) setLoading(true);
    setError(null);

    if (!preserveReader) {
      setPdfUrl('');
      setSampleInfo(null);
      setCanView(false);
      setIsPurchased(false);
      setFileAccess(null);
      setSignedExpiry(null);
      setFile(null);
    }
    try {
      try {
        const delivery = await getFileDelivery(actualFileId, 'view').catch(failure => {
          if ([401, 403].includes(failure.status)) return getFileDelivery(actualFileId, 'preview');
          throw failure;
        });
        if (sequence !== loadSequence.current) return;
        const {url, sample, totalPages, options, offerMessage, decision, expiresAt, file:metadata} = delivery;
        setFile(metadata);
        if (sample) {
          const bytes = Uint8Array.from(atob(sample), char => char.charCodeAt(0));
          setPdfUrl(URL.createObjectURL(new Blob([bytes], {type:'application/pdf'})));
          setSampleInfo({totalPages, options, offerMessage});
          setSignedExpiry(null);
          setFileAccess(null);
          setIsPurchased(false);
          setCanView(true);
          return;
        }
        const pdf = await fetch(url, {method:'HEAD', cache:'no-store'});
        if (sequence !== loadSequence.current) return;
        if (pdf.status === 404) throw Error('This PDF is missing from storage. Please contact support.');
        if (pdf.status === 403 || pdf.status === 401) throw Error('The file server rejected this access link. Please retry.');
        if (!pdf.ok) throw Error('The PDF storage service is temporarily unavailable. Please retry.');
        setSampleInfo(null);
        setPdfUrl(url);
        setCanView(true);
        setFileAccess(decision);
        setSignedExpiry(expiresAt || null);
        setIsPurchased(decision?.entitlementSource?.startsWith('individual:') === true);
      } catch (failure) {
        if (sequence !== loadSequence.current) return;
        if (![401, 403].includes(failure.status)) throw failure;
        setFile(failure.file || null);
      }
    } catch (err) {
      if (sequence !== loadSequence.current) return;
      console.error('Error loading file:', err);
      setError(err instanceof TypeError ? 'Could not connect to PDF storage. Check your connection and retry.' : err.message || 'The file request could not be completed. Please retry.');

    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  };


  useEffect(() => {
    if (!signedExpiry) return;
    const timer = setTimeout(() => loadFile({preserveReader:true}), Math.max(0, signedExpiry - Date.now()));
    return () => clearTimeout(timer);
  }, [signedExpiry, actualFileId, user?.uid]);

  const canDownload = canView && !sampleInfo && fileAccess?.downloadAllowed === true;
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
  const handleBuyIndividual = async (offer = individualOffer) => {
    if ((offer ? !Number.isFinite(offer.price) : price === null || price === 0) || purchaseBusy) return;
    if (!user) {
      navigate('/login', { state: { from: { pathname: '/viewer/' + encodeURIComponent(actualFileId) } } });
      return;
    }

    setPurchaseBusy(true);
    setPurchaseError('');
    try {
      let order;
      try {
        order = await createSubscriptionOrder(offer && offer.kind !== 'individual'
          ? {itemType:offer.kind, itemId:offer.id} : {
          itemType: 'individual',
          resourceType: 'file',
          itemId: file?.originalId || file?.id || actualFileId
        });
      } catch (orderError) {
        // Not sellable individually (Free/unpriced/not reviewed) or checkout is
        // paused: fall back to the full-access storefront instead of charging.
        setPurchaseError(orderError.message || 'This purchase option is currently unavailable.');
        setPurchaseBusy(false);
        return;
      }

      if (order.free) {
        await loadFile({preserveReader:true});
        setPurchaseBusy(false);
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
        notes: { itemType: order.itemType, itemId: order.itemId },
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
            await loadFile({preserveReader:true});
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
  if (isPreviewMode && !user && !canView) {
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
              onClick={() => navigate('/login', { state: { from: { pathname: '/viewer/' + encodeURIComponent(actualFileId) } } })}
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
            onClick={() => handleBuyIndividual()}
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
            key={actualFileId}
            pdfUrl={pdfUrl}
            adConfig={adConfig}
            adAccess={{...adAccess,isSubscribed:adAccess.isSubscribed || fileAccess?.adFree === true,isPaid:filePremiumMark(file) === true,isPurchased,isPreview:Boolean(sampleInfo)}}
            fileName={file?.name || previewFileName}
            canDownload={canDownload}
            isPreviewMode={Boolean(sampleInfo)}
            totalPages={sampleInfo?.totalPages}
            renderLockedPage={number => (
              <div className="mx-auto w-full max-w-md space-y-2 text-xs sm:text-sm">
                <p className="font-semibold">Page {number} is locked</p>
                {individualOffer && <div className="rounded-lg border bg-white p-3 text-left">
                  <p className="font-semibold">{individualOffer.name} · {new Intl.NumberFormat('en-IN', {style:'currency',currency:'INR'}).format(individualOffer.price)}</p>
                  <p>{individualOffer.validity} · {individualOffer.unlocks}</p>
                  <button type="button" onClick={() => handleBuyIndividual()} disabled={purchaseBusy}
                    className="mt-2 rounded bg-green-700 px-3 py-1.5 font-semibold text-white disabled:opacity-60">
                    {purchaseBusy ? 'Opening checkout…' : 'Buy This File'}
                  </button>
                </div>}
                {sampleInfo?.options?.filter(offer => ['plan','package'].includes(offer.kind)).map(offer => (
                  <div key={offer.kind + ':' + offer.id} className="rounded-lg border bg-white p-3 text-left">
                    <p className="font-semibold">{offer.name} · {new Intl.NumberFormat('en-IN', {style:'currency',currency:'INR'}).format(offer.price)}</p>
                    <p>{offer.validity} · {offer.unlocks}</p>
                    {!!offer.permissions?.length && <p>{offer.permissions.join(' · ')}</p>}
                    <button type="button" onClick={() => handleBuyIndividual(offer)} disabled={purchaseBusy}
                      className="mt-2 rounded bg-green-700 px-3 py-1.5 font-semibold text-white disabled:opacity-60">
                      Subscribe Now
                    </button>
                  </div>
                ))}
                {!sampleInfo?.options?.length && <p>{sampleInfo?.offerMessage || 'No purchase option is available for this file.'}</p>}
                {purchaseError && <p role="alert" className="text-red-700">{purchaseError}</p>}
              </div>
            )}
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