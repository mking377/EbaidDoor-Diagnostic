import { loadAccountCart } from "@/lib/auth";
import type { GuestCartItem } from "@/lib/cart";

type ServerCartItem = {
  id: number;
  product_id: number;
  variant_id: number | null;
  quantity: number;
  product_name: string;
  unit_price: number;
  stock_quantity: number;
  is_available: boolean;
};

type Product = {
  name: string;
  image_url: string | null;
  is_active: boolean;
  price: number;
};

type Variant = {
  id: number;
  attributes: Record<string, string>;
  is_active: boolean;
};

export type AccountCartLine = {
  item: GuestCartItem;
  name: string;
  image: string | null;
  description: string;
  price: number;
  stock: number;
  available: boolean;
};

function imageSource(path: string | null) {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  return `/backend-api${path.startsWith("/") ? path : `/${path}`}`;
}

export async function fetchAccountCartLines(): Promise<AccountCartLine[]> {
  const data = await loadAccountCart();

  return Promise.all(
    (data.items as ServerCartItem[]).map(async (serverItem) => {
      const productId = serverItem.product_id;

      const item: GuestCartItem = {
        key: `server:${serverItem.id}`,
        server_item_id: serverItem.id,
        product_id: serverItem.variant_id ? undefined : productId,
        variant_id: serverItem.variant_id ?? undefined,
        parent_product_id: serverItem.variant_id ? productId : undefined,
        server_unit_price: serverItem.unit_price,
        server_stock_quantity: serverItem.stock_quantity,
        server_is_available: serverItem.is_available,
        quantity: serverItem.quantity,
      };

      const fallback: AccountCartLine = {
        item,
        name: serverItem.product_name,
        image: null,
        description: "",
        price: serverItem.unit_price,
        stock: serverItem.stock_quantity,
        available: serverItem.is_available,
      };

      try {
        const response = await fetch(`/backend-api/products/${productId}`);
        if (!response.ok) return { ...fallback, available: false };

        const product: Product = await response.json();
        let description = "";

        if (serverItem.variant_id) {
          const variantsResponse = await fetch(
            `/backend-api/products/${productId}/variants`,
          );

          if (!variantsResponse.ok) {
            return { ...fallback, image: imageSource(product.image_url), available: false };
          }

          const variants: Variant[] = await variantsResponse.json();
          const variant = variants.find(
            (entry) => entry.id === serverItem.variant_id,
          );

          if (!variant) {
            return { ...fallback, image: imageSource(product.image_url), available: false };
          }

          description = Object.entries(variant.attributes)
            .map(([key, value]) => `${key}: ${value}`)
            .join(" / ");

          if (!variant.is_active) {
            return { ...fallback, image: imageSource(product.image_url), description, available: false };
          }
        }

        return {
          ...fallback,
          name: product.name,
          image: imageSource(product.image_url),
          description,
          available: fallback.available && product.is_active,
        };
      } catch {
        return { ...fallback, available: false };
      }
    }),
  );
}
