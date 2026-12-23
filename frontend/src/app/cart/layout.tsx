import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "سلة التسوق",
  description: "راجع المنتجات والكميات في سلة تسوق عبيد للتجارة.",
  robots: {
    index: false,
    follow: false,
    noarchive: true,
  },
};

export default function CartLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
