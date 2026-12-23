import { Suspense } from "react";
import { connection } from "next/server";
import { fetchWithRetry } from "@/lib/api-retry";
import HomeClient, {
  type Category,
  type Product,
} from "./HomeClient";

type ProductVariant = {
  id: number;
  is_active: boolean;
  stock_quantity: number;
};

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetchWithRetry(
    url,
    {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    },
    3,
  );

  if (!response.ok) {
    const endpoint = new URL(url).pathname + new URL(url).search;
    throw new Error(`API returned ${response.status} at ${endpoint}`);
  }

  return (await response.json()) as T;
}

async function fetchCategories(api: string): Promise<Category[]> {
  const roots = await fetchJson<Category[]>(`${api}/categories`);
  if (!Array.isArray(roots)) {
    throw new Error("Invalid categories response");
  }

  const allCategories = [...roots];
  let frontier = roots;

  while (frontier.length > 0) {
    const childLists = await Promise.all(
      frontier.map((category) =>
        fetchJson<Category[]>(
          `${api}/categories?parent_id=${category.id}`,
        ),
      ),
    );

    const children = childLists.flat();
    if (children.length === 0) break;

    allCategories.push(...children);
    frontier = children;
  }

  return allCategories;
}

async function HomePageContent() {
  await connection();

  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");

  if (!backend) {
    return (
      <HomeClient
        initialProducts={[]}
        initialCategories={[]}
        initialVariantStock={{}}
        initialError="تعذر الاتصال ببيانات المتجر حاليًا."
        initialRetryable={false}
      />
    );
  }

  try {
    const products = await fetchJson<Product[]>(
      `${backend}/products?limit=100`,
    );

    const categories = await fetchCategories(backend).catch((error) => {
      console.warn("Failed to load categories; continuing with products:", error);
      return [] as Category[];
    });

    if (!Array.isArray(products)) {
      throw new Error("Invalid products response");
    }

    const zeroStockProducts = products.filter(
      (product) => product.stock_quantity === 0,
    );

    const stockResults = await Promise.all(
      zeroStockProducts.map(async (product) => {
        try {
          const variants = await fetchJson<ProductVariant[]>(
            `${backend}/products/${product.id}/variants`,
          );

          const available = variants.filter((variant) => variant.is_active);

          return {
            id: product.id,
            quantity: available.reduce(
              (total, variant) => total + variant.stock_quantity,
              0,
            ),
          };
        } catch {
          return null;
        }
      }),
    );

    const variantStock: Record<number, number> = {};

    for (const result of stockResults) {
      if (result) {
        variantStock[result.id] = result.quantity;
      }
    }

    return (
      <HomeClient
        initialProducts={products}
        initialCategories={categories}
        initialVariantStock={variantStock}
        initialError=""
        initialRetryable={false}
      />
    );
  } catch (error) {
    console.error("Failed to load homepage data:", error);

    return (
      <HomeClient
        initialProducts={[]}
        initialCategories={[]}
        initialVariantStock={{}}
        initialError="حصلت مشكلة أثناء تحميل المنتجات. حاول تحديث الصفحة."
        initialRetryable={false}
      />
    );
  }
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main dir="rtl" className="min-h-screen">
          <section className="mx-auto max-w-7xl px-4 py-12">
            <div className="ebaiddor-skeleton h-9 w-2/3 max-w-md rounded-lg" />
            <div className="ebaiddor-skeleton mt-4 h-4 w-full max-w-xl rounded" />
            <div className="ebaiddor-skeleton mt-8 h-11 w-full rounded-xl" />
            <div className="mt-7 flex gap-2 overflow-hidden">
              {[1, 2, 3, 4].map((item) => (
                <div key={item} className="ebaiddor-skeleton h-10 w-24 shrink-0 rounded-full" />
              ))}
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((item) => (
                <div key={item} className="overflow-hidden rounded-2xl border border-[var(--border)] p-2">
                  <div className="ebaiddor-skeleton aspect-square rounded-xl" />
                  <div className="ebaiddor-skeleton mt-3 h-4 w-4/5 rounded" />
                  <div className="ebaiddor-skeleton mt-2 h-4 w-2/5 rounded" />
                  <div className="ebaiddor-skeleton mt-3 h-10 rounded-lg" />
                </div>
              ))}
            </div>
            <p className="mt-7 text-center text-sm text-muted">جارٍ تجهيز المتجر وتحميل البيانات...</p>
          </section>
        </main>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}
