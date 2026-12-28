"use client";

import { fetchWithRetry } from "@/lib/api-retry";


import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Category = { id: number; name: string };
type Brand = { id: number; name: string };
type Product = {
  id: number; name: string; slug: string; sku: string;
  description?: string | null; name_en?: string | null; description_en?: string | null; price: number;
  compare_at_price?: number | null; stock_quantity: number;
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
  const [existingImages, setExistingImages] = useState<ProductImage[]>([]);
  const [primaryChoice, setPrimaryChoice] = useState("");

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
    } catch (err) {
      setLoadError("تعذر تحميل بيانات المنتجات. تحقق من صلاحيات الدخول والاتصال ثم حاول مرة أخرى.");
      notify("error", "تعذر تحميل المنتجات وبيانات الأقسام والعلامات التجارية. حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function startCreate() {
    setEditing(null);
    setForm(emptyForm);
    setSelectedImages([]);
    setImagePreviews([]);
    setExistingImages([]);
    setPrimaryChoice("");
    setShowForm(true);
  }

  function startEdit(product: Product) {
    setEditing(product.id);
    setSelectedImages([]);
    setImagePreviews([]);
    setExistingImages(product.images || []);
    const currentPrimary = (product.images || []).find((image) => image.is_primary);
    setPrimaryChoice(currentPrimary ? `existing:${currentPrimary.id}` : "");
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
      stock_quantity: "0",
    });
    setShowForm(true);
  }

  function updateField(field: keyof typeof emptyForm, value: string) {
    setForm((old) => ({ ...old, [field]: value }));
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

      // Reject oversized images before saving the product or uploading anything.
      const oversizedImage = selectedImages.find(
        (image) => image.size > 1024 * 1024
      );
      if (oversizedImage) {
        throw new Error(
          `الصورة ${oversizedImage.name} أكبر من 1 ميجابايت. اختر صورة أصغر.`
        );
      }

      const payload = {
        name: form.name.trim(),
        name_en: form.name_en.trim() || null,
        sku: form.sku.trim(),
        description: form.description.trim() || null,
        description_en: form.description_en.trim() || null,
        price,
        compare_at_price: compare,
        category_id: categoryId,
        category_ids: [categoryId],
        brand_id: form.brand_id ? Number(form.brand_id) : null,
        image_url: form.image_url.trim() || null,
        ...(editing === null ? { stock_quantity: Math.max(0, Math.floor(Number(form.stock_quantity) || 0)) } : {}),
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
            <input required minLength={2} maxLength={80} value={form.sku} onChange={(e) => updateField("sku", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3" />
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
          {editing === null && (
            <label className="text-sm">الكمية الافتتاحية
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
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                setSelectedImages(files);
                setImagePreviews(files.map((file) => URL.createObjectURL(file)));
                if (files.length && existingImages.length === 0) setPrimaryChoice("new:0");
                e.currentTarget.value = "";
              }}
              className="mt-3 block w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"
            />
            <p className="mt-1 text-xs text-muted">تقدر تختار صورًا متعددة، وتضيف صورًا لاحقًا دون حذف الصور القديمة. سيتم ضغط كل صورة إلى WebP بحد أقصى 1 ميجابايت.</p>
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
            <button type="button" onClick={() => setShowForm(false)} className="rounded-xl border border-[var(--border)] px-5 py-3 font-bold">إلغاء</button>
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
              <p className="mt-1 text-xs text-muted">{product.is_active ? "نشط" : "متوقف"} · مخزون المنتج: {product.stock_quantity}</p>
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
