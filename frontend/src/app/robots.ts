import type { MetadataRoute } from "next";
import { connection } from "next/server";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  const configured = process.env.SITE_URL?.trim();
  let sitemap: string | undefined;

  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") {
        sitemap = new URL("/sitemap.xml", url.origin).toString();
      }
    } catch {
      sitemap = undefined;
    }
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    ...(sitemap ? { sitemap } : {}),
  };
}
