"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Category = {
  id: number;
  name: string;
  name_en?: string | null;
  slug: string;
  description: string | null;
  description_en?: string | null;
  image_url: string | null;
  parent_id: number | null;
  is_active: boolean;
  sort_order: number;
};

const emptyForm = {
  name: "",
  name_en: "",
  slug: "",
  description: "",
  description_en: "",
  image_url: "",
  parent_id: "",
  sort_order: "0",
};

export default function AdminCategoriesPage() {
  const { notify } = useFeedback();
  const [items, setItems] = useState<Category[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const request = useCallback(async (url: string, options: RequestInit = {}) => {
    const token = getAccessToken();
    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...options.headers,
      },
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.detail || `خطأ HTTP ${response.status}`);
    }
    if (response.status === 204) return null;
    return response.json();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await request("/backend-api/categories/admin/all"));
    } catch {
      notify("error", "تعذر تحميل الأقسام. تحقق من الاتصال ثم حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, [request, notify]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function edit(item: Category) {
    setEditing(item.id);
    setForm({
      name: item.name,
      name_en: item.name_en || "",
      slug: item.slug,
      description: item.description || "",
      description_en: item.description_en || "",
      image_url: item.image_url || "",
      parent_id: item.parent_id?.toString() || "",
      sort_order: item.sort_order.toString(),
    });
  }

  function reset() {
    setEditing(null);
    setForm(emptyForm);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      name_en: form.name_en.trim() || null,
      slug: form.slug.trim(),
      description: form.description.trim() || null,
      description_en: form.description_en.trim() || null,
      image_url: form.image_url.trim() || null,
      parent_id: form.parent_id ? Number(form.parent_id) : null,
      sort_order: Number(form.sort_order),
    };
    try {
      await request(
        editing
          ? `/backend-api/categories/${editing}`
          : "/backend-api/categories",
        {
          method: editing ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        },
      );
      notify("success", editing ? "تم تحديث القسم بنجاح." : "تمت إضافة القسم بنجاح.");
      reset();
      await load();
    } catch {
      notify("error", "تعذر حفظ القسم. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(item: Category) {
    try {
      await request(`/backend-api/categories/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      await load();
      notify("success", item.is_active ? "تم إيقاف القسم بنجاح." : "تم تفعيل القسم بنجاح.");
    } catch {
      notify("error", "تعذر تحديث حالة القسم. حاول مرة أخرى.");
    }
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">إدارة الأقسام</h1>
        <p className="mt-1 text-sm opacity-70">إضافة الأقسام وتعديلها وتنظيمها.</p>
      </div>

      <form onSubmit={save} className="grid gap-3 rounded-2xl border border-[var(--border)] p-4 sm:grid-cols-2">
        <h2 className="font-bold sm:col-span-2">{editing ? "تعديل القسم" : "إضافة قسم جديد"}</h2>
        <input required minLength={2} maxLength={120} placeholder="اسم القسم" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="rounded-xl border p-3" />
        <input maxLength={120} placeholder="اسم القسم بالإنجليزية (اختياري)" value={form.name_en} onChange={e => setForm({ ...form, name_en: e.target.value })} className="rounded-xl border p-3" dir="ltr" />
        <input required minLength={2} maxLength={140} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="الرابط مثل: doors" value={form.slug} onChange={e => setForm({ ...form, slug: e.target.value })} className="rounded-xl border p-3 text-left" dir="ltr" />
        <input placeholder="رابط صورة القسم (اختياري)" value={form.image_url} onChange={e => setForm({ ...form, image_url: e.target.value })} className="rounded-xl border p-3 sm:col-span-2" dir="ltr" />
        <textarea placeholder="الوصف (اختياري)" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="rounded-xl border p-3 sm:col-span-2" rows={2} />
        <textarea placeholder="الوصف بالإنجليزية (اختياري)" value={form.description_en} onChange={e => setForm({ ...form, description_en: e.target.value })} className="rounded-xl border p-3 sm:col-span-2" rows={2} dir="ltr" />
        <select value={form.parent_id} onChange={e => setForm({ ...form, parent_id: e.target.value })} className="rounded-xl border p-3">
          <option value="">قسم رئيسي</option>
          {items.filter(item => item.id !== editing).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input type="number" placeholder="ترتيب العرض" value={form.sort_order} onChange={e => setForm({ ...form, sort_order: e.target.value })} className="rounded-xl border p-3" />
        <div className="flex gap-2 sm:col-span-2">
          <button disabled={saving} className="rounded-xl bg-[var(--primary)] px-5 py-3 text-white disabled:opacity-50">{saving ? "جارٍ الحفظ..." : editing ? "حفظ التعديلات" : "إضافة القسم"}</button>
          {editing !== null && <button type="button" onClick={reset} className="rounded-xl border px-5 py-3">إلغاء</button>}
        </div>
      </form>

      <div className="space-y-3">
        <h2 className="font-bold">الأقسام ({items.length})</h2>
        {loading ? <p>جارٍ التحميل...</p> : items.length === 0 ? <p>لا توجد أقسام.</p> : items.map(item => (
          <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-4">
            <div>
              <p className="font-bold">{item.name}</p>
              <p className="text-sm opacity-65" dir="ltr">{item.slug}</p>
              <p className="text-xs opacity-65">ID: {item.id} · الترتيب: {item.sort_order} · {item.is_active ? "نشط" : "متوقف"}</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => edit(item)} className="rounded-lg border px-3 py-2 text-sm">تعديل</button>
              <button onClick={() => void toggle(item)} className="rounded-lg border px-3 py-2 text-sm">{item.is_active ? "إيقاف" : "تفعيل"}</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
