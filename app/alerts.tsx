"use client";

// Big alert with a sound, on every page: a reel to post now, or a reel that passed its views goal and needs the recipe link.
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "./i18n";
import { Flag } from "./ui";

interface Item { id: string; page_name: string; title: string; market?: string | null; plays?: number | null }
interface Alerts { manual: boolean; posts: Item[]; links: Item[] }

const SNOOZE_MIN = 10;
let ctx: AudioContext | null = null;

function audio() {
  try { ctx = ctx || new (window.AudioContext || (window as any).webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); } catch { ctx = null; }
  return ctx;
}

/** Three rising notes, twice. */
export function chime() {
  const c = audio();
  if (!c) return;
  const notes = [660, 880, 1100, 660, 880, 1100];
  notes.forEach((f, i) => {
    const t0 = c.currentTime + i * 0.22 + (i >= 3 ? 0.35 : 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + 0.22);
  });
}

/** Ask for desktop notifications and unlock the sound (needs a click). */
export async function enableAlerts() {
  audio(); chime();
  if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
}

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export function AlertCenter() {
  const t = useT();
  const path = usePathname();
  const [a, setA] = useState<Alerts | null>(null);
  const [open, setOpen] = useState(false);
  const stop = useRef(false);

  useEffect(() => {
    if (path === "/login") return;
    const unlock = () => audio();
    window.addEventListener("pointerdown", unlock, { once: true });
    const check = async () => {
      if (stop.current) return;
      const res = await fetch("/api/to-post/alerts").catch(() => null);
      if (!res) return;
      if (res.status === 401 || res.status === 403) { stop.current = true; return; }
      if (!res.ok) return;
      const d: Alerts = await res.json();
      setA(d);
      const keys = [...d.links.map((x) => `l${x.id}`), ...(d.manual ? d.posts.map((x) => `p${x.id}`) : [])];
      if (!keys.length) { setOpen(false); return; }
      const seen = new Set((store.get("alertSeen") || "").split(",").filter(Boolean));
      const fresh = keys.some((k) => !seen.has(k));
      const snoozed = Number(store.get("alertSnooze") || 0) > Date.now();
      if (!fresh && snoozed) return;
      store.set("alertSeen", keys.join(","));
      chime();
      if (path !== "/to-post") setOpen(true);
      if (document.hidden && "Notification" in window && Notification.permission === "granted") {
        const n = new Notification("Reelmaker", { body: d.links.length ? t("🔥 {n} reels need the recipe link now", { n: d.links.length }) : t("📤 {n} reels to post now", { n: d.posts.length }), tag: "reelmaker" });
        n.onclick = () => { window.focus(); window.location.href = "/to-post"; };
      }
    };
    check();
    const i = setInterval(check, 60_000);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(i); window.removeEventListener("focus", onFocus); window.removeEventListener("pointerdown", unlock); };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || !a) return null;
  const later = () => { store.set("alertSnooze", String(Date.now() + SNOOZE_MIN * 60_000)); setOpen(false); };
  const go = () => { store.set("alertSnooze", String(Date.now() + SNOOZE_MIN * 60_000)); window.location.href = "/to-post"; };
  const posts = a.manual ? a.posts : [];
  return (
    <div className="alert-overlay" role="alertdialog">
      <div className="alert-box">
        {a.links.length > 0 && (
          <>
            <div className="alert-big">🔥 {t("Add the recipe link now!")}</div>
            <ul className="alert-list">{a.links.slice(0, 5).map((x) => <li key={x.id}>{x.market && <Flag m={x.market} size={18} />} <b>{x.page_name}</b> · {x.title} — {Number(x.plays || 0).toLocaleString()} {t("views")}</li>)}</ul>
          </>
        )}
        {posts.length > 0 && (
          <>
            <div className="alert-big">📤 {t("{n} reels to post now", { n: posts.length })}</div>
            <ul className="alert-list">{posts.slice(0, 5).map((x) => <li key={x.id}>{x.market && <Flag m={x.market} size={18} />} <b>{x.page_name}</b> · {x.title}</li>)}</ul>
          </>
        )}
        <div className="row" style={{ gap: 10, justifyContent: "center", marginTop: 14 }}>
          <button className="primary big" onClick={go}>{t("Open To post")}</button>
          <button onClick={later}>{t("Later ({n} min)", { n: SNOOZE_MIN })}</button>
        </div>
      </div>
    </div>
  );
}
