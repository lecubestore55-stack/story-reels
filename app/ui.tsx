"use client";

import { MARKETS } from "@/lib/remake/markets";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "./i18n";

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    window.location.href = "/login";
    throw new Error("Not logged in");
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, warnings: data.warnings as any[] | undefined });
  return data as T;
}

export const postJson = (url: string, body: unknown, method = "POST") =>
  api(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Fetch a resource and keep refreshing it while `shouldPoll(data)` is true. */
export function usePolling<T>(url: string, shouldPoll: (d: T) => boolean, everyMs = 3000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef(shouldPoll);
  pollRef.current = shouldPoll;

  const reload = useCallback(async () => {
    try {
      setData(await api<T>(url));
      setError(null);
    } catch (e: any) {
      setError(e.message);
    }
  }, [url]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const d = await api<T>(url);
        if (!alive) return;
        setData(d);
        setError(null);
        timer = setTimeout(tick, pollRef.current(d) ? everyMs : everyMs * 5);
      } catch (e: any) {
        if (!alive) return;
        setError(e.message);
        timer = setTimeout(tick, everyMs * 3);
      }
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [url, everyMs]);

  return { data, error, reload, setData };
}

const STATUS_STYLE: Record<string, string> = {
  ready: "ok", done: "ok", story_review: "warn", characters_review: "warn", frames_review: "warn",
  failed: "bad", uploaded: "run", analyzing: "run", writing: "run", characters: "run",
  frames: "run", clips: "run", rendering: "run", generating: "run", pending: "",
  plan_ready: "warn", image_ready: "warn", video_ready: "ok", reviewed: "ok",
  image_generating: "run", video_generating: "run", reviewing: "run", importing: "run",
};
const STATUS_LABEL: Record<string, string> = {
  story_review: "story ready — review", characters_review: "characters ready — review",
  frames_review: "frames ready — review", clips: "generating video", rendering: "rendering MP4",
  writing: "writing story", characters: "making characters", frames: "making frames",
  plan_ready: "plan ready — review", image_ready: "image ready", video_ready: "video ready",
  image_generating: "making image", video_generating: "making video", reviewing: "reviewing", importing: "downloading the reel",
};

export function Badge({ status }: { status: string }) {
  const t = useT();
  const cls = STATUS_STYLE[status] ?? "";
  return (
    <span className={`badge ${cls}`}>
      {cls === "run" && <span className="spin" style={{ width: 9, height: 9, marginRight: 5, verticalAlign: -1 }} />}
      {t(STATUS_LABEL[status] || status)}
    </span>
  );
}

export function LogoutButton() {
  const t = useT();
  return (
    <button
      className="link"
      onClick={async () => {
        await fetch("/api/logout", { method: "POST" });
        window.location.href = "/login";
      }}
    >
      {t("Log out")}
    </button>
  );
}

export const money = (n: number | string | null | undefined) => `$${Number(n || 0).toFixed(2)}`;

const STAGE_LABEL: Record<string, string> = { progress: "In progress", ready: "Ready to post", scheduled: "Scheduled", posted: "Posted", viral: "Viral", skipped: "Skipped" };
const STAGE_ICON: Record<string, string> = { progress: "⏳", ready: "✅", scheduled: "🕒", posted: "📤", viral: "🔥", skipped: "⏸" };
export function StageTag({ stage }: { stage: string }) {
  const t = useT();
  return <span className={`stage stage-${stage}`}>{STAGE_ICON[stage]} {t(STAGE_LABEL[stage] || stage)}</span>;
}

export const kfmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));

/** Country flag as an image (emoji flags don't show on Windows). Market ids are ISO country codes. */
export function Flag({ m, size = 20 }: { m: string; size?: number }) {
  const def = (MARKETS as Record<string, { label: string }>)[m];
  if (!def) return null;
  return <img className="flag" src={`/flags/${m}.svg`} alt={def.label} title={def.label} width={size} height={Math.round(size * 0.75)} loading="lazy" />;
}

/** Flag + country name, in a chip. */
export function MarketChip({ m }: { m: string }) {
  const def = (MARKETS as Record<string, { label: string }>)[m];
  return <span className="chip market-chip"><Flag m={m} size={16} />{def?.label || m.toUpperCase()}</span>;
}

/** Facebook profile link from what the admin typed in Settings: a full link, facebook.com/…, or just the profile ID. */
export function profileLink(v?: string | null) {
  const x = String(v || "").trim();
  if (!x) return "";
  if (/^\d{5,}$/.test(x)) return `https://www.facebook.com/profile.php?id=${x}`;
  if (/^(www\.|m\.)?facebook\.com\//i.test(x)) return `https://${x}`;
  return /^https?:\/\//i.test(x) && !/^https?:\/\/(www\.)?facebook\.com\/?$/i.test(x) ? x : "";
}

/** The admin profile to add on a page: name, open-profile link and a copy button, so the agent finds it fast. */
export function AdminProfileChip({ name, url }: { name: string; url?: string | null }) {
  const t = useT();
  const link = profileLink(url);
  const [done, setDone] = useState(false);
  return (
    <span className="admin-chip">
      👤 <b>{name}</b>
      {link ? <>
        <a className="btn small" href={link} target="_blank" rel="noreferrer">{t("Open the profile")} ↗</a>
        <button className="small" onClick={async () => { await navigator.clipboard.writeText(link); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? `✓ ${t("Copied")}` : `🔗 ${t("Copy the link")}`}</button>
        <span className="muted small" dir="ltr">{link.replace(/^https:\/\/(www\.)?/, "")}</span>
      </> : <span className="muted small">· {t("ask the admin for the profile link")}</span>}
    </span>
  );
}
