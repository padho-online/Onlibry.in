import React, {
  createContext,
  useState,
  useContext,
  useEffect,
  useRef
} from 'react';

import { useAuth } from './AuthContext';
import { auth } from '../config/firebase';

import {
  getCartFromD1,
  addToCartInD1,
  removeFromCartInD1,
  clearCartInD1
} from '../services/d1Service';

const CartContext = createContext();

export function CartProvider({ children }) {
  const { user } = useAuth();
  const uid = user?.uid || null;

  return (
    <AccountCartProvider key={uid || 'guest'} uid={uid}>
      {children}
    </AccountCartProvider>
  );
}

function AccountCartProvider({ children, uid }) {
  const [cartItems, setCartItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(uid));
  const [cartError, setCartError] = useState(null);

  const mounted = useRef(true);
  const busy = useRef(false);

  const isCurrentAccount = () =>
    mounted.current &&
    Boolean(uid) &&
    auth.currentUser?.uid === uid;

  const readCart = async () => {
    const result = await getCartFromD1(uid);

    if (!isCurrentAccount()) return false;

    if (!result.success || !Array.isArray(result.cart)) {
      throw new Error(result.error || 'Could not load cart');
    }

    setCartItems(
      result.cart.map(item => ({
        id: item.id,
        name: item.name,
        price: Number(item.price) || 0,
        type: item.type || 'file',
        addedAt: item.addedAt
      }))
    );

    return true;
  };

  const execute = async (operation) => {
    if (!isCurrentAccount() || busy.current) {
      return false;
    }

    busy.current = true;
    setLoading(true);
    setCartError(null);

    try {
      return await operation();
    } catch (error) {
      if (isCurrentAccount()) {
        setCartError(error.message || 'Cart service unavailable');
      }
      return false;
    } finally {
      busy.current = false;

      if (isCurrentAccount()) {
        setLoading(false);
      }
    }
  };

  const loadCartFromD1 = () => execute(readCart);

  useEffect(() => {
    mounted.current = true;

    try {
      localStorage.removeItem('onlibry_cart_backup');
    } catch {
      // Storage may be unavailable.
    }

    if (uid) {
      loadCartFromD1();
    } else {
      setLoading(false);
    }

    return () => {
      mounted.current = false;
    };
  }, [uid]);

  const isInCart = (itemId) =>
    cartItems.some(item => item.id === itemId);

  const addToCart = async (item) => {
    if (!item?.id || isInCart(item.id)) {
      return false;
    }

    return execute(async () => {
      const result = await addToCartInD1(uid, item);

      if (!isCurrentAccount()) return false;

      if (!result.success) {
        throw new Error(result.error || 'Could not add item');
      }

      return readCart();
    });
  };

  const removeFromCart = async (itemId) => {
    return execute(async () => {
      const result = await removeFromCartInD1(uid, itemId);

      if (!isCurrentAccount()) return false;

      if (!result.success) {
        throw new Error(result.error || 'Could not remove item');
      }

      return readCart();
    });
  };

  const clearCart = async () => {
    return execute(async () => {
      const result = await clearCartInD1(uid);

      if (!isCurrentAccount()) return false;

      if (!result.success) {
        throw new Error(result.error || 'Could not clear cart');
      }

      return readCart();
    });
  };

  const syncCartWithD1 = loadCartFromD1;

  const cartTotal = cartItems.reduce(
    (sum, item) => sum + (Number(item.price) || 0),
    0
  );

  const getCartCount = () => cartItems.length;

  return (
    <CartContext.Provider
      value={{
        cartItems,
        cartTotal,
        loading,
        cartError,
        addToCart,
        removeFromCart,
        clearCart,
        isInCart,
        getCartCount,
        syncCartWithD1,
        loadCartFromD1
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);

  if (!context) {
    throw new Error('useCart must be used within CartProvider');
  }

  return context;
}