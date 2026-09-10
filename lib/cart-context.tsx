"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { getProduct, type Product, type ProductVariant } from "@/lib/catalog";

export type CartLine = {
  handle: string;
  variantId: number;
  quantity: number;
};

type CartContextValue = {
  lines: CartLine[];
  itemCount: number;
  subtotal: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  addItem: (handle: string, variantId: number, quantity?: number) => void;
  setQuantity: (handle: string, variantId: number, quantity: number) => void;
  removeItem: (handle: string, variantId: number) => void;
  clear: () => void;
};

const STORAGE_KEY = "allstreet-cart-v1";

const CartContext = createContext<CartContextValue | null>(null);

function readStoredLines(): CartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CartLine[];
    return parsed.filter(
      (line) => line.handle && typeof line.variantId === "number" && line.quantity > 0
    );
  } catch {
    return [];
  }
}

export function resolveLine(line: CartLine): {
  product: Product;
  variant: ProductVariant;
} | null {
  const product = getProduct(line.handle);
  if (!product) return null;
  const variant = product.variants.find((variant) => variant.id === line.variantId);
  if (!variant) return null;
  return { product, variant };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setLines(readStoredLines());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  }, [lines, ready]);

  const addItem = useCallback((handle: string, variantId: number, quantity = 1) => {
    setLines((current) => {
      const existing = current.find(
        (line) => line.handle === handle && line.variantId === variantId
      );
      if (existing) {
        return current.map((line) =>
          line.handle === handle && line.variantId === variantId
            ? { ...line, quantity: line.quantity + quantity }
            : line
        );
      }
      return [...current, { handle, variantId, quantity }];
    });
    setOpen(true);
  }, []);

  const setQuantity = useCallback((handle: string, variantId: number, quantity: number) => {
    setLines((current) => {
      if (quantity <= 0) {
        return current.filter(
          (line) => !(line.handle === handle && line.variantId === variantId)
        );
      }
      return current.map((line) =>
        line.handle === handle && line.variantId === variantId
          ? { ...line, quantity }
          : line
      );
    });
  }, []);

  const removeItem = useCallback((handle: string, variantId: number) => {
    setLines((current) =>
      current.filter((line) => !(line.handle === handle && line.variantId === variantId))
    );
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => {
    const resolved = resolveLine(line);
    if (!resolved) return sum;
    return sum + resolved.variant.price * line.quantity;
  }, 0);

  const value = useMemo(
    () => ({
      lines,
      itemCount,
      subtotal,
      open,
      setOpen,
      addItem,
      setQuantity,
      removeItem,
      clear,
    }),
    [lines, itemCount, subtotal, open, addItem, setQuantity, removeItem, clear]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within CartProvider");
  }
  return context;
}
