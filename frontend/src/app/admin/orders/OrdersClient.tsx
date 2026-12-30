"use client";

import { fetchWithRetry } from "@/lib/api-retry";


import { useCallback, useEffect, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Order = {
  id: number;
  order_number: string;
  status: string;
  payment_method: string;
  customer_phone: string;
  total_amount: number;
  cancellation_reason?: string | null;
  created_at: string;
  items: {
    product_name: string;
    sku: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    variant_attributes?: Record<string, string> | null;
  }[];
};

const labels: Record<string, string> = {
  pending: "قيد الانتظار",
  confirmed: "مؤكد",
  processing: "قيد التجهيز",
  completed: "مكتمل",
  cancelled: "ملغي",
};

const transitions: Record<string, string[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export default function AdminOrdersPage() {
  const { notify, confirmAction } = useFeedback();
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [reasons, setReasons] = useState<Record<number, string>>({});

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const query = filter === "all" ? "" : `&status=${filter}`;
      const response = await fetchWithRetry(`/backend-api/orders?limit=100${query}`, {
        headers: { Authorization: `Bearer ${getAccessToken()}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحميل الطلبات.");
      setOrders(data);
    } catch {
      setLoadError("تعذر تحميل الطلبات. تحقق من صلاحيات الدخول والاتصال ثم حاول مرة أخرى.");
      notify("error", "تعذر تحميل الطلبات. تحقق من الاتصال ثم حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, [filter, notify]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadOrders(); }, 0);
    return () => clearTimeout(timer);
  }, [loadOrders]);

  async function changeStatus(order: Order, status: string) {
    let cancellation_reason: string | undefined;
    if (status === "cancelled") {
      cancellation_reason = (reasons[order.id] || "").trim();
      if (!cancellation_reason) {
        notify("warning", "اكتب سبب الإلغاء أولاً قبل تأكيد العملية.");
        return;
      }

      const confirmed = await confirmAction({
        title: "تأكيد إلغاء الطلب",
        message: `هل تريد إلغاء الطلب ${order.order_number}؟ سيتم استرجاع الكميات إلى المخزون.`,
        confirmLabel: "إلغاء الطلب",
        cancelLabel: "العودة",
        danger: true,
      });
      if (!confirmed) return;
    } else {
      const confirmed = await confirmAction({
        title: "تغيير حالة الطلب",
        message: `هل تريد تغيير حالة الطلب ${order.order_number} إلى "${labels[status]}"؟`,
        confirmLabel: "تأكيد التغيير",
        cancelLabel: "إلغاء",
        danger: false,
      });
      if (!confirmed) return;
    }

    setBusy(order.id);
    try {
      const response = await fetch(`/backend-api/orders/${order.id}/status`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${getAccessToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status, ...(cancellation_reason ? { cancellation_reason } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحديث حالة الطلب.");
      notify("success", `تم تحديث الطلب ${order.order_number} بنجاح.`);
      await loadOrders();
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      notify(
        "error",
        /[\u0600-\u06FF]/.test(message)
          ? message
          : "تعذر تحديث حالة الطلب. تحقق من الاتصال وحالة الطلب ثم حاول مرة أخرى."
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <h1 className="text-2xl font-black">إدارة الطلبات</h1>
      <p className="mt-2 text-sm text-muted">مراجعة الطلبات وتحديث حالتها.</p>

      <div className="mt-5 flex flex-wrap gap-2">
        {[["all", "الكل"], ...Object.entries(labels).map(([key, value]) => [key, value])].map(([key, value]) => (
          <button key={key} onClick={() => setFilter(key)}
            className={`rounded-xl px-4 py-2 text-sm font-bold ${filter === key ? "bg-primary text-white" : "bg-[var(--surface)] text-muted border border-[var(--border)]"}`}>
            {value}
          </button>
        ))}
      </div>

      {loading && (
        <div className="mt-6 space-y-4" aria-label="جارٍ تحميل الطلبات">
          {[1, 2, 3].map((item) => (
            <div key={item} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="ebaiddor-skeleton h-5 w-36 rounded" />
                <div className="ebaiddor-skeleton h-8 w-24 rounded-lg" />
              </div>
              <div className="ebaiddor-skeleton mt-4 h-3 w-2/3 rounded" />
              <div className="ebaiddor-skeleton mt-3 h-3 w-1/2 rounded" />
              <div className="ebaiddor-skeleton mt-5 h-12 rounded-xl" />
            </div>
          ))}
        </div>
      )}
      {!loading && loadError && (
        <div className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
          <p className="text-sm text-[var(--accent)]">{loadError}</p>
          <button onClick={() => void loadOrders()} className="mt-4 rounded-xl bg-primary px-5 py-2 font-bold text-white">
            إعادة المحاولة
          </button>
        </div>
      )}
      {!loading && !loadError && orders.length === 0 && <p className="mt-6 text-muted">لا توجد طلبات في هذا التصنيف.</p>}

      <div className="mt-5 space-y-4">
        {!loading && !loadError && orders.map((order) => (
          <article key={order.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-black">{order.order_number}</h2>
                <p className="mt-1 text-xs text-muted">رقم الطلب الداخلي: {order.id}</p>
                <p className="mt-1 text-sm text-muted">{new Date(order.created_at).toLocaleString("ar-EG")}</p>
              </div>
              <span className="rounded-lg bg-[var(--background)] px-3 py-2 text-sm font-bold">{labels[order.status] || order.status}</span>
            </div>

            <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              <p>هاتف العميل: <b dir="ltr">{order.customer_phone}</b></p>
              <p>طريقة الدفع: <b>{order.payment_method === "cod" ? "الدفع عند الاستلام" : order.payment_method}</b></p>
            </div>

            <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
              {order.items.map((item, index) => (
                <div key={`${item.sku}-${index}`} className="flex flex-wrap justify-between gap-2 text-sm">
                  <span>{item.product_name} ({item.sku}) × {item.quantity}</span>
                  <span>{(item.line_total / 100).toLocaleString("ar-EG")} ج.م</span>
                </div>
              ))}
              <p className="pt-2 text-lg font-black">الإجمالي: {(order.total_amount / 100).toLocaleString("ar-EG")} ج.م</p>
            </div>

            {order.cancellation_reason && (
              <p className="mt-3 text-sm text-muted">سبب الإلغاء: {order.cancellation_reason}</p>
            )}

            {transitions[order.status]?.length > 0 && (
              <div className="mt-4 border-t border-[var(--border)] pt-3">
                {transitions[order.status].includes("cancelled") && (
                  <input
                    value={reasons[order.id] || ""}
                    onChange={(event) => setReasons((old) => ({ ...old, [order.id]: event.target.value }))}
                    placeholder="سبب الإلغاء (مطلوب)"
                    className="mb-3 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {transitions[order.status].map((status) => (
                    <button key={status} disabled={busy === order.id}
                      onClick={() => changeStatus(order, status)}
                      className={`rounded-xl px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${status === "cancelled" ? "bg-red-700" : "bg-primary"}`}>
                      {busy === order.id ? "جارٍ التحديث..." : status === "cancelled" ? "إلغاء الطلب" : `تحويل إلى ${labels[status]}`}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
