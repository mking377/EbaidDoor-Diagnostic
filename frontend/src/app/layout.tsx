import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import SitePreferencesProvider from "@/components/SitePreferences";
import WhatsAppButton from "@/components/WhatsAppButton";
import FeedbackProvider from "@/components/FeedbackProvider";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.SITE_URL?.trim() || "https://frontend.ebaiddoor.workers.dev",
  ),
  alternates: {
    canonical: "/",
  },
  verification: {
    google: "wYoHeImbfL9XW_XUccm6nqqjNTZWfJCEXxRTJdaQeYs",
  },
  title: {
    default: "عبيد للتجارة | أبواب تجمع بين القوة والجمال",
    template: "%s | عبيد للتجارة",
  },
  description:
    "اكتشف أبواب عبيد للتجارة بتصميمات تجمع بين الأناقة والقوة، واختر الباب المناسب لمنزلك من مجموعتنا.",
  applicationName: "عبيد للتجارة",
  openGraph: {
    type: "website",
    locale: "ar_EG",
    siteName: "عبيد للتجارة",
    title: "عبيد للتجارة | أبواب تجمع بين القوة والجمال",
    description:
      "اكتشف أبواب عبيد للتجارة بتصميمات تجمع بين الأناقة والقوة، واختر الباب المناسب لمنزلك من مجموعتنا.",
  },
  twitter: {
    card: "summary_large_image",
    title: "عبيد للتجارة | أبواب تجمع بين القوة والجمال",
    description:
      "اكتشف أبواب عبيد للتجارة بتصميمات تجمع بين الأناقة والقوة، واختر الباب المناسب لمنزلك من مجموعتنا.",
  },
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body><SitePreferencesProvider><FeedbackProvider>{children}<WhatsAppButton /></FeedbackProvider></SitePreferencesProvider></body>
    </html>
  );
}
