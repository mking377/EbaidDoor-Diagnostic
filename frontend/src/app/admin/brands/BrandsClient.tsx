"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getAccessToken } from "@/lib/auth";
import { useFeedback } from "@/components/FeedbackProvider";

type Brand = {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  is_active: boolean;
};

const emptyForm = {
  name: "",
  slug: "",
  description: "",
  logo_url: "",
};

export default function AdminBrandsPage() {
  const { notify } = useFeedback();
  const [items, setItems] = useState<Brand[]>([]);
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
      setItems(await request("/backend-api/brands/admin/all"));
    } catch {
      notify("error", "تعذر تحميل العلامات التجارية. تحقق من الاتصال ثم حاول مرة أخرى.");
    } finally {
      setLoading(false);
    }
  }, [request, notify]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function edit(item: Brand) {
    setEditing(item.id);
    setForm({
      name: item.name,
      slug: item.slug,
      description: item.description || "",
      logo_url: item.logo_url || "",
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
      slug: form.slug.trim(),
      description: form.description.trim() || null,
      logo_url: form.logo_url.trim() || null,
    };
    try {
      await request(
        editing ? `/backend-api/brands/${editing}` : "/backend-api/brands",
        {
          method: editing ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        },
      );
      notify("success", editing ? "تم تحديث العلامة التجارية بنجاح." : "تمت إضافة العلامة التجارية بنجاح.");
      reset();
      await load();
    } catch {
      notify("error", "تعذر حفظ العلامة التجارية. راجع البيانات وحاول مرة أخرى.");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(item: Brand) {
    try {
      await request(`/backend-api/brands/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      await load();
      notify("success", item.is_active ? "تم إيقاف العلامة التجارية بنجاح." : "تم تفعيل العلامة التجارية بنجاح.");
    } catch {
      notify("error", "تعذر تحديث حالة العلامة التجارية. حاول مرة أخرى.");
    }
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">العلامات التجارية</h1>
        <p className="mt-1 text-sm opacity-70">إضافة العلامات التجارية وتعديلها وإدارة ظهورها.</p>
      </div>

      <form onSubmit={save} className="grid gap-3 rounded-2xl border border-[var(--border)] p-4 sm:grid-cols-2">
        <h2 className="font-bold sm:col-span-2">
          {editing ? "تعديل العلامة التجارية" : "إضافة علامة تجارية"}
        </h2>

        <input
          required minLength={2} maxLength={120}
          placeholder="اسم العلامة التجارية"
          value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })}
          className="rounded-xl border p-3"
        />

        <input
          required minLength={2} maxLength={140}
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          placeholder="الرابط مثل: brand-name"
          value={form.slug}
          onChange={e => setForm({ ...form, slug: e.target.value })}
          className="rounded-xl border p-3 text-left"
          dir="ltr"
        />

        <input
          maxLength={1000}
          placeholder="رابط الشعار (اختياري)"
          value={form.logo_url}
          onChange={e => setForm({ ...form, logo_url: e.target.value })}
          className="rounded-xl border p-3 sm:col-span-2"
          dir="ltr"
        />

        <textarea
          maxLength={1000}
          placeholder="الوصف (اختياري)"
          value={form.description}
          onChange={e => setForm({ ...form, description: e.target.value })}
          className="rounded-xl border p-3 sm:col-span-2"
          rows={2}
        />

        <div className="flex gap-2 sm:col-span-2">
          <button
            disabled={saving}
            className="rounded-xl bg-[var(--primary)] px-5 py-3 text-white disabled:opacity-50"
          >
            {saving ? "جارٍ الحفظ..." : editing ? "حفظ التعديلات" : "إضافة العلامة"}
          </button>
          {editing !== null && (
            <button type="button" onClick={reset} className="rounded-xl border px-5 py-3">
              إلغاء
            </button>
          )}
        </div>
      </form>

      <div className="space-y-3">
        <h2 className="font-bold">العلامات التجارية ({items.length})</h2>

        {loading ? (
          <p>جارٍ التحميل...</p>
        ) : items.length === 0 ? (
          <p>لا توجد علامات تجارية.</p>
        ) : (
          items.map(item => (
            <article
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-4"
            >
              <div>
                <p className="font-bold">{item.name}</p>
                <p className="text-sm opacity-65" dir="ltr">{item.slug}</p>
                <p className="text-xs opacity-65">
                  ID: {item.id} · {item.is_active ? "نشطة" : "متوقفة"}
                </p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => edit(item)} className="rounded-lg border px-3 py-2 text-sm">
                  تعديل
                </button>
                <button onClick={() => void toggle(item)} className="rounded-lg border px-3 py-2 text-sm">
                  {item.is_active ? "إيقاف" : "تفعيل"}
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
