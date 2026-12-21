"use client";

import { useEffect, useState } from "react";
import { Badge, api, usePolling } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

interface Row { id: string; title: string; status: string; error: string | null; market: string; dish: string | null; owner: string | null; source_url: string; video_url: string | null; reference_url: string | null }

const RUNNING = ["uploaded", "analyzing", "image_generating", "video_generating", "reviewing"];

export default function RemakesPage() {
  const t = useT();
  const { data, error } = usePolling<Row[]>("/api/remakes", (d) => d.some((r) => RUNNING.includes(r.status)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [file, setFile] = useState("");
  const [captionsOn, setCaptionsOn] = useState<boolean | null>(null);
  useEffect(() => { api<{ captions: { on: boolean } }>("/api/remakes?defaults=1").then((d) => setCaptionsOn(d.captions.on)).catch(() => setCaptionsOn(true)); }, []);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setMsg("");
    try {
      const r = await api<{ id: string }>("/api/remakes", { method: "POST", body: new FormData(e.currentTarget) });
      window.location.href = `/remakes/${r.id}`;
    } catch (err: any) { setMsg(err.message); setBusy(false); }
  }

  return (
    <>
      <div className="row between" style={{ alignItems: "center" }}>
        <h1>{t("Muse remakes")}</h1>
        <a className="btn" href="/guide">❓ {t("How it works")}</a>
      </div>
      <p className="muted">{t("Upload a food video that already works. Claude plans the remake, then you make the image, the video and the voice, and post it.")}</p>
      <form className="panel" onSubmit={upload}>
        <h2>{t("New remake")}</h2>
        <label className={`dropzone${file ? " has" : ""}`}>
          <input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.m4v" required onChange={(e) => setFile(e.target.files?.[0]?.name || "")} />
          <span className="dz-ico">🎬</span>
          <b>{file || t("Choose the video")}</b>
          <span className="muted small">{file ? t("Tap to change") : t("MP4, MOV or WEBM, up to 300 MB")}</span>
        </label>
        <div className="grid g4" style={{ marginTop: 16 }}>
          <div className="field"><label>{t("Country")}</label><select name="market" defaultValue="pl">{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].label} ({MARKETS[k].language})</option>)}</select></div>
          <div className="field"><label>{t("Captions")}</label><select name="captions" value={captionsOn === false ? "off" : "on"} onChange={(e) => setCaptionsOn(e.target.value === "on")}><option value="on">{t("Show captions")}</option><option value="off">{t("No captions")}</option></select></div>
          <div className="field"><label>{t("Name (optional)")}</label><input type="text" dir="auto" name="title" placeholder={t("e.g. Caramel cheesecake bars")} /></div>
          <div className="field"><label>{t("Length (s, max 30)")}</label><input type="number" name="target_seconds" min={3} max={30} placeholder={t("same")} /></div>
        </div>
        <div className="grid g2">
          <div className="field"><label>{t("Recipe description (paste the original caption)")}</label><textarea dir="auto" name="recipe_text" rows={5} placeholder={t("Ingredients, quantities, steps…")} /></div>
          <div>
            <div className="field"><label>{t("Recipe website link (optional)")}</label><input type="url" dir="ltr" name="recipe_url" placeholder="https://…/caramel-cheesecake/" /></div>
            <details className="field">
              <summary className="small muted">{t("More options")}</summary>
              <div className="field" style={{ marginTop: 10 }}><label>{t("Voice")}</label><select name="voice_mode" defaultValue="elevenlabs"><option value="elevenlabs">{t("Sounds only + ElevenLabs voice")}</option><option value="in_model">{t("Voice inside the video model")}</option></select></div>
              <div className="field"><label>{t("Notes (optional): the original narration, what to change")}</label><textarea dir="auto" name="notes" rows={2} /></div>
            </details>
          </div>
        </div>
        {msg && <div className="alert bad">{msg}</div>}
        <button className="primary big" disabled={busy}>{busy ? t("Uploading…") : t("Upload and plan")}</button>
      </form>

      {error && <div className="alert bad">{error}</div>}
      {data && data.length === 0 && <p className="muted">{t("No remakes yet.")}</p>}
      <div className="grid g4">
        {data?.map((r) => (
          <a className="card link-card" key={r.id} href={`/remakes/${r.id}`}>
            {r.video_url ? <video className="media vert" src={r.video_url} preload="metadata" muted playsInline />
              : r.reference_url ? <img className="media vert" src={r.reference_url} alt="" />
              : <video className="media vert" src={r.source_url} preload="metadata" muted playsInline />}
            <span className="title" dir="auto">{r.title}</span>
            <div className="row between"><Badge status={r.status} /><span className="muted small">{(MARKETS as any)[r.market]?.label || r.market}{r.owner ? ` · ${r.owner}` : ""}</span></div>
            {r.error && <p className="small" style={{ color: "var(--bad)" }}>{r.error}</p>}
          </a>
        ))}
      </div>
    </>
  );
}
