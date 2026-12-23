"use client";

import { useSitePreferences } from "@/components/SitePreferences";

export default function PreferenceControls() {
  const { theme, setTheme } = useSitePreferences();

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        aria-label={theme === "light" ? "تفعيل الوضع الليلي" : "تفعيل الوضع النهاري"}
        title={theme === "light" ? "الوضع الليلي" : "الوضع النهاري"}
        className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#c49a65]/60 bg-[#303632] text-lg font-bold text-[#f3e7d5] shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#414944]"
      >
        {theme === "light" ? "☾" : "☀"}
      </button>
    </div>
  );
}
