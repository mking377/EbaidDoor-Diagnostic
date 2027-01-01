import { loadGuestCart, saveGuestCart } from "@/lib/cart";

const ACCESS_KEY = "ebaiddor_access_token";
const REFRESH_KEY = "ebaiddor_refresh_token";

export type AuthTokens = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
};

export function getAccessToken() {
  return localStorage.getItem(ACCESS_KEY);
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!refreshToken) {
      clearTokens();
      return null;
    }

    try {
      const response = await fetch("/backend-api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
      });

      if (response.status === 401 || response.status === 403) {
        clearTokens();
        return null;
      }

      if (!response.ok) return null;

      const tokens = await response.json() as AuthTokens;
      if (!tokens.access_token || !tokens.refresh_token || !tokens.expires_in) {
        return null;
      }

      saveTokens(tokens);

      if (
        typeof window !== "undefined" &&
        sessionStorage.getItem("ebaiddor_is_admin") === "1"
      ) {
        try {
          const adminSessionResponse = await fetch("/api/admin-session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              access_token: tokens.access_token,
              expires_in: tokens.expires_in,
            }),
            cache: "no-store",
          });

          if (!adminSessionResponse.ok) {
            sessionStorage.removeItem("ebaiddor_is_admin");
          }
        } catch {
          sessionStorage.removeItem("ebaiddor_is_admin");
          // Keep the refreshed customer tokens if the admin cookie cannot be updated.
        }
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("ebaiddor-auth-state-change"));
      }

      return tokens.access_token;
    } catch {
      return null;
    }
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function ensureValidSession(): Promise<string | null> {
  const token = getAccessToken();
  if (!token) return null;

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return await refreshAccessToken();

    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    const expiresAt = Number(payload.exp);

    if (!Number.isFinite(expiresAt) || expiresAt * 1000 <= Date.now() + 60_000) {
      return await refreshAccessToken();
    }

    return token;
  } catch {
    return await refreshAccessToken();
  }
}

export function saveTokens(tokens: AuthTokens) {
  localStorage.setItem(ACCESS_KEY, tokens.access_token);
  localStorage.setItem(REFRESH_KEY, tokens.refresh_token);
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);

  if (typeof window !== "undefined") {
    sessionStorage.removeItem("ebaiddor_is_admin");
    window.dispatchEvent(new Event("ebaiddor-auth-state-change"));
  }
}

export async function logout() {
  const refreshToken = localStorage.getItem(REFRESH_KEY);

  try {
    if (refreshToken) {
      await fetch("/backend-api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
    }
  } catch {
    // Continue clearing the local session.
  }

  try {
    await fetch("/api/admin-session", {
      method: "DELETE",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // The local tokens must still be cleared.
  } finally {
    clearTokens();
  }
}

export async function loadAccountCart() {
  const token = getAccessToken();
  if (!token) throw new Error("يجب تسجيل الدخول أولًا.");

  const response = await fetch("/backend-api/cart", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(response.status === 401 ? "انتهت جلسة الدخول. سجل الدخول مرة أخرى." : "تعذر تحميل سلة الحساب.");
  }

  return response.json();
}

export async function updateAccountCartItem(itemId: number, quantity: number) {
  const response = await fetch(`/backend-api/cart/items/${itemId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getAccessToken()}`,
    },
    body: JSON.stringify({ quantity }),
  });
  if (!response.ok) throw new Error("تعذر تحديث الكمية.");
  return response.json();
}

export async function removeAccountCartItem(itemId: number) {
  const response = await fetch(`/backend-api/cart/items/${itemId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${getAccessToken()}` },
  });
  if (!response.ok) throw new Error("تعذر حذف المنتج.");
}

export async function submitCheckout(phone: string, idempotencyKey: string) {
  const response = await fetch("/backend-api/orders/checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getAccessToken()}`,
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ customer_phone: phone }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "تعذر إرسال الطلب.");
  return data;
}

let guestCartMergePromise: Promise<void> | null = null;

export async function mergeGuestCart(): Promise<void> {
  if (guestCartMergePromise) return guestCartMergePromise;

  guestCartMergePromise = (async () => {
    const token = getAccessToken();
    if (!token) throw new Error("يجب تسجيل الدخول أولاً.");

    const items = loadGuestCart();
    if (items.length === 0) return;

    const response = await fetch("/backend-api/cart/merge", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        items: items.map((item) => ({
          ...(item.product_id ? { product_id: item.product_id } : {}),
          ...(item.variant_id ? { variant_id: item.variant_id } : {}),
          quantity: item.quantity,
        })),
      }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const detail = typeof data.detail === "string" ? data.detail : "";
      throw new Error(
        detail
          ? `تعذر دمج السلة: ${detail}`
          : `تعذر دمج السلة (HTTP ${response.status}).`,
      );
    }

    saveGuestCart([]);
  })();

  try {
    await guestCartMergePromise;
  } finally {
    guestCartMergePromise = null;
  }
}
