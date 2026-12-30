"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";

type Theme = "light" | "dark";

type Preferences = {
  theme: Theme;
  setTheme: (value: Theme) => void;
};

const PreferencesContext = createContext<Preferences | null>(null);

let currentTheme: Theme = "light";

function getThemeSnapshot(): Theme {
  try {
    const savedTheme = localStorage.getItem("ebaiddor-theme");
    if (savedTheme === "light" || savedTheme === "dark") {
      currentTheme = savedTheme;
    }
  } catch {
    // Keep the current theme if browser storage is unavailable.
  }
  return currentTheme;
}

function getThemeServerSnapshot(): Theme {
  return "light";
}

function subscribeToTheme(callback: () => void) {
  window.addEventListener("ebaiddor-theme-change", callback);
  window.addEventListener("storage", callback);

  return () => {
    window.removeEventListener("ebaiddor-theme-change", callback);
    window.removeEventListener("storage", callback);
  };
}

export function useSitePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error("useSitePreferences must be used inside SitePreferencesProvider");
  }
  return context;
}

export default function SitePreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const theme = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getThemeServerSnapshot,
  );

  useEffect(() => {
    const root = document.documentElement;
    root.lang = "ar";
    root.dir = "rtl";
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
  }, [theme]);

  const setTheme = useCallback((value: Theme) => {
    currentTheme = value;
    try {
      localStorage.setItem("ebaiddor-theme", value);
    } catch {
      // The in-memory theme remains available if storage fails.
    }
    window.dispatchEvent(new Event("ebaiddor-theme-change"));
  }, []);

  return (
    <PreferencesContext.Provider value={{ theme, setTheme }}>
      {children}
    </PreferencesContext.Provider>
  );
}
