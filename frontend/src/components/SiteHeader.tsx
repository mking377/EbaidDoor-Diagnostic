"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ensureValidSession, logout } from "@/lib/auth";
import { useSitePreferences } from "@/components/SitePreferences";

type SiteHeaderProps = {
  cartCount: number;
  onLogout?: () => void;
};

export default function SiteHeader({ cartCount, onLogout }: SiteHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useSitePreferences();

  const [menuOpen, setMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  const productsHref = pathname === "/" ? "#products" : "/#products";
  const categoriesHref = pathname === "/" ? "#categories" : "/#categories";

  useEffect(() => {
    let active = true;

    async function syncAuthState() {
      const token = await ensureValidSession();
      if (!active) return;

      const hasToken = Boolean(token);
      const admin = sessionStorage.getItem("ebaiddor_is_admin") === "1";

      setIsLoggedIn(hasToken);
      setIsAdmin(hasToken && admin);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void syncAuthState();
      }
    }

    void syncAuthState();
    window.addEventListener("ebaiddor-auth-state-change", syncAuthState);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      window.removeEventListener("ebaiddor-auth-state-change", syncAuthState);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    setIsLoggedIn(false);
    setIsAdmin(false);
    onLogout?.();
    router.push("/");
  }

  return (
    <>
      <div className="bg-[#202421] px-4 py-2 text-center text-xs font-medium tracking-wide text-[#d6b783] sm:text-sm">
        أهلاً بيك في عبيد للتجارة — تسوق بسهولة واكتشف منتجاتنا
      </div>

      <header className="sticky top-0 z-40 border-b border-[#b08a58]/30 bg-[var(--surface)]/95 shadow-md backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-6">
          <div className="flex shrink-0 items-center gap-3">
            <Link href="/" aria-label="عبيد للتجارة - الرئيسية" className="group flex items-center gap-2 sm:gap-2.5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#b08a58]/40 bg-[#202421] shadow-md transition-transform group-hover:scale-105 sm:h-14 sm:w-14">
                <Image
                  src="/ebaiddor-mark.svg"
                  alt=""
                  width={42}
                  height={42}
                  aria-hidden="true"
                  className="h-9 w-9 object-contain sm:h-11 sm:w-11"
                />
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-lg font-black tracking-tight text-foreground sm:text-2xl">عبيد للتجارة</span>
                <span className="mt-1.5 hidden text-[9px] font-bold tracking-[0.22em] text-[#c6a575] sm:block sm:text-[10px]">EBAID TRADING</span>
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              aria-label={theme === "light" ? "تفعيل الوضع الداكن" : "تفعيل الوضع الفاتح"}
              title={theme === "light" ? "الوضع الداكن" : "الوضع الفاتح"}
              className="flex h-9 w-9 items-center justify-center rounded-full border sm:h-10 sm:w-10 border-[var(--border)] text-[var(--foreground)] transition-colors hover:bg-[var(--background)]"
            >
              <svg
                viewBox="0 0 24 24"
                className={`h-5 w-5 transition-transform duration-300 ease-out ${
                  theme === "light" ? "rotate-0" : "rotate-45"
                }`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {theme === "light" ? (
                  <>
                    <path d="M20.2 15.4A8.3 8.3 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z" />
                    <path d="M16.5 3.5v3m-1.5-1.5h3" opacity=".65" />
                  </>
                ) : (
                  <>
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
                  </>
                )}
              </svg>
            </button>
          </div>

          <nav className="hidden items-center gap-6 text-sm font-bold xl:flex">
            <Link href="/" className="py-2 text-foreground transition-colors hover:text-primary">الرئيسية</Link>
            <Link href={productsHref} className="py-2 text-foreground transition-colors hover:text-primary">المنتجات</Link>
            <Link href={categoriesHref} className="py-2 text-foreground transition-colors hover:text-primary">التصنيفات</Link>
            {isLoggedIn && <Link href="/account" className="py-2 text-foreground transition-colors hover:text-primary">حسابي</Link>}
            {isAdmin && <Link href="/admin" className="py-2 text-primary transition-colors hover:text-[var(--accent)]">لوحة الإدارة</Link>}
            {!isLoggedIn && <Link href="/account" className="py-2 font-bold text-primary hover:text-[var(--accent)]">تسجيل الدخول</Link>}
            {isLoggedIn && (
              <button type="button" onClick={handleLogout} className="py-2 font-bold text-red-600 transition-colors hover:opacity-75">
                تسجيل الخروج
              </button>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/cart"
              aria-label={`السلة (${cartCount})`}
              title="السلة"
              className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#b08a58]/70 bg-[#202421] text-[#b08a58] shadow-md transition-all hover:-translate-y-0.5 hover:bg-[#303632] sm:h-12 sm:w-12"
            >
              <svg viewBox="0 0 24 24" fill="none" className="block h-7 w-7" aria-hidden="true">
                <path d="M2.5 3.5H5L7.4 15.1C7.6 16.1 8.4 16.8 9.5 16.8H18.2" stroke="#C49A65" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M7 7.5H21.5L19.2 14.2H8.4" stroke="#C49A65" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="10" cy="20" r="1.5" fill="#C49A65" />
                <circle cx="18" cy="20" r="1.5" fill="#C49A65" />
              </svg>
              <span className="absolute -left-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-[var(--surface)] bg-[#b08a58] px-1 text-[10px] font-black leading-none text-[#202421]">
                {cartCount}
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "إغلاق القائمة" : "فتح القائمة"}
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border sm:h-10 sm:w-10 border-[var(--border)] text-foreground transition-all duration-200 hover:-translate-y-0.5 hover:bg-[var(--background)] active:scale-90 xl:hidden"
            >
              {menuOpen ? (
                <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 rotate-90 scale-110 transition-transform duration-300 ease-out" aria-hidden="true">
                  <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 transition-transform duration-300 ease-out" aria-hidden="true">
                  <path d="M4 7H20M4 12H20M4 17H20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            id="mobile-navigation"
            className="ebaiddor-menu-enter border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 xl:hidden"
          >
            <div className="mx-auto flex max-w-7xl flex-col gap-1">
              <Link onClick={() => setMenuOpen(false)} href="/" className="rounded-xl px-4 py-3 font-bold text-foreground transition-colors hover:bg-[var(--background)]">الرئيسية</Link>
              <Link onClick={() => setMenuOpen(false)} href={productsHref} className="rounded-xl px-4 py-3 font-bold text-foreground transition-colors hover:bg-[var(--background)]">المنتجات</Link>
              <Link onClick={() => setMenuOpen(false)} href={categoriesHref} className="rounded-xl px-4 py-3 font-bold text-foreground transition-colors hover:bg-[var(--background)]">التصنيفات</Link>
              {isLoggedIn && <Link onClick={() => setMenuOpen(false)} href="/account" className="rounded-xl px-4 py-3 font-bold text-foreground transition-colors hover:bg-[var(--background)]">حسابي</Link>}
              {isAdmin && <Link onClick={() => setMenuOpen(false)} href="/admin" className="rounded-xl px-4 py-3 font-bold text-primary transition-colors hover:bg-[var(--background)]">لوحة الإدارة</Link>}
              {!isLoggedIn && <Link onClick={() => setMenuOpen(false)} href="/account" className="rounded-xl px-4 py-3 text-right font-bold text-primary">تسجيل الدخول</Link>}
              {isLoggedIn && (
                <button type="button" onClick={handleLogout} className="rounded-xl px-4 py-3 text-right font-bold text-red-600 transition-colors hover:bg-[var(--background)]">
                  تسجيل الخروج
                </button>
              )}
            </div>
          </nav>
        )}
      </header>
    </>
  );
}
