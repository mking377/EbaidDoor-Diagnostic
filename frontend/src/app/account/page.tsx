"use client";
import Link from "next/link";

import { useState, useSyncExternalStore } from "react";

import SiteHeader from "@/components/SiteHeader";
import { useFeedback } from "@/components/FeedbackProvider";
import { getGuestCartCount, loadGuestCart } from "@/lib/cart";
import { useRouter } from "next/navigation";
import {
  mergeGuestCart,
  saveTokens,
  type AuthTokens,
} from "@/lib/auth";

type Mode = "login" | "register";

function subscribeGuestCart(callback: () => void) {
  window.addEventListener("ebaiddor-guest-cart-change", callback);
  window.addEventListener("storage", callback);

  return () => {
    window.removeEventListener("ebaiddor-guest-cart-change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getGuestCartSnapshot() {
  return getGuestCartCount(loadGuestCart());
}

function getGuestCartServerSnapshot() {
  return 0;
}

export default function AccountPage() {
  const router = useRouter();
  const { notify } = useFeedback();
  const [mode, setMode] = useState<Mode>("login");
  const cartCount = useSyncExternalStore(
    subscribeGuestCart,
    getGuestCartSnapshot,
    getGuestCartServerSnapshot,
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);

    try {
      if (mode === "register") {
        const response = await fetch("/backend-api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim(),
            password,
          }),
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data.detail || ("تعذر إنشاء الحساب. راجع البيانات وحاول مرة أخرى."),
          );
        }

        setMode("login");
        setPassword("");
        notify("success", "تم إنشاء الحساب بنجاح. سجّل الدخول الآن.");
        return;
      }

      const response = await fetch("/backend-api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || ("البريد الإلكتروني أو كلمة المرور غير صحيحة."));
      }

      saveTokens(data as AuthTokens);
      sessionStorage.removeItem("ebaiddor_is_admin");
      window.dispatchEvent(new Event("ebaiddor-auth-state-change"));
      setEmail("");
      setPassword("");

      const permissionCheck = await fetch("/backend-api/products/admin/all?limit=1", {
        headers: { Authorization: `Bearer ${data.access_token}` },
        cache: "no-store",
      });

      if (permissionCheck.ok) {
        const sessionResponse = await fetch("/api/admin-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            access_token: data.access_token,
            expires_in: data.expires_in,
          }),
        });

        if (!sessionResponse.ok) {
          throw new Error("تعذر إنشاء جلسة الإدارة الآمنة. حاول تسجيل الدخول مرة أخرى.");
        }

        sessionStorage.setItem("ebaiddor_is_admin", "1");
        window.dispatchEvent(new Event("ebaiddor-auth-state-change"));

        notify("success", "تم تسجيل دخول المدير بنجاح.");
        router.push("/admin");
        router.refresh();
        return;
      }

      if (permissionCheck.status !== 403) {
        throw new Error("تعذر التحقق من صلاحيات الحساب. حاول مرة أخرى.");
      }

      const clearAdminSession = await fetch("/api/admin-session", {
        method: "DELETE",
      });

      if (!clearAdminSession.ok) {
        throw new Error("تعذر إنهاء جلسة الإدارة السابقة. حاول تسجيل الدخول مرة أخرى.");
      }

      sessionStorage.removeItem("ebaiddor_is_admin");
      window.dispatchEvent(new Event("ebaiddor-auth-state-change"));

      try {
        await mergeGuestCart();
        notify("success", "تم تسجيل الدخول ودمج سلة التسوق بنجاح.");
      } catch {
        notify("warning", "تم تسجيل الدخول، لكن تعذر دمج السلة تلقائيًا. يمكنك مراجعة سلتك.");
      }

      router.push("/cart");
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "حدث خطأ غير معروف أثناء تنفيذ الطلب.";

      console.error("[Account] Authentication flow failed:", error);
      notify("error", message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <SiteHeader cartCount={cartCount} />
      <main className="min-h-screen px-4 py-10">
        <div className="mx-auto max-w-md">
          <section className="mt-8 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-black">
            {mode === "login" ? ("تسجيل الدخول") : ("إنشاء حساب جديد")}
          </h1>

          <p className="mt-2 text-sm text-muted">
            {mode === "login"
              ? "سجّل الدخول لمتابعة طلباتك وإتمام الشراء."
              : "أنشئ حسابك للبدء في التسوق وإرسال الطلبات."}
          </p>

          <div className="mt-6 grid grid-cols-2 rounded-xl bg-[var(--background)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                                      }}
              className={`rounded-lg py-2 text-sm font-bold ${
                mode === "login"
                  ? "bg-primary text-white"
                  : "text-muted"
              }`}
            >
              دخول
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("register");
                                      }}
              className={`rounded-lg py-2 text-sm font-bold ${
                mode === "register"
                  ? "bg-primary text-white"
                  : "text-muted"
              }`}
            >
              حساب جديد
            </button>
          </div>

          <form onSubmit={submit} autoComplete="off" className="mt-6 space-y-4">
            {mode === "register" && (
              <label className="block">
                <span className="mb-2 block text-sm font-bold">
                  {"الاسم بالكامل"}
                </span>
                <input
                  required
                  minLength={2}
                  maxLength={150}
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 outline-none focus:border-[var(--accent)]"
                />
              </label>
            )}

            <label className="block">
              <span className="mb-2 block text-sm font-bold">
                {"البريد الإلكتروني"}
              </span>
              <input
                required
                type="email"
                autoComplete="off"
                name="account-email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 outline-none focus:border-[var(--accent)]"
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-bold">
                {"كلمة المرور"}
              </span>
              <input
                required
                type="password"
                minLength={10}
                maxLength={128}
                autoComplete="new-password"
                name="account-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-4 py-3 outline-none focus:border-[var(--accent)]"
              />
              {mode === "register" && (
                <span className="mt-1 block text-xs text-muted">
                  {"كلمة المرور"} لا تقل عن 10 أحرف.
                </span>
              )}
            </label>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-primary px-4 py-3 font-bold text-white transition hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              {loading
                ? "يرجى الانتظار..."
                : mode === "login"
                  ? "تسجيل الدخول"
                  : "إنشاء الحساب"}
            </button>
          </form>

          <Link
            href="/"
            className="mt-6 block text-center text-sm font-bold text-muted"
          >
            {"العودة للمتجر"}
          </Link>
        </section>
        </div>
      </main>
    </>
  );
}
