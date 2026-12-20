"use client";

import { useEffect, useState } from "react";
import { Badge, api, usePolling } from "../ui";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

interface Row { id: string; title: string; status: string; error: string | null; market: string; dish: string | null; owner: string | null; source_url: string; video_url: string | null; reference_url: string | null }

const RUNNING = ["uploaded", "analyzing", "image_generating", "video_generating", "reviewing"];

export default function RemakesPage() {
  const { data, error } = usePolling<Row[]>("/api/remakes", (d) => d.some((r) => RUNNING.includes(r.status)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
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
      <h1>Muse remakes</h1>
      <p className="muted">Upload a proven food video. Claude studies it with the muse-video-remake rules and writes the reference image prompt, the video prompt (one clip, max 30 s), the voice, the Facebook text, the first comment and the website recipe. Then generate the image and the video with the models chosen in Settings.</p>
      <form className="panel" onSubmit={upload}>
        <h2>New remake</h2>
        <div className="grid g2">
          <div>
            <div className="field"><label>Video (MP4, MOV, WEBM, up to 300 MB)</label><input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,.m4v" required /></div>
            <div className="field"><label>Name (optional)</label><input type="text" name="title" placeholder="e.g. Caramel cheesecake bars" /></div>
            <div className="grid g4">
              <div className="field"><label>Market</label><select name="market" defaultValue="pl">{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].label} ({MARKETS[k].language})</option>)}</select></div>
              <div className="field"><label>Length (s, max 30)</label><input type="number" name="target_seconds" min={3} max={30} placeholder="same" /></div>
              <div className="field"><label>Captions</label><select name="captions" value={captionsOn === false ? "off" : "on"} onChange={(e) => setCaptionsOn(e.target.value === "on")}><option value="on">Show captions</option><option value="off">No captions</option></select></div>
              <div className="field"><label>Voice</label><select name="voice_mode" defaultValue="in_model"><option value="in_model">In the video model</option><option value="elevenlabs">Sounds only + ElevenLabs script</option></select></div>
            </div>
          </div>
          <div>
            <div className="field"><label>Recipe description (paste the original caption: ingredients, quantities, steps)</label><textarea name="recipe_text" rows={6} placeholder={"Caramel Cheesecake\nFor the crust:\n- 2½ cups graham cracker crumbs\n- ½ cup butter, melted\n…"} /></div>
            <div className="field"><label>Recipe website link (optional, read automatically)</label><input type="url" name="recipe_url" placeholder="https://…/caramel-cheesecake/" /></div>
            <div className="field"><label>Notes (optional): the original narration, what to change</label><textarea name="notes" rows={2} /></div>
          </div>
        </div>
        {msg && <div className="alert bad">{msg}</div>}
        <button className="primary" disabled={busy}>{busy ? "Uploading…" : "Upload and plan"}</button>
      </form>

      {error && <div className="alert bad">{error}</div>}
      {data && data.length === 0 && <p className="muted">No remakes yet.</p>}
      <div className="grid g4">
        {data?.map((r) => (
          <div className="card" key={r.id}>
            {r.video_url ? <video className="media vert" src={r.video_url} preload="metadata" muted />
              : r.reference_url ? <img className="media vert" src={r.reference_url} alt="" />
              : <video className="media vert" src={r.source_url} preload="metadata" muted />}
            <a className="title" href={`/remakes/${r.id}`}>{r.title}</a>
            <div className="row between"><Badge status={r.status} /><span className="muted small">{(MARKETS as any)[r.market]?.label || r.market}{r.owner ? ` · ${r.owner}` : ""}</span></div>
            {r.dish && <p className="muted small">{r.dish}</p>}
            {r.error && <p className="small" style={{ color: "var(--bad)" }}>{r.error}</p>}
          </div>
        ))}
      </div>
    </>
  );
}
