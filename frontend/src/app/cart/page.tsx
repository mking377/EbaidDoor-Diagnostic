"use client";
import Link from "next/link";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  loadGuestCart,
  saveGuestCart,
  type GuestCartItem,
} from "@/lib/cart";
import {
  getAccessToken,
  mergeGuestCart,
  updateAccountCartItem,
  removeAccountCartItem,
  submitCheckout,
} from "@/lib/auth";
import { fetchAccountCartLines, type AccountCartLine } from "@/lib/account-cart";

import SiteHeader from "@/components/SiteHeader";
import { useFeedback } from "@/components/FeedbackProvider";

type Product = {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  stock_quantity: number;
  is_active: boolean;
};

type Variant = {
  id: number;
  attributes: Record<string, string>;
  price_override: number | null;
  stock_quantity: number;
  is_active: boolean;
};

type CartLine = AccountCartLine;

function money(amount: number) {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
  }).format(amount / 100);
}

function imageSource(path: string | null) {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  return `/backend-api${path.startsWith("/") ? path : `/${path}`}`;
}

export default function CartPage() {
  const [cart, setCart] = useState<GuestCartItem[]>([]);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [mode, setMode] = useState<"guest" | "account">("guest");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { notify } = useFeedback();
  const [phone, setPhone] = useState("");
  const [pendingGuestCount, setPendingGuestCount] = useState(0);
  const [order, setOrder] = useState<{ order_number: string; total_amount: number } | null>(null);
  const idempotencyKey = useRef<string | null>(null);

  async function refreshAccountCart() {
    const result = await fetchAccountCartLines();
    setLines(result);
    setCart(result.map((line) => line.item));
  }

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      if (getAccessToken()) {
        setMode("account");
        const guestItems = loadGuestCart();
        setPendingGuestCount(guestItems.length);

        try {
          if (guestItems.length > 0) {
            await mergeGuestCart();
            if (!cancelled) setPendingGuestCount(0);
          }
        } catch {
          if (!cancelled) {
            notify("error", "تعذر دمج سلة الضيف. حاول مرة أخرى.");
          }
        }

        try {
          const result = await fetchAccountCartLines();
          if (!cancelled) {
            setLines(result);
            setCart(result.map((line) => line.item));
          }
        } catch {
          if (!cancelled) {
            notify("error", "تعذر تحميل سلة الحساب. حاول تحديث الصفحة.");
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
      } else {
        setMode("guest");
        if (!cancelled) {
          setCart(loadGuestCart());
          setLoading(false);
        }
      }
    }

    initialize();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  useEffect(() => {
    if (loading || mode !== "guest") return;

    let cancelled = false;

    async function loadDetails() {

      try {
        const results = await Promise.all(
          cart.map(async (item): Promise<CartLine> => {
            const productId = item.product_id ?? item.parent_product_id;

            if (!productId) {
              throw new Error("بيانات أحد المنتجات غير مكتملة.");
            }

            const response = await fetch(`/backend-api/products/${productId}`);

            if (!response.ok) {
              return {
                item,
                name: "منتج لم يعد متاحًا",
                image: null,
                description: "",
                price: 0,
                stock: 0,
                available: false,
              };
            }

            const product: Product = await response.json();

            if (item.product_id) {
              return {
                item,
                name: product.name,
                image: imageSource(product.image_url),
                description: "منتج عادي",
                price: product.price,
                stock: product.stock_quantity,
                available: product.is_active && product.stock_quantity > 0,
              };
            }

            const variantResponse = await fetch(
              `/backend-api/products/${productId}/variants`,
            );

            if (!variantResponse.ok) {
              return {
                item,
                name: product.name,
                image: imageSource(product.image_url),
                description: "تعذر تحميل مواصفات الاختيار",
                price: 0,
                stock: 0,
                available: false,
              };
            }

            const variants: Variant[] = await variantResponse.json();
            const variant = variants.find((entry) => entry.id === item.variant_id);

            if (!variant) {
              return {
                item,
                name: product.name,
                image: imageSource(product.image_url),
                description: "هذا الاختيار لم يعد متاحًا",
                price: 0,
                stock: 0,
                available: false,
              };
            }

            return {
              item,
              name: product.name,
              image: imageSource(product.image_url),
              description: Object.entries(variant.attributes)
                .map(([key, value]) => `${key}: ${value}`)
                .join(" / "),
              price: variant.price_override ?? product.price,
              stock: variant.stock_quantity,
              available:
                product.is_active && variant.is_active && variant.stock_quantity > 0,
            };
          }),
        );

        if (!cancelled) setLines(results);
      } catch {
        if (!cancelled) notify("error", "تعذر تحميل بيانات السلة. حاول تحديث الصفحة.");
      }
    }

    loadDetails();
    return () => {
      cancelled = true;
    };
  }, [cart, loading, mode, notify]);

  async function updateQuantity(key: string, quantity: number) {
    const line = lines.find((entry) => entry.item.key === key);
    if (!line || quantity < 1 || quantity > line.stock) return;

    setBusy(true);

    try {
      if (mode === "account") {
        if (!line.item.server_item_id) throw new Error("معرّف عنصر السلة غير موجود.");
        await updateAccountCartItem(line.item.server_item_id, quantity);
        await refreshAccountCart();
      } else {
        const next = cart.map((item) =>
          item.key === key ? { ...item, quantity } : item,
        );
        setCart(next);
        saveGuestCart(next);
      }
      notify("success", "تم تحديث كمية المنتج في السلة.");
    } catch {
      notify("error", "تعذر تحديث الكمية. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(key: string) {
    setBusy(true);

    try {
      const line = lines.find((entry) => entry.item.key === key);

      if (mode === "account") {
        if (!line?.item.server_item_id) throw new Error("معرّف عنصر السلة غير موجود.");
        await removeAccountCartItem(line.item.server_item_id);
        await refreshAccountCart();
      } else {
        const next = cart.filter((item) => item.key !== key);
        setCart(next);
        saveGuestCart(next);
      }
      notify("success", "تم حذف المنتج من السلة.");
    } catch {
      notify("error", "تعذر حذف المنتج. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function retryMerge() {
    setBusy(true);

    try {
      await mergeGuestCart();
      setPendingGuestCount(0);
      await refreshAccountCart();
      notify("success", "تم دمج سلة التسوق بنجاح.");
    } catch {
      notify("error", "تعذر دمج سلة الضيف. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function checkout() {
    if (mode !== "account") return;

    if (phone.trim().length < 7 || phone.trim().length > 30) {
      notify("warning", "من فضلك أدخل رقم هاتف صحيحًا.");
      return;
    }

    if (lines.length === 0 || lines.some((line) => !line.available || line.item.quantity > line.stock)) {
      notify("warning", "راجع المنتجات والكميات؛ يوجد منتج غير متاح أو كمية غير متوفرة.");
      return;
    }

    setBusy(true);

    if (!idempotencyKey.current) {
      idempotencyKey.current =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    try {
      const result = await submitCheckout(phone.trim(), idempotencyKey.current);
      setOrder({
        order_number: result.order_number,
        total_amount: result.total_amount,
      });
      idempotencyKey.current = null;
      setCart([]);
      setLines([]);
      notify("success", "تم استلام طلبك بنجاح.");
    } catch {
      idempotencyKey.current = null;
      notify("error", "تعذر إرسال الطلب. راجع بياناتك وحاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  const total = lines.reduce(
    (sum, line) => sum + (line.available ? line.price * line.item.quantity : 0),
    0,
  );

  const count = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <main className="min-h-screen">
      <SiteHeader cartCount={count} />

      <section className="mx-auto max-w-5xl px-4 py-10 sm:py-12">
        <div className="mb-8 border-r-4 border-[#b08a58] pr-4"><p className="mb-2 text-xs font-bold tracking-[0.22em] text-[#b08a58]">عبيد للتجارة / اختياراتك</p><h1 className="text-3xl font-black tracking-tight sm:text-4xl">سلة التسوق</h1><p className="mt-2 text-sm text-muted">راجع اختياراتك، واستعد لتجربة اقتناء مميزة.</p></div>

        {loading && <p className="py-16 text-center text-muted">جاري تحميل السلة...</p>}

        

        {!loading && order && (
          <div className="mt-8 rounded-3xl border border-[#b08a58]/40 bg-[var(--surface)] p-8 text-center shadow-xl">
            <p className="text-5xl">✓</p>
            <h2 className="mt-4 text-2xl font-black">تم استلام طلبك بنجاح</h2>
            <p className="mt-3 text-muted">رقم الطلب: {order.order_number}</p>
            <p className="mt-2 font-black text-primary">{money(order.total_amount)}</p>
            <p className="mt-3 text-sm text-muted">
              سنتواصل معك لتأكيد تفاصيل التوصيل وتكلفته.
            </p>
            <Link href="/" className="mt-6 inline-flex rounded-xl border border-[#b08a58] bg-[#202421] px-6 py-3 font-bold text-[#f3e7d5] shadow-md transition-all hover:-translate-y-0.5 hover:bg-[#343a36]">
              العودة للتسوق
            </Link>
          </div>
        )}

        {!loading && !order && mode === "account" && pendingGuestCount > 0 && (
          <div className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-sm">توجد منتجات محفوظة من سلة الضيف لم يتم دمجها بعد.</p>
            <button onClick={retryMerge} disabled={busy} className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              دمج سلة الضيف
            </button>
          </div>
        )}

        {!loading && !order && cart.length === 0 && (
          <div className="mt-8 rounded-3xl border border-[#b08a58]/30 bg-[var(--surface)] px-5 py-16 text-center shadow-lg">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-[#b08a58]/50 bg-[#202421] text-[#d4ad7b]">
              <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3h2l2.2 11.2a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 1.9-1.4L22 7H6" />
                <circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" />
              </svg>
            </div>
            <h2 className="mt-4 text-xl font-black">سلتك فارغة</h2>
            <p className="mt-2 text-sm text-muted">تصفح المنتجات وأضف ما يعجبك إلى السلة.</p>
            <Link href="/" className="mt-6 inline-flex items-center justify-center rounded-xl border border-[#b08a58] bg-[#202421] px-6 py-3 font-bold text-[#f3e7d5] shadow-md transition-all hover:-translate-y-0.5 hover:bg-[#343a36] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c49a65]">
              تصفح المنتجات
            </Link>
          </div>
        )}

        {!loading && !order && lines.length > 0 && (
          <div className="mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-4">
              {lines.map((line) => (
                <article key={line.item.key} className="group flex gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-[#b08a58]/60 hover:shadow-lg sm:p-5">
                  <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-[#b08a58]/20 bg-[var(--background)] sm:h-28 sm:w-28">
                    {line.image && (
                      <Image src={line.image} alt={line.name} fill unoptimized sizes="96px" className="object-cover" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h2 className="font-bold">{line.name}</h2>
                    {line.description && <p className="mt-1 text-xs text-muted">{line.description}</p>}
                    <p className="mt-2 font-black text-[#b08a58]">{money(line.price)}</p>

                    {!line.available && <p className="mt-2 text-xs font-bold text-[var(--accent)]">غير متوفر حاليًا</p>}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <button type="button" onClick={() => updateQuantity(line.item.key, line.item.quantity - 1)} disabled={busy || line.item.quantity <= 1 || !line.available} className="h-9 w-9 rounded-lg border border-[var(--border)] disabled:opacity-40">−</button>
                        <span className="min-w-5 text-center font-bold">{line.item.quantity}</span>
                        <button type="button" onClick={() => updateQuantity(line.item.key, line.item.quantity + 1)} disabled={busy || !line.available || line.item.quantity >= line.stock} className="h-9 w-9 rounded-lg border border-[var(--border)] disabled:opacity-40">+</button>
                      </div>

                      <button type="button" onClick={() => removeItem(line.item.key)} disabled={busy} className="text-sm font-bold text-[var(--accent)] disabled:opacity-50">حذف</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <aside className="h-fit rounded-3xl border border-[#b08a58]/50 bg-[#202421] p-5 text-[#f3eee5] shadow-xl sm:sticky sm:top-24 sm:p-6">
              <p className="text-[10px] font-bold tracking-[0.24em] text-[#b08a58]">ORDER SUMMARY</p><h2 className="mt-2 text-xl font-black">ملخص السلة</h2>
              <div className="mt-5 flex justify-between gap-3 text-sm">
                <span className="text-[#c9c2b7]">عدد القطع</span>
                <span className="font-bold">{count}</span>
              </div>
              <div className="mt-4 flex justify-between gap-3 border-t border-[var(--border)] pt-4">
                <span className="font-bold">إجمالي المنتجات</span>
                <span className="font-black text-[#d4ad7b]">{money(total)}</span>
              </div>

              <p className="mt-4 border-t border-white/10 pt-4 text-xs leading-6 text-[#c9c2b7]">
                تفاصيل التوصيل وتكلفته يتم الاتفاق عليها معك بعد إرسال الطلب.
              </p>

              {mode === "guest" ? (
                <div className="mt-5">
                  <p className="text-sm text-muted">سجّل الدخول لإتمام طلبك.</p>
                  <Link href="/account" className="mt-3 block rounded-xl bg-primary px-4 py-3 text-center font-bold text-white">
                    تسجيل الدخول
                  </Link>
                </div>
              ) : (
                <div className="mt-5">
                  <label htmlFor="customer-phone" className="mb-2 block text-sm font-bold">رقم الهاتف للتواصل</label>
                  <input
                    id="customer-phone"
                    type="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    minLength={7}
                    maxLength={30}
                    placeholder="أدخل رقم هاتفك"
                    className="w-full rounded-xl border border-white/15 bg-[#303632] px-3 py-3 text-white outline-none transition-colors placeholder:text-white/40 focus:border-[#c49a65]"
                  />
                  <button
                    type="button"
                    onClick={checkout}
                    disabled={busy || lines.some((line) => !line.available || line.item.quantity > line.stock)}
                    className="mt-4 w-full rounded-xl border border-[#d0a675] bg-[#c49a65] px-4 py-3 font-black text-[#202421] shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#d4ad7b] disabled:opacity-50"
                  >
                    {busy ? "جاري تنفيذ الطلب..." : "تأكيد الطلب"}
                  </button>
                  <p className="mt-3 text-xs text-muted">طريقة الدفع: الدفع عند الاستلام.</p>
                </div>
              )}
            </aside>
          </div>
        )}
      </section>
    </main>
  );
}
