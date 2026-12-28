import type { MetadataRoute } from "next";
import { buildProductPath } from "@/lib/product-url";

export const dynamic = "force-static";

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

type SitemapData = {
  products: Product[];
  categories: Category[];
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

async function fetchSitemapData(api: string): Promise<SitemapData> {
  const response = await fetch(`${api}/products/sitemap-data`, {
    cache: "force-cache",
  });

  if (!response.ok) {
    throw new Error(`Sitemap API returned ${response.status}`);
  }

  const data = (await response.json()) as SitemapData;

  if (
    !data ||
    !Array.isArray(data.products) ||
    !Array.isArray(data.categories)
  ) {
    throw new Error("Invalid sitemap API response");
  }

  return data;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");

  if (!siteUrl) throw new Error("Invalid or missing SITE_URL");
  if (!backend) throw new Error("Missing BACKEND_URL");

  try {
    const { products, categories } = await fetchSitemapData(backend);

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
    const message = error instanceof Error ? error.message : String(error);
    console.error("Failed to generate sitemap:", message, error);
    throw error;
  }
}
