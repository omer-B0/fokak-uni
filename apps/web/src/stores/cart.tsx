import type { BoxSelectionItem, CartLineInput } from '@fokak/shared';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { randomUuid } from '../lib/randomUuid';

// IDs and quantities only, never prices (see the project's design notes §2) — every price is
// recomputed server-side from these on every quote and order.
export type CartProductLine = {
  localId: string;
  kind: 'PRODUCT';
  flavorVariantId: string;
  quantity: number;
  // Free sauce cups for a Bites line (shared lib/sauces.ts), one entry per
  // cup so a repeat choice appears twice. Absent on every other product.
  sauceFlavorVariantIds?: string[];
};
export type CartBoxLine = {
  localId: string;
  kind: 'BOX';
  boxSizeId: string;
  quantity: number;
  items: BoxSelectionItem[];
};
export type CartLine = CartProductLine | CartBoxLine;

type CartContextValue = {
  lines: CartLine[];
  itemCount: number;
  addProductLine: (flavorVariantId: string, quantity?: number, sauceFlavorVariantIds?: string[]) => void;
  addBoxLine: (boxSizeId: string, quantity: number, items: BoxSelectionItem[]) => void;
  // Replaces one specific box line's contents in place — used by the box
  // builder's edit flow. Box lines are never merged by contents, so editing
  // is the only way to change an existing line's composition or quantity.
  updateBoxLine: (localId: string, boxSizeId: string, quantity: number, items: BoxSelectionItem[]) => void;
  // One fewer of a PRODUCT line; the line goes at zero. Quantities only, like every other call here — the card's
  // minus button (owner, 2026-12-02). Adding one more is addProductLine, as always.
  decreaseProductLine: (localId: string) => void;
  removeLine: (localId: string) => void;
  clearCart: () => void;
  toCartLineInputs: () => CartLineInput[];
};

const CartContext = createContext<CartContextValue | null>(null);

const STORAGE_KEY = 'fokak.cart';

// Order-insensitive identity for a sauce selection, used only to decide
// whether two product lines are the same line. Sorted so choosing the same
// two sauces in a different order still merges; joined with a separator no
// uuid can contain.
function sauceSignature(ids: string[] | undefined): string {
  if (!ids || ids.length === 0) return '';
  return [...ids].sort().join('|');
}

// localStorage persists across every dev iteration this cart schema has been
// through — a shape mismatch there (a stale/partial line from an earlier
// version) must never silently masquerade as a valid line. In particular, a
// box line missing `kind`/`boxSizeId` would fail the box-builder edit
// flow's `line.kind === 'BOX' && line.localId === editLocalId` match, which
// falls through to treating the edit as a brand-new box — i.e. exactly
// "editing adds a new line instead of replacing the original". Validating
// shape on read means a corrupted line is dropped once (visible, obvious)
// rather than silently breaking edit-in-place indefinitely.
function isValidCartLine(value: unknown): value is CartLine {
  if (typeof value !== 'object' || value === null) return false;
  const line = value as Record<string, unknown>;
  if (typeof line.localId !== 'string' || typeof line.quantity !== 'number') return false;
  if (line.kind === 'PRODUCT') {
    if (typeof line.flavorVariantId !== 'string') return false;
    // Same reasoning as the box-line check below: a half-written sauce
    // array from an older bundle must be rejected loudly here rather than
    // reaching the server as a malformed selection.
    if (line.sauceFlavorVariantIds !== undefined) {
      if (!Array.isArray(line.sauceFlavorVariantIds)) return false;
      if (!line.sauceFlavorVariantIds.every((id) => typeof id === 'string')) return false;
    }
    return true;
  }
  if (line.kind === 'BOX') {
    return typeof line.boxSizeId === 'string' && Array.isArray(line.items);
  }
  return false;
}

function readStoredLines(): CartLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidCartLine) : [];
  } catch {
    return [];
  }
}

function makeLocalId(): string {
  return randomUuid();
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(readStoredLines);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  }, [lines]);

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      addProductLine: (flavorVariantId, quantity = 1, sauceFlavorVariantIds) => {
        setLines((prev) => {
          // Merging is now keyed on the sauce selection as well as the
          // variant. Two 500g Bites with different sauces are genuinely two
          // different things to make and deliver, so merging them on
          // variant id alone would silently discard one customer's choice.
          // The signature sorts first, so picking dark+nutella and
          // nutella+dark still counts as the same selection and merges.
          const signature = sauceSignature(sauceFlavorVariantIds);
          const existing = prev.find(
            (line): line is CartProductLine =>
              line.kind === 'PRODUCT' &&
              line.flavorVariantId === flavorVariantId &&
              sauceSignature(line.sauceFlavorVariantIds) === signature,
          );
          if (existing) {
            return prev.map((line) =>
              line.localId === existing.localId
                ? { ...line, quantity: line.quantity + quantity }
                : line,
            );
          }
          return [
            ...prev,
            {
              localId: makeLocalId(),
              kind: 'PRODUCT',
              flavorVariantId,
              quantity,
              // Omitted entirely rather than stored as [] when there are no
              // sauces — the server reads a MISSING array as "this client
              // never showed a picker, use the defaults" and an EMPTY one
              // as "the picker was shown and sent nothing", which is an
              // error. A plain cookie line must be the former.
              ...(sauceFlavorVariantIds && sauceFlavorVariantIds.length > 0
                ? { sauceFlavorVariantIds }
                : {}),
            },
          ];
        });
      },
      addBoxLine: (boxSizeId, quantity, items) => {
        setLines((prev) => [...prev, { localId: makeLocalId(), kind: 'BOX', boxSizeId, quantity, items }]);
      },
      updateBoxLine: (localId, boxSizeId, quantity, items) => {
        setLines((prev) =>
          prev.map((line) =>
            line.localId === localId ? { localId, kind: 'BOX', boxSizeId, quantity, items } : line,
          ),
        );
      },
      decreaseProductLine: (localId) => {
        setLines((prev) =>
          prev.flatMap((line) =>
            line.localId !== localId || line.kind !== 'PRODUCT' ? [line] : line.quantity > 1 ? [{ ...line, quantity: line.quantity - 1 }] : [],
          ),
        );
      },
      removeLine: (localId) => {
        setLines((prev) => prev.filter((line) => line.localId !== localId));
      },
      clearCart: () => setLines([]),
      toCartLineInputs: () =>
        lines.map((line): CartLineInput =>
          line.kind === 'PRODUCT'
            ? {
                kind: 'PRODUCT',
                flavorVariantId: line.flavorVariantId,
                quantity: line.quantity,
                ...(line.sauceFlavorVariantIds ? { sauceFlavorVariantIds: line.sauceFlavorVariantIds } : {}),
              }
            : { kind: 'BOX', boxSizeId: line.boxSizeId, quantity: line.quantity, items: line.items },
        ),
    }),
    [lines],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
