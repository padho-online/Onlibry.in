import React, {
  useState,
  useEffect,
  useRef,
  useMemo
} from 'react';

import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import {
  useNavigate,
  useLocation,
  Navigate
} from 'react-router-dom';

import { auth } from '../config/firebase';

import { loadRazorpayScript } from '../services/razorpay';

import {
  fetchCartQuote,
  createCartOrder,
  verifySubscriptionPayment,
  reconcileSubscriptionPayment,
  useCommercialAccessVersion
} from '../services/subscriptionService';

import {
  ShoppingCart,
  FileText,
  ClipboardList,
  Trash2,
  RefreshCw,
  ShieldCheck,
  CheckCircle,
  AlertCircle
} from 'lucide-react';

function normalizeType(type) {
  if (type === 'file' ||
      type === 'subscriptionx-file' ||
      !type) return 'file';

  if (type === 'mock' ||
      type === 'mocktest') return 'mock';

  if (type === 'quiz') return 'quiz';

  return type;
}

function identity(item) {
  return JSON.stringify([
    normalizeType(item.type),
    String(item.id)
  ]);
}

function money(paise) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR'
  }).format(Number(paise || 0) / 100);
}

const STATUS = {
  payable: 'Ready to purchase',
  free: 'Free resource',
  owned: 'Already purchased',
  covered: 'Subscription covered',
  unavailable: 'Unavailable',
  price_review: 'Price under review'
};

function PricingPage() {
  const { user } = useAuth();

  const {
    cartItems,
    removeFromCart,
    clearCart,
    loading: cartLoading
  } = useCart();

  const navigate = useNavigate();
  const location = useLocation();

  const accessVersion = useCommercialAccessVersion();

  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [refresh, setRefresh] = useState(0);

  const [processing, setProcessing] = useState(false);
  const [razorpayLoaded, setRazorpayLoaded] = useState(false);
  const [paymentPending, setPaymentPending] = useState(false);
  const [notice, setNotice] = useState('');

  const checkoutLock = useRef(false);
  const mounted = useRef(true);

  const uid = user?.uid || '';
  const recoveryKey = 'onlibry_cart_payment:' + uid;
  const [recovery, setRecovery] = useState(null);

  useEffect(() => {
    let pending = null;
    try {
      if (uid) {
        pending = JSON.parse(
          localStorage.getItem(recoveryKey) || 'null'
        );
      }
    } catch {}

    setRecovery(pending);
    setPaymentPending(Boolean(pending));
  }, [uid, recoveryKey]);

  async function recoverPayment() {
    if (!uid || !recovery || checkoutLock.current ||
        auth.currentUser?.uid !== uid) return;

    checkoutLock.current = true;
    setProcessing(true);

    try {
      await reconcileSubscriptionPayment({
        orderId: recovery.orderId,
        paymentId: recovery.paymentId
      });

      localStorage.removeItem(recoveryKey);

      if (mounted.current && auth.currentUser?.uid === uid) {
        setRecovery(null);
        setPaymentPending(false);
        setNotice('Payment verified. Your access has been refreshed.');
        setRefresh(value => value + 1);
      }
    } catch (error) {
      if (mounted.current && auth.currentUser?.uid === uid) {
        setNotice(error.message ||
          'Payment verification pending. Contact support before paying again.');
      }
    } finally {
      releaseCheckout();
    }
  }

  const items = useMemo(() => {
    return cartItems.map(item => ({
      id: String(item.id),
      type: normalizeType(item.type)
    }));
  }, [cartItems]);

  const cartKey = JSON.stringify(items);

  const currentQuote =
    quote?.uid === uid &&
    quote?.cartKey === cartKey &&
    quote?.version === accessVersion &&
    quote?.refresh === refresh
      ? quote.data
      : null;

  const quotedItems = new Map(
    (currentQuote?.items || []).map(item => [
      identity(item),
      item
    ])
  );

  useEffect(() => {
    mounted.current = true;

    loadRazorpayScript()
      .then(result => {
        if (mounted.current) {
          setRazorpayLoaded(Boolean(result));
        }
      })
      .catch(() => {
        if (mounted.current) {
          setRazorpayLoaded(false);
        }
      });

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    setQuote(null);
    setQuoteError('');

    if (!uid || !items.length || cartLoading) {
      setQuoteLoading(false);
      return;
    }

    if (items.length > 30) {
      setQuoteLoading(false);
      setQuoteError(
        'Maximum 30 items per checkout. Remove extra items.'
      );
      return;
    }

    setQuoteLoading(true);

    fetchCartQuote(items)
      .then(data => {
        if (cancelled ||
            auth.currentUser?.uid !== uid) return;

        setQuote({
          uid,
          cartKey,
          version: accessVersion,
          refresh,
          data
        });
      })
      .catch(error => {
        if (!cancelled) {
          setQuoteError(
            error.message || 'Unable to verify Cart prices.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    uid,
    cartKey,
    accessVersion,
    refresh,
    cartLoading
  ]);

  function releaseCheckout() {
    checkoutLock.current = false;

    if (mounted.current) {
      setProcessing(false);
    }
  }

  async function buyItems(selectedItems, existingQuote) {
    if (!uid) {
      navigate('/login');
      return;
    }

    if (checkoutLock.current ||
        paymentPending ||
        !razorpayLoaded ||
        auth.currentUser?.uid !== uid) return;

    checkoutLock.current = true;
    setProcessing(true);
    setNotice('');

    const checkoutUid = uid;

    const isCurrentAccount = () =>
      mounted.current &&
      auth.currentUser?.uid === checkoutUid;

    try {
      const verifiedQuote = existingQuote ||
        await fetchCartQuote(selectedItems);

      if (!isCurrentAccount()) {
        releaseCheckout();
        return;
      }

      if (!verifiedQuote.available ||
          !verifiedQuote.amountPaise ||
          !verifiedQuote.quoteKey) {
        throw new Error(
          'Checkout unavailable. Refresh your Cart.'
        );
      }

      const order = await createCartOrder(
        selectedItems,
        verifiedQuote.quoteKey
      );

      if (!isCurrentAccount()) {
        releaseCheckout();
        return;
      }

      if (!order?.id ||
          !order?.razorpayOrderId ||
          !order?.keyId ||
          order.amountPaise !== verifiedQuote.amountPaise) {
        throw new Error('Invalid payment order.');
      }

      let verifying = false;

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: 'Onlibry',
        description: order.itemName || 'Cart purchase',
        order_id: order.razorpayOrderId,

        prefill: {
          name: user.displayName || '',
          email: user.email || ''
        },

        modal: {
          ondismiss: () => {
            if (!verifying) {
              releaseCheckout();
            }
          }
        },

        handler: async response => {
          if (verifying) return;
          verifying = true;

          const pending = {
            orderId: order.id,
            paymentId: response.razorpay_payment_id
          };

          try {
            localStorage.setItem(
              recoveryKey,
              JSON.stringify(pending)
            );
          } catch {}

          if (isCurrentAccount()) {
            setRecovery(pending);
            setPaymentPending(true);
          }

          try {
            if (!isCurrentAccount()) {
              throw new Error('Account changed');
            }

            await verifySubscriptionPayment({
              orderId: order.id,
              razorpayPaymentId:
                response.razorpay_payment_id,
              razorpayOrderId:
                response.razorpay_order_id,
              razorpaySignature:
                response.razorpay_signature
            });

          } catch {
            if (isCurrentAccount()) {
              setPaymentPending(true);

              setNotice(
                'Payment verification is pending. ' +
                'Check Payment History before paying again.'
              );
            }

            releaseCheckout();
            return;
          }

          if (!isCurrentAccount()) {
            releaseCheckout();
            return;
          }

          try {
            localStorage.removeItem(recoveryKey);
          } catch {}

          setRecovery(null);
          setPaymentPending(false);

          // Remove only successfully purchased items.
          // Never clear the entire Cart after payment.

          try {
            for (const paid of verifiedQuote.payable || []) {
              if (!isCurrentAccount()) break;

              const original = cartItems.find(
                item => identity(item) === identity(paid)
              );

              if (original) {
                const removed = await removeFromCart(
                  original.id,
                  original.type
                );

                if (removed === false || removed?.success === false) {
                  throw new Error('Cart cleanup pending');
                }
              }
            }

            if (isCurrentAccount()) {
              setNotice(
                'Payment successful! Your purchased items are unlocked.'
              );
            }
          } catch {
            if (isCurrentAccount()) {
              setNotice(
                'Payment successful. Cart cleanup is pending. ' +
                'Refresh the page to update your purchases.'
              );
            }
          } finally {
            if (isCurrentAccount()) {
              setRefresh(value => value + 1);
            }

            releaseCheckout();
          }
        }
      });

      checkout.on('payment.failed', () => {
        if (isCurrentAccount()) {
          setNotice(
            'Payment attempt failed. Complete or close the payment window.'
          );
        }
      });

      checkout.open();

    } catch (error) {
      if (isCurrentAccount()) {
        setNotice(
          error.message || 'Checkout could not be opened.'
        );

        setRefresh(value => value + 1);
      }

      releaseCheckout();
    }
  }

  const checkoutDisabled =
    processing ||
    paymentPending ||
    quoteLoading ||
    cartLoading ||
    !razorpayLoaded ||
    !currentQuote;

  if (
    location.state?.activeTab !== 'cart' &&
    new URLSearchParams(location.search).get('tab') !== 'cart'
  ) {
    return <Navigate replace to="/subscriptionx" />;
  }

  return (
    <div className="max-w-5xl mx-auto py-4 md:py-8 px-3">

      <div className="flex items-center gap-3 mb-6">
        <ShoppingCart className="text-green-600" size={28} />

        <div>
          <h1 className="text-xl md:text-3xl font-bold">
            My Cart ({cartItems.length})
          </h1>

          <p className="text-sm text-gray-500">
            Review your items and purchase securely.
          </p>
        </div>
      </div>

      {paymentPending && recovery && (
        <div className="mb-4 rounded-lg border p-4 text-sm">
          <p>Payment verification pending. Do not pay again.</p>
          <p className="break-all">Payment: {recovery.paymentId}</p>
          <button
            disabled={processing}
            onClick={recoverPayment}
            className="mt-2 rounded bg-green-700 px-4 py-2 text-white"
          >
            Verify payment again
          </button>
        </div>
      )}

      {notice && (
        <div className="mb-4 p-4 rounded-lg border bg-gray-50 text-sm">
          {notice}
        </div>
      )}

      {cartLoading ? (
        <div className="p-10 text-center">
          Loading Cart...
        </div>
      ) : cartItems.length === 0 ? (
        <div className="bg-white rounded-xl border p-12 text-center">
          <ShoppingCart
            size={48}
            className="mx-auto text-gray-300 mb-4"
          />

          <h2 className="font-semibold">
            Your Cart is empty
          </h2>

          <button
            onClick={() => navigate('/files')}
            className="mt-4 text-green-600 font-medium"
          >
            Browse Files
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-[1fr_320px] gap-5">

          <div className="bg-white border rounded-xl overflow-hidden">

            {cartItems.map(item => {
              const type = normalizeType(item.type);
              const priced = quotedItems.get(identity(item));
              const state = priced?.state;

              return (
                <div
                  key={identity(item)}
                  className="flex gap-3 items-center p-4 border-b last:border-b-0"
                >
                  <div className="bg-gray-100 p-3 rounded-lg">
                    {type === 'file'
                      ? <FileText size={22} />
                      : <ClipboardList size={22} />}
                  </div>

                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm">
                      {priced?.name || item.name}
                    </h3>

                    <p className="text-xs text-gray-500 mt-1">
                      {type === 'file'
                        ? 'PDF File'
                        : type === 'mock'
                          ? 'Mock Test'
                          : 'Quiz'}
                    </p>

                    <p className="text-xs mt-1 text-gray-600">
                      {STATUS[state] || 'Checking access...'}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-bold text-green-700">
                      {priced
                        ? money(priced.amountPaise)
                        : '--'}
                    </p>

                    <div className="flex gap-3 mt-2 items-center">

                      {state === 'payable' && (
                        <button
                          disabled={checkoutDisabled}
                          onClick={() => buyItems([{
                            id: String(item.id),
                            type
                          }])}
                          className="text-xs text-blue-600 disabled:opacity-40"
                        >
                          Buy
                        </button>
                      )}

                      <button
                        aria-label="Remove item"
                        disabled={processing || cartLoading}
                        onClick={() =>
                          removeFromCart(item.id, item.type)
                        }
                        className="text-gray-400 hover:text-red-600 disabled:opacity-40"
                      >
                        <Trash2 size={16} />
                      </button>

                    </div>
                  </div>
                </div>
              );
            })}

          </div>

          <div>
            <div className="bg-white border rounded-xl p-5 md:sticky md:top-24">

              <h2 className="font-bold text-lg mb-4">
                Order Summary
              </h2>

              <div className="space-y-3 text-sm">

                <div className="flex justify-between">
                  <span>Total items</span>
                  <span>{cartItems.length}</span>
                </div>

                <div className="flex justify-between">
                  <span>Payable items</span>
                  <span>{currentQuote?.payableCount ?? '--'}</span>
                </div>

                <div className="flex justify-between">
                  <span>Already purchased</span>
                  <span>{currentQuote?.ownedCount ?? '--'}</span>
                </div>

                <div className="flex justify-between">
                  <span>Subscription covered</span>
                  <span>{currentQuote?.coveredCount ?? '--'}</span>
                </div>

                <div className="flex justify-between">
                  <span>Free items</span>
                  <span>{currentQuote?.freeCount ?? '--'}</span>
                </div>

                <div className="border-t pt-4 flex justify-between items-center">
                  <span className="font-semibold">
                    Total payable
                  </span>

                  <span className="text-xl font-bold text-green-700">
                    {currentQuote
                      ? money(currentQuote.amountPaise)
                      : '--'}
                  </span>
                </div>

              </div>

              {quoteError && (
                <div className="flex gap-2 text-red-600 text-xs mt-4">
                  <AlertCircle size={16} />
                  {quoteError}
                </div>
              )}

              {currentQuote && !currentQuote.available && (
                <div className="text-xs text-gray-600 mt-4">
                  {currentQuote.amountPaise === 0 &&
                   !currentQuote.unavailableCount &&
                   !currentQuote.priceReviewCount
                    ? 'No additional payment required.'
                    : 'Checkout is currently unavailable. Review your items.'}
                </div>
              )}

              <button
                disabled={
                  checkoutDisabled ||
                  !currentQuote?.available
                }
                onClick={() => buyItems(items, currentQuote)}
                className="w-full mt-5 py-3 rounded-lg bg-green-600 text-white font-semibold disabled:opacity-40"
              >
                {processing
                  ? 'Processing...'
                  : quoteLoading
                    ? 'Verifying prices...'
                    : 'Buy All - ' +
                      (currentQuote
                        ? money(currentQuote.amountPaise)
                        : '--')}
              </button>

              <button
                disabled={processing || quoteLoading}
                onClick={() => setRefresh(value => value + 1)}
                className="w-full mt-3 flex justify-center items-center gap-2 text-sm text-gray-600"
              >
                <RefreshCw size={14} />
                Refresh prices
              </button>

              <div className="flex items-center justify-center gap-2 mt-5 text-xs text-gray-500">
                <ShieldCheck size={16} />
                Secure payment through Razorpay
              </div>

              <button
                disabled={processing || cartLoading}
                onClick={() => {
                  if (window.confirm('Remove all Cart items?')) {
                    clearCart();
                  }
                }}
                className="w-full text-center mt-5 text-xs text-red-600"
              >
                Clear Cart
              </button>

            </div>
          </div>

        </div>
      )}

    </div>
  );
}

export default PricingPage;