"use client";

import { useCallback, useEffect, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Product = {
  id: number;
  name: string;
  sku: string;
  stock_quantity: number;
  is_active: boolean;
};

type Variant = {
  id: number;
  product_id: number;
  sku: string;
  attributes: Record<string, string>;
  stock_quantity: number;
  is_active: boolean;
};

type Movement = {
  id: number;
  product_id: number | null;
  variant_id: number | null;
  movement_type: string;
  quantity: number;
  previous_quantity: number;
  new_quantity: number;
  reason: string;
  reference?: string | null;
  created_at: string;
};

const authHeaders = () => ({
  Authorization: `Bearer ${getAccessToken()}`,
  "Content-Type": "application/json",
});

export default function AdminInventoryPage() {
  const { notify } = useFeedback();
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [target, setTarget] = useState("");
  const [targetType, setTargetType] = useState<"product" | "variant">("product");
  const [movementType, setMovementType] = useState("IN");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [threshold, setThreshold] = useState("5");
  const [movements, setMovements] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const query = `threshold=${encodeURIComponent(threshold)}&limit=100`;
      const [pr, vr] = await Promise.all([
        fetch(`/backend-api/inventory/low-stock?${query}`, {
          headers: authHeaders(), cache: "no-store",
        }),
        fetch(`/backend-api/inventory/low-stock-variants?${query}`, {
          headers: authHeaders(), cache: "no-store",
        }),
      ]);
      const [pd, vd] = await Promise.all([pr.json(), vr.json()]);
      if (!pr.ok) throw new Error(pd.detail || "تعذر تحميل المنتجات.");
      if (!vr.ok) throw new Error(vd.detail || "تعذر تحميل المتغيرات.");
      setProducts(pd);
      setVariants(vd);
    } catch {
      notify("error", "تعذر تحميل بيانات المخزون. تحقق من الاتصال ثم حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, [threshold, notify]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function loadMovements(type: "product" | "variant", id: string) {
    setTargetType(type);
    setTarget(id);
    setMovements([]);
    try {
      const path = type === "product"
        ? `/backend-api/inventory/products/${id}/movements`
        : `/backend-api/inventory/variants/${id}/movements`;
      const response = await fetch(path, {
        headers: authHeaders(), cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "تعذر تحميل سجل الحركات.");
      setMovements(data);
    } catch {
      notify("error", "تعذر تحميل سجل حركات المخزون.");
    }
  }

  async function submitMovement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const amount = Number(quantity);
    if (!target || !Number.isSafeInteger(amount) || amount === 0) {
      notify("warning", "اختر منتجًا أو متغيرًا وأدخل كمية صحيحة غير صفرية.");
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
        [targetType === "product" ? "product_id" : "variant_id"]: Number(target),
        movement_type: movementType,
        quantity: amount,
        reason: reason.trim(),
        reference: reference.trim() || null,
      };
      const response = await fetch("/backend-api/inventory/movements", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تسجيل حركة المخزون.");

      notify("success", `تم تسجيل حركة المخزون بنجاح. الكمية الجديدة: ${data.new_quantity}`);
      setQuantity("");
      setReason("");
      setReference("");
      await load();
      await loadMovements(targetType, target);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      notify(
        "error",
        /[\u0600-\u06FF]/.test(message)
          ? message
          : "تعذر تسجيل حركة المخزون. راجع الكمية والرصيد المتاح ثم حاول مرة أخرى."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <h1 className="text-2xl font-black">إدارة المخزون</h1>
      <p className="mt-2 text-sm text-muted">متابعة الكميات وتسجيل حركات المخزون.</p>

      <div className="mt-5 flex flex-wrap items-end gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <label className="text-sm">حد المخزون المنخفض
          <input type="number" min="0" value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className="mt-1 block w-28 rounded-xl border border-[var(--border)] bg-[var(--background)] p-2" />
        </label>
        <button onClick={load} className="rounded-xl bg-primary px-4 py-2 font-bold text-white">تحديث القائمة</button>
      </div>

       {loading && <p className="mt-5">جارٍ تحميل المخزون...</p>}

      {!loading && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-black">منتجات منخفضة المخزون ({products.length})</h2>
            <div className="mt-3 space-y-2">
              {products.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-3">
                  <div>
                    <p className="font-bold">{item.name}</p>
                    <p className="text-xs text-muted">SKU: {item.sku} · ID: {item.id}</p>
                    <p className="text-sm">المتاح: <b>{item.stock_quantity}</b></p>
                  </div>
                  <button onClick={() => loadMovements("product", String(item.id))}
                    className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-bold">سجل الحركات</button>
                </div>
              ))}
              {products.length === 0 && <p className="text-sm text-muted">لا توجد منتجات تحت الحد المحدد.</p>}
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-black">متغيرات منخفضة المخزون ({variants.length})</h2>
            <div className="mt-3 space-y-2">
              {variants.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-3">
                  <div>
                    <p className="font-bold">SKU: {item.sku}</p>
                    <p className="text-xs text-muted">متغير رقم {item.id} · المنتج {item.product_id}</p>
                    <p className="text-sm">المتاح: <b>{item.stock_quantity}</b></p>
                    <p className="text-xs text-muted">{Object.entries(item.attributes || {}).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>
                  </div>
                  <button onClick={() => loadMovements("variant", String(item.id))}
                    className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-bold">سجل الحركات</button>
                </div>
              ))}
              {variants.length === 0 && <p className="text-sm text-muted">لا توجد متغيرات تحت الحد المحدد.</p>}
            </div>
          </section>
        </div>
      )}

      <form onSubmit={submitMovement} className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-black">تسجيل حركة مخزون</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">نوع العنصر
            <select value={targetType} onChange={(e) => { setTargetType(e.target.value as "product" | "variant"); setTarget(""); }}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
              <option value="product">منتج</option>
              <option value="variant">متغير</option>
            </select>
          </label>
          <label className="text-sm">رقم العنصر
            <input required type="number" min="1" value={target} onChange={(e) => setTarget(e.target.value)}
              placeholder="أدخل رقم المنتج أو المتغير"
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm">نوع الحركة
            <select value={movementType} onChange={(e) => setMovementType(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
              <option value="IN">إضافة كمية</option>
              <option value="OUT">سحب كمية</option>
              <option value="ADJUSTMENT">تسوية رصيد (+ أو -)</option>
            </select>
          </label>
          <label className="text-sm">الكمية
            <input required type="number" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)}
              placeholder={movementType === "ADJUSTMENT" ? "مثال: 5 أو -3" : "كمية موجبة"}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm sm:col-span-2">سبب الحركة
            <input required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm sm:col-span-2">مرجع اختياري
            <input maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
        </div>
        <button disabled={saving} className="mt-4 rounded-xl bg-primary px-5 py-3 font-bold text-white disabled:opacity-50">
          {saving ? "جارٍ التسجيل..." : "تسجيل الحركة"}
        </button>
      </form>

      {target && (
        <section className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-black">سجل الحركات · {targetType === "product" ? "منتج" : "متغير"} رقم {target}</h2>
          {movements.length === 0 ? <p className="mt-3 text-sm text-muted">لا توجد حركات مسجلة أو لم يتم تحميل السجل.</p> : (
            <div className="mt-3 space-y-3">
              {movements.map((movement) => (
                <div key={movement.id} className="border-b border-[var(--border)] pb-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <b>{movement.movement_type === "IN" ? "إضافة" : movement.movement_type === "OUT" ? "سحب" : "تسوية"}</b>
                    <span>{new Date(movement.created_at).toLocaleString("ar-EG")}</span>
                  </div>
                  <p className="mt-1">الكمية: {movement.quantity} · قبل: {movement.previous_quantity} · بعد: {movement.new_quantity}</p>
                  <p className="mt-1 text-muted">السبب: {movement.reason}</p>
                  {movement.reference && <p className="text-xs text-muted">المرجع: {movement.reference}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
