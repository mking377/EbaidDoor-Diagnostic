import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "حسابي",
  description: "تسجيل الدخول أو إنشاء حساب في عبيد للتجارة.",
  robots: {
    index: false,
    follow: false,
    noarchive: true,
  },
};

export default function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
