"use client";
import Link from "next/link";

import { useEffect, useState, useSyncExternalStore } from "react";

import SiteHeader from "@/components/SiteHeader";
import { useFeedback } from "@/components/FeedbackProvider";
import { getGuestCartCount, loadGuestCart } from "@/lib/cart";
import { useRouter } from "next/navigation";
import {
  ensureValidSession,
  logout,
  mergeGuestCart,
  saveTokens,
  type AuthTokens,
} from "@/lib/auth";

type Mode = "login" | "register";

type AccountUser = {
  id: number;
  email: string;
  full_name: string;
  is_active: boolean;
  is_verified: boolean;
  created_at: string;
  roles: string[];
};

type AccountOrder = {
  id: number;
  order_number: string;
  status: "pending" | "confirmed" | "processing" | "completed" | "cancelled";
  payment_method: string;
  customer_phone: string;
  items: {
    id: number;
    product_id: number;
    variant_id: number | null;
    product_name: string;
    sku: string;
    variant_attributes: Record<string, string> | null;
    unit_price: number;
    quantity: number;
    line_total: number;
  }[];
  total_amount: number;
  currency: string;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
};

const orderStatusNames: Record<AccountOrder["status"], string> = {
  pending: "قيد المراجعة",
  confirmed: "تم تأكيد الطلب",
  processing: "قيد التجهيز",
  completed: "مكتمل",
  cancelled: "ملغي",
};

function formatAccountMoney(amount: number, currency: string) {
  return `${(amount / 100).toLocaleString("ar-EG", {
    maximumFractionDigits: 2,
  })} ${currency === "EGP" ? "ج.م" : currency}`;
}

function formatAccountDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "تاريخ غير متاح";
  return date.toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function subscribeGuestCart(callback: () => void) {
  window.addEventListener("ebaiddor-guest-cart-change", callback);
  window.addEventListener("storage", callback);

  return () => {
    window.removeEventListener("ebaiddor-guest-cart-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getGuestCartSnapshot() {
  return getGuestCartCount(loadGuestCart());
}

function getGuestCartServerSnapshot() {
  return 0;
}

export default function AccountPage() {
  const router = useRouter();
  const { notify } = useFeedback();
  const [mode, setMode] = useState<Mode>("login");
  const cartCount = useSyncExternalStore(
    subscribeGuestCart,
    getGuestCartSnapshot,
    getGuestCartServerSnapshot,
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [accountLoading, setAccountLoading] = useState(true);
  const [accountUser, setAccountUser] = useState<AccountUser | null>(null);
  const [accountOrders, setAccountOrders] = useState<AccountOrder[]>([]);
  const [expandedOrderId, setExpandedOrderId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadAccount() {
      try {
        const token = await ensureValidSession();
        if (!token) return;

        const headers = { Authorization: `Bearer ${token}` };
        const [userResponse, ordersResponse] = await Promise.all([
          fetch("/backend-api/auth/me", {
            headers,
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch("/backend-api/orders/mine?limit=10&offset=0", {
            headers,
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        if (!userResponse.ok || !ordersResponse.ok) {
          throw new Error("تعذر تحميل بيانات حسابك وطلباتك. حاول مرة أخرى.");
        }

        const [userData, ordersData] = await Promise.all([
          userResponse.json(),
          ordersResponse.json(),
        ]);

        if (!cancelled) {
          setAccountUser(userData as AccountUser);
          setAccountOrders(ordersData as AccountOrder[]);
        }
      } catch (error) {
        if (!cancelled && !(error instanceof Error && error.name === "AbortError")) {
          notify("error", "تعذر تحميل بيانات الحساب. تحقق من الاتصال وحاول مرة أخرى.");
        }
      } finally {
        if (!cancelled) setAccountLoading(false);
      }
    }

    void loadAccount();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [notify]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);

    try {
      if (mode === "register") {
        const response = await fetch("/backend-api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim(),
            password,
          }),
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data.detail || ("تعذر إنشاء الحساب. راجع البيانات وحاول مرة أخرى."),
          );
        }

        setMode("login");
        setPassword("");
        notify("success", "تم إنشاء الحساب بنجاح. سجّل الدخول الآن.");
        return;
      }

      const response = await fetch("/backend-api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || ("البريد الإلكتروني أو كلمة المرور غير صحيحة."));
      }

      saveTokens(data as AuthTokens);
      sessionStorage.removeItem("ebaiddor_is_admin");
      window.dispatchEvent(new Event("ebaiddor-auth-state-change"));
      setEmail("");
      setPassword("");

      const permissionCheck = await fetch("/backend-api/products/admin/all?limit=1", {
        headers: { Authorization: `Bearer ${data.access_token}` },
        cache: "no-store",
      });

      if (permissionCheck.ok) {
        const sessionResponse = await fetch("/api/admin-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            access_token: data.access_token,
            expires_in: data.expires_in,
          }),
        });

        if (!sessionResponse.ok) {
          throw new Error("تعذر إنشاء جلسة الإدارة الآمنة. حاول تسجيل الدخول مرة أخرى.");
        }

        sessionStorage.setItem("ebaiddor_is_admin", "1");
        window.dispatchEvent(new Event("ebaiddor-auth-state-change"));

        notify("success", "تم تسجيل دخول المدير بنجاح.");
        router.push("/admin");
        router.refresh();
        return;
      }

      if (permissionCheck.status !== 403) {
        throw new Error("تعذر التحقق من صلاحيات الحساب. حاول مرة أخرى.");
      }

      const clearAdminSession = await fetch("/api/admin-session", {
        method: "DELETE",
      });

      if (!clearAdminSession.ok) {
        throw new Error("تعذر إنهاء جلسة الإدارة السابقة. حاول تسجيل الدخول مرة أخرى.");
      }

      sessionStorage.removeItem("ebaiddor_is_admin");
      window.dispatchEvent(new Event("ebaiddor-auth-state-change"));

      try {
        await mergeGuestCart();
        notify("success", "تم تسجيل الدخول ودمج سلة التسوق بنجاح.");
      } catch {
        notify("warning", "تم تسجيل الدخول، لكن تعذر دمج السلة تلقائيًا. يمكنك مراجعة سلتك.");
      }

      setAccountLoading(true);

      try {
        const headers = {
          Authorization: `Bearer ${data.access_token}`,
        };

        const [userResponse, ordersResponse] = await Promise.all([
          fetch("/backend-api/auth/me", {
            headers,
            cache: "no-store",
          }),
          fetch("/backend-api/orders/mine?limit=10&offset=0", {
            headers,
            cache: "no-store",
          }),
        ]);

        if (!userResponse.ok || !ordersResponse.ok) {
          throw new Error("تعذر تحميل بيانات الحساب والطلبات.");
        }

        const [userData, ordersData] = await Promise.all([
          userResponse.json(),
          ordersResponse.json(),
        ]);

        setAccountUser(userData as AccountUser);
        setAccountOrders(ordersData as AccountOrder[]);
        setExpandedOrderId(null);
      } catch {
        notify("error", "تم تسجيل الدخول، لكن تعذر تحميل بيانات الحساب. أعد فتح الصفحة للمحاولة.");
      } finally {
        setAccountLoading(false);
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "حدث خطأ غير معروف أثناء تنفيذ الطلب.";

      console.error("[Account] Authentication flow failed:", error);
      notify("error", message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <SiteHeader cartCount={cartCount} />
      <main className="min-h-screen px-4 py-10">
        <div className="mx-auto max-w-5xl">
          {accountLoading ? (
            <section className="mx-auto mt-8 max-w-md rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-[var(--border)] border-t-[var(--accent)]" />
              <p className="mt-4 text-sm font-bold text-muted">جارٍ تحميل بيانات حسابك...</p>
            </section>
          ) : accountUser ? (
            <section className="mt-6 space-y-6">
              <div className="overflow-hidden rounded-3xl bg-[#252d29] p-6 text-white shadow-sm sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm text-[#d4c5ad]">حسابي</p>
                    <h1 className="mt-2 text-2xl font-black sm:text-3xl">
                      أهلًا، {accountUser.full_name}
                    </h1>
                    <p className="mt-2 text-sm text-[#d4c5ad]">{accountUser.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await logout();
                        setAccountUser(null);
                        setAccountOrders([]);
                        setExpandedOrderId(null);
                        window.dispatchEvent(new Event("ebaiddor-auth-state-change"));
                        notify("success", "تم تسجيل الخروج بنجاح.");
                      } catch {
                        notify("error", "تعذر تسجيل الخروج. حاول مرة أخرى.");
                      }
                    }}
                    className="rounded-xl border border-white/20 px-4 py-2 text-sm font-bold transition hover:bg-white/10"
                  >
                    تسجيل الخروج
                  </button>
                </div>
                <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl bg-white/10 p-4">
                    <p className="text-xs text-[#d4c5ad]">إجمالي الطلبات المعروضة</p>
                    <p className="mt-2 text-2xl font-black tabular-nums">{accountOrders.length}</p>
                  </div>
                  <div className="rounded-2xl bg-white/10 p-4">
                    <p className="text-xs text-[#d4c5ad]">حالة الحساب</p>
                    <p className="mt-2 text-lg font-bold">
                      {accountUser.is_active ? "نشط" : "غير نشط"}
                    </p>
                  </div>
                  <div className="col-span-2 rounded-2xl bg-white/10 p-4 sm:col-span-1">
                    <p className="text-xs text-[#d4c5ad]">عضو منذ</p>
                    <p className="mt-2 text-sm font-bold">{formatAccountDate(accountUser.created_at)}</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black">طلباتي</h2>
                  <p className="mt-1 text-sm text-muted">تابع حالة طلباتك وتفاصيل كل طلب.</p>
                </div>
                <Link
                  href="/#products"
                  className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[var(--primary-hover)]"
                >
                  مواصلة التسوق
                </Link>
              </div>

              {accountOrders.length === 0 ? (
                <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
                  <p className="text-lg font-bold">لا توجد طلبات حتى الآن</p>
                  <p className="mt-2 text-sm text-muted">ستظهر طلباتك هنا بعد إتمام أول عملية شراء.</p>
                  <Link href="/#products" className="mt-5 inline-block font-bold text-[var(--accent)]">
                    اكتشف المنتجات
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {accountOrders.map((order) => {
                    const expanded = expandedOrderId === order.id;
                    return (
                      <article
                        key={order.id}
                        className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                      >
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setExpandedOrderId(expanded ? null : order.id)}
                          className="flex w-full flex-wrap items-center justify-between gap-4 p-4 text-right transition hover:bg-[var(--background)] sm:p-5"
                        >
                          <div className="min-w-0">
                            <p className="font-black">طلب #{order.order_number}</p>
                            <p className="mt-1 text-xs text-muted">{formatAccountDate(order.created_at)}</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-left">
                              <p className="font-black tabular-nums">
                                {formatAccountMoney(order.total_amount, order.currency)}
                              </p>
                              <p className={`mt-1 text-xs font-bold ${
                                order.status === "completed" ? "text-green-600" :
                                order.status === "cancelled" ? "text-red-500" :
                                "text-[var(--accent)]"
                              }`}>
                                {orderStatusNames[order.status]}
                              </p>
                            </div>
                            <span className="text-muted" aria-hidden="true">{expanded ? "−" : "+"}</span>
                          </div>
                        </button>

                        {expanded && (
                          <div className="border-t border-[var(--border)] p-4 sm:p-5">
                            <h3 className="mb-3 text-sm font-black">المنتجات</h3>
                            <div className="space-y-3">
                              {order.items.map((item) => (
                                <div key={item.id} className="flex flex-wrap justify-between gap-2 text-sm">
                                  <div>
                                    <p className="font-bold">{item.product_name}</p>
                                    <p className="mt-1 text-xs text-muted">
                                      الكمية: {item.quantity}
                                      {item.sku ? ` · SKU: ${item.sku}` : ""}
                                    </p>
                                    {item.variant_attributes && (
                                      <p className="mt-1 text-xs text-muted">
                                        {Object.entries(item.variant_attributes)
                                          .map(([key, value]) => `${key}: ${value}`)
                                          .join(" · ")}
                                      </p>
                                    )}
                                  </div>
                                  <p className="font-bold tabular-nums">
                                    {formatAccountMoney(item.line_total, order.currency)}
                                  </p>
                                </div>
                              ))}
                            </div>
                            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-[var(--border)] pt-4 text-sm">
                              <span className="text-muted">رقم الهاتف</span>
                              <span className="font-bold" dir="ltr">{order.customer_phone}</span>
                            </div>
                            {order.cancellation_reason && (
                              <p className="mt-3 rounded-xl bg-[var(--background)] p-3 text-sm text-muted">
                                سبب الإلغاء: {order.cancellation_reason}
                              </p>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <div className="mx-auto max-w-md">
              <section className="mt-8 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-black">
            {mode === "login" ? ("تسجيل الدخول") : ("إنشاء حساب جديد")}
          </h1>

          <p className="mt-2 text-sm text-muted">
            {mode === "login"
              ? "سجّل الدخول لمتابعة طلباتك وإتمام الشراء."
              : "أنشئ حسابك للبدء في التسوق وإرسال الطلبات."}
          </p>

          <div className="mt-6 grid grid-cols-2 rounded-xl bg-[var(--background)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                                      }}
              className={`rounded-lg py-2 text-sm font-bold ${
                mode === "login"
                  ? "bg-primary text-white"
                  : "text-muted"
              }`}
            >
              دخول
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("register");
                                      }}
              className={`rounded-lg py-2 text-sm font-bold ${
                mode === "register"
                  ? "bg-primary text-white"
                  : "text-muted"
              }`}
            >
              حساب جديد
            </button>
          </div>

          <form onSubmit={submit} autoComplete="off" className="mt-6 space-y-4">
            {mode === "register" && (
              <label className="block">
                <span className="mb-2 block text-sm font-bold">
                  {"الاسم بالكامل"}
                </span>
                <input
                  required
                  minLength={2}
                  maxLength={150}
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 outline-none focus:border-[var(--accent)]"
                />
              </label>
            )}

            <label className="block">
              <span className="mb-2 block text-sm font-bold">
                {"البريد الإلكتروني"}
              </span>
              <input
                required
                type="email"
                autoComplete="off"
                name="account-email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 outline-none focus:border-[var(--accent)]"
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-bold">
                {"كلمة المرور"}
              </span>
              <input
                required
                type="password"
                minLength={10}
                maxLength={128}
                autoComplete="new-password"
                name="account-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 outline-none focus:border-[var(--accent)]"
              />
              {mode === "register" && (
                <span className="mt-1 block text-xs text-muted">
                  {"كلمة المرور"} لا تقل عن 10 أحرف.
                </span>
              )}
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-primary px-4 py-3 font-bold text-white transition hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              {loading
                ? "يرجى الانتظار..."
                : mode === "login"
                  ? "تسجيل الدخول"
                  : "إنشاء الحساب"}
            </button>
          </form>

          <Link
            href="/"
            className="mt-6 block text-center text-sm font-bold text-muted"
          >
            {"العودة للمتجر"}
          </Link>
              </section>
            </div>
          )}
        </div>
      </main>
    </>
  );
}
