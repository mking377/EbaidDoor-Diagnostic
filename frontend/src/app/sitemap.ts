import type { MetadataRoute } from "next";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { buildProductPath } from "@/lib/product-url";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const SITEMAP_CACHE_KEY = "sitemap-data-v1";
const SITEMAP_CACHE_TTL = 3600;

type SitemapKV = {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void>;
};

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

function isValidSitemapData(data: unknown): data is SitemapData {
  if (!data || typeof data !== "object") return false;

  const candidate = data as SitemapData;

  return (
    Array.isArray(candidate.products) &&
    Array.isArray(candidate.categories)
  );
}

async function fetchSitemapData(api: string): Promise<SitemapData> {
  const response = await fetch(`${api}/products/sitemap-data`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Sitemap API returned ${response.status}`);
  }

  const data: unknown = await response.json();

  if (!isValidSitemapData(data)) {
    throw new Error("Invalid sitemap API response");
  }

  return data;
}

async function getSitemapData(api: string): Promise<SitemapData> {
  let cache: SitemapKV | undefined;
  let staleData: SitemapData | undefined;
  let refreshedAt = 0;

  try {
    const { env } = getCloudflareContext();
    cache = (env as typeof env & { SITEMAP_CACHE: SitemapKV }).SITEMAP_CACHE;

    const cached = await cache.get(SITEMAP_CACHE_KEY);

    if (cached) {
      try {
        const parsed: unknown = JSON.parse(cached);

        if (
          parsed &&
          typeof parsed === "object" &&
          "data" in parsed &&
          "refreshedAt" in parsed
        ) {
          const record = parsed as {
            data: unknown;
            refreshedAt: unknown;
          };

          if (
            isValidSitemapData(record.data) &&
            typeof record.refreshedAt === "number" &&
            Number.isFinite(record.refreshedAt)
          ) {
            staleData = record.data;
            refreshedAt = record.refreshedAt;

            if (Date.now() - refreshedAt < SITEMAP_CACHE_TTL * 1000) {
              return staleData;
            }
          }
        }
      } catch {
        console.warn("Invalid cached sitemap data; refreshing cache");
      }
    }
  } catch (error) {
    console.error("Failed to read sitemap KV cache:", error);
  }

  try {
    const data = await fetchSitemapData(api);

    if (cache) {
      try {
        await cache.put(
          SITEMAP_CACHE_KEY,
          JSON.stringify({
            data,
            refreshedAt: Date.now(),
          }),
          { expirationTtl: 2592000 },
        );
      } catch (error) {
        console.error("Failed to update sitemap KV cache:", error);
      }
    }

    return data;
  } catch (error) {
    if (staleData) {
      console.warn("Using stale sitemap data because backend refresh failed");
      return staleData;
    }

    throw error;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const backend = process.env.BACKEND_URL?.replace(/\/+$/, "");

  if (!siteUrl) throw new Error("Invalid or missing SITE_URL");
  if (!backend) throw new Error("Missing BACKEND_URL");

  const { products, categories } = await getSitemapData(backend);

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
}
