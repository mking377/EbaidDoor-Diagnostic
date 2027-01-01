"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { getAccessToken } from "@/lib/auth";
import SiteHeader from "@/components/SiteHeader";
import { useFeedback } from "@/components/FeedbackProvider";
import { fetchAccountCartLines } from "@/lib/account-cart";
import { buildProductPath } from "@/lib/product-url";
import ProductPrice, { getDiscountPercent } from "@/components/ProductPrice";
import {
  loadGuestCart,
  saveGuestCart,
  getGuestCartCount,
  type GuestCartItem,
} from "@/lib/cart";

type ProductImage = {
  id: number;
  url: string;
  alt_text?: string | null;
  is_primary: boolean;
  sort_order: number;
};

type Product = {
  id: number;
  category_id?: number | null;
  name: string;
  description?: string | null;
  price: number;
  compare_at_price?: number | null;
  stock_quantity: number;
  total_stock_quantity: number;
  image_url?: string | null;
  images?: ProductImage[];
  is_active: boolean;
};

type RelatedCategory = {
  id: number;
  name: string;
  parent_id: number | null;
};

type ProductVariant = {
  id: number;
  sku: string;
  attributes: Record<string, string>;
  price_override: number | null;
  stock_quantity: number;
  is_active: boolean;
};

function imageSource(path?: string | null) {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  return `/backend-api${path.startsWith("/") ? path : `/${path}`}`;
}

function money(amount: number) {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 2,
  }).format(amount / 100);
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

function subscribeAuthState(callback: () => void) {
  window.addEventListener("ebaiddor-auth-state-change", callback);
  window.addEventListener("storage", callback);

  return () => {
    window.removeEventListener("ebaiddor-auth-state-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getAuthSnapshot() {
  return Boolean(getAccessToken());
}

function getAuthServerSnapshot() {
  return false;
}

export default function ProductDetailsClient({
  initialProduct,
  initialVariants,
  requestedSlug,
  initialRelatedProducts,
  categories,
}: {
  initialProduct: Product;
  initialVariants: ProductVariant[];
  requestedSlug: string[];
  initialRelatedProducts: Product[];
  categories: RelatedCategory[];
}) {
  const router = useRouter();
  const { notify } = useFeedback();

  const [product] = useState<Product | null>(initialProduct);
  const isArmoredDoor = initialProduct.category_id === 1;
  const [variants] = useState<ProductVariant[]>(() =>
    initialVariants.filter(
      (item) => item.is_active && (isArmoredDoor || item.stock_quantity > 0),
    ),
  );
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(() => {
    if (isArmoredDoor) return null;
    const first = initialVariants.find(
      (item) => item.is_active && item.stock_quantity > 0,
    );
    return first?.id ?? null;
  });
  const [selectedImage, setSelectedImage] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [loading] = useState(false);
  const [adding, setAdding] = useState(false);
  const isLoggedIn = useSyncExternalStore(
    subscribeAuthState,
    getAuthSnapshot,
    getAuthServerSnapshot,
  );
  const guestCartCount = useSyncExternalStore(
    subscribeGuestCart,
    getGuestCartSnapshot,
    getGuestCartServerSnapshot,
  );
  const [accountCartCount, setAccountCartCount] = useState(0);
  const cartCount = isLoggedIn ? accountCartCount : guestCartCount;

useEffect(() => {
    if (!product) return;
    const currentProduct = product;

    let active = true;

    async function updateCanonicalUrl() {
      try {
        const fetchCategoryList = async (parentId?: number) => {
          const url = parentId === undefined
            ? "/backend-api/categories"
            : `/backend-api/categories?parent_id=${parentId}`;

          const response = await fetch(url, { cache: "no-store" });
          if (!response.ok) {
            throw new Error(`Categories API returned ${response.status}`);
          }

          const data = await response.json();
          const items = Array.isArray(data)
            ? data
            : Array.isArray(data?.items)
              ? data.items
              : [];

          return items as {
            id: number;
            name: string;
            parent_id: number | null;
          }[];
        };

        const categories = await fetchCategoryList();
        let frontier = categories;

        while (frontier.length > 0) {
          const childLists = await Promise.all(
            frontier.map((item) => fetchCategoryList(item.id)),
          );
          const children = childLists.flat();
          if (children.length === 0) break;
          categories.push(...children);
          frontier = children;
        }

        if (!active) return;

        const canonicalPath = buildProductPath(
          {
            id: currentProduct.id,
            name: currentProduct.name,
            category_id: currentProduct.category_id ?? null,
          },
          categories,
        );

        if (requestedSlug.join("/") !== canonicalPath.slice("/products/".length)) {
          router.replace(canonicalPath);
        }
      } catch {
        // Keep the current URL if categories cannot be loaded.
      }
    }

    updateCanonicalUrl();
    return () => { active = false; };
  }, [product, requestedSlug, router]);


  const gallery = useMemo(() => {
    if (!product) return [];

    const uploaded = [...(product.images || [])]
      .sort(
        (a, b) =>
          Number(b.is_primary) - Number(a.is_primary) ||
          a.sort_order - b.sort_order,
      )
      .map((item) => ({
        src: imageSource(item.url),
        alt: item.alt_text || product.name,
        id: `image-${item.id}`,
      }))
      .filter(
        (item): item is { src: string; alt: string; id: string } =>
          Boolean(item.src),
      );

    if (uploaded.length) return uploaded;

    const fallback = imageSource(product.image_url);
    return fallback
      ? [{ src: fallback, alt: product.name, id: "cover" }]
      : [];
  }, [product]);

  const selectedVariant =
    variants.find((item) => item.id === selectedVariantId) || null;

  const availableStock = isArmoredDoor
    ? selectedVariant?.stock_quantity || 0
    : variants.length
      ? selectedVariant?.stock_quantity || 0
      : product?.stock_quantity || 0;

  const currentPrice =
    selectedVariant?.price_override ?? product?.price ?? 0;

  const hasVariantSpecificPrice =
    selectedVariant?.price_override != null &&
    selectedVariant.price_override !== product?.price;

  const compareAtPrice = hasVariantSpecificPrice
    ? null
    : product?.compare_at_price;

  const discountPercent = getDiscountPercent(currentPrice, compareAtPrice);

  async function addToCart() {
    if (!product || availableStock < 1 || (isArmoredDoor && !selectedVariant)) return;

    setAdding(true);
    try {
      const token = getAccessToken();

      if (token) {
        const response = await fetch("/backend-api/cart/items", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...(selectedVariant
              ? { variant_id: selectedVariant.id }
              : { product_id: product.id }),
            quantity: 1,
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || "تعذرت إضافة المنتج للسلة.");
        }

        try {
          const accountCart = await fetchAccountCartLines();
          setAccountCartCount(
            getGuestCartCount(accountCart.map((line) => line.item)),
          );
        } catch {
          // لا نعتبر فشل تحديث العدّاد فشلًا في إضافة المنتج.
        }
      } else {
        const target: GuestCartItem = selectedVariant
          ? {
              key: `variant:${selectedVariant.id}`,
              variant_id: selectedVariant.id,
              parent_product_id: product.id,
              quantity: 1,
            }
          : {
              key: `product:${product.id}`,
              product_id: product.id,
              quantity: 1,
            };

        const cart = loadGuestCart();
        const existing = cart.find((item) => item.key === target.key);

        const next = existing
          ? cart.map((item) =>
              item.key === target.key
                ? {
                    ...item,
                    quantity: Math.min(item.quantity + 1, availableStock),
                  }
                : item,
            )
          : [...cart, target];

        saveGuestCart(next);
      }

      notify("success", "تمت إضافة المنتج إلى السلة بنجاح.");
    } catch {
      notify("error", "تعذرت إضافة المنتج إلى السلة. حاول مرة أخرى.");
    } finally {
      setAdding(false);
    }
  }

  const changeImage = useCallback((direction: number) => {
    if (!gallery.length) return;
    setSelectedImage(
      (current) => (current + direction + gallery.length) % gallery.length,
    );
  }, [gallery.length]);

  useEffect(() => {
    if (!lightbox) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setLightbox(false);
      if (event.key === "ArrowRight") changeImage(-1);
      if (event.key === "ArrowLeft") changeImage(1);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox, changeImage]);

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center text-muted">
        جاري تحميل تفاصيل المنتج...
      </main>
    );
  }


  if (!product) return null;

  return (
    <main className="min-h-screen overflow-hidden bg-[var(--background)] pb-20">
      <SiteHeader cartCount={cartCount} />

      <div className="mx-auto max-w-7xl px-4 pb-8 pt-7 sm:pt-10">
        <div className="mb-8 flex items-center gap-2 text-xs font-medium text-muted sm:text-sm">
          <Link href="/" className="hover:text-primary">الرئيسية</Link>
          <span>/</span>
          <span className="font-bold text-[var(--foreground)]">{product.name}</span>
        </div>

        <div className="grid items-start gap-7 lg:grid-cols-[1.12fr_0.88fr] lg:gap-10">
          <section className="product-detail-enter min-w-0">
            <div className="product-gallery-enter group relative aspect-[4/5] overflow-hidden rounded-[2rem] border border-[var(--brass)]/30 bg-[radial-gradient(ellipse_at_top,rgba(176,138,88,0.13),transparent_65%),var(--surface)] shadow-[0_28px_80px_rgba(0,0,0,0.12)] sm:aspect-[5/4] lg:aspect-[4/5]">
              {gallery.length ? (
                <>
                  <button
                    type="button"
                    onClick={() => setLightbox(true)}
                    className="absolute inset-0 z-10 cursor-zoom-in"
                    aria-label="تكبير الصورة"
                  >
                    <Image
                      src={gallery[selectedImage]?.src || gallery[0].src}
                      alt={gallery[selectedImage]?.alt || product.name}
                      fill
                      priority
                      unoptimized
                      sizes="(max-width: 1024px) 100vw, 55vw"
                      className="object-contain p-5 transition-transform duration-1000 ease-out group-hover:scale-[1.045] sm:p-8"
                    />
                  </button>

                  {discountPercent !== null && (
                    <span className="absolute right-4 top-4 z-30 rounded-full bg-[#a64f35] px-4 py-2 text-sm font-black text-white shadow-xl">
                      خصم {discountPercent}%
                    </span>
                  )}

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between bg-gradient-to-t from-black/45 to-transparent px-5 pb-5 pt-14 text-xs font-bold text-white">
                    <span>عرض فاخر بتفاصيل المنتج</span>
                    <span>{selectedImage + 1} / {gallery.length}</span>
                  </div>

                  {gallery.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => changeImage(-1)}
                        aria-label="الصورة السابقة"
                        className="absolute right-3 top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/35 text-xl text-white backdrop-blur"
                      >
                        ›
                      </button>
                      <button
                        type="button"
                        onClick={() => changeImage(1)}
                        aria-label="الصورة التالية"
                        className="absolute left-3 top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/35 text-xl text-white backdrop-blur"
                      >
                        ‹
                      </button>
                    </>
                  )}
                </>
              ) : (
                <div className="grid h-full place-items-center text-6xl text-muted">◇</div>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="mt-4 flex gap-3 overflow-x-auto pb-2" aria-label="صور المنتج">
                {gallery.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedImage(index)}
                    aria-label={`عرض الصورة ${index + 1}`}
                    aria-pressed={selectedImage === index}
                    className={`relative h-24 w-20 shrink-0 overflow-hidden rounded-2xl border-2 bg-[var(--surface)] transition-all duration-300 hover:-translate-y-1 hover:shadow-lg sm:h-28 sm:w-24 ${
                      selectedImage === index
                        ? "border-primary shadow-lg"
                        : "border-[var(--border)] opacity-70 hover:opacity-100"
                    }`}
                  >
                    <Image
                      src={item.src}
                      alt={item.alt}
                      fill
                      unoptimized
                      sizes="96px"
                      className="object-contain p-1 transition-transform duration-500 hover:scale-110"
                    />
                  </button>
                ))}
              </div>
            )}

            <div className="mt-5 flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
              <span className="font-bold">صور المنتج</span>
              <span className="text-muted">
                {gallery.length} {gallery.length === 1 ? "صورة" : "صور"} عالية الجودة
              </span>
            </div>
          </section>

          <section className="product-detail-enter product-detail-delay-1 rounded-[2rem] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] sm:p-7 lg:sticky lg:top-28 lg:self-start">
            <p className="inline-flex rounded-full border border-[var(--brass)]/40 bg-[var(--brass)]/10 px-4 py-2 text-[10px] font-black tracking-[0.2em] text-primary">
              مجموعة عبيد للتجارة
            </p>
            <h1 className="mt-5 text-3xl font-black leading-[1.35] tracking-tight sm:text-4xl">
              {product.name}
            </h1>

            <ProductPrice
              price={currentPrice}
              compareAtPrice={compareAtPrice}
              formatMoney={money}
              priceClassName="text-3xl font-black tracking-tight text-primary transition-all duration-300"
            />

            <div className="my-7 h-px bg-[var(--border)]" />

            {product.description && (
              <div className="mb-7">
                <h2 className="mb-2 text-sm font-black">تفاصيل المنتج</h2>
                <p className="whitespace-pre-wrap leading-8 text-muted">
                  {product.description}
                </p>
              </div>
            )}

            {(isArmoredDoor || variants.length > 0) && (
              <div className="mb-6">
                <h2 className="mb-3 text-sm font-black">
                  {isArmoredDoor ? "اختار اتجاه فتح الباب" : "اختار المواصفات المتاحة"}
                </h2>
                {isArmoredDoor ? (
                  <div className="grid gap-2">
                    {(["يمين", "شمال"] as const).map((direction) => {
                      const variant = variants.find(
                        (item) => item.attributes?.["الاتجاه"] === direction
                      );
                      const unavailable = !variant || variant.stock_quantity < 1;

                      return (
                        <button
                          key={direction}
                          type="button"
                          disabled={unavailable}
                          onClick={() => {
                            if (variant) setSelectedVariantId(variant.id);
                          }}
                          className={`flex items-center justify-between rounded-2xl border p-4 text-right transition-all duration-300 ${
                            unavailable
                              ? "cursor-not-allowed border-[var(--border)] bg-[var(--surface)] opacity-50"
                              : `hover:-translate-y-0.5 hover:border-[var(--brass)]/70 hover:shadow-md ${
                                  selectedVariantId === variant.id
                                    ? "border-[var(--brass)] bg-[var(--brass)]/10 shadow-md ring-1 ring-[var(--brass)]"
                                    : "border-[var(--border)] bg-[var(--surface)]"
                                }`
                          }`}
                        >
                          <span className="font-bold">الاتجاه: {direction}</span>
                          <span className={`text-sm font-black ${unavailable ? "text-muted" : "text-primary"}`}>
                            {unavailable
                              ? "غير متاح حاليًا"
                              : money(variant!.price_override ?? product.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : variants.length > 0 ? (
                  <div className="grid gap-2">
                    {variants.map((variant) => {
                      const unavailable = variant.stock_quantity < 1;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          disabled={unavailable}
                          onClick={() => setSelectedVariantId(variant.id)}
                          className={`flex items-center justify-between rounded-2xl border p-4 text-right transition-all duration-300 ${
                            unavailable
                              ? "cursor-not-allowed border-[var(--border)] bg-[var(--surface)] opacity-50"
                              : `hover:-translate-y-0.5 hover:border-[var(--brass)]/70 hover:shadow-md ${
                                  selectedVariantId === variant.id
                                    ? "border-[var(--brass)] bg-[var(--brass)]/10 shadow-md ring-1 ring-[var(--brass)]"
                                    : "border-[var(--border)] bg-[var(--surface)]"
                                }`
                          }`}
                        >
                          <span className="font-bold">
                            {Object.entries(variant.attributes || {})
                              .map(([key, value]) => `${key}: ${value}`)
                              .join(" • ") || variant.sku}
                          </span>
                          <span className={`text-sm font-black ${unavailable ? "text-muted" : "text-primary"}`}>
                            {unavailable ? "غير متاح حاليًا" : money(variant.price_override ?? product.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-xl border border-[var(--border)] p-3 text-sm text-muted">
                    لا توجد مواصفات متاحة لهذا المنتج حاليًا.
                  </p>
                )}
              </div>
            )}

            <div className="mb-6 flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4">
              <span className="text-sm font-bold">حالة التوفر</span>
              <span className={`text-sm font-black ${
                (product.total_stock_quantity ?? product.stock_quantity) > 0
                  ? "text-primary"
                  : "text-[var(--accent)]"
              }`}>
                {(product.total_stock_quantity ?? product.stock_quantity) > 0
                  ? `متاح ${product.total_stock_quantity ?? product.stock_quantity} قطع`
                  : "غير متوفر حاليًا"}
              </span>
            </div>

            <button
              type="button"
              onClick={addToCart}
              disabled={adding || availableStock < 1 || (isArmoredDoor && !selectedVariant)}
              className={`w-full rounded-2xl border border-[var(--brass)]/40 bg-primary px-6 py-4 text-base font-black text-white shadow-[0_12px_30px_rgba(0,0,0,0.16)] transition duration-300 hover:-translate-y-1 hover:brightness-110 hover:shadow-[0_18px_38px_rgba(0,0,0,0.2)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 ${adding ? "scale-[0.99] brightness-90" : ""}`}
            >
              {adding ? "جاري الإضافة..." : "أضف إلى السلة"}
            </button>


            <p className="mt-5 text-center text-xs leading-6 text-muted">
              تفاصيل التوصيل وتكلفته يتم الاتفاق عليها معك بعد تأكيد الطلب.
            </p>
            <Link href="/" className="mt-6 inline-flex text-sm font-bold text-muted transition hover:text-primary">
              ← الرجوع إلى المنتجات
            </Link>
          </section>
        </div>

      {initialRelatedProducts.length > 0 && (
        <section className="mt-12 border-t border-[var(--border)] pt-9">
          <div className="mb-6 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold tracking-widest text-primary">EBAIDDOOR COLLECTION</p>
              <h2 className="mt-2 text-2xl font-black">منتجات ذات صلة</h2>
              <p className="mt-1 text-sm text-muted">اكتشف منتجات أخرى من نفس التصنيف.</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
            {initialRelatedProducts.map((relatedProduct) => {
              const photo = imageSource(relatedProduct.image_url);

              return (
                <article
                  key={relatedProduct.id}
                  className="group overflow-hidden rounded-[1.35rem] border border-[var(--border)] bg-[var(--surface)] shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-[#b08a58]/70 hover:shadow-xl"
                >
                  <Link
                    href={buildProductPath({ ...relatedProduct, category_id: relatedProduct.category_id ?? null }, categories)}
                    aria-label={`عرض ${relatedProduct.name}`}
                    className="relative block aspect-square overflow-hidden bg-[#e5dfd3] dark:bg-[#303632]"
                  >
                    {photo ? (
                      <Image
                        src={photo}
                        alt={relatedProduct.name}
                        fill
                        unoptimized
                        sizes="(max-width: 640px) 50vw, 25vw"
                        className="object-contain p-3 transition-transform duration-700 group-hover:scale-105 sm:p-4"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-5xl text-[#a98759]">◇</div>
                    )}
                    {getDiscountPercent(relatedProduct.price, relatedProduct.compare_at_price) !== null && (
                      <span className="absolute right-3 top-3 z-10 rounded-full bg-[#a64f35] px-3 py-2 text-[10px] font-black text-white shadow-lg">
                        خصم {getDiscountPercent(relatedProduct.price, relatedProduct.compare_at_price)}%
                      </span>
                    )}
                  </Link>

                  <div className="border-t border-[var(--border)] p-3 sm:p-4">
                    <h3 className="line-clamp-2 min-h-12 text-sm font-bold leading-7">
                      <Link
                        href={buildProductPath({ ...relatedProduct, category_id: relatedProduct.category_id ?? null }, categories)}
                        className="transition-colors hover:text-primary"
                      >
                        {relatedProduct.name}
                      </Link>
                    </h3>
                    <ProductPrice
                      price={relatedProduct.price}
                      compareAtPrice={relatedProduct.compare_at_price}
                      formatMoney={money}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      </div>

      {lightbox && gallery.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="عرض صورة المنتج"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/95 p-3 sm:p-8"
          onClick={() => setLightbox(false)}
        >
          <button
            type="button"
            onClick={() => setLightbox(false)}
            aria-label="إغلاق"
            className="absolute right-5 top-5 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-2xl text-white"
          >
            ×
          </button>

          {gallery.length > 1 && (
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); changeImage(-1); }}
              aria-label="الصورة السابقة"
              className="absolute right-3 z-10 grid h-12 w-12 place-items-center rounded-full bg-white/15 text-2xl text-white sm:right-8"
            >
              ›
            </button>
          )}

          <div
            className="relative h-[82vh] w-full max-w-5xl"
            onClick={(event) => event.stopPropagation()}
          >
            <Image
              src={gallery[selectedImage].src}
              alt={gallery[selectedImage].alt}
              fill
              unoptimized
              sizes="100vw"
              className="object-contain"
            />
          </div>

          {gallery.length > 1 && (
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); changeImage(1); }}
              aria-label="الصورة التالية"
              className="absolute left-3 z-10 grid h-12 w-12 place-items-center rounded-full bg-white/15 text-2xl text-white sm:left-8"
            >
              ‹
            </button>
          )}

          <span className="absolute bottom-5 text-sm font-bold text-white">
            {selectedImage + 1} / {gallery.length}
          </span>
        </div>
      )}
    </main>
  );
}
