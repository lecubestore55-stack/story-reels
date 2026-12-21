"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "./i18n";

const TABS = [
  { group: "Create", href: "/remakes", icon: "🎬", label: "Muse remakes", match: (p: string) => p.startsWith("/remakes") },
  { group: "Create", href: "/", icon: "📖", label: "Stories", match: (p: string) => p === "/" || p.startsWith("/references") },
  { group: "Create", href: "/recipes", icon: "🍰", label: "Recipe reels", match: (p: string) => p === "/recipes" },
  { group: "Create", href: "/recipes/mine", icon: "🔗", label: "From my recipe", match: (p: string) => p.startsWith("/recipes/mine") },
  { group: "Publish", href: "/to-post", icon: "📤", label: "To post", match: (p: string) => p.startsWith("/to-post") },
  { group: "Publish", href: "/dashboard", icon: "📊", label: "Dashboard", match: (p: string) => p.startsWith("/dashboard") },
  { group: "Grow", href: "/pages-kit", icon: "🧩", label: "New pages", match: (p: string) => p.startsWith("/pages-kit") },
  { group: "Grow", href: "/sites", icon: "🌐", label: "My sites", match: (p: string) => p.startsWith("/sites") },
  { group: "Account", href: "/usage", icon: "💰", label: "AI usage", match: (p: string) => p.startsWith("/usage") },
  { group: "Account", href: "/agents", icon: "👥", label: "Agents", match: (p: string) => p.startsWith("/agents") },
  { group: "Account", href: "/settings", icon: "⚙️", label: "Settings", match: (p: string) => p.startsWith("/settings") },
  { group: "Account", href: "/guide", icon: "❓", label: "Guide", match: (p: string) => p.startsWith("/guide") },
];
const AGENT_TABS = new Set(["/dashboard", "/to-post", "/remakes", "/sites", "/pages-kit", "/usage", "/guide"]);

export function Tabs() {
  const t = useT();
  const path = usePathname() || "/";
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    if (path === "/login") return;
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((d) => setRole(d?.role || null)).catch(() => {});
  }, [path]);
  if (path === "/login") return <nav className="tabs" />;
  const tabs = role === "admin" ? TABS : role === "agent" ? TABS.filter((t) => AGENT_TABS.has(t.href)) : [];
  const groups = [...new Set(tabs.map((x) => x.group))];
  return (
    <nav className={`tabs${role === "agent" ? " agent" : ""}`}>
      {groups.map((g) => (
        <div key={g} className="tab-group">
          <div className="tab-group-title">{t(g)}</div>
          {tabs.filter((x) => x.group === g).map((x) => (
            <a key={x.href} href={x.href} className={x.match(path) ? "active" : ""}><span className="ico">{x.icon}</span><span>{t(x.label)}</span></a>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Light / dark switch, remembered in this browser. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("theme"); } catch {}
    const t = saved === "light" || saved === "dark" ? saved : window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
    setTheme(t);
    document.documentElement.dataset.theme = t;
  }, []);
  return (
    <button className="theme-toggle" title="☀️ / 🌙" onClick={() => {
      const t = theme === "dark" ? "light" : "dark";
      setTheme(t);
      document.documentElement.dataset.theme = t;
      try { localStorage.setItem("theme", t); } catch {}
    }}>{theme === "dark" ? "☀️" : "🌙"}</button>
  );
}
