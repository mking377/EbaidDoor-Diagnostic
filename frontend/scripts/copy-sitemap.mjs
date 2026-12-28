import { existsSync, readFileSync, copyFileSync } from "node:fs";

const source = ".next/server/app/sitemap.xml.body";
const destination = ".open-next/assets/sitemap.xml";

if (!existsSync(source)) {
  throw new Error(`Sitemap source not found: ${source}`);
}

const xml = readFileSync(source, "utf8");

if (!/<urlset[\s>]/i.test(xml) || !/<\/urlset>/i.test(xml)) {
  throw new Error("Generated sitemap XML is invalid or incomplete");
}

if (!existsSync(".open-next/assets")) {
  throw new Error("OpenNext assets directory not found");
}

copyFileSync(source, destination);

console.log(`STATIC_SITEMAP_CREATED: ${destination}`);
console.log(`SIZE: ${Buffer.byteLength(xml)} bytes`);
