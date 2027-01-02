"use client";

import { useEffect, useState } from "react";
import { Badge, Flag, api, kfmt, usePolling } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

interface Row { id: string; title: string; status: string; error: string | null; market: string; dish: string | null; owner: string | null; source_url: string; video_url: string | null; reference_url: string | null; posts?: { page: string; status: string; url: string | null; at: string | null; plays: number | null }[] | null }

const RUNNING = ["importing", "uploaded", "analyzing", "image_generating", "video_generating", "reviewing"];

export default function RemakesPage() {
  const t = useT();
  const { data, error } = usePolling<Row[]>("/api/remakes", (d) => d.some((r) => RUNNING.includes(r.status)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [file, setFile] = useState("");
  const [autoFiles, setAutoFiles] = useState<string[]>([]);
  const [autoLinks, setAutoLinks] = useState("");
  const linkCount = autoLinks.split(/[\s,]+/).filter((x) => /^https?:\/\//.test(x)).length;
  const [autoMsg, setAutoMsg] = useState<{ cls: string; text: string } | null>(null);
  const [camps, setCamps] = useState<{ id: string; name: string; market: string; status: string }[]>([]);
  const [camp, setCamp] = useState("");
  const [lastCamp, setLastCamp] = useState("");
  useEffect(() => { api<{ campaigns: any[] }>("/api/campaigns").then((d) => setCamps(d.campaigns.filter((c) => c.status !== "done"))).catch(() => {}); }, []);
  // Links already imported in this country: offer to make them again (duplicate) instead of stopping.
  const [dupLinks, setDupLinks] = useState<{ fd: FormData; urls: string[] } | null>(null);
  const dupAgain = async (where: "auto" | "one") => {
    if (!dupLinks) return;
    const fd = new FormData();
    dupLinks.fd.forEach((v, k) => { if (k !== "urls" && k !== "video" && typeof v === "string") fd.append(k, v); });
    fd.set("urls", dupLinks.urls.join("\n")); fd.set("duplicate", "on");
    setBusy(true);
    try {
      const r = await api<{ id: string; ids: string[] }>("/api/remakes", { method: "POST", body: fd });
      setDupLinks(null);
      if (where === "one") { window.location.href = `/remakes/${r.id}`; return; }
      setAutoMsg({ cls: "ok", text: t("{n} reels will be made again (duplicate).", { n: r.ids.length }) });
    } catch (err: any) { setAutoMsg({ cls: "bad", text: err.message }); }
    finally { setBusy(false); }
  };
  const linksOf = (fd: FormData) => String(fd.get("urls") || "").split(/[\s,]+/).filter((x) => /^https?:\/\//.test(x));
  async function uploadAuto(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true); setAutoMsg(null); setDupLinks(null);
    try {
      const r = await api<{ ids: string[] }>("/api/remakes", { method: "POST", body: fd });
      const sk = (r as any).skipped?.length || 0;
      if (sk) setDupLinks({ fd, urls: (r as any).skipped });
      setAutoMsg({ cls: "ok", text: t("{n} videos added to the campaign. Follow them on the campaign page.", { n: r.ids.length }) + (sk ? ` ${t("{n} links were already imported and were skipped.", { n: sk })}` : "") });
      form.reset(); setAutoFiles([]); setAutoLinks(""); setLastCamp((r as any).campaign || "");
    } catch (err: any) {
      setAutoMsg({ cls: "bad", text: err.message });
      if (/already imported/i.test(err.message)) setDupLinks({ fd, urls: linksOf(fd) });
    }
    finally { setBusy(false); }
  }
  const [captionsOn, setCaptionsOn] = useState<boolean | null>(null);
  useEffect(() => { api<{ captions: { on: boolean } }>("/api/remakes?defaults=1").then((d) => setCaptionsOn(d.captions.on)).catch(() => setCaptionsOn(true)); }, []);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setMsg(""); setDupLinks(null);
    const fd = new FormData(e.currentTarget);
    try {
      const r = await api<{ id: string }>("/api/remakes", { method: "POST", body: fd });
      window.location.href = `/remakes/${r.id}`;
    } catch (err: any) {
      setMsg(err.message); setBusy(false);
      if (/already imported/i.test(err.message)) setDupLinks({ fd, urls: linksOf(fd) });
    }
  }

  return (
    <>
      <div className="row between" style={{ alignItems: "center" }}>
        <h1>{t("Muse remakes")}</h1>
        <a className="btn" href="/guide">❓ {t("How it works")}</a>
      </div>
      <p className="muted">{t("Upload a food video that already works. Claude plans the remake, then you make the image, the video and the voice, and post it.")}</p>
      <form className="panel autopanel" onSubmit={uploadAuto}>
        <input type="hidden" name="autopilot" value="on" />
        <input type="hidden" name="voice_mode" value="elevenlabs" />
        <div className="row between" style={{ alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>🚀 {t("Autopilot: add reels to a campaign")}</h2>
          <a className="btn small" href="/campaigns">＋ {t("New campaign")}</a>
        </div>
        <p className="muted small">{t("The campaign makes them one by one with its own settings (pages, reels per day, look, posting, budget) and schedules them on its Facebook pages. Nothing to click.")}</p>
        <label className={`dropzone${autoFiles.length ? " has" : ""}`} style={{ minHeight: 120 }}>
          <input type="file" name="video" multiple accept="video/mp4,video/quicktime,video/webm,.m4v" onChange={(e) => setAutoFiles(Array.from(e.target.files || []).map((f) => f.name))} />
          <span className="dz-ico">📥</span>
          <b>{autoFiles.length ? t("{n} videos chosen", { n: autoFiles.length }) : t("Choose the videos (up to 30)")}</b>
          <span className="muted small">{autoFiles.slice(0, 4).join(" · ")}{autoFiles.length > 4 ? " …" : ""}</span>
        </label>
        <div className="field" style={{ marginTop: 14 }}>
          <label>🔗 {t("Or paste reel links, one per line (Facebook, Instagram, TikTok)")}</label>
          <textarea name="urls" dir="ltr" rows={4} value={autoLinks} onChange={(e) => setAutoLinks(e.target.value)} placeholder={"https://www.facebook.com/reel/1498087125791698\nhttps://www.instagram.com/reel/…"} />
          <span className="muted small">{t("The platform downloads each video and uses the reel's description as the recipe.")}</span>
        </div>
        <div className="row" style={{ gap: 12, marginTop: 14, alignItems: "flex-end" }}>
          <div className="field" style={{ margin: 0, minWidth: 240 }}><label>{t("Campaign")}</label>
            <select name="campaign" value={camp} onChange={(e) => setCamp(e.target.value)}>
              <option value="">{t("Default campaign of the country")}</option>
              {camps.map((c) => <option key={c.id} value={c.id}>{MARKETS[c.market as keyof typeof MARKETS]?.flag || ""} {c.name}{c.status === "paused" ? ` (${t("Paused")})` : ""}</option>)}
            </select></div>
          {!camp && <div className="field" style={{ margin: 0, minWidth: 220 }}><label>{t("Country")}</label><select name="market" defaultValue="pl">{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].flag} {MARKETS[k].label} ({MARKETS[k].language})</option>)}</select></div>}
          <button className="primary big" disabled={busy || !(autoFiles.length || linkCount)}>{busy ? t("Uploading…") : t("Add to the campaign")}{autoFiles.length + linkCount > 0 ? ` (${autoFiles.length + linkCount})` : ""}</button>
        </div>
        {autoMsg && <div className={`alert ${autoMsg.cls}`} style={{ marginTop: 12, marginBottom: 0 }}>{autoMsg.text} {autoMsg.cls === "ok" && lastCamp && <a href={`/campaigns/${lastCamp}`}>🚀 {t("Open the campaign")}</a>}
          {dupLinks && !msg && <div style={{ marginTop: 8 }}><button type="button" className="primary small" disabled={busy} onClick={() => dupAgain("auto")}>⧉ {t("Make them again (duplicate, {n})", { n: dupLinks.urls.length })}</button> <span className="muted small">{t("A new remake of the same reel, posted on another page.")}</span></div>}</div>}
      </form>

      <form className="panel" onSubmit={upload}>
        <h2>{t("New remake")}</h2>
        <label className={`dropzone${file ? " has" : ""}`}>
          <input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.m4v" onChange={(e) => setFile(e.target.files?.[0]?.name || "")} />
          <span className="dz-ico">🎬</span>
          <b>{file || t("Choose the video")}</b>
          <span className="muted small">{file ? t("Tap to change") : t("MP4, MOV or WEBM, up to 300 MB")}</span>
        </label>
        <div className="field" style={{ marginTop: 12 }}>
          <label>🔗 {t("Or the link of the reel (instead of the file)")}</label>
          <input type="url" name="urls" dir="ltr" placeholder="https://www.facebook.com/reel/…" />
        </div>
        <div className="grid g4" style={{ marginTop: 16 }}>
          <div className="field"><label>{t("Country")}</label><select name="market" defaultValue="pl">{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].flag} {MARKETS[k].label} ({MARKETS[k].language})</option>)}</select></div>
          <div className="field"><label>{t("Captions")}</label><select name="captions" value={captionsOn === false ? "off" : "on"} onChange={(e) => setCaptionsOn(e.target.value === "on")}><option value="on">{t("Show captions")}</option><option value="off">{t("No captions")}</option></select></div>
          <div className="field"><label>&nbsp;</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" name="stop_line" /> 🛑 {t("The voice starts with \"Stop scrolling!\"")}</label></div>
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
        {msg && <div className="alert bad">{msg}
          {dupLinks && <div style={{ marginTop: 8 }}><button type="button" className="primary small" disabled={busy} onClick={() => dupAgain("one")}>⧉ {t("Make it again (duplicate)")}</button> <span className="muted small">{t("A new remake of the same reel, posted on another page.")}</span></div>}</div>}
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
            <span className="title" dir="auto">{r.dish || r.title}</span>
            {/* Where it is posted: page name, state and a button to open the reel on Facebook. */}
            <div className="card-posts">
              {(r.posts || []).length ? (r.posts || []).map((x: any, i: number) => (
                <div key={i} className="card-post">
                  <span className="small" title={x.at ? new Date(x.at).toLocaleString() : ""}>
                    {["published", "manual"].includes(x.status) ? "✅" : x.status === "failed" ? "⚠️" : "🕓"} <b>{x.page}</b>
                    <span className="muted"> · {["published", "manual"].includes(x.status) ? t("posted") : x.status === "failed" ? t("failed") : t("scheduled")}{x.plays ? ` · ${kfmt(x.plays)} ${t("views")}` : ""}</span>
                  </span>
                  {x.url && <button type="button" className="btn small" onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.open(x.url, "_blank", "noopener"); }}>▶ {t("Open the reel")}</button>}
                </div>
              )) : <span className="muted small">⏳ {t("Not posted yet")}</span>}
            </div>
            <div className="row between"><Badge status={r.status} /><span className="muted small"><Flag m={r.market} size={16} /> {(MARKETS as any)[r.market]?.label || r.market}{r.owner ? ` · ${r.owner}` : ""}</span></div>
            {r.error && <p className="small" style={{ color: "var(--bad)" }}>{r.error}</p>}
          </a>
        ))}
      </div>
    </>
  );
}
