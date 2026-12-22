"use client";

// Big alert with a sound, on every page: a reel to post now, or a reel that passed its views goal and needs the recipe link.
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "./i18n";
import { Flag } from "./ui";

interface Item { id: string; page_name: string; title: string; market?: string | null; plays?: number | null }
interface Invite { id: string; kind: "kit" | "page"; page_id?: string; kit_id: string; idx: number; page_name: string; admin_name: string | null; admin_url: string; fb_url: string | null; agent: string; market?: string | null }
interface ToConnect { id: string; page_name: string; market?: string | null; admin_profile: string | null; agent: string }
interface Alerts { manual: boolean; posts: Item[]; links: Item[]; invites?: Invite[]; toConnect?: ToConnect[] }

const SNOOZE_MIN = 10;
let ctx: AudioContext | null = null;

function audio() {
  try { ctx = ctx || new (window.AudioContext || (window as any).webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); } catch { ctx = null; }
  return ctx;
}

/** Loud two-tone alarm (about 3 s), hard to miss even with other tabs playing. */
export function chime() {
  const c = audio();
  if (!c) return;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -10; comp.ratio.value = 4;
  const master = c.createGain(); master.gain.value = 0.9;
  master.connect(comp).connect(c.destination);
  const start = c.currentTime + 0.02;
  for (let i = 0; i < 8; i++) {
    const t0 = start + i * 0.36;
    for (const [type, f, vol] of [["square", i % 2 ? 740 : 988, 0.35], ["sawtooth", i % 2 ? 370 : 494, 0.25]] as const) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      g.gain.setValueAtTime(vol, t0 + 0.28);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.33);
      o.connect(g).connect(master); o.start(t0); o.stop(t0 + 0.34);
    }
  }
  try { navigator.vibrate?.([300, 120, 300, 120, 600]); } catch { /* not supported */ }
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
  const [bannerOff, setBannerOff] = useState("");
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
      const keys = [...d.links.map((x) => `l${x.id}`), ...(d.manual ? d.posts.map((x) => `p${x.id}`) : []), ...(d.invites || []).map((x) => `i${x.id}`), ...(d.toConnect || []).map((x) => `c${x.id}`)];
      if (!keys.length) { setOpen(false); return; }
      const seen = new Set((store.get("alertSeen") || "").split(",").filter(Boolean));
      const fresh = keys.some((k) => !seen.has(k));
      const snoozed = Number(store.get("alertSnooze") || 0) > Date.now();
      if (!fresh && snoozed) return;
      store.set("alertSeen", keys.join(","));
      chime();
      if (path !== "/to-post" || (d.invites || []).length || (d.toConnect || []).length) setOpen(true);
      if (document.hidden && "Notification" in window && Notification.permission === "granted") {
        const n = new Notification("Reelmaker", { body: d.links.length ? t("🔥 {n} reels need the recipe link now", { n: d.links.length }) : d.posts.length ? t("📤 {n} reels to post now", { n: d.posts.length }) : d.invites?.length ? t("👤 {n} admin invitations to accept", { n: d.invites.length }) : t("🔌 {n} agent pages to connect", { n: d.toConnect?.length || 0 }), tag: "reelmaker" });
        n.onclick = () => { window.focus(); window.location.href = "/to-post"; };
      }
    };
    check();
    const i = setInterval(check, 60_000);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(i); window.removeEventListener("focus", onFocus); window.removeEventListener("pointerdown", unlock); };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!a) return null;
  const nLinks = a.links.length, nPosts = a.manual ? a.posts.length : 0, invites = a.invites || [], nInv = invites.length, toConnect = a.toConnect || [], nCon = toConnect.length;
  const sig = `${nLinks}-${nPosts}-${nInv}-${nCon}-${a.links.map((x) => x.id).join(",")}-${invites.map((x) => x.id).join(",")}`;
  const accept = async (x: Invite) => {
    const [u, body] = x.kind === "page" ? [`/api/pages/${x.page_id}`, { invite_accepted: true }] : [`/api/page-kits/${x.kit_id}`, { idx: x.idx, action: "admin_accepted" }];
    await fetch(u, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setA({ ...a, invites: invites.filter((y) => y.id !== x.id) });
  };
  const banner = (nLinks > 0 || nPosts > 0 || nInv > 0 || nCon > 0) && bannerOff !== sig && path !== "/login" ? (
    <div className={`alert-banner${nLinks ? " hot" : ""}`} role="status">
      <a href={nLinks || nPosts ? "/to-post" : "/pages-kit"} onClick={(e) => { if (!nLinks && !nPosts) { e.preventDefault(); setOpen(true); } }} className="alert-banner-text">
        {nLinks > 0 && <span>🔥 {t("{n} reels need the recipe link now", { n: nLinks })}</span>}
        {nPosts > 0 && <span>📤 {t("{n} reels to post now", { n: nPosts })}</span>}
        {nInv > 0 && <span>👤 {t("{n} admin invitations to accept", { n: nInv })}</span>}
        {nCon > 0 && <span>🔌 {t("{n} agent pages to connect", { n: nCon })}</span>}
        <b>{nLinks || nPosts ? t("Open To post") : t("See them")} →</b>
      </a>
      <button className="alert-banner-x" aria-label={t("Hide")} onClick={() => setBannerOff(sig)}>✕</button>
    </div>
  ) : null;
  if (!open) return banner;
  const later = () => { store.set("alertSnooze", String(Date.now() + SNOOZE_MIN * 60_000)); setOpen(false); };
  const go = () => { store.set("alertSnooze", String(Date.now() + SNOOZE_MIN * 60_000)); window.location.href = "/to-post"; };
  const posts = a.manual ? a.posts : [];
  return (
    <>{banner}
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
        {invites.length > 0 && (
          <>
            <div className="alert-big">👤 {t("Accept the admin invitation")}</div>
            <p className="small" style={{ textAlign: "center", marginTop: 0 }}>{t("An agent added your profile as admin of a new page. Log in to that profile on Facebook, open the notifications and accept, then press Accepted.")}</p>
            <ul className="alert-list">{invites.slice(0, 6).map((x) => (
              <li key={x.id} className="inv-row">
                <span>{x.market && <Flag m={x.market} size={18} />} <b dir="auto">{x.page_name}</b> · 👤 {x.admin_url ? <a href={x.admin_url} target="_blank" rel="noreferrer">{x.admin_name}</a> : <b>{x.admin_name || "?"}</b>} <span className="muted small">· {t("by {name}", { name: x.agent })}</span></span>
                <span className="inv-do">
                  <a className="btn" href="https://www.facebook.com/notifications" target="_blank" rel="noreferrer">🔔 {t("Notifications")} ↗</a>
                  {x.fb_url && <a className="btn" href={x.fb_url} target="_blank" rel="noreferrer">{t("Open the page")} ↗</a>}
                  <button className="primary" onClick={() => accept(x)}>✓ {t("Accepted")}</button>
                </span>
              </li>
            ))}</ul>
          </>
        )}
        {toConnect.length > 0 && (
          <>
            <div className="alert-big">🔌 {t("Connect the agents' pages")}</div>
            <p className="small" style={{ textAlign: "center", marginTop: 0 }}>{t("The agents can't post on these pages until you connect them. Log in to Facebook with the admin profile of the page, then press Connect Facebook pages on the Dashboard.")}</p>
            <ul className="alert-list">{toConnect.slice(0, 6).map((x) => (
              <li key={x.id}>{x.market && <Flag m={x.market} size={18} />} <b dir="auto">{x.page_name}</b>{x.admin_profile && <> · 👤 {x.admin_profile}</>} <span className="muted small">· {t("by {name}", { name: x.agent })}</span></li>
            ))}</ul>
            <div className="row" style={{ justifyContent: "center" }}><a className="btn primary" href="/dashboard">ⓕ {t("Connect Facebook pages")}</a></div>
          </>
        )}
        <div className="row" style={{ gap: 10, justifyContent: "center", marginTop: 14 }}>
          {(a.links.length > 0 || posts.length > 0) && <button className="primary big" onClick={go}>{t("Open To post")}</button>}
          <button onClick={later}>{t("Later ({n} min)", { n: SNOOZE_MIN })}</button>
        </div>
      </div>
    </div>
    </>
  );
}
