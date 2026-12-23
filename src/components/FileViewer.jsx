import { filePremiumMark, filePurchasePrice } from '../../lib/content-price.js';
import { logFileRead, sendToLoggerX } from '../services/loggerService';
import { useReadingCheckpoint } from '../algorithmx/reading';
import PageSkeleton from './PageSkeleton';
import FileUnlockBanner from './FileUnlockBanner';
// src/components/FileViewer.jsx
// UPDATED - Handles preview mode from URL params + Ad Gate for free files

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import GuestSampleLogin from './GuestSampleLogin';
import { auth } from '../config/firebase';
import { useCart } from '../contexts/CartContext';
import PdfViewer from '../viewer/PdfViewer';
import PatternPdfPreview from '../viewer/PatternPdfPreview';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import {useHomepageAdAccess} from '../adsmanagerx/hooks/useHomepageAdAccess';
import {
  createSubscriptionOrder,
  SUBSCRIPTION_FILE_CART_TYPE,
  getFileDelivery,
  requestFileAccess,
  verifySubscriptionPayment
} from '../services/subscriptionService';
import { loadRazorpayScript } from '../services/razorpay';
import { logFileDownload } from '../services/loggerService';

function FileViewer() {
  const { fileId } = useParams();
  const [searchParams] = useSearchParams();
  const actualFileId = fileId || searchParams.get('fileId');
  const navigate = useNavigate();
  const {addToCart, isInCart, removeFromCart, cartItems} = useCart();
  const { user, isSubscribed, loading: authLoading } = useAuth();
  const adConfig=useAdsConfig();
  const adAccess=useHomepageAdAccess({resourceType:'file',resourceId:actualFileId,user,loading:authLoading,enabled:adConfig.enabled});
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [guestLimit, setGuestLimit] = useState(null);
  const [pdfUrl, setPdfUrl] = useState('');
  const [sampleInfo, setSampleInfo] = useState(null);
  const [canView, setCanView] = useState(false);
  const [isPurchased, setIsPurchased] = useState(false);
  const [fileAccess, setFileAccess] = useState(null);
  const [accessCheckedAt, setAccessCheckedAt] = useState(0);
  const [signedExpiry, setSignedExpiry] = useState(null);
  const loadSequence = useRef(0);

  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseError, setPurchaseError] = useState('');
  const [fileRequest, setFileRequest] = useState(null);
  const [cartAction, setCartAction] = useState(null);

  
  // 🔥 Get preview mode from URL param
  const isPreviewMode = searchParams.get('preview') === 'true';
  const previewFileName = searchParams.get('fileName') || '';
  const individualOffer = sampleInfo?.options?.find(option => option.kind === 'individual');
  const price = sampleInfo ? individualOffer?.price ?? null : filePurchasePrice(file);

  const reading = useReadingCheckpoint(actualFileId, Boolean(pdfUrl && !sampleInfo));
  const openedId=pdfUrl ? actualFileId : null;
  const [renderedPdf, setRenderedPdf] = useState(null);
  const onPdfRendered = useCallback(() => {
    if (!sampleInfo && openedId) setRenderedPdf(previous => previous?.id === openedId ? previous : {
      id: openedId, name: file?.name, category: file?.category, uid: user?.uid
    });
  }, [sampleInfo, openedId, file?.name, file?.category, user?.uid]);
  useEffect(() => {
    if (!renderedPdf) return;
    let visible = 0;
    let logged = false;
    function finish() {
      if (logged) return;
      logged = true;
      if (auth.currentUser?.uid === renderedPdf.uid)
        logFileRead(renderedPdf.id, renderedPdf.name, renderedPdf.category, visible);
    }
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      visible += 5;
      if (visible < 30) return;
      finish();
      clearInterval(timer);
    }, 5000);
    window.addEventListener('pagehide', finish);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', finish);
      finish();
    };
  }, [renderedPdf]);
  useEffect(()=>{
    if (openedId) sendToLoggerX('file_view','files',{resource_type:'file',resource_id:openedId});
  },[openedId]);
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
    setGuestLimit(null);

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
          if (failure.code !== 'GUEST_SAMPLE_USED' && [401, 403].includes(failure.status)) return getFileDelivery(actualFileId, 'preview');
          throw failure;
        });
        if (sequence !== loadSequence.current) return;
        const {url, totalPages, previewPattern, options, offerMessage, decision, expiresAt, file:metadata} = delivery;
        setFile(metadata);
        if (previewPattern) {
          setPdfUrl(url);
          setSampleInfo({totalPages, previewPattern, options, offerMessage});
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
        setAccessCheckedAt(Date.now());
        setSignedExpiry(expiresAt || null);
        setIsPurchased(decision?.entitlementSource?.startsWith('individual:') === true);
      } catch (failure) {
        if (sequence !== loadSequence.current) return;
        if (failure.code === 'GUEST_SAMPLE_USED') {
          setGuestLimit(actualFileId);
          setPdfUrl('');
          return;
        }
        if (![401, 403].includes(failure.status)) throw failure;
        setPdfUrl('');
        setCanView(false);
        setFileAccess(null);
        setSignedExpiry(null);
        setIsPurchased(false);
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
    const accessExpiry = fileAccess?.expiresAt ?? Infinity;
    const downloadExpiry = fileAccess?.downloadAllowed ? (fileAccess.downloadExpiresAt ?? Infinity) : Infinity;
    const deadline = Math.min(signedExpiry, accessExpiry, downloadExpiry);
    const timer = setTimeout(() => {
      const now = Date.now();
      setAccessCheckedAt(now);
      const viewEnding = accessExpiry <= now || (deadline === signedExpiry && accessExpiry <= signedExpiry + 999);
      loadFile({preserveReader:!viewEnding});
    }, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [signedExpiry, fileAccess, actualFileId, user?.uid]);

  const canDownload = canView && !sampleInfo && fileAccess?.downloadAllowed === true &&
    (fileAccess.downloadExpiresAt == null || fileAccess.downloadExpiresAt > accessCheckedAt);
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
            if (offer?.kind === 'individual' && cartItems.some(item => item.id === file?.id && ['file', SUBSCRIPTION_FILE_CART_TYPE].includes(item.type)))
              await removeFromCart(file.id);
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

  const plans = sampleInfo?.options?.filter(offer => ['plan','package'].includes(offer.kind)) || [];
  const requestKey = file?.id && user?.uid ? JSON.stringify([user.uid,file.id]) : null;
  const matchingRequest = fileRequest?.key === requestKey ? fileRequest : null;
  const cartState = cartAction?.key === requestKey ? cartAction : null;
  const inCart = file?.id ? isInCart(file.id) : false;
  const handleAddToCart = async () => {
    if (!individualOffer || !file || cartState?.busy) return;
    if (!user) {
      navigate('/login', {state:{from:{pathname:'/viewer/' + encodeURIComponent(actualFileId)}}});
      return;
    }
    if (inCart) {
      navigate('/pricing?tab=cart');
      return;
    }
    setCartAction({key:requestKey,busy:true});
    const added = await addToCart({id:file.id,name:file.name,price:individualOffer.price,type:SUBSCRIPTION_FILE_CART_TYPE});
    setCartAction({key:requestKey,error:added ? '' : 'Could not add this PDF to your cart. Please retry.'});
  };
  const handleRequestAdmin = async () => {
    if (!user) {
      navigate('/login', {state:{from:{pathname:'/viewer/' + encodeURIComponent(actualFileId)}}});
      return;
    }
    if (!requestKey || matchingRequest?.busy || matchingRequest?.sent) return;
    setFileRequest({key:requestKey,busy:true});
    try {
      await requestFileAccess(file.id);
      setFileRequest({key:requestKey,sent:true});
    } catch (failure) {
      setFileRequest({key:requestKey,error:failure.message || 'Could not send your request. Please retry.'});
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

  if (!user && guestLimit === actualFileId && actualFileId) return <GuestSampleLogin kind="pdf" />;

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
    const Reader = sampleInfo?.previewPattern === '3-open-2-locked' ? PatternPdfPreview : PdfViewer;
    return (
      <div className="fixed inset-0 bg-white text-slate-900 z-50 flex flex-col">

        {/* PDF Viewer */}
        <div className="flex-1 min-h-0">
          <Reader
            key={actualFileId}
            fileId={actualFileId}
            pdfUrl={pdfUrl}
            adConfig={adConfig}
            adAccess={{...adAccess,isPaid:filePremiumMark(file) === true,isPurchased,isPreview:Boolean(sampleInfo)}}
            fileName={file?.name || previewFileName}
            canDownload={canDownload}
            isPreviewMode={Boolean(sampleInfo)}
            totalPages={sampleInfo?.totalPages}
            renderLockedPage={page => (
              <FileUnlockBanner page={page} fileName={file?.name} individualOffer={individualOffer}
                plans={plans} purchaseBusy={purchaseBusy} purchaseError={purchaseError} buy={handleBuyIndividual}
                addToCart={handleAddToCart} inCart={inCart} cartBusy={cartState?.busy} cartError={cartState?.error}
                openPlans={() => navigate('/subscriptionx?tab=plans')}
                request={handleRequestAdmin} requestBusy={matchingRequest?.busy}
                requestSent={matchingRequest?.sent} requestError={matchingRequest?.error} />
            )}
            userEmail={user?.email}
            onDownload={handleDownload}
            onRendered={onPdfRendered}
            initialPage={reading.initialPage}
            onPageChange={reading.checkpoint}
            onClose={() => {reading.flush();handleGoBack();}}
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
