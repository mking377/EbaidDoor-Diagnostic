import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { buildProductPath } from "@/lib/product-url";

type Product = {
  id: number;
  name: string;
  category_id: number | null;
  updated_at?: string;
};

type Category = {
  id: number;
  name: string;
  parent_id: number | null;
};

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

async function fetchProducts(api: string): Promise<Product[]> {
  const products: Product[] = [];
  let skip = 0;

  while (true) {
    const response = await fetch(
      `${api}/products?skip=${skip}&limit=100`,
      { cache: "no-store" },
    );

    if (!response.ok) {
      throw new Error(`Products API returned ${response.status}`);
    }

    const batch = (await response.json()) as Product[];
    if (!Array.isArray(batch)) {
      throw new Error("Invalid products API response");
    }

    products.push(...batch);
    if (batch.length < 100) break;
    skip += batch.length;
  }

  return products;
}

async function fetchCategories(api: string): Promise<Category[]> {
  const fetchList = async (parentId?: number): Promise<Category[]> => {
    const url = parentId === undefined
      ? `${api}/categories`
      : `${api}/categories?parent_id=${parentId}`;

    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Categories API returned ${response.status}`);
    }

    const data = await response.json();
    if (!Array.isArray(data)) {
      throw new Error("Invalid categories API response");
    }

    return data as Category[];
  };

  const all = await fetchList();
  let frontier = all;

  while (frontier.length > 0) {
    const childLists = await Promise.all(
      frontier.map((category) => fetchList(category.id)),
    );
    const children = childLists.flat();
    if (children.length === 0) break;
    all.push(...children);
    frontier = children;
  }

  return all;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const siteUrl = getSiteUrl();
  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");

  if (!siteUrl || !backend) return [];

  try {
    const [products, categories] = await Promise.all([
      fetchProducts(backend),
      fetchCategories(backend),
    ]);

    const entries: MetadataRoute.Sitemap = [
      {
        url: siteUrl.toString(),
        changeFrequency: "daily",
        priority: 1,
      },
    ];

    for (const product of products) {
      if (!product || !Number.isInteger(product.id) || product.id <= 0) {
        continue;
      }

      const path = buildProductPath(product, categories);
      const lastModified = product.updated_at
        ? new Date(product.updated_at)
        : undefined;

      entries.push({
        url: new URL(path, siteUrl).toString(),
        ...(lastModified && !Number.isNaN(lastModified.getTime())
          ? { lastModified }
          : {}),
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }

    return entries;
  } catch (error) {
    console.error("Failed to generate sitemap:", error);
    return [];
  }
}
