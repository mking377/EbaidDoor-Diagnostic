import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ProductDetailsClient from "../ProductDetailsClient";
import { buildProductPath } from "@/lib/product-url";

type Product = {
  id: number;
  category_id: number;
  name: string;
  sku: string;
  currency: string;
  description?: string | null;
  price: number;
  compare_at_price?: number | null;
  stock_quantity: number;
  total_stock_quantity: number;
  image_url?: string | null;
  images?: {
    id: number;
    url: string;
    alt_text?: string | null;
    is_primary: boolean;
    sort_order: number;
  }[];
  is_active: boolean;
};

type Category = {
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

function getProductId(slug: string[]): number {
  const lastPart = slug.at(-1) || "";
  const legacyId =
    slug.length === 1 && /^\d+$/.test(lastPart)
      ? Number(lastPart)
      : null;
  const match = lastPart.match(/-(\d+)$/);
  return legacyId ?? (match ? Number(match[1]) : 0);
}

const getProduct = cache(async (productId: number): Promise<Product | null> => {
  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");
  if (!backend) {
    throw new Error("BACKEND_URL is not configured");
  }

  const response = await fetch(`${backend}/products/${productId}`, {
    cache: "no-store",
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Product API returned ${response.status}`);
  }

  return (await response.json()) as Product;
});


const getCategories = cache(async (): Promise<Category[]> => {
  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");
  if (!backend) throw new Error("BACKEND_URL is not configured");

  const fetchList = async (parentId?: number): Promise<Category[]> => {
    const url = parentId === undefined
      ? `${backend}/categories`
      : `${backend}/categories?parent_id=${parentId}`;

    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Categories API returned ${response.status}`);
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      throw new Error("Invalid categories API response");
    }

    return data as Category[];
  };

  const all = await fetchList();
  const visited = new Set(all.map((category) => category.id));
  let frontier = all;

  while (frontier.length > 0) {
    const childLists = await Promise.all(
      frontier.map((category) => fetchList(category.id)),
    );
    const children = childLists.flat().filter((category) => {
      if (visited.has(category.id)) return false;
      visited.add(category.id);
      return true;
    });

    if (children.length === 0) break;
    all.push(...children);
    frontier = children;
  }

  return all;
});

function getProductSchemaImage(product: Product): string | undefined {
  const images = [...(product.images ?? [])].sort(
    (a, b) =>
      Number(b.is_primary) - Number(a.is_primary) ||
      a.sort_order - b.sort_order,
  );

  const imagePath = images[0]?.url || product.image_url;
  if (!imagePath) return undefined;

  if (/^https?:\/\//i.test(imagePath)) return imagePath;

  const configured = process.env.SITE_URL?.trim();
  if (!configured) return undefined;

  try {
    const siteUrl = new URL(configured);
    if (siteUrl.protocol !== "https:" && siteUrl.protocol !== "http:") {
      return undefined;
    }

    const path = `/backend-api${imagePath.startsWith("/") ? imagePath : `/${imagePath}`}`;
    return new URL(path, siteUrl.origin).toString();
  } catch {
    return undefined;
  }
}


function getSiteUrl(): URL | null {
  const configured = process.env.SITE_URL?.trim();

  if (!configured) {
    return process.env.NODE_ENV === "production"
      ? null
      : new URL("http://localhost:3000");
  }

  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return new URL(url.origin);
  } catch {
    return null;
  }
}

function buildBreadcrumbSchema(
  product: Product,
  categories: Category[],
) {
  const siteUrl = getSiteUrl();
  if (!siteUrl) return null;

  const productUrl = new URL(
    buildProductPath(product, categories),
    siteUrl,
  ).toString();

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "الرئيسية",
        item: siteUrl.toString(),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: product.name,
        item: productUrl,
      },
    ],
  };
}

function buildProductSchema(product: Product, variants: ProductVariant[]) {
  const activeVariants = variants.filter((variant) => variant.is_active);
  const variantPrices = activeVariants
    .map((variant) => variant.price_override ?? product.price)
    .filter((price) => Number.isFinite(price) && price > 0);

  const hasVariantOffers = variantPrices.length > 0;
  const inStock = product.total_stock_quantity > 0;

  const priceCurrency = /^[A-Z]{3}$/.test(product.currency)
    ? product.currency
    : "EGP";

  const toEgp = (amount: number) => Number((amount / 100).toFixed(2));

  const offers = hasVariantOffers
    ? {
        "@type": "AggregateOffer",
        priceCurrency,
        lowPrice: toEgp(Math.min(...variantPrices)),
        highPrice: toEgp(Math.max(...variantPrices)),
        offerCount: variantPrices.length,
        availability: `https://schema.org/${inStock ? "InStock" : "OutOfStock"}`,
      }
    : {
        "@type": "Offer",
        priceCurrency,
        price: toEgp(product.price),
        availability: `https://schema.org/${inStock ? "InStock" : "OutOfStock"}`,
      };

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description:
      product.description?.trim() ||
      `تعرّف على ${product.name} من عبيد للتجارة، واكتشف تفاصيل المنتج ومواصفاته.`,
    sku: product.sku,
    brand: {
      "@type": "Brand",
      name: "عبيد للتجارة",
    },
    ...(getProductSchemaImage(product)
      ? { image: getProductSchemaImage(product) }
      : {}),
    offers,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}): Promise<Metadata> {
  const { slug = [] } = await params;
  const productId = getProductId(slug);

  if (!Number.isInteger(productId) || productId <= 0) {
    return { title: "المنتج غير موجود" };
  }

  const product = await getProduct(productId);
  if (!product) return { title: "المنتج غير موجود" };

  const description =
    product.description?.replace(/\s+/g, " ").trim().slice(0, 160) ||
    `تعرّف على ${product.name} من عبيد للتجارة، واكتشف تفاصيل المنتج ومواصفاته.`;

  const categories = await getCategories();
  const canonicalPath = buildProductPath(product, categories);

  return {
    title: product.name,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      type: "website",
      locale: "ar_EG",
      siteName: "عبيد للتجارة",
      title: `${product.name} | عبيد للتجارة`,
      description,
    },
    twitter: {
      card: "summary",
      title: `${product.name} | عبيد للتجارة`,
      description,
    },
  };
}

async function ProductDetailsRoute({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const { slug = [] } = await params;
  const productId = getProductId(slug);

  if (!Number.isInteger(productId) || productId <= 0) {
    notFound();
  }

  const product = await getProduct(productId);
  if (!product) notFound();

  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");
  if (!backend) {
    throw new Error("BACKEND_URL is not configured");
  }

  const variantsResponse = await fetch(
    `${backend}/products/${productId}/variants`,
    { cache: "no-store" },
  );

  const variants = variantsResponse.ok
    ? ((await variantsResponse.json()) as ProductVariant[])
    : [];

  const safeVariants = Array.isArray(variants) ? variants : [];
  const productSchema = buildProductSchema(product, safeVariants);

  let categories: Category[] = [];
  let relatedProducts: Product[] = [];

  try {
    const [loadedCategories, relatedResponse] = await Promise.all([
      getCategories(),
      fetch(
        `${backend}/products?category_id=${product.category_id}&limit=9`,
        { cache: "no-store" },
      ),
    ]);

    categories = loadedCategories;

    if (relatedResponse.ok) {
      const relatedData: unknown = await relatedResponse.json();
      if (Array.isArray(relatedData)) {
        relatedProducts = (relatedData as Product[])
          .filter((item) => item.is_active && item.id !== product.id)
          .slice(0, 8);
      }
    }
  } catch {
    relatedProducts = [];
  }

  let breadcrumbSchema: ReturnType<typeof buildBreadcrumbSchema> = null;
  if (product.is_active && categories.length > 0) {
    try {
      breadcrumbSchema = buildBreadcrumbSchema(product, categories);
    } catch {
      breadcrumbSchema = null;
    }
  }

  return (
    <>
      {product.is_active ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(productSchema).replace(/</g, "\\u003c"),
          }}
        />
      ) : null}
      {breadcrumbSchema ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(breadcrumbSchema).replace(/</g, "\\u003c"),
          }}
        />
      ) : null}
      <ProductDetailsClient
        initialProduct={product}
        initialVariants={safeVariants}
        requestedSlug={slug}
        initialRelatedProducts={relatedProducts}
        categories={categories}
      />
    </>
  );
}

export default function ProductDetailsPage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-5xl p-8 text-center">
          جاري تحميل المنتج...
        </main>
      }
    >
      <ProductDetailsRoute params={params} />
    </Suspense>
  );
}
