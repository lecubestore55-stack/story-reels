"use client";

import { useEffect, useState } from "react";
import { api, kfmt, postJson } from "../ui";
import { useT } from "../i18n";
import { enableAlerts } from "../alerts";

interface Due { id: string; remake_id: string; page_name: string; page_url: string | null; scheduled_at: string; status: string; error: string | null; paused_at: string | null; title: string; video_url: string | null; thumb: string | null; description: string; comment: string }
interface Link { id: string; remake_id: string; page_name: string; page_url: string | null; reel_url: string | null; plays: number | null; title: string; message: string | null }
interface Posted { id: string; remake_id: string; page_name: string; reel_url: string | null; plays: number | null; plays_checked_at: string | null; posted_at: string; title: string; threshold: number; connected: boolean }
interface Data { manual: boolean; later: number; due: Due[]; links: Link[]; posted: Posted[] }

function Copy({ text, label }: { text: string; label: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button className="copy-big" disabled={!text} onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? `✓ ${t("Copied")}` : label}
    </button>
  );
}

const dayKey = (d: Date) => d.toDateString();

function PostCard({ x, onDone }: { x: Due; onDone: (d: Data) => void }) {
  const t = useT();
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const late = new Date(x.scheduled_at).getTime() <= Date.now();
  const save = async () => {
    setErr("");
    try { onDone(await postJson("/api/to-post", { postId: x.id, action: "posted", reelUrl: url })); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <div className={`panel to-post${late ? " late" : ""}`}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div>
          <b>{x.page_name}</b> {x.page_url && <a className="small" href={x.page_url} target="_blank" rel="noreferrer">{t("Open the page")} ↗</a>}
          <div className="muted small">{x.title} · <a href={`/remakes/${x.remake_id}`}>{t("Open the reel")}</a></div>
        </div>
        <span className={`stage ${late ? "stage-dup" : "stage-progress"}`}>{late ? `⏰ ${t("Post now")}` : `🕒 ${new Date(x.scheduled_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}</span>
      </div>
      {x.paused_at && <p className="bad small">{t("This page is paused (low views). Skip it: the Autopilot moves its reels to another page.")}</p>}
      <div className="to-post-body">
        {x.video_url ? <video src={x.video_url} controls playsInline preload="metadata" poster={x.thumb || undefined} /> : <p className="muted">{t("No video")}</p>}
        <div className="to-post-steps">
          <div className="step-line"><span className="num">1</span>{x.video_url && <a className="btn copy-big" href={x.video_url} download={`${x.page_name}-${x.id.slice(0, 6)}.mp4`}>⬇️ {t("Download the video")}</a>}</div>
          <div className="step-line"><span className="num">2</span><Copy text={x.description} label={`📋 ${t("Copy the description")}`} /></div>
          <div className="step-line"><span className="num">3</span><span className="small">{t("Post the reel on the page and turn on the AI info label (\"Made with AI\").")}</span></div>
          <div className="step-line"><span className="num">4</span><Copy text={x.comment} label={`💬 ${t("Copy the ingredients comment")}`} /><span className="muted small">{t("first comment, right after posting")}</span></div>
          <div className="step-line"><span className="num">5</span>
            <input type="text" dir="ltr" value={url} placeholder="https://www.facebook.com/reel/…" onChange={(e) => setUrl(e.target.value)} />
            <button className="primary" disabled={!url.trim()} onClick={save}>✓ {t("Posted")}</button>
          </div>
          {err && <p className="bad small">{t(err)}</p>}
          {x.error && <p className="muted small">{x.error}</p>}
        </div>
      </div>
    </div>
  );
}

function PostedRow({ x, onDone }: { x: Posted; onDone: (d: Data) => void }) {
  const t = useT();
  const [v, setV] = useState("");
  const [err, setErr] = useState("");
  const save = async () => {
    setErr("");
    try { onDone(await postJson("/api/to-post", { postId: x.id, action: "views", plays: Number(v.replace(/[^0-9]/g, "")) })); setV(""); }
    catch (e: any) { setErr(e.message); }
  };
  const pct = Math.min(100, Math.round(((x.plays || 0) / x.threshold) * 100));
  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div><b>{x.page_name}</b> · {x.title} <span className="muted small">· {new Date(x.posted_at).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></div>
        {x.reel_url && <a className="btn" href={x.reel_url} target="_blank" rel="noreferrer">{t("Open the reel")} ↗</a>}
      </div>
      <div className="views-bar"><span style={{ width: `${pct}%` }} /></div>
      <div className="row small" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <span><b>{kfmt(x.plays || 0)}</b> / {kfmt(x.threshold)} {t("views")} {x.connected ? <span className="muted">· {t("checked every hour")}</span> : null}</span>
        {!x.connected && (
          <span className="row" style={{ gap: 6 }}>
            <input type="text" inputMode="numeric" dir="ltr" style={{ width: 110 }} value={v} placeholder={t("views now")} onChange={(e) => setV(e.target.value)} />
            <button disabled={!v.trim()} onClick={save}>{t("Update")}</button>
          </span>
        )}
      </div>
      {err && <p className="bad small">{t(err)}</p>}
    </div>
  );
}

export default function ToPost() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState("");
  const load = () => api<Data>("/api/to-post").then(setD).catch((e) => setMsg(e.message));
  useEffect(() => { load(); const i = setInterval(load, 60_000); return () => clearInterval(i); }, []);
  const linkDone = async (id: string) => {
    try { setD(await postJson("/api/to-post", { postId: id, action: "link_done" })); } catch (e: any) { setMsg(e.message); }
  };
  if (!d) return <main className="container"><p className="muted">{msg || t("Loading…")}</p></main>;

  const today = dayKey(new Date());
  const groups: { title: string; items: Due[] }[] = [];
  const now = d.due.filter((x) => new Date(x.scheduled_at).getTime() <= Date.now());
  const rest = d.due.filter((x) => new Date(x.scheduled_at).getTime() > Date.now());
  if (now.length) groups.push({ title: t("Post now"), items: now });
  const td = rest.filter((x) => dayKey(new Date(x.scheduled_at)) === today);
  if (td.length) groups.push({ title: t("Later today"), items: td });
  const tm = rest.filter((x) => dayKey(new Date(x.scheduled_at)) !== today);
  if (tm.length) groups.push({ title: t("Tomorrow"), items: tm });

  return (
    <main className="container">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h1>📤 {t("To post")}</h1>
        <button onClick={enableAlerts}>🔔 {t("Turn on sound and alerts")}</button>
      </div>
      {!d.manual && <p className="panel muted">{t("Posting is automatic (Settings → Facebook). This page only lists the link comments to add by hand.")}</p>}
      {msg && <p className="bad">{msg}</p>}

      {d.links.length > 0 && (
        <section>
          <h2>🔥 {t("Add the link comment")} ({d.links.length})</h2>
          <p className="muted small">{t("These reels passed the views goal. Open the reel, edit the ingredients comment, paste this text instead, then tick Done.")}</p>
          {d.links.map((x) => (
            <div key={x.id} className="panel row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div><b>{x.page_name}</b> · {x.title} <span className="stage stage-viral">{kfmt(x.plays || 0)} {t("views")}</span></div>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {x.reel_url && <a className="btn" href={x.reel_url} target="_blank" rel="noreferrer">{t("Open the reel")} ↗</a>}
                {x.message ? <Copy text={x.message} label={`🔗 ${t("Copy the link comment")}`} /> : <span className="bad small">{t("No website link yet: publish the recipe on the website first.")}</span>}
                <button className="primary" onClick={() => linkDone(x.id)}>✓ {t("Done")}</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {d.manual && (
        <section>
          {groups.length === 0 && <p className="panel muted">{t("Nothing to post right now.")} {d.later > 0 && t("{n} more reels are planned for the next days.", { n: d.later })}</p>}
          {groups.map((g) => (
            <div key={g.title}>
              <h2>{g.title} ({g.items.length})</h2>
              {g.items.map((x) => <PostCard key={x.id} x={x} onDone={setD} />)}
            </div>
          ))}
          {groups.length > 0 && d.later > 0 && <p className="muted small">{t("{n} more reels are planned for the next days.", { n: d.later })}</p>}
        </section>
      )}

      {d.posted.length > 0 && (
        <section>
          <h2>👀 {t("Posted reels: watching the views")} ({d.posted.length})</h2>
          <p className="muted small">{t("When a reel reaches the goal, a big alert with a sound asks you to add the recipe link. For pages not connected, open the reel and type its views here.")}</p>
          {d.posted.map((x) => <PostedRow key={x.id} x={x} onDone={setD} />)}
        </section>
      )}
    </main>
  );
}
