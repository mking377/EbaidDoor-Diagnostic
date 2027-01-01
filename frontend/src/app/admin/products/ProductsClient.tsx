"use client";

import { fetchWithRetry } from "@/lib/api-retry";


import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Category = { id: number; name: string };
type Brand = { id: number; name: string };
type ProductVariant = {
  id: number;
  sku: string;
  attributes: Record<string, string>;
  stock_quantity: number;
  is_active: boolean;
};

function findCanonicalDirectionVariant(
  variants: ProductVariant[],
  productSku: string,
  direction: "يمين" | "شمال"
): ProductVariant | undefined {
  const suffix = direction === "يمين" ? "-R" : "-L";
  const matches = variants.filter(
    (variant) => variant.attributes?.["الاتجاه"] === direction
  );

  if (matches.length > 1) {
    throw new Error(`يوجد أكثر من سجل لاتجاه ${direction}.`);
  }

  const variant = matches[0];
  if (!variant) return undefined;

  if (
    JSON.stringify(variant.attributes) !==
      JSON.stringify({ "الاتجاه": direction }) ||
    variant.sku !== `${productSku}${suffix}`
  ) {
    throw new Error(
      `سجل اتجاه ${direction} قديم أو غير مطابق لـ SKU المنتج. يلزم مراجعته قبل تعديل المخزون.`
    );
  }

  if (!variant.is_active) {
    throw new Error(
      `اتجاه ${direction} موجود لكنه غير نشط. يلزم مراجعته قبل تعديل المخزون.`
    );
  }

  return variant;
}
type Product = {
  id: number; name: string; slug: string; sku: string;
  description?: string | null; name_en?: string | null; description_en?: string | null; price: number;
  compare_at_price?: number | null; stock_quantity: number; total_stock_quantity: number;
  category_id: number; category_ids?: number[];
  brand_id?: number | null; image_url?: string | null;
  images?: ProductImage[];
  is_active: boolean;
};
type ProductImage = {
  id: number;
  product_id: number;
  url: string;
  original_filename: string;
  is_primary: boolean;
  sort_order: number;
  size_bytes: number;
};
function imageSrc(url: string) {
  return url.startsWith("/media/") ? `/backend-api${url}` : url;
}

function friendlyProductError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  if (message.includes("Product has inventory history")) {
    return "لا يمكن حذف هذا المنتج لوجود سجل حركات مخزون مرتبط به. يمكنك إيقافه بدلًا من حذفه للحفاظ على السجلات.";
  }
  return message;
}

async function compressProductImage(file: File): Promise<File> {
  // Preserve original bytes and format for images up to 1 MiB.
  if (file.size <= 1024 * 1024) {
    return file;
  }

  const bitmap = await createImageBitmap(file);

  try {
    // Images above 1 MiB must be compressed below the backend limit.
    const maxBytes = 1_000_000;
    const dimensions = [1600, 1400, 1200, 1000, 800, 640];
    const qualities = [0.86, 0.82, 0.78, 0.74, 0.70, 0.64, 0.58];

    for (const maxDimension of dimensions) {
      const scale = Math.min(
        1,
        maxDimension / Math.max(bitmap.width, bitmap.height)
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));

      const context = canvas.getContext("2d");
      if (!context) throw new Error("تعذر تجهيز الصورة للضغط.");

      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of qualities) {
        const blob = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob(resolve, "image/webp", quality);
        });

        if (blob && blob.size <= maxBytes) {
          const name = file.name.replace(/\.[^.]+$/, "") || "product-image";
          return new File([blob], `${name}.webp`, {
            type: "image/webp",
            lastModified: Date.now(),
          });
        }
      }
    }

    throw new Error(
      "حجم الصورة كبير جدًا. لم نتمكن من ضغطها إلى 1 ميجابايت بجودة مناسبة، جرّب صورة أخرى."
    );
  } finally {
    bitmap.close();
  }
}

const emptyForm = {
  name: "", name_en: "", sku: "", description: "", description_en: "",
  price: "", compare_at_price: "", category_id: "",
  brand_id: "", image_url: "", stock_quantity: "0",
  right_stock_quantity: "0",
  left_stock_quantity: "0",
  allocate_right_quantity: "0",
  allocate_left_quantity: "0",
};

export default function AdminProductsPage() {
  const { notify, confirmAction } = useFeedback();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const imageSelectionRequest = useRef(0);
  const imageProcessing = useRef(false);
  const allocationRequest = useRef<{
    key: string;
    requestId: string;
    productId: number;
    rightStock: number;
    leftStock: number;
    allocateRight: number;
    allocateLeft: number;
    baselineRight?: number;
    baselineLeft?: number;
  } | null>(null);
  const directionalStockBaseline = useRef<{
    productId: number;
    rightStock: number;
    leftStock: number;
  } | null>(null);
  const directionalStockRequest = useRef<{
    key: string;
    requestId: string;
    productId: number;
    baselineRight: number;
    baselineLeft: number;
    targetRight: number;
    targetLeft: number;
    rightDelta: number;
    leftDelta: number;
  } | null>(null);
  const [existingImages, setExistingImages] = useState<ProductImage[]>([]);

  useEffect(() => {
    const storageKey = "ebaiddor:directional-allocation-pending";
    const savedRequest = sessionStorage.getItem(storageKey);

    if (!savedRequest) return;

    try {
      const parsed = JSON.parse(savedRequest) as {
        key?: unknown;
        requestId?: unknown;
        productId?: unknown;
        rightStock?: unknown;
        leftStock?: unknown;
        allocateRight?: unknown;
        allocateLeft?: unknown;
      };

      const quantities = [
        parsed.rightStock,
        parsed.leftStock,
        parsed.allocateRight,
        parsed.allocateLeft,
      ];

      if (
        typeof parsed.key === "string" &&
        typeof parsed.requestId === "string" &&
        typeof parsed.productId === "number" &&
        Number.isSafeInteger(parsed.productId) &&
        parsed.productId > 0 &&
        quantities.every(
          (value) =>
            typeof value === "number" &&
            Number.isSafeInteger(value) &&
            value >= 0
        ) &&
        ((parsed.allocateRight as number) > 0 ||
          (parsed.allocateLeft as number) > 0)
      ) {
        allocationRequest.current = {
          key: parsed.key,
          requestId: parsed.requestId,
          productId: parsed.productId,
          rightStock: parsed.rightStock as number,
          leftStock: parsed.leftStock as number,
          allocateRight: parsed.allocateRight as number,
          allocateLeft: parsed.allocateLeft as number,
        };
      } else {
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      sessionStorage.removeItem(storageKey);
    }
  }, []);
  useEffect(() => {
    const storageKey = "ebaiddor:directional-stock-adjustment-pending";
    const savedRequest = sessionStorage.getItem(storageKey);
    if (!savedRequest) return;

    try {
      const parsed = JSON.parse(savedRequest) as Record<string, unknown>;
      const numericFields = [
        parsed.productId,
        parsed.baselineRight,
        parsed.baselineLeft,
        parsed.targetRight,
        parsed.targetLeft,
        parsed.rightDelta,
        parsed.leftDelta,
      ];
      if (
        typeof parsed.key === "string" &&
        typeof parsed.requestId === "string" &&
        typeof parsed.productId === "number" &&
        Number.isSafeInteger(parsed.productId) &&
        parsed.productId > 0 &&
        numericFields.slice(1).every(
          (value) => typeof value === "number" && Number.isSafeInteger(value)
        ) &&
        (parsed.baselineRight as number) >= 0 &&
        (parsed.baselineLeft as number) >= 0 &&
        (parsed.targetRight as number) >= 0 &&
        (parsed.targetLeft as number) >= 0 &&
        (parsed.rightDelta as number) ===
          (parsed.targetRight as number) - (parsed.baselineRight as number) &&
        (parsed.leftDelta as number) ===
          (parsed.targetLeft as number) - (parsed.baselineLeft as number) &&
        ((parsed.rightDelta as number) !== 0 ||
          (parsed.leftDelta as number) !== 0)
      ) {
        directionalStockRequest.current = parsed as {
          key: string;
          requestId: string;
          productId: number;
          baselineRight: number;
          baselineLeft: number;
          targetRight: number;
          targetLeft: number;
          rightDelta: number;
          leftDelta: number;
        };
      } else {
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      sessionStorage.removeItem(storageKey);
    }
  }, []);

  const [primaryChoice, setPrimaryChoice] = useState("");

  useEffect(() => {
    return () => {
      imagePreviews.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [imagePreviews]);

  useEffect(() => {
    return () => {
      imageSelectionRequest.current += 1;
      imageProcessing.current = false;
    };
  }, []);

  const headers = () => ({
    Authorization: `Bearer ${getAccessToken()}`,
    "Content-Type": "application/json",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [pr, cr, br] = await Promise.all([
        fetchWithRetry("/backend-api/products/admin/all?limit=100", { headers: headers(), cache: "no-store" }),
        fetchWithRetry("/backend-api/categories", { cache: "no-store" }),
        fetchWithRetry("/backend-api/brands", { cache: "no-store" }),
      ]);
      const [pd, cd, bd] = await Promise.all([
        pr.json(), cr.json(), br.json(),
      ]);
      if (!pr.ok) throw new Error(pd.detail || "تعذر تحميل المنتجات.");
      if (!cr.ok) throw new Error(cd.detail || "تعذر تحميل الأقسام.");
      if (!br.ok) throw new Error(bd.detail || "تعذر تحميل العلامات التجارية.");
      setProducts(pd);
      setCategories(cd);
      setBrands(bd);
    } catch {
      setLoadError("تعذر تحميل بيانات المنتجات. تحقق من صلاحيات الدخول والاتصال ثم حاول مرة أخرى.");
      notify("error", "تعذر تحميل المنتجات وبيانات الأقسام والعلامات التجارية. حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function startCreate() {
    imageSelectionRequest.current += 1;
    imageProcessing.current = false;
    setEditing(null);
    directionalStockBaseline.current = {
      productId: 0,
      rightStock: 0,
      leftStock: 0,
    };
    setForm(emptyForm);
    setSelectedImages([]);
    setImagePreviews([]);
    setExistingImages([]);
    setPrimaryChoice("");
    setShowForm(true);
  }

  async function startEdit(product: Product) {
    imageSelectionRequest.current += 1;
    imageProcessing.current = false;
    setEditing(product.id);
    setSelectedImages([]);
    setImagePreviews([]);
    setExistingImages(product.images || []);
    const currentPrimary = (product.images || []).find((image) => image.is_primary);
    setPrimaryChoice(currentPrimary ? `existing:${currentPrimary.id}` : "");

    let rightStock = 0;
    let leftStock = 0;

    if (product.category_id === 1) {
      try {
        const response = await fetch(
          `/backend-api/products/${product.id}/variants/admin`,
          { headers: headers(), cache: "no-store" }
        );

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const productVariants: ProductVariant[] = await response.json();
        rightStock =
          findCanonicalDirectionVariant(productVariants, product.sku, "يمين")
            ?.stock_quantity ?? 0;
        leftStock =
          findCanonicalDirectionVariant(productVariants, product.sku, "شمال")
            ?.stock_quantity ?? 0;
      } catch (error) {
        console.error("Failed to load product direction stocks:", error);
        window.alert("تعذر تحميل مخزون اتجاهي الباب. حاول فتح التعديل مرة أخرى.");
        return;
      }
    }
    const pendingAllocation =
      allocationRequest.current?.productId === product.id
        ? allocationRequest.current
        : null;
    const pendingStockRequest =
      directionalStockRequest.current?.productId === product.id
        ? directionalStockRequest.current
        : null;

    directionalStockBaseline.current = {
      productId: product.id,
      rightStock:
        pendingStockRequest?.baselineRight ??
        pendingAllocation?.baselineRight ??
        pendingAllocation?.rightStock ??
        rightStock,
      leftStock:
        pendingStockRequest?.baselineLeft ??
        pendingAllocation?.baselineLeft ??
        pendingAllocation?.leftStock ??
        leftStock,
    };

    setForm({
      name: product.name,
      name_en: product.name_en || "",
      sku: product.sku,
      description: product.description || "",
      description_en: product.description_en || "",
      price: String(product.price / 100),
      compare_at_price: product.compare_at_price ? String(product.compare_at_price / 100) : "",
      category_id: String(product.category_ids?.[0] ?? product.category_id),
      brand_id: product.brand_id ? String(product.brand_id) : "",
      image_url: product.image_url || "",
      stock_quantity: String(product.stock_quantity),
      right_stock_quantity: String(
        pendingStockRequest?.targetRight ??
        pendingAllocation?.rightStock ??
        rightStock
      ),
      left_stock_quantity: String(
        pendingStockRequest?.targetLeft ??
        pendingAllocation?.leftStock ??
        leftStock
      ),
      allocate_right_quantity: String(pendingAllocation?.allocateRight ?? 0),
      allocate_left_quantity: String(pendingAllocation?.allocateLeft ?? 0),
    });
    setShowForm(true);
  }

  function updateField(field: keyof typeof emptyForm, value: string) {
    setForm((old) => ({ ...old, [field]: value }));
  }

  async function adjustInventoryStock(
    target: { product_id: number } | { variant_id: number },
    delta: number,
    reason: string,
  ) {
    if (delta === 0) return;

    const response = await fetch("/backend-api/inventory/movements", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        ...target,
        movement_type: "ADJUSTMENT",
        quantity: delta,
        reason,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.detail || "تعذر تعديل رصيد المخزون.");
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (imageProcessing.current) {
      notify("error", "انتظر حتى ينتهي تجهيز الصور قبل حفظ المنتج.");
      return;
    }
    setSaving(true);
    try {
      const categoryId = Number(form.category_id);
      const price = Math.round(Number(form.price) * 100);
      const compare = form.compare_at_price.trim()
        ? Math.round(Number(form.compare_at_price) * 100) : null;

      if (!categoryId || !Number.isSafeInteger(price) || price <= 0) {
        throw new Error("اختر قسمًا وأدخل سعرًا صحيحًا.");
      }
      if (compare !== null && (!Number.isSafeInteger(compare) || compare <= 0)) {
        throw new Error("سعر المقارنة غير صحيح.");
      }

      const parseStock = (value: string, label: string) => {
        const quantity = Number(value);
        if (!Number.isSafeInteger(quantity) || quantity < 0) {
          throw new Error(`${label}: أدخل عددًا صحيحًا غير سالب.`);
        }
        return quantity;
      };

      const internalStock = parseStock(form.stock_quantity, "مخزون المنتج");
      const rightStock = parseStock(form.right_stock_quantity, "مخزون اليمين");
      const leftStock = parseStock(form.left_stock_quantity, "مخزون الشمال");
      const allocateRight = parseStock(form.allocate_right_quantity, "توزيع اليمين");
      const allocateLeft = parseStock(form.allocate_left_quantity, "توزيع الشمال");

      if (categoryId !== 1 && (allocateRight > 0 || allocateLeft > 0)) {
        throw new Error("توزيع المخزون العام متاح للأبواب المصفحة فقط.");
      }

      const payload = {
        name: form.name.trim(),
        name_en: form.name_en.trim() || null,
        description: form.description.trim() || null,
        description_en: form.description_en.trim() || null,
        price,
        compare_at_price: compare,
        category_id: categoryId,
        category_ids: [categoryId],
        brand_id: form.brand_id ? Number(form.brand_id) : null,
        image_url: form.image_url.trim() || null,
        ...(editing === null ? {
          stock_quantity: categoryId === 1 ? 0 : internalStock,
        } : {}),
      };

      const response = await fetch(
        editing === null ? "/backend-api/products" : `/backend-api/products/${editing}`,
        {
          method: editing === null ? "POST" : "PATCH",
          headers: headers(),
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر حفظ المنتج.");

      const productId = editing ?? data.id;

      if (!productId) {
        throw new Error("تم حفظ المنتج لكن تعذر تحديد رقمه.");
      }

      if (categoryId === 1) {
        try {
          const variantsResponse = await fetch(
            `/backend-api/products/${productId}/variants/admin`,
            { headers: headers(), cache: "no-store" }
          );
          const existingVariants = await variantsResponse.json().catch(() => []);
          if (!variantsResponse.ok || !Array.isArray(existingVariants)) {
            throw new Error("تعذر التحقق من اتجاهات المنتج.");
          }

          const directions: {
            value: "يمين" | "شمال";
            suffix: string;
            quantity: number;
          }[] = [
            { value: "يمين", suffix: "-R", quantity: rightStock },
            { value: "شمال", suffix: "-L", quantity: leftStock },
          ];

          for (const direction of directions) {
            const baseSku = String(data.sku || form.sku).trim();
            if (!baseSku) {
              throw new Error("تعذر تحديد SKU لإنشاء اتجاه الباب.");
            }

            const canonicalVariant = findCanonicalDirectionVariant(
              existingVariants,
              baseSku,
              direction.value
            );

            if (!canonicalVariant) {
              const variantResponse = await fetch(
                `/backend-api/products/${productId}/variants`,
                {
                  method: "POST",
                  headers: headers(),
                  body: JSON.stringify({
                    sku: `${baseSku.slice(0, 78)}${direction.suffix}`,
                    attributes: { "الاتجاه": direction.value },
                    stock_quantity: 0,
                    is_active: true,
                  }),
                }
              );

              const variantData = await variantResponse.json().catch(() => ({}));
              if (!variantResponse.ok) {
                throw new Error(
                  variantData.detail || `تعذر إنشاء اتجاه ${direction.value}.`
                );
              }
            }
          }

          const allocationKey = JSON.stringify([
            productId,
            rightStock,
            leftStock,
            allocateRight,
            allocateLeft,
          ]);

          if (
            allocationRequest.current &&
            allocationRequest.current.key !== allocationKey
          ) {
            throw new Error(
              "يوجد توزيع سابق لم تكتمل معالجته. أعد المحاولة بنفس الأرصدة والكميات أولًا."
            );
          }

          let stockBaseline = directionalStockBaseline.current;
          if (!stockBaseline || stockBaseline.productId === 0) {
            stockBaseline = {
              productId,
              rightStock: 0,
              leftStock: 0,
            };
            directionalStockBaseline.current = stockBaseline;
          }
          if (stockBaseline.productId !== productId) {
            throw new Error("خط الأساس لا يطابق المنتج الجاري تعديله.");
          }

          const stockKey = JSON.stringify([
            productId,
            stockBaseline.rightStock,
            stockBaseline.leftStock,
            rightStock,
            leftStock,
          ]);
          const rightDelta = rightStock - stockBaseline.rightStock;
          const leftDelta = leftStock - stockBaseline.leftStock;

          if (
            directionalStockRequest.current &&
            (directionalStockRequest.current.productId !== productId ||
              directionalStockRequest.current.key !== stockKey)
          ) {
            throw new Error(
              "يوجد تعديل سابق للمخزون لم يكتمل. أعد المحاولة بنفس الأرصدة أولًا."
            );
          }

          if (rightDelta !== 0 || leftDelta !== 0) {
            if (!directionalStockRequest.current) {
              const pendingStockRequest = {
                key: stockKey,
                requestId: crypto.randomUUID(),
                productId,
                baselineRight: stockBaseline.rightStock,
                baselineLeft: stockBaseline.leftStock,
                targetRight: rightStock,
                targetLeft: leftStock,
                rightDelta,
                leftDelta,
              };
              sessionStorage.setItem(
                "ebaiddor:directional-stock-adjustment-pending",
                JSON.stringify(pendingStockRequest),
              );
              directionalStockRequest.current = pendingStockRequest;
            }

            const pendingStockRequest = directionalStockRequest.current;
            const stockResponse = await fetch(
              `/backend-api/inventory/products/${productId}/set-direction-stocks`,
              {
                method: "POST",
                headers: headers(),
                body: JSON.stringify({
                  request_id: pendingStockRequest.requestId,
                  right_delta: pendingStockRequest.rightDelta,
                  left_delta: pendingStockRequest.leftDelta,
                  reason: "تعديل رصيد اتجاه الباب من إدارة المنتجات",
                }),
              },
            );
            const stockData = await stockResponse.json().catch(() => ({}));
            if (!stockResponse.ok) {
              throw new Error(
                stockData.detail || "تعذر تعديل أرصدة اتجاهات الباب."
              );
            }

          }

          if (allocateRight > 0 || allocateLeft > 0) {
            if (!allocationRequest.current) {
              const pendingRequest = {
                key: allocationKey,
                requestId: crypto.randomUUID(),
                productId,
                rightStock,
                leftStock,
                allocateRight,
                allocateLeft,
                baselineRight: stockBaseline.rightStock,
                baselineLeft: stockBaseline.leftStock,
              };

              sessionStorage.setItem(
                "ebaiddor:directional-allocation-pending",
                JSON.stringify(pendingRequest),
              );
              allocationRequest.current = pendingRequest;
            }

            const pendingRequest = allocationRequest.current;

            if (pendingRequest.productId !== productId) {
              throw new Error("معرّف المنتج لا يطابق عملية التوزيع المعلّقة.");
            }

            const allocationResponse = await fetch(
              `/backend-api/inventory/products/${productId}/allocate-directions`,
              {
                method: "POST",
                headers: headers(),
                body: JSON.stringify({
                  request_id: pendingRequest.requestId,
                  right_quantity: pendingRequest.allocateRight,
                  left_quantity: pendingRequest.allocateLeft,
                  reason: "توزيع يدوي من المخزون العام إلى اتجاهات الباب",
                }),
              }
            );

            const allocationData = await allocationResponse.json().catch(() => ({}));
            if (!allocationResponse.ok) {
              throw new Error(
                allocationData.detail || "تعذر توزيع المخزون العام على الاتجاهات."
              );
            }
          }

          const pendingAllocation = allocationRequest.current;
          const allocationBaseline =
            pendingAllocation && pendingAllocation.productId === productId
              ? pendingAllocation
              : {
                  rightStock,
                  leftStock,
                  allocateRight,
                  allocateLeft,
                };

          const finalStocks = {
            right: allocationBaseline.rightStock + allocationBaseline.allocateRight,
            left: allocationBaseline.leftStock + allocationBaseline.allocateLeft,
          };

          if (
            !Number.isSafeInteger(finalStocks.right) ||
            !Number.isSafeInteger(finalStocks.left)
          ) {
            throw new Error("إجمالي مخزون أحد الاتجاهين أكبر من الحد المسموح.");
          }

          setForm((current) => ({
            ...current,
            right_stock_quantity: String(finalStocks.right),
            left_stock_quantity: String(finalStocks.left),
            allocate_right_quantity: "0",
            allocate_left_quantity: "0",
          }));
          sessionStorage.removeItem(
            "ebaiddor:directional-allocation-pending",
          );
          allocationRequest.current = null;
          sessionStorage.removeItem(
            "ebaiddor:directional-stock-adjustment-pending",
          );
          directionalStockRequest.current = null;
        } catch (error) {
          setEditing(productId);
          throw new Error(
            `تم حفظ بيانات المنتج، لكن لم يكتمل تحديث مخزون الاتجاهات. ${
              error instanceof Error ? error.message : ""
            } يمكنك إعادة الحفظ بنفس كميات التوزيع لاستكمال العملية.`
          );
        }

      } else if (editing !== null) {
        const currentResponse = await fetch(
          `/backend-api/products/${productId}`,
          { headers: headers(), cache: "no-store" }
        );
        const currentProduct = await currentResponse.json().catch(() => ({}));

        if (!currentResponse.ok) {
          throw new Error("تعذر قراءة المخزون الحالي للمنتج الداخلي.");
        }

        const delta = internalStock - currentProduct.stock_quantity;

        await adjustInventoryStock(
          { product_id: productId },
          delta,
          "تعديل مخزون المنتج الداخلي من إدارة المنتجات"
        );
      }

      if (selectedImages.length > 0) {
        if (!productId) throw new Error("تم حفظ المنتج لكن تعذر تحديد رقمه لرفع الصور.");

        let uploaded = 0;
        for (let i = 0; i < selectedImages.length; i++) {
          const image = selectedImages[i];
          const imageForm = new FormData();
          imageForm.append("file", image, image.name);
          imageForm.append(
            "is_primary",
            String(primaryChoice === `new:${i}` || (!primaryChoice && existingImages.length === 0 && i === 0))
          );
          imageForm.append("sort_order", String(existingImages.length + i));

          const imageResponse = await fetch(`/backend-api/products/${productId}/images`, {
            method: "POST",
            headers: { Authorization: `Bearer ${getAccessToken()}` },
            body: imageForm,
          });
          const imageData = await imageResponse.json().catch(() => ({}));
          if (!imageResponse.ok) {
            setEditing(productId);
            await load();
            throw new Error(`تم حفظ المنتج ورفع ${uploaded} صورة، لكن تعذر رفع الصورة التالية: ${imageData.detail || "حاول مرة أخرى."}`);
          }
          uploaded++;
        }
      }

      if (primaryChoice.startsWith("existing:")) {
        const imageId = Number(primaryChoice.split(":")[1]);
        const primaryResponse = await fetch(
          `/backend-api/products/${productId}/images/${imageId}`,
          {
            method: "PATCH",
            headers: headers(),
            body: JSON.stringify({ is_primary: true }),
          }
        );
        const primaryData = await primaryResponse.json().catch(() => ({}));
        if (!primaryResponse.ok) {
          setEditing(productId);
          await load();
          throw new Error(primaryData.detail || "تم حفظ الصور لكن تعذر تغيير الصورة الرئيسية.");
        }
      }

      notify("success", editing === null ? "تمت إضافة المنتج وصوره بنجاح." : "تم تحديث المنتج والصور بنجاح.");
      setSelectedImages([]);
      setImagePreviews([]);
      setExistingImages([]);
      setPrimaryChoice("");
      setShowForm(false);
      await load();
    } catch (err) {
      notify("error", friendlyProductError(err, "حدث خطأ أثناء حفظ المنتج."));
    } finally {
      setSaving(false);
    }
  }

  async function makePrimary(imageId: number) {
    if (editing === null) return;
    try {
      const response = await fetch(
        `/backend-api/products/${editing}/images/${imageId}`,
        {
          method: "PATCH",
          headers: headers(),
          body: JSON.stringify({ is_primary: true }),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تغيير الصورة الرئيسية.");
      setExistingImages((old) => old.map((image) => ({
        ...image, is_primary: image.id === imageId,
      })));
      setPrimaryChoice(`existing:${imageId}`);
      notify("success", "تم تغيير الصورة الرئيسية بنجاح.");
      await load();
    } catch (err) {
      notify("error", friendlyProductError(err, "تعذر تغيير الصورة الرئيسية."));
    }
  }

  async function deleteImage(imageId: number) {
    if (editing === null) return;
    const confirmed = await confirmAction({
      title: "حذف صورة المنتج",
      message: "هل تريد حذف هذه الصورة نهائيًا؟ لا يمكن التراجع عن هذه العملية.",
      confirmLabel: "حذف الصورة",
      cancelLabel: "احتفاظ بالصورة",
      danger: true,
    });
    if (!confirmed) return;
    try {
      const response = await fetch(
        `/backend-api/products/${editing}/images/${imageId}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${getAccessToken()}` } }
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "تعذر حذف الصورة.");
      }
      const productResponse = await fetch(`/backend-api/products/${editing}`, {
        headers: { Authorization: `Bearer ${getAccessToken()}` },
        cache: "no-store",
      });
      const productData = await productResponse.json();
      if (!productResponse.ok) throw new Error("تم الحذف، لكن تعذر تحديث المعرض.");
      const images = productData.images || [];
      setExistingImages(images);
      const primary = images.find((image: ProductImage) => image.is_primary);
      setPrimaryChoice(primary ? `existing:${primary.id}` : (selectedImages.length ? "new:0" : ""));
      notify("success", "تم حذف الصورة وتحديث الصورة الرئيسية.");
      await load();
    } catch (err) {
      notify("error", friendlyProductError(err, "تعذر حذف الصورة."));
    }
  }

  async function deleteProduct(product: Product) {
    const confirmed = await confirmAction({
      title: "حذف المنتج نهائيًا",
      message: `هل أنت متأكد من حذف المنتج "${product.name}"؟ لا يمكن التراجع عن هذه العملية.`,
      confirmLabel: "حذف المنتج",
      cancelLabel: "إلغاء",
      danger: true,
    });
    if (!confirmed) return;

    setDeletingId(product.id);

    try {
      const response = await fetch(`/backend-api/products/${product.id}`, {
        method: "DELETE",
        headers: headers(),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "تعذر حذف المنتج.");
      }

      setProducts((current) => current.filter((item) => item.id !== product.id));
      notify("success", `تم حذف المنتج "${product.name}" بنجاح.`);
    } catch (err) {
      notify("error", friendlyProductError(err, "حدث خطأ أثناء حذف المنتج."));
    } finally {
      setDeletingId(null);
    }
  }

  async function toggleActive(product: Product) {
    const action = product.is_active ? "إيقاف" : "تفعيل";
    const confirmed = await confirmAction({
      title: `${action} المنتج`,
      message: `هل تريد ${action} المنتج "${product.name}"؟`,
      confirmLabel: action,
      cancelLabel: "إلغاء",
      danger: product.is_active,
    });
    if (!confirmed) return;
    try {
      const response = await fetch(`/backend-api/products/${product.id}`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ is_active: !product.is_active }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "تعذر تحديث حالة المنتج.");
      notify("success", `تم ${action} المنتج بنجاح.`);
      await load();
    } catch (err) {
      notify("error", friendlyProductError(err, "تعذر تحديث حالة المنتج."));
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">إدارة المنتجات</h1>
          <p className="mt-2 text-sm text-muted">إضافة المنتجات وتعديل بياناتها وحالة عرضها.</p>
        </div>
        <button onClick={startCreate} className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white">إضافة منتج</button>
      </div>


      {showForm && (
        <form onSubmit={save} className="mt-5 grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 md:grid-cols-2">
          <h2 className="text-lg font-black md:col-span-2">{editing === null ? "منتج جديد" : "تعديل المنتج"}</h2>

          <label className="text-sm">اسم المنتج
            <input required minLength={2} maxLength={180} value={form.name} onChange={(e) => updateField("name", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm">اسم المنتج بالإنجليزية (اختياري)
            <input maxLength={180} dir="ltr" value={form.name_en} onChange={(e) => updateField("name_en", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm">كود المنتج SKU
            <input readOnly maxLength={80} value={form.sku} placeholder="يُنشأ تلقائيًا بعد حفظ المنتج" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm">السعر بالجنيه
            <input required type="number" min="0.01" step="0.01" value={form.price} onChange={(e) => updateField("price", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm">سعر قبل الخصم بالجنيه (اختياري)
            <input type="number" min="0.01" step="0.01" value={form.compare_at_price} onChange={(e) => updateField("compare_at_price", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm">القسم
            <select required value={form.category_id} onChange={(e) => updateField("category_id", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
              <option value="">اختر القسم</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="text-sm">العلامة التجارية (اختياري)
            <select value={form.brand_id} onChange={(e) => updateField("brand_id", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
              <option value="">بدون علامة تجارية</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          {Number(form.category_id) === 1 ? (
            <>
              <label className="text-sm">مخزون اتجاه اليمين
                <input type="number" min="0" step="1" value={form.right_stock_quantity} onChange={(e) => updateField("right_stock_quantity", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
              </label>
              <label className="text-sm">مخزون اتجاه الشمال
                <input type="number" min="0" step="1" value={form.left_stock_quantity} onChange={(e) => updateField("left_stock_quantity", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
              </label>
              {editing !== null && (
                <>
                  <div className="rounded-xl border border-[var(--border)] p-3 text-sm md:col-span-2">
                    المخزون العام غير الموزع: <strong>{Number(form.stock_quantity).toLocaleString("ar-EG")}</strong>
                  </div>
                  <p className="text-sm font-bold md:col-span-2">توزيع من المخزون العام إلى الاتجاهات</p>
                  <label className="text-sm">كمية تُضاف إلى اليمين
                    <input type="number" min="0" step="1" value={form.allocate_right_quantity} onChange={(e) => updateField("allocate_right_quantity", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
                  </label>
                  <label className="text-sm">كمية تُضاف إلى الشمال
                    <input type="number" min="0" step="1" value={form.allocate_left_quantity} onChange={(e) => updateField("allocate_left_quantity", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
                  </label>
                  <p className="text-xs text-muted md:col-span-2">التوزيع يخصم الكميات المحددة من المخزون العام ويضيفها إلى الاتجاهات، ويظل أي رصيد غير موزع كما هو.</p>
                </>
              )}
            </>
          ) : (
            <label className="text-sm">مخزون المنتج
              <input type="number" min="0" step="1" value={form.stock_quantity} onChange={(e) => updateField("stock_quantity", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
            </label>
          )}
          <div className="text-sm md:col-span-2">
            <label className="block font-bold">معرض صور المنتج</label>
            {existingImages.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {existingImages.map((image) => (
                  <div key={image.id} className="rounded-xl border border-[var(--border)] p-2">
                    <Image src={imageSrc(image.url)} alt={image.original_filename} width={400} height={300} unoptimized className="h-36 w-full rounded-lg bg-[var(--background)] object-contain" />
                    <p className="mt-2 text-xs font-bold">{image.is_primary ? "الصورة الرئيسية" : "صورة إضافية"}</p>
                    <button type="button" onClick={() => makePrimary(image.id)} disabled={image.is_primary} className="mt-2 w-full rounded-lg border border-[var(--border)] px-2 py-2 text-xs font-bold disabled:opacity-40">
                      {image.is_primary ? "رئيسية حاليًا" : "اجعلها الرئيسية"}
                    </button>
                    <button type="button" onClick={() => deleteImage(image.id)} className="mt-2 w-full rounded-lg bg-red-100 px-2 py-2 text-xs font-bold text-red-700">
                      حذف الصورة
                    </button>
                  </div>
                ))}
              </div>
            )}
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const files = Array.from(e.target.files || []);
                if (saving) {
                  e.currentTarget.value = "";
                  return;
                }
                e.currentTarget.value = "";
                if (!files.length) return;

                const requestId = ++imageSelectionRequest.current;
                imageProcessing.current = true;
                try {
                  const compressedFiles = await Promise.all(
                    files.map((file) => compressProductImage(file))
                  );
                  if (requestId !== imageSelectionRequest.current) return;

                  setImagePreviews(
                    compressedFiles.map((file) => URL.createObjectURL(file))
                  );
                  setSelectedImages(compressedFiles);
                  if (existingImages.length === 0) setPrimaryChoice("new:0");
                } catch (error) {
                  if (requestId !== imageSelectionRequest.current) return;
                  notify(
                    "error",
                    error instanceof Error ? error.message : "تعذر تجهيز الصور للرفع."
                  );
                } finally {
                  if (requestId === imageSelectionRequest.current) {
                    imageProcessing.current = false;
                  }
                }
              }}
              className="mt-3 block w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"
            />
            <p className="mt-1 text-xs text-muted">تقدر تختار صورًا متعددة، وتضيف صورًا لاحقًا دون حذف الصور القديمة. سيتم ضغط الصور الأكبر من 1 ميجابايت إلى WebP بحجم لا يتجاوز 1 ميجابايت.</p>
            {imagePreviews.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {imagePreviews.map((preview, index) => (
                  <div key={`${preview}-${index}`} className="rounded-xl border border-[var(--border)] p-2">
                    <Image src={preview} alt={`صورة جديدة ${index + 1}`} width={400} height={300} unoptimized className="h-36 w-full rounded-lg bg-[var(--background)] object-contain" />
                    <label className="mt-2 flex items-center gap-2 text-xs font-bold">
                      <input type="radio" name="primary-image-choice" checked={primaryChoice === `new:${index}`} onChange={() => setPrimaryChoice(`new:${index}`)} />
                      اجعلها الصورة الرئيسية
                    </label>
                  </div>
                ))}
              </div>
            )}
          </div>
          <label className="text-sm md:col-span-2">رابط صورة خارجي (اختياري)
            <input type="url" value={form.image_url} onChange={(e) => updateField("image_url", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm md:col-span-2">الوصف
            <textarea maxLength={5000} rows={4} value={form.description} onChange={(e) => updateField("description", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <label className="text-sm md:col-span-2">الوصف بالإنجليزية (اختياري)
            <textarea maxLength={5000} rows={4} dir="ltr" value={form.description_en} onChange={(e) => updateField("description_en", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
          </label>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button disabled={saving} className="rounded-xl bg-primary px-5 py-3 font-bold text-white disabled:opacity-50">{saving ? "جارٍ الحفظ..." : "حفظ"}</button>
            <button type="button" onClick={() => {
              imageSelectionRequest.current += 1;
              imageProcessing.current = false;
              setSelectedImages([]);
              setImagePreviews([]);
              setShowForm(false);
            }} className="rounded-xl border border-[var(--border)] px-5 py-3 font-bold">إلغاء</button>
          </div>
        </form>
      )}

      {loading && (
        <div className="mt-6 space-y-3" aria-label="جارٍ تحميل المنتجات">
          {[1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="flex items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="ebaiddor-skeleton h-16 w-16 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <div className="ebaiddor-skeleton h-4 w-2/3 rounded" />
                <div className="ebaiddor-skeleton mt-3 h-3 w-1/3 rounded" />
                <div className="ebaiddor-skeleton mt-3 h-3 w-1/2 rounded" />
              </div>
              <div className="ebaiddor-skeleton h-9 w-16 rounded-lg" />
            </div>
          ))}
        </div>
      )}
      {!loading && loadError && (
        <div className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
          <p className="text-sm text-[var(--accent)]">{loadError}</p>
          <button onClick={() => void load()} className="mt-4 rounded-xl bg-primary px-5 py-2 font-bold text-white">
            إعادة المحاولة
          </button>
        </div>
      )}
      {!loading && !loadError && products.length === 0 && <p className="mt-6 text-muted">لا توجد منتجات.</p>}
      <div className="mt-5 space-y-3">
        {!loading && !loadError && products.map((product) => (
          <article key={product.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="min-w-0">
              <h2 className="font-black">{product.name}</h2>
              <p className="mt-1 text-xs text-muted">SKU: {product.sku} · ID: {product.id}</p>
              <p className="mt-1 text-sm">{(product.price / 100).toLocaleString("ar-EG")} ج.م</p>
              <p className="mt-1 text-xs text-muted">{product.is_active ? "نشط" : "متوقف"} · مخزون المنتج: {product.total_stock_quantity}</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => startEdit(product)} className="rounded-xl border border-[var(--border)] px-3 py-2 text-sm font-bold">تعديل</button>
              <button onClick={() => toggleActive(product)} className="rounded-xl bg-primary px-3 py-2 text-sm font-bold text-white">{product.is_active ? "إيقاف" : "تفعيل"}</button>
              <button
                onClick={() => deleteProduct(product)}
                disabled={deletingId === product.id}
                className="rounded-xl bg-red-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                {deletingId === product.id ? "جارٍ الحذف..." : "حذف"}
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
