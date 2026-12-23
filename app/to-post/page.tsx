"use client";

import { useEffect, useState } from "react";
import { Flag, api, kfmt, postJson } from "../ui";
import { useT } from "../i18n";
import { enableAlerts } from "../alerts";

interface Due { id: string; remake_id: string; page_name: string; page_url: string | null; market: string | null; scheduled_at: string; status: string; error: string | null; auto_publish: boolean; can_auto: boolean; locked: boolean; invite_state: string | null; paused_at: string | null; title: string; video_url: string | null; thumb: string | null; cover_url: string | null; description: string; comment: string }
interface Link { id: string; remake_id: string; page_name: string; page_url: string | null; market: string | null; reel_url: string | null; plays: number | null; title: string; message: string | null }
interface Posted { id: string; remake_id: string; page_name: string; market: string | null; reel_url: string | null; plays: number | null; plays_checked_at: string | null; posted_at: string; title: string; threshold: number; connected: boolean }
interface Data { auto: number; viewsProfile: { name: string; url: string } | null; manual: boolean; later: number; due: Due[]; links: Link[]; posted: Posted[] }

const STEPS = 5;
const doneKey = (id: string) => `toPostSteps:${id}`;
const loadDone = (id: string): number[] => { try { return JSON.parse(localStorage.getItem(doneKey(id)) || "[]"); } catch { return []; } };
const saveDone = (id: string, v: number[]) => { try { localStorage.setItem(doneKey(id), JSON.stringify(v)); } catch { /* private mode */ } };
const hhmm = (d: string) => new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Copy({ text, label, onCopied }: { text: string; label: string; onCopied?: () => void }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button className="copy-big" disabled={!text} onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); onCopied?.(); setTimeout(() => setDone(false), 1500); }}>
      {done ? `✓ ${t("Copied")}` : label}
    </button>
  );
}

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children?: React.ReactNode }) {
  return (
    <li className={`tp-step${done ? " done" : ""}`}>
      <span className="tp-dot">{done ? "✓" : n}</span>
      <div className="tp-step-body">
        <div className="tp-step-title">{title}</div>
        {children && <div className="tp-step-do">{children}</div>}
      </div>
    </li>
  );
}

function PostCard({ x, onDone }: { x: Due; onDone: (d: Data) => void }) {
  const t = useT();
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<number[]>([]);
  useEffect(() => setDone(loadDone(x.id)), [x.id]);
  const mark = (n: number) => setDone((d) => { const v = d.includes(n) ? d : [...d, n]; saveDone(x.id, v); return v; });
  const late = new Date(x.scheduled_at).getTime() <= Date.now();
  const save = async () => {
    setErr("");
    try { onDone(await postJson("/api/to-post", { postId: x.id, action: "posted", reelUrl: url })); saveDone(x.id, []); }
    catch (e: any) { setErr(e.message); }
  };
  const [busy, setBusy] = useState(false);
  const sendAuto = async () => {
    setErr(""); setBusy(true);
    try { onDone(await postJson("/api/to-post", { postId: x.id, action: "auto" })); saveDone(x.id, []); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const progress = Math.round((done.length / STEPS) * 100);
  return (
    <article className={`tp-card${late ? " late" : ""}`}>
      <header className="tp-head">
        <div className="tp-page">
          {x.market && <Flag m={x.market} size={30} />}
          <div>
            <div className="tp-page-name" dir="auto">{x.page_name}</div>
            <div className="muted small" dir="auto">{x.title} · <a href={`/remakes/${x.remake_id}`}>{t("Open the reel")}</a></div>
          </div>
        </div>
        <div className={`tp-when${late ? " now" : ""}`}>{late ? `⏰ ${t("Post now")}` : `🕒 ${hhmm(x.scheduled_at)}`}</div>
      </header>
      <div className="tp-progress"><span style={{ width: `${progress}%` }} /></div>
      {x.locked ? (
        <div className="page-lock">
          <b>🔒 {t("This page is not connected yet: you can't post this reel for now")}</b>
          <ol className="small">
            <li>{x.invite_state ? "✅" : "👉"} {t("Add the admin profile to the page, then press Invitation sent on the Dashboard")}</li>
            <li>{x.invite_state === "accepted" ? "✅" : "⏳"} {t("The admin accepts the invitation")}</li>
            <li>⏳ {t("The admin connects the page to the Meta app")}</li>
          </ol>
          <span className="muted small">{t("The steps open by themselves once it is connected.")}</span>
        </div>
      ) : <>
      <div className="tp-mode">
        <span className="tp-mode-q">{t("How do you post this reel?")}</span>
        <button className="primary" disabled={!x.can_auto || busy} onClick={sendAuto}>⚡ {busy ? t("Sending…") : t("Publish auto (Meta app)")}</button>
        <span className="muted small">{x.can_auto
          ? t("The Meta app posts it now, with the AI label and the ingredients comment. Or follow the steps below to post by hand.")
          : t("To publish auto, connect this page to Facebook first (Dashboard → Facebook pages). For now, follow the steps below.")}</span>
      </div>
      {x.status === "failed" && x.error && <p className="tp-warn">⚠️ {t("Auto posting failed:")} {x.error}</p>}
      {x.paused_at && <p className="tp-warn">⚠️ {t("This page is paused (low views). Skip it: the Autopilot moves its reels to another page.")}</p>}
      <div className="tp-body">
        {x.video_url ? <video src={x.video_url} controls playsInline preload="metadata" poster={x.thumb || undefined} /> : <div className="tp-novideo muted">{t("No video")}</div>}
        <ol className="tp-steps">
          <Step n={1} done={done.includes(1)} title={t("Download the video")}>
            {x.video_url && <a className="btn copy-big" href={x.video_url} download={`${x.page_name}-${x.id.slice(0, 6)}.mp4`} onClick={() => mark(1)}>⬇️ {t("Download")}</a>}
          </Step>
          <Step n={2} done={done.includes(2)} title={t("Copy the description")}>
            <Copy text={x.description} label={`📋 ${t("Copy")}`} onCopied={() => mark(2)} />
          </Step>
          <Step n={3} done={done.includes(3)} title={t("Post the reel on the page")}>
            {x.page_url && <a className="btn" href={x.page_url} target="_blank" rel="noreferrer" onClick={() => mark(3)}><Flag m={x.market || ""} size={16} /> {t("Open the page")} ↗</a>}
            <span className="tp-hint">🤖 {t("Turn on the AI label (\"Made with AI\") before posting.")}</span>
            {x.cover_url && <a className="btn copy-big" href={x.cover_url} download={`${x.page_name}-${x.id.slice(0, 6)}-cover.jpg`}>🖼️ {t("Download the cover")}</a>}
            <span className="tp-hint">🖼️ {t("Cover: press \"Edit cover\" (or Thumbnail) → Upload, and pick this image, the first image of the video.")}</span>
            <span className="tp-hint">📺 {t("Full HD: on the phone app, turn on \"Upload HD videos\" (Settings → Media). On a computer the reel goes up in HD.")}</span>
          </Step>
          <Step n={4} done={done.includes(4)} title={t("Add the ingredients as the first comment")}>
            <Copy text={x.comment} label={`💬 ${t("Copy the comment")}`} onCopied={() => mark(4)} />
          </Step>
          <Step n={5} done={false} title={t("Paste the reel link and press Posted")}>
            <div className="tp-link">
              <input type="text" dir="ltr" value={url} placeholder="https://www.facebook.com/reel/…" onChange={(e) => setUrl(e.target.value)} />
              <button className="primary" disabled={!url.trim()} onClick={save}>✓ {t("Posted")}</button>
            </div>
            {err && <p className="bad small">{t(err)}</p>}
          </Step>
        </ol>
      </div>
      </>}
    </article>
  );
}

function PostedRow({ x, onDone, admin }: { x: Posted; onDone: (d: Data) => void; admin: string | null }) {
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
    <div className="tp-watch">
      <div className="tp-watch-top">
        <div className="tp-page">
          {x.market && <Flag m={x.market} size={22} />}
          <div><b dir="auto">{x.page_name}</b> <span className="muted small" dir="auto">· {x.title} · {new Date(x.posted_at).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></div>
        </div>
        {x.reel_url && <a className="btn" href={x.reel_url} target="_blank" rel="noreferrer">{t("Open the reel")} ↗</a>}
      </div>
      <div className="views-bar"><span style={{ width: `${pct}%` }} /></div>
      <div className="tp-watch-bottom small">
        <span><b>{kfmt(x.plays || 0)}</b> / {kfmt(x.threshold)} {t("views")} {x.connected ? <span className="muted">· {t("checked every hour")}</span> : null}</span>
        {!x.connected && (
          <span className="row" style={{ gap: 6 }}>
            <input type="text" inputMode="numeric" dir="ltr" style={{ width: 110 }} value={v} placeholder={t("views now")} onChange={(e) => setV(e.target.value)} />
            <button disabled={!v.trim()} onClick={save}>{t("Update")}</button>
          </span>
        )}
      </div>
      {!x.connected && admin && <div className="small views-hint">👀 {t("To read the views automatically: add {name} as admin of this page, then the admin clicks Connect.", { name: admin })}</div>}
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

  const today = new Date().toDateString();
  const isNow = (x: Due) => new Date(x.scheduled_at).getTime() <= Date.now();
  const now = d.due.filter(isNow);
  const rest = d.due.filter((x) => !isNow(x));
  const td = rest.filter((x) => new Date(x.scheduled_at).toDateString() === today);
  const tm = rest.filter((x) => new Date(x.scheduled_at).toDateString() !== today);
  const groups = [
    { key: "now", title: `⏰ ${t("Post now")}`, items: now },
    { key: "today", title: `☀️ ${t("Later today")}`, items: td },
    { key: "tomorrow", title: `🌙 ${t("Tomorrow")}`, items: tm },
  ].filter((g) => g.items.length);

  return (
    <main className="container to-post-page">
      <div className="tp-top">
        <h1>📤 {t("To post")}</h1>
        <button onClick={enableAlerts}>🔔 {t("Turn on sound and alerts")}</button>
      </div>

      <div className="tp-stats">
        <a href="#links" className={`tp-stat${d.links.length ? " hot" : ""}`}><b>{d.links.length}</b><span>🔥 {t("Links to add")}</span></a>
        <a href="#now" className={`tp-stat${now.length ? " warn" : ""}`}><b>{d.manual ? now.length : "–"}</b><span>⏰ {t("To post now")}</span></a>
        <a href="#today" className="tp-stat"><b>{d.manual ? td.length + tm.length : "–"}</b><span>🕒 {t("Coming up")}</span></a>
        <a href="#watch" className="tp-stat"><b>{d.posted.length}</b><span>👀 {t("Watching the views")}</span></a>
      </div>

      {d.auto > 0 && <p className="panel small">🤖 {t("{n} reels are sent by the Meta app (automatic pages or Publish auto): nothing to do, they appear below once posted.", { n: d.auto })}</p>}
      {d.manual && (
        <div className="tp-howto">
          <b>{t("For each reel:")}</b>
          <span>① ⬇️ {t("Download")}</span><span>② 📋 {t("Description")}</span><span>③ 📲 {t("Post")}</span><span>④ 💬 {t("Comment")}</span><span>⑤ 🔗 {t("Paste the link")}</span>
        </div>
      )}
      {!d.manual && <p className="panel muted">{t("Posting is automatic (Settings → Facebook). This page only lists the link comments to add by hand.")}</p>}
      {msg && <p className="bad">{msg}</p>}

      {d.links.length > 0 && (
        <section id="links" className="tp-section hot">
          <h2>🔥 {t("Add the link comment")} ({d.links.length})</h2>
          <p className="muted small">{t("These reels passed the views goal. Open the reel, edit the ingredients comment, paste this text instead (the link goes on top), then tick Done.")}</p>
          {d.links.map((x) => (
            <div key={x.id} className="tp-linkrow">
              <div className="tp-page">
                {x.market && <Flag m={x.market} size={26} />}
                <div><b dir="auto">{x.page_name}</b><div className="muted small" dir="auto">{x.title} · <span className="stage stage-viral">{kfmt(x.plays || 0)} {t("views")}</span></div></div>
              </div>
              <ol className="tp-mini">
                <li>{x.reel_url && <a className="btn" href={x.reel_url} target="_blank" rel="noreferrer">① {t("Open the reel")} ↗</a>}</li>
                <li>{x.message ? <Copy text={x.message} label={`② 🔗 ${t("Copy the link comment")}`} /> : <span className="bad small">{t("No website link yet: publish the recipe on the website first.")}</span>}</li>
                <li><button className="primary" onClick={() => linkDone(x.id)}>③ ✓ {t("Done")}</button></li>
              </ol>
            </div>
          ))}
        </section>
      )}

      {d.manual && groups.length === 0 && (
        <div className="tp-empty">✅ {t("Nothing to post right now.")} {d.later > 0 && <span className="muted">{t("{n} more reels are planned for the next days.", { n: d.later })}</span>}</div>
      )}
      {d.manual && groups.map((g) => (
        <section key={g.key} id={g.key} className="tp-section">
          <h2>{g.title} ({g.items.length})</h2>
          {g.items.map((x) => <PostCard key={x.id} x={x} onDone={setD} />)}
        </section>
      ))}
      {d.manual && groups.length > 0 && d.later > 0 && <p className="muted small">{t("{n} more reels are planned for the next days.", { n: d.later })}</p>}

      {d.posted.length > 0 && (
        <section id="watch" className="tp-section">
          <h2>👀 {t("Posted reels: watching the views")} ({d.posted.length})</h2>
          <p className="muted small">{t("When a reel reaches the goal, a big alert with a sound asks you to add the recipe link. For pages not connected, open the reel and type its views here.")}</p>
          {d.posted.map((x) => <PostedRow key={x.id} x={x} onDone={setD} admin={d.viewsProfile?.name || null} />)}
        </section>
      )}
    </main>
  );
}
