"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Variant = {
  id: number;
  product_id: number;
  sku: string;
  attributes: Record<string, string>;
  stock_quantity: number;
};

type Product = {
  id: number;
  name: string;
  sku: string;
  stock_quantity: number;
  is_active: boolean;
  has_variants: boolean;
  variants: Variant[];
};

type Movement = {
  id: number;
  movement_type: string;
  quantity: number;
  previous_quantity: number;
  new_quantity: number;
  reason: string;
  reference?: string | null;
  created_at: string;
};

type Target = {
  type: "product" | "variant";
  id: number;
  name: string;
  label: string;
  sku: string;
};

const headers = () => ({
  Authorization: `Bearer ${getAccessToken()}`,
  "Content-Type": "application/json",
});

const field = "mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3";
const primary = "rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const secondary = "rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-bold disabled:opacity-50";

export default function AdminInventoryPage() {
  const { notify, confirmAction } = useFeedback();
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [target, setTarget] = useState<Target | null>(null);
  const [mode, setMode] = useState<"movement" | "history" | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [movementType, setMovementType] = useState("IN");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [changingId, setChangingId] = useState<number | null>(null);
  const loadMoreController = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: "100" });
        if (search.trim()) params.set("search", search.trim());
        if (includeInactive) params.set("include_inactive", "true");
        const response = await fetch(`/backend-api/inventory/overview?${params}`, {
          headers: headers(), cache: "no-store", signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.detail || "تعذر تحميل المخزون.");
        setProducts(data);
        setHasMore(data.length === 100);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        notify("error", "تعذر تحميل بيانات المخزون.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      loadMoreController.current?.abort();
      loadMoreController.current = null;
      setLoadingMore(false);
    };
  }, [search, includeInactive, refresh, notify]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const controller = new AbortController();
    loadMoreController.current?.abort();
    loadMoreController.current = controller;
    try {
      const params = new URLSearchParams({
        limit: "100",
        skip: String(products.length),
      });
      if (search.trim()) params.set("search", search.trim());
      if (includeInactive) params.set("include_inactive", "true");

      const response = await fetch(`/backend-api/inventory/overview?${params}`, {
        headers: headers(), cache: "no-store", signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحميل المزيد.");
      if (loadMoreController.current === controller) {
        setProducts((current) => [...current, ...data]);
        setHasMore(data.length === 100);
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        notify("error", "تعذر تحميل المزيد من المنتجات.");
      }
    } finally {
      if (loadMoreController.current === controller) {
        loadMoreController.current = null;
        setLoadingMore(false);
      }
    }
  }

  function openMovement(item: Target) {
    setTarget(item);
    setMovementType("IN");
    setQuantity("");
    setReason("");
    setReference("");
    setMode("movement");
  }

  async function openHistory(item: Target) {
    setTarget(item);
    setMovements([]);
    setHistoryHasMore(false);
    setHistoryLoading(true);
    setMode("history");
    try {
      const url = item.type === "product"
        ? `/backend-api/inventory/products/${item.id}/movements`
        : `/backend-api/inventory/variants/${item.id}/movements`;
      const params = new URLSearchParams({ skip: "0", limit: "50" });
      const response = await fetch(`${url}?${params}`, {
        headers: headers(), cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحميل السجل.");
      setMovements(data);
      setHistoryHasMore(data.length === 50);
    } catch {
      notify("error", "تعذر تحميل سجل الحركات.");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function loadMoreHistory() {
    if (!target || historyLoadingMore || !historyHasMore) return;

    setHistoryLoadingMore(true);
    try {
      const url = target.type === "product"
        ? `/backend-api/inventory/products/${target.id}/movements`
        : `/backend-api/inventory/variants/${target.id}/movements`;
      const params = new URLSearchParams({
        skip: String(movements.length),
        limit: "50",
      });
      const response = await fetch(`${url}?${params}`, {
        headers: headers(), cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحميل الحركات الأقدم.");

      setMovements((current) => [...current, ...data]);
      setHistoryHasMore(data.length === 50);
    } catch {
      notify("error", "تعذر تحميل الحركات الأقدم.");
    } finally {
      setHistoryLoadingMore(false);
    }
  }

  async function submitMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    const amount = Number(quantity);
    if (!Number.isSafeInteger(amount) || amount === 0) {
      notify("warning", "أدخل كمية صحيحة غير صفرية.");
      return;
    }
    if ((movementType === "IN" || movementType === "OUT") && amount < 0) {
      notify("warning", "كمية الإضافة والسحب يجب أن تكون موجبة.");
      return;
    }
    if (!reason.trim()) {
      notify("warning", "سبب الحركة مطلوب.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        [target.type === "product" ? "product_id" : "variant_id"]: target.id,
        movement_type: movementType,
        quantity: amount,
        reason: reason.trim(),
        reference: reference.trim() || null,
      };
      const response = await fetch("/backend-api/inventory/movements", {
        method: "POST", headers: headers(), body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تسجيل الحركة.");
      notify("success", `تم تسجيل الحركة بنجاح. الرصيد الجديد: ${data.new_quantity}`);
      setMode(null);
      setRefresh((value) => value + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      notify("error", /[\u0600-\u06FF]/.test(message) ? message : "تعذر تسجيل الحركة. راجع الرصيد والكمية.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(product: Product) {
    const action = product.is_active ? "إيقاف" : "تنشيط";
    const confirmed = await confirmAction({
      title: `${action} المنتج`,
      message: `هل تريد ${action} المنتج "${product.name}"؟`,
      confirmLabel: action,
      cancelLabel: "إلغاء",
      danger: product.is_active,
    });
    if (!confirmed) return;

    setChangingId(product.id);
    try {
      const response = await fetch(`/backend-api/products/${product.id}`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ is_active: !product.is_active }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحديث حالة المنتج.");
      notify("success", `تم ${action} المنتج بنجاح.`);
      setRefresh((value) => value + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      notify("error", /[\u0600-\u06FF]/.test(message) ? message : "تعذر تحديث حالة المنتج.");
    } finally {
      setChangingId(null);
    }
  }

  function stockCard(item: Target, stock: number) {
    return (
      <div key={`${item.type}-${item.id}`} className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold">{item.label}</p>
            <p className="text-xs text-muted">SKU: {item.sku}</p>
          </div>
          <p className="text-lg font-black tabular-nums">{stock} <span className="text-xs font-normal text-muted">قطعة</span></p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => openMovement(item)} className={primary}>تسجيل حركة</button>
          <button type="button" onClick={() => void openHistory(item)} className={secondary}>سجل الحركات</button>
        </div>
      </div>
    );
  }

  return (
    <section>
      <h1 className="text-2xl font-black">إدارة المخزون</h1>
      <p className="mt-2 text-sm text-muted">متابعة أرصدة المنتجات والاتجاهات وتسجيل الحركات.</p>

      <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex-1 text-sm font-bold">بحث باسم المنتج أو SKU
            <input value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder="اكتب اسم المنتج أو كود SKU..." className={field} />
          </label>
          <button type="button" onClick={() => setRefresh((v) => v + 1)} className={secondary}>تحديث القائمة</button>
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={includeInactive}
            onChange={(event) => setIncludeInactive(event.target.checked)} className="h-4 w-4" />
          إظهار المنتجات غير النشطة
        </label>
      </div>

      {loading ? <p className="mt-6 text-center text-sm text-muted">جارٍ تحميل المخزون...</p> : (
        <div className="mt-5 space-y-3">
          <p className="text-sm text-muted">عدد المنتجات المعروضة: {products.length}</p>
          {products.map((product) => (
            <article key={product.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-black">{product.name}</h2>
                    <span className={`rounded-full px-2 py-1 text-xs font-bold ${product.is_active ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700"}`}>
                      {product.is_active ? "نشط" : "متوقف"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">SKU: {product.sku}</p>
                </div>
                <button type="button" onClick={() => void toggleStatus(product)}
                  disabled={changingId === product.id} className={secondary}>
                  {changingId === product.id ? "جارٍ التحديث..." : product.is_active ? "إيقاف المنتج" : "تنشيط المنتج"}
                </button>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {product.has_variants ? (
                  product.variants.length ? product.variants.map((variant) => {
                    const label = Object.entries(variant.attributes || {})
                      .map(([key, value]) => `${key}: ${value}`).join(" · ") || "اتجاه غير محدد";
                    return stockCard({
                      type: "variant", id: variant.id, name: product.name, label, sku: variant.sku,
                    }, variant.stock_quantity);
                  }) : (
                    <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-muted">
                      لا توجد اتجاهات نشطة لهذا المنتج. لا يمكن إجراء حركة مخزنية على الرصيد الأساسي.
                    </p>
                  )
                ) : stockCard({
                  type: "product", id: product.id, name: product.name, label: "الرصيد المتاح", sku: product.sku,
                }, product.stock_quantity)}
              </div>
            </article>
          ))}
          {!products.length && <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-muted">لا توجد منتجات مطابقة للبحث.</div>}
          {hasMore && (
            <div className="flex justify-center pt-2">
              <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className={secondary}>
                {loadingMore ? "جارٍ تحميل المزيد..." : "تحميل المزيد من المنتجات"}
              </button>
            </div>
          )}
        </div>
      )}

      {mode && target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !saving && !historyLoading && !historyLoadingMore) setMode(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="inventory-modal-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="inventory-modal-title" className="text-lg font-black">
                  {mode === "movement" ? "تسجيل حركة مخزون" : "سجل حركات المخزون"}
                </h2>
                <p className="mt-1 text-sm text-muted">{target.name} · {target.label}</p>
              </div>
              <button type="button" onClick={() => setMode(null)} disabled={saving || historyLoading || historyLoadingMore} className={secondary}>إغلاق</button>
            </div>

            {mode === "movement" ? (
              <form onSubmit={submitMovement} className="mt-5 space-y-3">
                <label className="block text-sm font-bold">نوع الحركة
                  <select value={movementType} onChange={(event) => setMovementType(event.target.value)} className={field}>
                    <option value="IN">إضافة كمية</option>
                    <option value="OUT">سحب كمية</option>
                    <option value="ADJUSTMENT">تسوية رصيد (+ أو -)</option>
                  </select>
                </label>
                <label className="block text-sm font-bold">الكمية
                  <input required type="number" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)}
                    placeholder={movementType === "ADJUSTMENT" ? "مثال: 5 أو -3" : "كمية موجبة"} className={field} />
                </label>
                <label className="block text-sm font-bold">سبب الحركة
                  <input required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className={field} />
                </label>
                <label className="block text-sm font-bold">مرجع اختياري
                  <input maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} className={field} />
                </label>
                <button type="submit" disabled={saving} className={`${primary} w-full py-3`}>
                  {saving ? "جارٍ التسجيل..." : "تأكيد تسجيل الحركة"}
                </button>
              </form>
            ) : (
              <div className="mt-5">
                {historyLoading ? <p className="py-6 text-center text-sm text-muted">جارٍ تحميل السجل...</p>
                  : movements.length === 0 ? <p className="py-6 text-center text-sm text-muted">لا توجد حركات مسجلة لهذا الرصيد.</p>
                  : <div className="space-y-3">
                    {movements.map((movement) => (
                      <article key={movement.id} className="rounded-xl border border-[var(--border)] p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <b>{movement.movement_type === "IN" ? "إضافة" : movement.movement_type === "OUT" ? "سحب" : "تسوية"}</b>
                          <span className="text-xs text-muted">{new Date(movement.created_at).toLocaleString("ar-EG")}</span>
                        </div>
                        <p className="mt-2">الكمية: <b>{movement.quantity}</b> · قبل: {movement.previous_quantity} · بعد: {movement.new_quantity}</p>
                        <p className="mt-1 text-muted">السبب: {movement.reason}</p>
                        {movement.reference && <p className="mt-1 text-xs text-muted">المرجع: {movement.reference}</p>}
                      </article>
                    ))}
                    {historyHasMore && (
                      <button
                        type="button"
                        onClick={() => void loadMoreHistory()}
                        disabled={historyLoadingMore}
                        className={`${secondary} w-full`}
                      >
                        {historyLoadingMore ? "جارٍ تحميل حركات أقدم..." : "تحميل حركات أقدم"}
                      </button>
                    )}
                  </div>}
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
