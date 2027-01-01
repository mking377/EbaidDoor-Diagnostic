"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { getGuestCartCount, loadGuestCart, saveGuestCart, type GuestCartItem } from "@/lib/cart";
import { getAccessToken } from "@/lib/auth";
import SiteHeader from "@/components/SiteHeader";
import { useFeedback } from "@/components/FeedbackProvider";
import { buildProductPath } from "@/lib/product-url";
import ProductPrice, { getDiscountPercent } from "@/components/ProductPrice";

export type Category = {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
};

export type Product = {
  id: number;
  category_id: number;
  name: string;
  description?: string | null;
  price: number;
  compare_at_price?: number | null;
  stock_quantity: number;
  total_stock_quantity: number;
  image_url?: string | null;
  is_active: boolean;
  category_ids?: number[];
};

type ApiCartItem = {
  id: number;
  product_id: number;
  variant_id: number | null;
  quantity: number;
};

export type ProductVariant = {
  id: number;
  product_id: number;
  sku: string;
  attributes: Record<string, string>;
  price_override: number | null;
  stock_quantity: number;
  is_active: boolean;
};

function imageSource(path?: string | null) {
  if (!path) return null;

  if (path.startsWith("https://ik.imagekit.io/")) {
    const separator = path.includes("?") ? "&" : "?";
    return `${path}${separator}tr=w-640,q-80,f-auto`;
  }

  if (path.startsWith("http")) return path;

  return `/backend-api${path.startsWith("/") ? path : `/${path}`}`;
}

function money(amount: number) {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
  }).format(amount / 100);
}

export default function Home({
  initialProducts,
  initialCategories,
  initialError,
  initialRetryable,
}: {
  initialProducts: Product[];
  initialCategories: Category[];
  initialError: string;
  initialRetryable: boolean;
}) {
  const { notify } = useFeedback();
  const router = useRouter();
  const [products, setProducts] = useState(initialProducts);
  const categories = initialCategories;
  const [hasMore, setHasMore] = useState(initialProducts.length === 8);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [productsLoadError, setProductsLoadError] = useState("");
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const nextSkipRef = useRef(initialProducts.length);
  const requestLockRef = useRef(false);
  const activeRequestRef = useRef<AbortController | null>(null);
  const didMountFilterEffectRef = useRef(false);
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<GuestCartItem[]>([]);
  const [isPending, startTransition] = useTransition();
  const [recoveryAttempt, setRecoveryAttempt] = useState(0);
  const loading =
    isPending || Boolean(initialError && initialRetryable && recoveryAttempt < 3);
  const error = initialError;
  const [variantProduct, setVariantProduct] = useState<Product | null>(null);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [loadingProductIds, setLoadingProductIds] = useState<number[]>([]);

  useEffect(() => {
    async function loadInitialCart() {
      const token = getAccessToken();

      if (!token) {
        setCart(loadGuestCart());
        return;
      }

      try {
        const response = await fetch("/backend-api/cart", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });

        if (!response.ok) {
          setCart(loadGuestCart());
          return;
        }

        const data = await response.json();
        setCart((data.items || []).map((item: ApiCartItem) => ({
          key: `server:${item.id}`,
          server_item_id: item.id,
          product_id: item.variant_id ? undefined : item.product_id,
          variant_id: item.variant_id ?? undefined,
          parent_product_id: item.variant_id ? item.product_id : undefined,
          quantity: item.quantity,
        })));
      } catch {
        setCart(loadGuestCart());
      }
    }

    loadInitialCart();
  }, []);

  useEffect(() => {
    if (!initialError) return;

    if (!initialRetryable || recoveryAttempt >= 3) return;

    const timer = setTimeout(() => {
      setRecoveryAttempt((attempt) => attempt + 1);
      startTransition(() => router.refresh());
    }, 4000);

    return () => clearTimeout(timer);
  }, [initialError, initialRetryable, recoveryAttempt, router]);

  useEffect(() => {
    if (!didMountFilterEffectRef.current) {
      didMountFilterEffectRef.current = true;
      return;
    }

    activeRequestRef.current?.abort();
    requestLockRef.current = false;
    setIsLoadingMore(false);
    setIsFiltering(true);
    setProducts([]);
    setHasMore(false);
    setProductsLoadError("");
    nextSkipRef.current = 0;

    const controller = new AbortController();
    activeRequestRef.current = controller;

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ skip: "0", limit: "8" });
        const term = search.trim();

        if (term) params.set("search", term);
        if (selectedCategory !== null) {
          params.set("category_id", String(selectedCategory));
        }

        const response = await fetch(
          `/backend-api/products?${params.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );

        if (!response.ok) throw new Error("تعذر تحميل المنتجات.");

        const batch = await response.json();
        if (!Array.isArray(batch)) throw new Error("استجابة غير صحيحة.");

        setProducts(batch);
        nextSkipRef.current = batch.length;
        setHasMore(batch.length === 8);
      } catch {
        if (controller.signal.aborted) return;
        setProductsLoadError("تعذر تحميل المنتجات. حاول مرة أخرى.");
      } finally {
        if (!controller.signal.aborted) {
          setIsFiltering(false);
          activeRequestRef.current = null;
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, selectedCategory]);

  const loadMoreProducts = useCallback(async () => {
    if (requestLockRef.current || isFiltering || (!hasMore && nextSkipRef.current !== 0)) return;

    requestLockRef.current = true;
    setIsLoadingMore(true);
    setProductsLoadError("");

    const controller = new AbortController();
    activeRequestRef.current = controller;

    try {
      const skip = nextSkipRef.current;
      const params = new URLSearchParams({
        skip: String(skip),
        limit: "8",
      });
      const term = search.trim();

      if (term) params.set("search", term);
      if (selectedCategory !== null) {
        params.set("category_id", String(selectedCategory));
      }

      const response = await fetch(
        `/backend-api/products?${params.toString()}`,
        { cache: "no-store", signal: controller.signal },
      );

      if (!response.ok) throw new Error("تعذر تحميل المنتجات.");

      const batch = await response.json();
      if (!Array.isArray(batch)) throw new Error("استجابة غير صحيحة.");

      if (controller.signal.aborted) return;

      setProducts((current) => {
        const existingIds = new Set(current.map((product) => product.id));
        return [
          ...current,
          ...batch.filter(
            (product: Product) => !existingIds.has(product.id),
          ),
        ];
      });

      nextSkipRef.current = skip + batch.length;
      setHasMore(batch.length === 8);
    } catch {
      if (!controller.signal.aborted) {
        setProductsLoadError("تعذر تحميل المزيد من المنتجات. حاول مرة أخرى.");
      }
    } finally {
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null;
        requestLockRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [hasMore, isFiltering, search, selectedCategory]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || isFiltering || productsLoadError) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMoreProducts();
        }
      },
      { rootMargin: "500px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isFiltering, loadMoreProducts, productsLoadError]);

  const filteredProducts = products;

  const cartCount = getGuestCartCount(cart);

  async function addCartItem(key: string, target: { product_id?: number; variant_id?: number; parent_product_id?: number }, stock: number) {
    if (stock < 1) return;

    const token = getAccessToken();

    if (token) {
      const response = await fetch("/backend-api/cart/items", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(target.product_id ? { product_id: target.product_id } : {}),
          ...(target.variant_id ? { variant_id: target.variant_id } : {}),
          quantity: 1,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "تعذرت إضافة المنتج لسلة الحساب.");
      }

      setCart((data.items || []).map((item: ApiCartItem) => ({
        key: `server:${item.id}`,
        server_item_id: item.id,
        product_id: item.variant_id ? undefined : item.product_id,
        variant_id: item.variant_id ?? undefined,
        parent_product_id: item.variant_id ? item.product_id : undefined,
        quantity: item.quantity,
      })));
      return;
    }

    const existing = cart.find((item) => item.key === key);
    const next = existing
      ? cart.map((item) =>
          item.key === key
            ? { ...item, quantity: Math.min(item.quantity + 1, stock) }
            : item,
        )
      : [...cart, { key, ...target, quantity: 1 }];

    setCart(next);
    saveGuestCart(next);
  }

  async function addToCart(product: Product) {
    setLoadingProductIds((current) => [...current, product.id]);

    try {
      const response = await fetch(
        `/backend-api/products/${product.id}/variants`,
      );

      if (!response.ok) {
        throw new Error("تعذر تحميل اختيارات المنتج");
      }

      const data = await response.json();
      const isArmoredDoor = product.category_id === 1;
      const activeVariants = Array.isArray(data)
        ? data.filter((variant: ProductVariant) => variant.is_active)
        : [];
      const availableVariants = activeVariants.filter(
        (variant: ProductVariant) => variant.stock_quantity > 0
      );

      if (isArmoredDoor) {
        setVariants(activeVariants);
        setSelectedVariantId(null);
        setVariantProduct(product);
        return;
      }

      if (availableVariants.length > 0) {
        setVariants(availableVariants);
        setSelectedVariantId(availableVariants[0].id);
        setVariantProduct(product);
        return;
      }

      if (product.stock_quantity > 0) {
        await addCartItem(
          `product:${product.id}`,
          { product_id: product.id },
          product.stock_quantity,
        );
      } else {
        notify("warning", "المنتج غير متوفر حاليًا.");
      }
    } catch {
      notify("error", "حصلت مشكلة أثناء تحميل اختيارات المنتج. حاول مرة أخرى.");
    } finally {
      setLoadingProductIds((current) => current.filter((id) => id !== product.id));
    }
  }

  async function confirmVariant() {
    if (!selectedVariantId || !variantProduct) return;

    const variant = variants.find((item) => item.id === selectedVariantId);
    if (!variant || !variant.is_active || variant.stock_quantity < 1) return;

    await addCartItem(
      `variant:${variant.id}`,
      { variant_id: variant.id, parent_product_id: variantProduct.id },
      variant.stock_quantity,
    );

    setVariantProduct(null);
    setVariants([]);
    setSelectedVariantId(null);
  }

  return (
    <main className="min-h-screen">
      <SiteHeader cartCount={cartCount} onLogout={() => setCart(loadGuestCart())} />

      <section className="mx-auto max-w-7xl px-3 py-6 sm:px-6 sm:py-9 lg:px-8">
        <div className="relative isolate overflow-hidden rounded-[1.5rem] border border-[#806747]/50 bg-[#202421] text-[#f4eee3] shadow-2xl sm:rounded-[2rem]">
          <div className="pointer-events-none absolute inset-0 opacity-20" style={{ backgroundImage: "linear-gradient(135deg, transparent 48%, #b08a58 49%, transparent 50%), linear-gradient(45deg, transparent 48%, #b08a58 49%, transparent 50%)", backgroundSize: "54px 54px" }} />
          <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-[#b08a58]/25" />
          <div className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full border border-[#b08a58]/20" />

          <div className="relative grid min-h-[520px] grid-cols-1 items-center md:grid-cols-2">
            <div className="relative order-2 flex min-h-[300px] items-center justify-center px-4 pb-8 md:order-1 md:min-h-[520px] md:px-8 md:py-8">
              <div className="absolute inset-x-5 bottom-7 top-5 rounded-[45%] border border-[#b08a58]/25 md:inset-x-10 md:bottom-10 md:top-10" />
              <Image
                src="/Banner-cutout.png"
                alt="باب عبيد للتجارة بتصميم فاخر وتفاصيل هندسية ذهبية"
                width={800}
                height={800}
                priority
                className="relative z-10 h-auto max-h-[430px] w-full max-w-[470px] object-contain drop-shadow-[0_22px_35px_rgba(0,0,0,0.45)] md:max-h-[490px]"
              />
              <span className="absolute bottom-5 left-5 z-20 rounded-full border border-[#b08a58]/50 bg-[#202421]/90 px-4 py-2 text-[10px] font-semibold tracking-[0.2em] text-[#d6b783] backdrop-blur sm:text-xs">
                THE ART OF THE ENTRANCE
              </span>
            </div>

            <div className="relative order-1 flex flex-col items-start justify-center px-6 pb-2 pt-12 text-right sm:px-10 sm:pt-14 md:order-2 md:px-12 md:py-14 lg:px-16">
              <div className="mb-6 flex items-center gap-3 text-xs font-bold tracking-[0.22em] text-[#c6a575] sm:text-sm">
                <span className="h-px w-9 bg-[#b08a58]" />
                عبيد للتجارة
              </div>

              <p className="mb-4 text-xs font-medium tracking-widest text-[#b9aa91] sm:text-sm">
                توقيع من الفخامة يبدأ من المدخل
              </p>

              <h1 className="max-w-xl text-3xl font-black leading-[1.5] text-[#f4eee3] sm:text-4xl lg:text-5xl">
                أبواب تجمع بين
                <span className="block text-[#c6a575]">القوة والجمال</span>
              </h1>

              <p className="mt-5 max-w-lg text-sm leading-8 text-[#c5c0b5] sm:text-base">
                اختار باب يليق بتفاصيل منزلك، ويجمع بين التصميم الأنيق والإحساس بالأمان.
              </p>

              <Link
                href="#products"
                className="mt-8 inline-flex min-h-12 items-center justify-center gap-3 rounded-full border border-[#c6a575] bg-[#b08a58] px-7 py-3 text-sm font-bold text-[#202421] shadow-lg transition-all hover:bg-[#d0b184] sm:px-9"
              >
                اكتشف مجموعتنا
                <span aria-hidden="true">←</span>
              </Link>

              <div className="mt-9 flex items-center gap-3 text-xs font-medium text-[#b9aa91]">
                <span className="h-px w-10 bg-[#b08a58]" />
                تصميم يعبّر عن ذوقك
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="products" className="mx-auto max-w-7xl px-4 pb-16">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[var(--accent)]">تسوق الآن</p>
            <h2 className="mt-1 text-2xl font-black">منتجاتنا</h2>
          </div>
          <p className="text-sm text-muted">
            {filteredProducts.length} منتج
          </p>
        </div>

        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="ابحث عن منتج..."
          aria-label="ابحث عن منتج"
          className="mb-5 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 outline-none focus:border-primary"
        />

        <div id="categories" className="mb-7 flex gap-2 overflow-x-auto pb-2">
          <button
            onClick={() => setSelectedCategory(null)}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold ${
              selectedCategory === null
                ? "bg-primary text-white"
                : "border border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            الكل
          </button>

          {categories.map((category) => (
            <button
              key={category.id}
              onClick={() => setSelectedCategory(category.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold ${
                selectedCategory === category.id
                  ? "bg-primary text-white"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>

        {loading && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4" aria-label="جارٍ تحميل المنتجات">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((item) => (
              <div key={item} className="overflow-hidden rounded-[1.35rem] border border-[var(--border)] bg-[var(--surface)] p-2">
                <div className="ebaiddor-skeleton aspect-square rounded-xl" />
                <div className="ebaiddor-skeleton mt-3 h-4 w-4/5 rounded" />
                <div className="ebaiddor-skeleton mt-2 h-4 w-2/5 rounded" />
                <div className="ebaiddor-skeleton mt-3 h-10 rounded-lg" />
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl bg-[var(--surface)] p-6 text-center">
            <p className="text-[var(--accent)]">{error}</p>
            <button
              type="button"
              onClick={() => {
                setRecoveryAttempt(0);
                startTransition(() => router.refresh());
              }}
              className="mt-4 rounded-xl bg-primary px-5 py-3 font-bold text-white"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {!loading && !error && !isFiltering && !productsLoadError && filteredProducts.length === 0 && (
          <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-5 py-16 text-center">
            <p className="text-4xl">🛍️</p>
            <h3 className="mt-4 text-lg font-bold">مفيش منتجات ظاهرة حاليًا</h3>
            <p className="mt-2 text-sm text-muted">
              جرّب البحث بكلمة تانية أو ارجع لكل التصنيفات.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
          {!loading && !error && filteredProducts.map((product) => {
            const photo = imageSource(product.image_url);

            return (
              <article
                key={product.id}
                className="group overflow-hidden rounded-[1.35rem] border border-[var(--border)] bg-[var(--surface)] shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-[#b08a58]/70 hover:shadow-xl"
              >
                <Link href={buildProductPath(product, categories)} aria-label={`عرض ${product.name}`} className="relative block aspect-square overflow-hidden bg-[#e5dfd3] dark:bg-[#303632]">
                  {photo ? (
                    <Image
                      src={photo}
                      alt={product.name}
                      fill
                      unoptimized
                      sizes="(max-width: 640px) 50vw, 25vw"
                      className="object-contain p-3 transition-transform duration-700 hover:scale-105 sm:p-4"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-5xl text-[#a98759]">
                      ◇
                    </div>
                  )}
                  {getDiscountPercent(product.price, product.compare_at_price) !== null && (
                    <span className="absolute right-3 top-3 z-10 rounded-full bg-[#a64f35] px-3 py-2 text-xs font-black text-white shadow-lg">
                      خصم {getDiscountPercent(product.price, product.compare_at_price)}%
                    </span>
                  )}
                  <span className="absolute bottom-3 left-3 rounded-full border border-[#c6a575]/50 bg-[#202421]/90 px-3 py-2 text-[10px] font-bold text-[#f4eee3] opacity-100 backdrop-blur sm:opacity-0 sm:transition sm:group-hover:opacity-100">عرض التفاصيل</span>
                </Link>

                <div className="border-t border-[var(--border)] p-3 sm:p-4">
                  <h3 className="line-clamp-2 min-h-12 text-sm font-bold leading-7 transition-colors group-hover:text-[#a98759]">
                    <Link href={buildProductPath(product, categories)} className="transition-colors hover:text-primary">{product.name}</Link>
                  </h3>

                  <ProductPrice
                    price={product.price}
                    compareAtPrice={product.compare_at_price}
                    formatMoney={money}
                  />

                  <p className={`mt-2 text-xs font-bold ${
                    product.total_stock_quantity > 0
                      ? "text-[#874d39] dark:text-[#c4a16c]"
                      : "text-[#a64f35] dark:text-[#d98b70]"
                  }`}>
                    {product.total_stock_quantity > 0
                      ? `المتاح: ${product.total_stock_quantity} قطع`
                      : "نفد المخزون"}
                  </p>

                  <button
                    onClick={() => addToCart(product)}
                    disabled={loadingProductIds.includes(product.id)}
                    className="mt-4 w-full rounded-xl border border-[#b08a58] bg-[#292e2b] px-2 py-3 text-sm font-bold text-[#f4eee3] shadow-sm transition-all hover:bg-[#b08a58] hover:text-[#202421] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#b08a58] dark:text-[#202421] dark:hover:bg-[#d0b184]"
                  >
                    {loadingProductIds.includes(product.id) ? "جاري التحميل..." : "أضف للسلة"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {isLoadingMore && (
          <p className="py-6 text-center text-sm text-muted" role="status">
            جاري تحميل المزيد من المنتجات...
          </p>
        )}

        {productsLoadError && (
          <div className="py-6 text-center" role="alert">
            <p className="text-sm text-muted">{productsLoadError}</p>
            <button
              type="button"
              onClick={() => void loadMoreProducts()}
              className="mt-3 rounded-xl bg-primary px-5 py-3 font-bold text-white"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {!hasMore && products.length > 0 && (
          <p className="py-6 text-center text-sm text-muted">
            وصلت إلى نهاية المنتجات.
          </p>
        )}

        {hasMore && <div ref={sentinelRef} className="h-2" aria-hidden="true" />}
      </section>

      {variantProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="اختيار مواصفات المنتج"
            className="w-full max-w-md rounded-3xl bg-[var(--surface)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-black">
                {variantProduct.category_id === 1 ? "اختار اتجاه فتح الباب" : "اختار المواصفات"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setVariantProduct(null);
                  setVariants([]);
                  setSelectedVariantId(null);
                }}
                className="rounded-lg px-3 py-1 text-xl"
                aria-label="إغلاق"
              >
                ×
              </button>
            </div>

            <p className="mt-2 text-sm text-muted">{variantProduct.name}</p>

            <div className="mt-5 space-y-3">
              {variantProduct.category_id === 1
                ? (["يمين", "شمال"] as const).map((direction) => {
                    const variant = variants.find(
                      (item) => item.attributes["الاتجاه"] === direction
                    );
                    const available = Boolean(
                      variant && variant.is_active && variant.stock_quantity > 0
                    );

                    return (
                      <label
                        key={direction}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                          !available
                            ? "cursor-not-allowed opacity-50"
                            : selectedVariantId === variant?.id
                              ? "cursor-pointer border-primary bg-[var(--background)]"
                              : "cursor-pointer border-[var(--border)]"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="product-variant"
                            checked={Boolean(variant && selectedVariantId === variant.id)}
                            disabled={!available}
                            onChange={() => {
                              if (variant) setSelectedVariantId(variant.id);
                            }}
                          />
                          <span>
                            <span className="block font-bold">الاتجاه: {direction}</span>
                            <span className="mt-1 block text-xs text-muted">
                              {available
                                ? "متاح"
                                : "غير متاح حاليًا"}
                            </span>
                          </span>
                        </span>
                        <span className="text-sm font-bold text-primary">
                          {money(variant?.price_override ?? variantProduct.price)}
                        </span>
                      </label>
                    );
                  })
                : variants.map((variant) => (
                    <label
                      key={variant.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        variant.stock_quantity < 1
                          ? "cursor-not-allowed opacity-50"
                          : `cursor-pointer ${
                              selectedVariantId === variant.id
                                ? "border-primary bg-[var(--background)]"
                                : "border-[var(--border)]"
                            }`
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="product-variant"
                          checked={selectedVariantId === variant.id}
                          disabled={variant.stock_quantity < 1}
                          onChange={() => setSelectedVariantId(variant.id)}
                        />
                        <span>
                          <span className="block font-bold">
                            {Object.entries(variant.attributes)
                              .map(([name, value]) => `${name}: ${value}`)
                              .join(" / ")}
                          </span>
                          <span className="mt-1 block text-xs text-muted">
                            {variant.stock_quantity > 0
                              ? "متاح"
                              : "غير متاح حاليًا"}
                          </span>
                        </span>
                      </span>
                      <span className="text-sm font-bold text-primary">
                        {money(variant.price_override ?? variantProduct.price)}
                      </span>
                    </label>
                  ))}
            </div>

            <button
              type="button"
              onClick={confirmVariant}
              disabled={
                !selectedVariantId ||
                !variants.some(
                  (item) =>
                    item.id === selectedVariantId &&
                    item.is_active &&
                    item.stock_quantity > 0
                )
              }
              className="mt-5 w-full rounded-xl bg-primary px-4 py-3 font-bold text-white disabled:opacity-50"
            >
              أضف الاختيار للسلة
            </button>
          </div>
        </div>
      )}

      <footer className="relative mt-10 overflow-hidden border-t border-[#b08a58]/40 bg-[#202421] px-4 py-10 text-center text-[#f4eee3] sm:py-12">
        <div className="pointer-events-none absolute -bottom-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full border border-[#b08a58]/15" />
        <div className="relative mx-auto flex max-w-7xl flex-col items-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#b08a58]/50 bg-[#292e2b] shadow-lg">
            <Image
              src="/ebaiddor-mark.svg"
              alt=""
              width={44}
              height={44}
              aria-hidden="true"
              className="h-11 w-11 object-contain"
            />
          </div>
          <p className="mt-4 text-2xl font-black tracking-tight">عبيد للتجارة</p>
          <p className="mt-1.5 text-[10px] font-semibold tracking-[0.28em] text-[#c6a575]">
            EBAID TRADING
          </p>
          <p className="mt-2 text-[10px] font-bold tracking-[0.28em] text-[#c6a575] sm:text-xs">
            أكثر من مجرد مدخل
          </p>
          <p className="mt-4 max-w-md text-sm leading-7 text-[#c5c0b5]">
            لأن مدخل منزلك يستحق تصميمًا يجمع بين الأناقة والقوة.
          </p>
          <div className="my-7 h-px w-full max-w-xs bg-gradient-to-r from-transparent via-[#b08a58]/60 to-transparent" />
          <nav aria-label="روابط السياسات" className="mb-5 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-[#d8c7ad]">
            <Link href="/privacy-policy" className="transition-colors hover:text-white">سياسة الخصوصية</Link>
            <Link href="/return-policy" className="transition-colors hover:text-white">سياسة الإرجاع والاستبدال</Link>
          </nav>
          <p className="text-xs text-[#b9aa91]">
            © 2026 عبيد للتجارة — جميع الحقوق محفوظة
          </p>
        </div>
      </footer>
    </main>
  );
}
