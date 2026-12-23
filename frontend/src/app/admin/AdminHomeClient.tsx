"use client";


import { useEffect, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Order = {
  id: number;
  order_number: string;
  status: string;
  total_amount: number;
};

type Product = {
  id: number;
  name: string;
  is_active: boolean;
};

const statusNames: Record<string, string> = {
  pending: "قيد الانتظار",
  confirmed: "مؤكد",
  processing: "قيد التجهيز",
  completed: "مكتمل",
  cancelled: "ملغي",
};

export default function AdminHome() {
  const { notify } = useFeedback();
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const headers = { Authorization: `Bearer ${getAccessToken()}` };
        const [ordersResponse, productsResponse] = await Promise.all([
          fetch("/backend-api/orders?limit=100", { headers, cache: "no-store" }),
          fetch("/backend-api/products/admin/all?limit=100", { headers, cache: "no-store" }),
        ]);
        if (!ordersResponse.ok || !productsResponse.ok) {
          throw new Error("تعذر تحميل بيانات لوحة الإدارة.");
        }
        const [ordersData, productsData] = await Promise.all([
          ordersResponse.json(), productsResponse.json(),
        ]);
        setOrders(ordersData);
        setProducts(productsData);
      } catch (err) {
        notify("error", "تعذر تحميل بيانات لوحة الإدارة. تحقق من الاتصال ثم حاول مرة أخرى.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const totalSales = orders
    .filter((order) => order.status !== "cancelled")
    .reduce((sum, order) => sum + order.total_amount, 0);

  const cards = [
    { label: "كل الطلبات", value: orders.length },
    { label: "طلبات قيد الانتظار", value: orders.filter((o) => o.status === "pending").length },
    { label: "المنتجات النشطة", value: products.filter((p) => p.is_active).length },
    { label: "كل المنتجات", value: products.length },
    { label: "إجمالي قيمة الطلبات غير الملغاة", value: `${(totalSales / 100).toLocaleString("ar-EG")} ج.م` },
  ];

  return (
    <section>
      <h1 className="text-2xl font-black">لوحة الإدارة</h1>
      <p className="mt-2 text-sm text-muted">نظرة عامة على نشاط المتجر.</p>
      {loading && <p className="mt-8">جارٍ تحميل البيانات...</p>}
      {!loading && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {cards.map((card) => (
              <article key={card.label} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <p className="text-sm text-muted">{card.label}</p>
                <p className="mt-3 text-2xl font-black">{card.value}</p>
              </article>
            ))}
          </div>
          <section className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-black">أحدث الطلبات</h2>
            {orders.slice(0, 5).length === 0 ? (
              <p className="mt-4 text-sm text-muted">لا توجد طلبات حتى الآن.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {orders.slice(0, 5).map((order) => (
                  <div key={order.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 text-sm">
                    <span className="font-bold">{order.order_number}</span>
                    <span>{statusNames[order.status] || order.status}</span>
                    <span>{(order.total_amount / 100).toLocaleString("ar-EG")} ج.م</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
