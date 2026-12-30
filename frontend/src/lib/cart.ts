export type GuestCartItem = {
  key: string;
  product_id?: number;
  variant_id?: number;
  parent_product_id?: number;
  server_item_id?: number;
  server_unit_price?: number;
  server_stock_quantity?: number;
  server_is_available?: boolean;
  quantity: number;
};

export const GUEST_CART_KEY = "ebaiddor_guest_cart";

export function loadGuestCart(): GuestCartItem[] {
  try {
    const saved = localStorage.getItem(GUEST_CART_KEY);
    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);

    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is GuestCartItem => {
        if (!item || typeof item !== "object") return false;
        const value = item as Record<string, unknown>;

        return (
          typeof value.key === "string" &&
          Number.isInteger(value.quantity) &&
          Number(value.quantity) > 0 &&
          (Number.isInteger(value.product_id) !==
            Number.isInteger(value.variant_id))
        );
      });
    }

    if (parsed && typeof parsed === "object") {
      return Object.entries(parsed).flatMap(([id, quantity]) => {
        const productId = Number(id);
        if (
          !Number.isInteger(productId) ||
          productId < 1 ||
          !Number.isInteger(quantity) ||
          Number(quantity) < 1
        ) return [];

        return [{
          key: `product:${productId}`,
          product_id: productId,
          quantity: Number(quantity),
        }];
      });
    }

    return [];
  } catch {
    return [];
  }
}

export function saveGuestCart(items: GuestCartItem[]) {
  localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));

  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("ebaiddor-guest-cart-change"));
  }
}

export function getGuestCartCount(items: GuestCartItem[]) {
  return items.reduce((total, item) => total + item.quantity, 0);
}
