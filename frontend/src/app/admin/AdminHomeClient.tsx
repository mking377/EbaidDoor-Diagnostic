"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Order = {
  id: number;
  order_number: string;
  status: string;
  total_amount: number;
};

type LowStockProduct = {
  id: number;
  name: string;
  sku: string | null;
  stock_quantity: number;
};

type LowStockVariant = {
  id: number;
  product_id: number;
  product_name: string;
  sku: string | null;
  attributes: Record<string, string>;
  stock_quantity: number;
};

type DailyStat = {
  day: string;
  orders_count: number;
  sales_total: number;
};

type DashboardStats = {
  daily_stats: DailyStat[];
  total_orders: number;
  pending_orders: number;
  total_sales: number;
  total_products: number;
  active_products: number;
  latest_orders: Order[];
  low_stock_products: LowStockProduct[];
  low_stock_variants: LowStockVariant[];
};

type StatKind = "orders" | "pending" | "products" | "catalog" | "sales";

const statusNames: Record<string, string> = {
  pending: "قيد الانتظار",
  confirmed: "مؤكد",
  processing: "قيد التجهيز",
  completed: "مكتمل",
  cancelled: "ملغي",
};

const statusStyles: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  confirmed: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  processing: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  completed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  cancelled: "bg-red-500/10 text-red-700 dark:text-red-300",
};

const formatNumber = (value: number) =>
  value.toLocaleString("ar-EG");

const formatMoney = (amount: number) =>
  `${(amount / 100).toLocaleString("ar-EG", {
    maximumFractionDigits: 2,
  })} ج.م`;

function StatIcon({ kind }: { kind: StatKind }) {
  const paths: Record<StatKind, React.ReactNode> = {
    orders: (
      <>
        <path d="M8 3h8l4 4v14H4V3h4Z" />
        <path d="M8 3v5h8V3M8 13h8M8 17h5" />
      </>
    ),
    pending: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    products: (
      <>
        <path d="m12 3 9 5-9 5-9-5 9-5Z" />
        <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
      </>
    ),
    catalog: (
      <>
        <rect x="4" y="4" width="7" height="7" rx="1" />
        <rect x="13" y="4" width="7" height="7" rx="1" />
        <rect x="4" y="13" width="7" height="7" rx="1" />
        <rect x="13" y="13" width="7" height="7" rx="1" />
      </>
    ),
    sales: (
      <>
        <path d="M4 19V5M4 19h16" />
        <path d="m7 15 4-4 3 2 5-6" />
        <path d="M15 7h4v4" />
      </>
    ),
  };

  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--background)] text-[var(--accent)]">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-5 w-5"
        aria-hidden="true"
      >
        {paths[kind]}
      </svg>
    </span>
  );
}

function LoadingCards() {
  return (
    <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
        >
          <div className="h-10 w-10 rounded-xl bg-[var(--background)]" />
          <div className="mt-5 h-3 w-24 rounded bg-[var(--background)]" />
          <div className="mt-3 h-7 w-20 rounded bg-[var(--background)]" />
        </div>
      ))}
    </div>
  );
}

function DailyCharts({ data }: { data: DailyStat[] }) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - (6 - index));
    const key = [
      date.getUTCFullYear(),
      String(date.getUTCMonth() + 1).padStart(2, "0"),
      String(date.getUTCDate()).padStart(2, "0"),
    ].join("-");

    return data.find((item) => item.day === key) ?? {
      day: key,
      orders_count: 0,
      sales_total: 0,
    };
  });

  const charts = [
    {
      key: "orders_count" as const,
      title: "الطلبات اليومية",
      description: "عدد الطلبات خلال آخر 7 أيام",
      color: "#b08a58",
      format: (value: number) => formatNumber(value),
    },
    {
      key: "sales_total" as const,
      title: "المبيعات اليومية",
      description: "قيمة الطلبات غير الملغاة",
      color: "#85877b",
      format: (value: number) => formatMoney(value),
    },
  ];

  return (
    <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {charts.map((chart) => {
        const maximum = Math.max(...days.map((day) => day[chart.key]), 1);

        return (
          <article
            key={chart.key}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
          >
            <div className="mb-5">
              <h2 className="font-black">{chart.title}</h2>
              <p className="mt-1 text-xs text-muted">{chart.description}</p>
            </div>

            <div className="grid h-40 grid-cols-7 items-end gap-2">
              {days.map((day) => {
                const value = day[chart.key];
                const height = value > 0
                  ? Math.max((value / maximum) * 100, 4)
                  : 0;

                return (
                  <div
                    key={day.day}
                    className="flex h-full min-w-0 flex-col items-center justify-end gap-2"
                    title={`${day.day}: ${chart.format(value)}`}
                  >
                    <span className="max-w-full truncate text-[10px] font-bold text-muted">
                      {chart.format(value)}
                    </span>
                    <div className="flex h-24 w-full items-end justify-center">
                      <div
                        className="w-full max-w-10 rounded-t-lg transition-[height] duration-300"
                        style={{
                          height: `${height}%`,
                          backgroundColor: chart.color,
                          opacity: value > 0 ? 0.85 : 0.12,
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-muted">
                      {day.day.slice(8, 10)}/{day.day.slice(5, 7)}
                    </span>
                  </div>
                );
              })}
            </div>
          </article>
        );
      })}
    </section>
  );
}

export default function AdminHome() {
  const { notify } = useFeedback();
  const [dashboard, setDashboard] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;

    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);

    async function load() {
      setLoading(true);

      try {
        const token = getAccessToken();

        if (!token) {
          throw new Error("انتهت جلسة تسجيل الدخول. سجل الدخول مرة أخرى.");
        }

        const response = await fetch("/backend-api/orders/admin/dashboard", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("تعذر تحميل بيانات لوحة الإدارة.");
        }

        const data: DashboardStats = await response.json();
        setDashboard(data);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          if (timedOut) {
            notify("error", "استغرق تحميل البيانات وقتًا طويلًا. تحقق من الاتصال وحاول مرة أخرى.");
          }
          return;
        }

        notify(
          "error",
          error instanceof Error
            ? error.message
            : "تعذر تحميل بيانات لوحة الإدارة. حاول مرة أخرى."
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (!controller.signal.aborted || timedOut) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [notify, retryCount]);

  const cards: {
    label: string;
    value: string;
    note: string;
    kind: StatKind;
  }[] = dashboard
    ? [
        {
          label: "إجمالي الطلبات",
          value: formatNumber(dashboard.total_orders),
          note: "كل الطلبات المسجلة",
          kind: "orders",
        },
        {
          label: "طلبات قيد الانتظار",
          value: formatNumber(dashboard.pending_orders),
          note: "تحتاج إلى المتابعة",
          kind: "pending",
        },
        {
          label: "المنتجات النشطة",
          value: formatNumber(dashboard.active_products),
          note: "منتجات ظاهرة للمتسوقين",
          kind: "products",
        },
        {
          label: "كل المنتجات",
          value: formatNumber(dashboard.total_products),
          note: "إجمالي المنتجات المسجلة",
          kind: "catalog",
        },
        {
          label: "قيمة الطلبات غير الملغاة",
          value: formatMoney(dashboard.total_sales),
          note: "إجمالي قيمة الطلبات",
          kind: "sales",
        },
      ]
    : [];

  return (
    <section className="space-y-7">
      <div className="relative overflow-hidden rounded-3xl bg-[#202a2a] px-5 py-7 text-white shadow-sm sm:px-8 sm:py-9">
        <div
          className="pointer-events-none absolute -left-12 -top-20 h-56 w-56 rounded-full border border-[#c2a47b]/15"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -left-2 -top-10 h-36 w-36 rounded-full border border-[#c2a47b]/10"
          aria-hidden="true"
        />

        <div className="relative">
          <p className="text-xs font-bold tracking-[0.2em] text-[#c2a47b]">
            EBAIDDOOR · ADMINISTRATION
          </p>
          <h1 className="mt-3 text-2xl font-black sm:text-3xl">
            لوحة الإدارة
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-7 text-slate-300">
            نظرة عامة على نشاط متجرك، ومتابعة الطلبات والمنتجات من مكان واحد.
          </p>
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black">ملخص المتجر</h2>
            <p className="mt-1 text-sm text-muted">
              أهم الأرقام المسجلة في المتجر.
            </p>
          </div>

          {!loading && dashboard && (
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-bold text-muted transition-colors hover:bg-[var(--background)]"
            >
              تحديث البيانات
            </button>
          )}
        </div>

        {loading ? (
          <LoadingCards />
        ) : dashboard ? (
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {cards.map((card) => (
              <article
                key={card.kind}
                className="group rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <StatIcon kind={card.kind} />
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] opacity-70" />
                </div>

                <p className="mt-5 text-sm font-bold text-muted">
                  {card.label}
                </p>
                <p className="mt-2 break-words text-2xl font-black tracking-tight text-[var(--foreground)]">
                  {card.value}
                </p>
                <p className="mt-2 text-xs text-muted">{card.note}</p>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-7 text-center">
            <p className="font-bold">لم نتمكن من تحميل بيانات المتجر</p>
            <p className="mt-2 text-sm text-muted">
              تحقق من الاتصال وصلاحية تسجيل الدخول ثم حاول مجددًا.
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white"
            >
              إعادة المحاولة
            </button>
          </div>
        )}
      </div>

      {!loading && dashboard && (
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-black">إجراءات سريعة</h2>
            <p className="mt-1 text-sm text-muted">
              وصول مباشر إلى أقسام إدارة المتجر.
            </p>
          </div>

          <nav aria-label="إجراءات إدارة المتجر" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {[
              { href: "/admin/products", label: "إدارة المنتجات", mark: "01" },
              { href: "/admin/orders", label: "متابعة الطلبات", mark: "02" },
              { href: "/admin/inventory", label: "إدارة المخزون", mark: "03" },
              { href: "/admin/categories", label: "إدارة الأقسام", mark: "04" },
              { href: "/admin/brands", label: "العلامات التجارية", mark: "05" },
            ].map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className="group flex min-h-24 items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[#b08a58]/60 hover:bg-[var(--background)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#202a2a] text-xs font-black text-[#c2a47b] transition-transform group-hover:scale-105">
                  {action.mark}
                </span>
                <span className="text-sm font-bold text-[var(--foreground)]">
                  {action.label}
                </span>
              </Link>
            ))}
          </nav>
        </section>
      )}

      {!loading && dashboard && (
        <DailyCharts data={dashboard.daily_stats} />
      )}

      {!loading && dashboard && (
        <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-5 sm:px-6">
            <div>
              <h2 className="font-black">تنبيهات المخزون</h2>
              <p className="mt-1 text-xs text-muted">
                حالات نفاد المخزون المعروضة (بحد أقصى 5 من كل نوع)
              </p>
            </div>
            <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${
              dashboard.low_stock_products.length + dashboard.low_stock_variants.length > 0
                ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            }`}>
              {formatNumber(dashboard.low_stock_products.length + dashboard.low_stock_variants.length)} تنبيه
            </span>
          </div>

          <div className="grid grid-cols-1 divide-y divide-[var(--border)] md:grid-cols-2 md:divide-x md:divide-y-0 md:divide-x-reverse">
            <div className="p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="font-bold">المنتجات الأساسية</h3>
                <span className="text-xs text-muted">
                  {formatNumber(dashboard.low_stock_products.length)}
                </span>
              </div>
              {dashboard.low_stock_products.length === 0 ? (
                <p className="rounded-xl bg-[var(--background)] px-4 py-5 text-center text-sm text-muted">
                  لا توجد منتجات منخفضة المخزون
                </p>
              ) : (
                <div className="space-y-3">
                  {dashboard.low_stock_products.map((product) => (
                    <div key={product.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--background)] p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{product.name}</p>
                        {product.sku && (
                          <p className="mt-1 text-xs text-muted" dir="ltr">{product.sku}</p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-black text-amber-700 dark:text-amber-300">
                        {formatNumber(product.stock_quantity)} متبقي
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="font-bold">متغيرات المنتجات</h3>
                <span className="text-xs text-muted">
                  {formatNumber(dashboard.low_stock_variants.length)}
                </span>
              </div>
              {dashboard.low_stock_variants.length === 0 ? (
                <p className="rounded-xl bg-[var(--background)] px-4 py-5 text-center text-sm text-muted">
                  لا توجد متغيرات منخفضة المخزون
                </p>
              ) : (
                <div className="space-y-3">
                  {dashboard.low_stock_variants.map((variant) => (
                    <div key={variant.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--background)] p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{variant.product_name}</p>
                        <p className="mt-1 text-xs text-muted">
                          {Object.entries(variant.attributes || {})
                            .map(([key, value]) => `${key}: ${value}`)
                            .join(" / ") || "متغير غير محدد"}
                        </p>
                        {variant.sku && (
                          <p className="mt-1 text-xs text-muted" dir="ltr">{variant.sku}</p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-black text-amber-700 dark:text-amber-300">
                        {formatNumber(variant.stock_quantity)} متبقي
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {!loading && dashboard && (
        <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-5 sm:px-6">
            <div>
              <h2 className="font-black">أحدث الطلبات</h2>
              <p className="mt-1 text-xs text-muted">
                آخر الطلبات المسجلة في المتجر
              </p>
            </div>
            <span className="rounded-full bg-[var(--background)] px-3 py-1.5 text-xs font-bold text-muted">
              {formatNumber(dashboard.latest_orders.length)} طلبات
            </span>
          </div>

          {dashboard.latest_orders.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--background)] text-muted">
                <StatIcon kind="orders" />
              </div>
              <p className="mt-4 font-bold">لا توجد طلبات حتى الآن</p>
              <p className="mt-1 text-sm text-muted">
                ستظهر الطلبات الجديدة هنا بمجرد تسجيلها.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden grid-cols-[1.2fr_1fr_1fr] gap-4 bg-[var(--background)] px-6 py-3 text-xs font-bold text-muted sm:grid">
                <span>رقم الطلب</span>
                <span>الحالة</span>
                <span className="text-left">القيمة</span>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {dashboard.latest_orders.map((order) => (
                  <div
                    key={order.id}
                    className="grid grid-cols-1 gap-3 px-5 py-4 transition-colors hover:bg-[var(--background)]/50 sm:grid-cols-[1.2fr_1fr_1fr] sm:items-center sm:gap-4 sm:px-6"
                  >
                    <div>
                      <p className="text-[11px] text-muted sm:hidden">
                        رقم الطلب
                      </p>
                      <p className="font-bold" dir="ltr">
                        {order.order_number}
                      </p>
                    </div>

                    <div>
                      <p className="mb-1 text-[11px] text-muted sm:hidden">
                        الحالة
                      </p>
                      <span
                        className={`inline-flex rounded-full px-3 py-1.5 text-xs font-bold ${
                          statusStyles[order.status] ||
                          "bg-[var(--background)] text-muted"
                        }`}
                      >
                        {statusNames[order.status] || order.status}
                      </span>
                    </div>

                    <div className="sm:text-left">
                      <p className="mb-1 text-[11px] text-muted sm:hidden">
                        قيمة الطلب
                      </p>
                      <p className="font-black">
                        {formatMoney(order.total_amount)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </section>
  );
}
