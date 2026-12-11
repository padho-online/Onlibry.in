// src/pages/PricingPage.jsx - Fixed Weekly Plan Detection + Payment Logs + Purchase Logs + D1 Worker Logs
import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { loadRazorpayScript } from "../services/razorpay";
import { createSubscriptionOrder, SUBSCRIPTION_FILE_CART_TYPE, verifySubscriptionPayment } from "../services/subscriptionService";
import { ShoppingCart } from 'lucide-react';


function PricingPage() {
  const { user } = useAuth();
  const { cartItems, cartTotal, removeFromCart, clearCart, getCartCount } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [razorpayLoaded, setRazorpayLoaded] = useState(false);


  useEffect(() => {
    loadRazorpayScript().then(setRazorpayLoaded);
  }, []);

  const buySubscriptionFile = async (item) => {
    if (!user) { navigate('/login'); return; }
    if (loading || !razorpayLoaded) return;
    setLoading(true);
    try {
      const resourceType =
        item.type === SUBSCRIPTION_FILE_CART_TYPE ||
        item.type === 'file' || !item.type
          ? 'file'
          : item.type === 'mock' || item.type === 'mocktest'
            ? 'mocktest'
            : item.type === 'quiz' ? 'quiz' : null;

      if (!resourceType) {
        throw new Error('Unsupported purchase type');
      }

      const order = await createSubscriptionOrder({
        itemType: 'individual',
        resourceType,
        itemId: item.id
      });
      const finish = async () => {
        await removeFromCart(item.id, item.type);
        if (resourceType === 'file') {
          navigate('/viewer/' + encodeURIComponent(item.id));
        } else {
          navigate(resourceType === 'mocktest' ? '/mock-tests' : '/quizzes');
        }
      };
      if (order.free) {
        await finish();
        setLoading(false);
        return;
      }
      const checkout = new window.Razorpay({
        key:order.keyId, amount:order.amountPaise, currency:order.currency || 'INR',
        name:'Onlibry', description:order.itemName, order_id:order.razorpayOrderId,
        prefill:{name:user.displayName || '',email:user.email || ''},
        modal:{ondismiss:() => setLoading(false)},
        handler:async response => {
          try {
            await verifySubscriptionPayment({orderId:order.id,razorpayPaymentId:response.razorpay_payment_id,
              razorpayOrderId:response.razorpay_order_id,razorpaySignature:response.razorpay_signature});
            await finish();
          } catch {
            alert('Payment verification is pending. Check Payment History before trying again.');
          } finally {
            setLoading(false);
          }
        }
      });
      checkout.on('payment.failed', event => {
        alert(event?.error?.description || 'Payment failed. Please try again.');
        setLoading(false);
      });
      checkout.open();
    } catch (error) {
      alert(error.message || 'Checkout could not be opened.');
      setLoading(false);
    }
  };

  if (location.state?.activeTab !== 'cart' && new URLSearchParams(location.search).get('tab') !== 'cart')
    return <Navigate replace to="/subscriptionx" />;

  return (
    <div className="py-3 md:py-6">
      {loading && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-5 text-center">
            <div className="w-8 h-8 border-3 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
            <p className="text-sm">Processing order...</p>
          </div>
        </div>
      )}

      <h1 className="mb-5 text-center text-xl font-bold text-gray-800 md:text-3xl">My Cart ({getCartCount()})</h1>

        <div className="bg-white rounded-xl shadow-md overflow-hidden">
          <div className="bg-green-600 p-3 text-white">
            <h2 className="font-bold text-base">Your Cart</h2>
            <p className="text-[11px] opacity-90">Review and purchase</p>
          </div>
          {cartItems.length === 0 ? (
            <div className="p-8 text-center">
              <ShoppingCart size={40} className="mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500 text-sm">Cart is empty</p>
              <button onClick={() => navigate('/files')} className="mt-3 text-green-600 text-sm">Browse Files</button>
            </div>
          ) : (
            <>
              <div className="divide-y divide-gray-100">
                {cartItems.map(item => (
                  <div key={`${item.type}:${item.id}`} className="p-3 flex justify-between items-center">
                    <div>
                      <h3 className="font-medium text-sm">{item.name}</h3>
                      <p className="text-[10px] text-gray-400">
                        {(item.type === 'file' || item.type === SUBSCRIPTION_FILE_CART_TYPE) ? '📄 File' : item.type === 'mocktest' ? '📝 Mock Test' : item.type === 'quiz' ? '❓ Quiz' : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-green-600 text-sm">₹{item.price}</p>
                      <div className="flex gap-2 mt-1">
                        <button onClick={() => buySubscriptionFile(item)} className="text-[10px] px-2 py-1 bg-blue-600 text-white rounded">Buy</button>
                        <button onClick={() => removeFromCart(item.id, item.type)} className="text-[10px] px-2 py-1 bg-red-500 text-white rounded">Remove</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-3 bg-gray-50 border-t">
                <div className="flex justify-between mb-3">
                  <span className="text-sm font-medium">Total:</span>
                  <span className="text-lg font-bold text-green-600">₹{cartTotal}</span>
                </div>
                <p className="mt-2 text-xs text-gray-700">
                  Use Buy next to each item to verify its current price and purchase it securely.
                </p>
                <button onClick={clearCart} className="w-full mt-2 py-2 bg-red-500 text-white rounded-lg text-sm">
                  Clear Cart
                </button>
              </div>
            </>
          )}
        </div>
    </div>
  );
}

export default PricingPage;