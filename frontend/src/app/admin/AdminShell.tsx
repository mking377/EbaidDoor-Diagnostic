"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { logout } from "@/lib/auth";

const links = [
  { href: "/admin", label: "الرئيسية" },
  { href: "/admin/orders", label: "الطلبات" },
  { href: "/admin/products", label: "المنتجات" },
  { href: "/admin/inventory", label: "المخزون" },
  { href: "/admin/categories", label: "الأقسام" },
  { href: "/admin/brands", label: "العلامات التجارية" },
];

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await logout();
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <Link href="/admin" className="text-xl font-black text-primary">
            عبيد للتجارة <span className="text-sm text-muted">| الإدارة</span>
          </Link>

          <div className="flex items-center gap-3">
            <Link href="/" className="text-sm font-bold text-muted">
              العودة للمتجر
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white"
            >
              تسجيل الخروج
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-4 pb-3">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold ${
                pathname === link.href
                  ? "bg-primary text-white"
                  : "bg-[var(--background)] text-muted"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
