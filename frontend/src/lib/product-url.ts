export type ProductUrlCategory = {
  id: number;
  name: string;
  parent_id: number | null;
};

export function arabicUrlPart(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{Script=Arabic}a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

export function getCategoryPathParts(
  categoryId: number | null | undefined,
  categories: ProductUrlCategory[],
): string[] {
  if (!categoryId) return [];

  const byId = new Map(categories.map((category) => [category.id, category]));
  const parts: string[] = [];
  const visited = new Set<number>();
  let current = byId.get(categoryId);

  while (current && !visited.has(current.id)) {
    visited.add(current.id);

    const part = arabicUrlPart(current.name);
    if (part) parts.unshift(part);

    current = current.parent_id
      ? byId.get(current.parent_id)
      : undefined;
  }

  return parts;
}

export function buildProductPath(
  product: { id: number; name: string; category_id: number | null },
  categories: ProductUrlCategory[],
): string {
  const categoryParts = getCategoryPathParts(product.category_id, categories);
  const productPart = `${arabicUrlPart(product.name) || "product"}-${product.id}`;

  return `/products/${[...categoryParts, productPart].join("/")}`;
}
