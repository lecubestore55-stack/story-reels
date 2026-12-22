"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "./i18n";

export const GUIDE_VIDEO = "/videos/guide-agents-ar.mp4";
export const GUIDE_POSTER = "/videos/guide-agents-ar.jpg";
const HIDE_KEY = "guideVideo:v1:hidden";

/** The video guide player (used in the banner pop-up and on the Guide page). */
export function GuideVideoPlayer({ autoPlay = false }: { autoPlay?: boolean }) {
  return <video className="gv-player" src={GUIDE_VIDEO} poster={GUIDE_POSTER} controls playsInline preload="metadata" autoPlay={autoPlay} />;
}

/** Banner at the top of every page for agents: watch the video guide. They can hide it; it stays on the Guide page. */
export function GuideVideoBanner() {
  const t = useT();
  const path = usePathname();
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let hidden = false;
    try { hidden = localStorage.getItem(HIDE_KEY) === "1"; } catch { /* private mode */ }
    if (hidden) return;
    fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((d) => setShow(d?.role === "agent")).catch(() => {});
  }, []);
  if (!show || path === "/login" || path === "/guide") return null;
  const hide = () => { setShow(false); try { localStorage.setItem(HIDE_KEY, "1"); } catch { /* private mode */ } };
  return (
    <>
      <div className="gv-banner">
        <button className="gv-thumb" onClick={() => setOpen(true)} aria-label={t("Watch")}><img src={GUIDE_POSTER} alt="" /><span>▶</span></button>
        <div className="gv-text">
          <b>🎬 {t("Video guide: how to work with the platform, step by step")}</b>
          <span className="muted small">{t("2 minutes, in Darija. Watch it before you start.")}</span>
        </div>
        <button className="primary" onClick={() => setOpen(true)}>▶ {t("Watch")}</button>
        <button className="gv-close" onClick={hide} title={t("Hide (the video stays in the Guide)")}>✕</button>
      </div>
      {open && (
        <div className="gv-modal" onClick={() => setOpen(false)}>
          <div className="gv-box" onClick={(e) => e.stopPropagation()}>
            <button className="gv-close gv-x" onClick={() => setOpen(false)}>✕</button>
            <GuideVideoPlayer autoPlay />
          </div>
        </div>
      )}
    </>
  );
}
