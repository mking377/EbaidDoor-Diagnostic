"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { logout } from "@/lib/auth";

const links = [
  { href: "/admin", label: "الرئيسية", mark: "01" },
  { href: "/admin/orders", label: "الطلبات", mark: "02" },
  { href: "/admin/products", label: "المنتجات", mark: "03" },
  { href: "/admin/inventory", label: "المخزون", mark: "04" },
  { href: "/admin/categories", label: "الأقسام", mark: "05" },
  { href: "/admin/brands", label: "العلامات التجارية", mark: "06" },
];

function isActive(pathname: string, href: string) {
  return href === "/admin"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

function MenuIcon({ close = false }: { close?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className="h-5 w-5"
      aria-hidden="true"
    >
      {close ? (
        <path d="m6 6 12 12M18 6 6 18" />
      ) : (
        <path d="M4 7h16M4 12h16M4 17h16" />
      )}
    </svg>
  );
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function handlePopState() {
      setMenuOpen(false);
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  async function handleLogout() {
    setMenuOpen(false);
    await logout();
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[var(--background)] lg:flex">
      {menuOpen && (
        <button
          type="button"
          aria-label="إغلاق القائمة"
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] lg:hidden"
        />
      )}

      <aside
        id="admin-sidebar"
        aria-label="القائمة الرئيسية"
        className={`fixed inset-y-0 right-0 z-50 flex h-dvh w-[min(18rem,85vw)] shrink-0 flex-col overflow-y-auto bg-[#17212b] px-5 py-7 text-white shadow-2xl transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:translate-x-0 lg:shadow-none ${
          menuOpen ? "visible translate-x-0" : "invisible translate-x-full lg:visible"
        }`}
      >
        <div className="flex items-start justify-between border-b border-white/10 pb-7">
          <Link
            href="/admin"
            onClick={() => setMenuOpen(false)}
            className="block"
          >
            <span className="block text-xl font-black tracking-wide">
              عبيد للتجارة
            </span>
            <span className="mt-2 block text-xs font-medium text-slate-400">
              نظام إدارة المتجر
            </span>
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="إغلاق القائمة"
            className="rounded-xl p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white lg:hidden"
          >
            <MenuIcon close />
          </button>
        </div>

        <div className="mt-8">
          <p className="mb-4 px-3 text-[11px] font-bold tracking-widest text-slate-500">
            القائمة الرئيسية
          </p>

          <nav className="space-y-2">
            {links.map((link) => {
              const active = isActive(pathname, link.href);

              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold transition-colors ${
                    active
                      ? "bg-white text-[#17212b] shadow-sm"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span
                    className={`text-[10px] font-black ${
                      active ? "text-[#a36b36]" : "text-slate-500"
                    }`}
                  >
                    {link.mark}
                  </span>
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto space-y-3 border-t border-white/10 pt-5">
          <Link
            href="/"
            onClick={() => setMenuOpen(false)}
            className="flex items-center rounded-xl px-3 py-3 text-sm font-bold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            العودة إلى المتجر
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full rounded-xl border border-red-400/20 px-3 py-3 text-right text-sm font-bold text-red-300 transition-colors hover:bg-red-500/10"
          >
            تسجيل الخروج
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label={menuOpen ? "إغلاق القائمة" : "فتح القائمة"}
                aria-expanded={menuOpen}
                aria-controls="admin-sidebar"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--foreground)] transition-colors hover:bg-[var(--background)] lg:hidden"
              >
                <MenuIcon close={menuOpen} />
              </button>

              <div className="lg:hidden">
                <Link href="/admin" className="text-lg font-black text-primary">
                  عبيد للتجارة
                </Link>
                <p className="mt-1 text-xs text-muted">إدارة المتجر</p>
              </div>

              <div className="hidden lg:block">
                <p className="text-sm font-bold text-muted">مساحة الإدارة</p>
                <p className="mt-1 text-xs text-muted">
                  إدارة ومتابعة نشاط المتجر
                </p>
              </div>
            </div>

          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
