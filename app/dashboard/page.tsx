"use client";

import { useEffect, useMemo, useState } from "react";
import { Flag, MarketChip, StageTag, api, kfmt, postJson, AdminProfileChip } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

interface Post { id: string; page_id: string | null; page: string; at: string; link: boolean; url: string | null; status: string; scheduled_at: string | null; plays: number | null; link_state: string | null; error: string | null }
interface Row { autopilot: string | null; auto_note: string | null; id: string; title: string; dish: string | null; market: string; created_at: string; tags: string[]; stage: string; owner: string | null; owner_id: string; posts: Post[]; same_video: number; thumb: string | null; video_url: string | null }
interface Page { locked: boolean; invite_state: string | null; post_mode: string | null; auto_on: boolean; admin_profile: string | null; paused_at: string | null; paused_reason: string | null; avg_views: number | null; connected_by: string | null; token_error: string | null; id: string; name: string; market: string; url: string | null; posts: number; viral: number; created_by: string; connected: boolean; auto_link: boolean; threshold: number; max_per_day: number; gap_minutes: number; track_days: number; scheduled: number }
interface Data { adminLinks?: Record<string, string>; viewsProfile: { name: string; url: string } | null; autopilot: { perPage: number; markets: { market: string; pages: number; perDay: number; started: number; left: number }[]; on: boolean; from: number; to: number; perDay: number; parallel: number; budgetUsd: number; waiting: number; running: number; stopped: number; today: number; cost: number }; role: string; rows: Row[]; pages: Page[]; agents: { id: string; username: string }[] }

const STAGES = ["progress", "ready", "scheduled", "posted", "viral", "skipped"];
const STAGE_NAMES: Record<string, string> = { progress: "In progress", ready: "Ready to post", scheduled: "Scheduled", posted: "Posted", viral: "Viral", skipped: "Skipped" };
const mLabel = (k: string) => { const d = (MARKETS as any)[k]; return d ? `${d.flag} ${d.label}` : k.toUpperCase(); };

export default function Dashboard() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [days, setDays] = useState(0);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [f, setF] = useState({ q: "", market: "", page: "", stage: "", agent: "", tag: "" });
  const [np, setNp] = useState({ name: "", market: "pl", url: "" });

  const load = () => api<Data>(`/api/dashboard?days=${days}`).then(setD).catch((e) => setMsg({ cls: "bad", text: e.message }));
  useEffect(() => { load(); }, [days]);
  const [tok, setTok] = useState("");
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    if (u.get("fb_ok")) setMsg({ cls: "ok", text: t("Facebook pages connected: {p}. Check the country of each page below.", { p: u.get("fb_ok")! }) });
    if (u.get("fb_error")) setMsg({ cls: "bad", text: u.get("fb_error")! });
    if (u.get("fb_ok") || u.get("fb_error")) window.history.replaceState(null, "", "/dashboard");
  }, []);
  const savePage = async (id: string, body: object) => {
    try { await postJson(`/api/pages/${id}`, body, "PATCH"); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  const addLink = async (rid: string, postId: string) => {
    try { await postJson(`/api/remakes/${rid}/posts`, { postId, action: "add_link" }, "PATCH"); setMsg({ cls: "ok", text: t("Link added in the comment") }); load(); }
    catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };

  const rows = useMemo(() => (d?.rows || []).filter((r) =>
    (!f.market || r.market === f.market) &&
    (!f.stage || r.stage === f.stage) &&
    (!f.agent || r.owner_id === f.agent) &&
    (!f.tag || r.tags.includes(f.tag)) &&
    (!f.page || (f.page === "none" ? r.posts.length === 0 : r.posts.some((p) => p.page_id === f.page))) &&
    (!f.q || `${r.title} ${r.dish || ""}`.toLowerCase().includes(f.q.toLowerCase()))), [d, f]);

  if (!d) return msg ? <div className="alert bad">{msg.text}</div> : <p className="muted">{t("Loading…")}</p>;
  const all = d.rows;
  const count = (st: string[]) => all.filter((r) => st.includes(r.stage)).length;
  const tags = [...new Set(all.flatMap((r) => r.tags))].sort();
  const markets = MARKET_KEYS.filter((k) => all.some((r) => r.market === k) || d.pages.some((p) => p.market === k));
  const kpis = [
    { label: "Reels made", n: count(["ready", "posted", "viral"]), stage: "" },
    { label: "Ready to post", n: count(["ready"]), stage: "ready" },
    { label: "Scheduled", n: count(["scheduled"]), stage: "scheduled" },
    { label: "Posted", n: count(["posted", "viral"]), stage: "posted" },
    { label: "Viral (link posted)", n: count(["viral"]), stage: "viral" },
    { label: "In progress", n: count(["progress"]), stage: "progress" },
  ];
  const addPage = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await postJson("/api/pages", np); setNp({ name: "", market: np.market, url: "" }); setMsg({ cls: "ok", text: t("Page added") }); load(); }
    catch (err: any) { setMsg({ cls: "bad", text: err.message }); }
  };

  return (
    <>
      <div className="row between">
        <h1>{t("Dashboard")}</h1>
        <select style={{ width: 190 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={0}>{t("All time")}</option><option value={1}>{t("Today")}</option><option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option>
        </select>
      </div>
      <p className="muted">{t("Every reel, its country and the Facebook pages it was posted on. Before posting, check the reel is not already on another page.")}</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}

      <div className="kpis">
        {kpis.map((k) => (
          <button key={k.label} className={`kpi${f.stage === k.stage && k.stage ? " on" : ""}`} onClick={() => setF({ ...f, stage: f.stage === k.stage ? "" : k.stage })}>
            <span className="n">{k.n}</span><span className="l">{t(k.label)}</span>
          </button>
        ))}
      </div>

      {(() => {
        const ap = d.autopilot;
        const stopped = all.filter((r) => r.autopilot === "stopped");
        const running = all.filter((r) => r.autopilot === "running");
        if (!ap.on && !ap.waiting && !ap.running && !stopped.length) return null;
        // With no total limit, the day's maximum is what the active pages can take.
        const pagesCap = (ap.markets || []).reduce((n, m) => n + m.perDay, 0);
        const dayMax = ap.perDay > 0 ? Math.min(ap.perDay, pagesCap || ap.perDay) : pagesCap;
        return (
          <div className="panel autopanel">
            <div className="row between">
              <h2 style={{ margin: 0 }}>🤖 {t("Autopilot")} <span className={`chip${ap.on ? " page" : ""}`}>{ap.on ? `● ${t("on")}` : `○ ${t("off")}`}</span></h2>
              <span className="muted small">{t("{a}:00 to {b}:00 · max {n}/day · {p} at a time", { a: ap.from, b: ap.to, n: dayMax, p: ap.parallel })}</span>
            </div>
            <div className="kpis" style={{ marginTop: 12, marginBottom: 12 }}>
              {[[ap.today + " / " + dayMax, "Started today"], [ap.running, "Working now"], [ap.waiting, "Waiting in line"], [ap.stopped, "Stopped: to check"], ["$" + ap.cost.toFixed(2) + (ap.budgetUsd ? " / $" + ap.budgetUsd : ""), "Spent today"]].map(([n, l]) => (
                <div key={String(l)} className="kpi"><span className="n" style={{ fontSize: 24 }}>{n}</span><span className="l">{t(String(l))}</span></div>
              ))}
            </div>
            {ap.markets?.length > 0 && (
              <div className="row" style={{ gap: 8, marginBottom: 10 }}>
                {ap.markets.filter((m) => m.pages > 0 || m.started > 0).map((m) => (
                  <span key={m.market} className={`chip${m.left > 0 ? "" : " failed"}`}>
                    <Flag m={m.market} /> {(MARKETS as any)[m.market]?.label || m.market}: {t("{p} pages × {n} = {c} reels today", { p: m.pages, n: ap.perPage, c: m.perDay })} · {t("{s} started", { s: m.started })}
                  </span>
                ))}
              </div>
            )}
            {running.map((r) => <div key={r.id} className="posted"><span>⚙️ <a href={`/remakes/${r.id}`} dir="auto">{r.dish || r.title}</a></span><span className="muted small">{r.auto_note}</span></div>)}
            {stopped.map((r) => (
              <div key={r.id} className="posted">
                <span>⚠ <a href={`/remakes/${r.id}`} dir="auto">{r.dish || r.title}</a></span>
                <span className="small" style={{ color: "var(--warn)" }}>{r.auto_note}</span>
                <button className="link small" onClick={async () => { await postJson(`/api/remakes/${r.id}`, { autopilot: "resume" }, "PATCH"); load(); }}>{t("Resume")}</button>
              </div>
            ))}
            {!ap.on && <p className="muted small" style={{ margin: 0 }}>{t("The Autopilot is off: turn it on in Settings → Autopilot.")}</p>}
          </div>
        );
      })()}

      {(() => {
        const waiting = all.flatMap((r) => r.posts.filter((p) => p.link_state === "pending" && !p.link).map((p) => ({ r, p })));
        if (!waiting.length) return null;
        return (
          <div className="panel post">
            <h2>🔥 {t("Waiting for your OK: add the link")} <span className="muted small">({waiting.length})</span></h2>
            <p className="muted small">{t("These reels passed the views threshold of their page. Click to add the recipe link in the comment.")}</p>
            <div className="reel-list">
              {waiting.map(({ r, p }) => (
                <div key={p.id} className="reel-row">
                  {r.thumb ? <img src={r.thumb} alt="" /> : <div className="noimg">🎬</div>}
                  <div className="info">
                    <a className="title" dir="auto" href={`/remakes/${r.id}`}>{r.dish || r.title}</a>
                    <div className="meta"><span className="chip page">{p.page}</span><b>{kfmt(p.plays || 0)} {t("views")}</b>{p.error && <span className="small" style={{ color: "var(--bad)" }}>{p.error}</span>}</div>
                  </div>
                  <button className="primary" onClick={() => addLink(r.id, p.id)}>{t("Add the link now")}</button>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {d.pages.some((p) => p.paused_at) && (
        <div className="panel" style={{ borderColor: "var(--bad)" }}>
          <h2>⛔ {t("Paused pages (low views)")}</h2>
          <p className="muted small">{t("The Autopilot does not post on these pages any more, and moved their scheduled reels to another page of the country.")}</p>
          {d.pages.filter((p) => p.paused_at).map((p) => (
            <div key={p.id} className="posted">
              <b dir="auto">{p.name}</b> <MarketChip m={p.market} />
              <span className="small" style={{ color: "var(--bad)" }}>{p.paused_reason}</span>
              {d.role === "admin" && <button className="link small" onClick={() => savePage(p.id, { pause: false })}>{t("Resume the page")}</button>}
            </div>
          ))}
        </div>
      )}

      <div className="panel">
        <h2>{t("By country")}</h2>
        <div className="table-scroll">
          <table className="usage">
            <thead><tr className="muted"><th>{t("Country")}</th><th>{t("Reels made")}</th><th>{t("Ready to post")}</th><th>{t("Posted")}</th><th>{t("Viral")}</th><th>{t("Pages")}</th></tr></thead>
            <tbody>
              {markets.map((k) => {
                const rs = all.filter((r) => r.market === k);
                return (
                  <tr key={k} className={`clickable${f.market === k ? " on" : ""}`} onClick={() => setF({ ...f, market: f.market === k ? "" : k })}>
                    <td><b><Flag m={k} /> {(MARKETS as any)[k]?.label || k}</b></td>
                    <td>{rs.filter((r) => ["ready", "posted", "viral"].includes(r.stage)).length}</td>
                    <td>{rs.filter((r) => r.stage === "ready").length}</td>
                    <td>{rs.filter((r) => ["posted", "viral"].includes(r.stage)).length}</td>
                    <td>{rs.filter((r) => r.stage === "viral").length}</td>
                    <td className="muted">{d.pages.filter((p) => p.market === k).map((p) => p.name).join(", ") || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h2>{t("Reels")} <span className="muted small">({rows.length})</span></h2>
        <div className="filters">
          <input type="text" dir="auto" placeholder={"🔍 " + t("Search a dish…")} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <select value={f.market} onChange={(e) => setF({ ...f, market: e.target.value })}><option value="">{t("All countries")}</option>{markets.map((k) => <option key={k} value={k}>{mLabel(k)}</option>)}</select>
          <select value={f.page} onChange={(e) => setF({ ...f, page: e.target.value })}>
            <option value="">{t("All pages")}</option><option value="none">{t("Not posted on any page")}</option>
            {d.pages.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.market.toUpperCase()})</option>)}
          </select>
          <select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">{t("All stages")}</option>{STAGES.map((s) => <option key={s} value={s}>{t(STAGE_NAMES[s])}</option>)}</select>
          {d.role === "admin" && <select value={f.agent} onChange={(e) => setF({ ...f, agent: e.target.value })}><option value="">{t("All agents")}</option><option value="admin">admin</option>{d.agents.map((a) => <option key={a.id} value={a.id}>{a.username}</option>)}</select>}
          {tags.length > 0 && <select value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })}><option value="">{t("All tags")}</option>{tags.map((x) => <option key={x} value={x}>#{x}</option>)}</select>}
          {Object.values(f).some(Boolean) && <button className="link small" onClick={() => setF({ q: "", market: "", page: "", stage: "", agent: "", tag: "" })}>{t("Clear filters")}</button>}
        </div>
        {rows.length === 0 && <p className="muted">{t("No reels match.")}</p>}
        <div className="reel-list">
          {rows.map((r) => (
            <a key={r.id} className="reel-row" href={`/remakes/${r.id}`}>
              {r.thumb ? <img src={r.thumb} alt="" /> : r.video_url ? <video src={r.video_url} muted preload="metadata" /> : <div className="noimg">🎬</div>}
              <div className="info">
                <div className="title" dir="auto">{r.dish || r.title}</div>
                <div className="meta">
                  <MarketChip m={r.market} />
                  <StageTag stage={r.stage} />
                  {r.same_video > 0 && <span className="stage stage-dup">⚠ {t("Same video made {n}x", { n: r.same_video + 1 })}</span>}
                  {r.tags.map((x) => <span key={x} className="chip tagchip">#{x}</span>)}
                </div>
                <div className="pages">
                  {r.posts.length === 0 ? <span className="muted small">{t("Not posted on any page")}</span>
                    : r.posts.map((p) => (
                      <span key={p.id} className={`chip page${p.link ? " viral" : ""}${p.status === "failed" ? " failed" : ""}`} title={p.error || ""}>
                        {p.link ? "🔥" : p.status === "scheduled" ? "🕒" : p.status === "failed" ? "❌" : ["publishing", "processing"].includes(p.status) ? "⏫" : "📤"} {p.page}
                        {p.status === "scheduled" && p.scheduled_at && <span className="muted"> · {new Date(p.scheduled_at).toLocaleString(t.lang === "ar" ? "ar-MA" : t.lang, { weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>}
                        {p.plays != null && <b> · {kfmt(p.plays)}</b>}
                      </span>
                    ))}
                  {r.posts.length > 1 && <span className="stage stage-dup">⚠ {t("On {n} pages", { n: r.posts.length })}</span>}
                </div>
              </div>
              <div className="side muted small">
                <div>{r.owner}</div>
                <div>{new Date(r.created_at).toLocaleDateString(t.lang === "ar" ? "ar-MA" : t.lang)}</div>
              </div>
            </a>
          ))}
        </div>
      </div>

      <div className="panel">
        <h2>{t("Facebook pages")}</h2>
        <p className="muted small">{t("Add each page once with its country. Agents choose the page when they mark a reel as posted.")}</p>
        {d.role === "admin" && (
          <div className="connect-box">
            <a className="btn primary" href="/api/meta/connect">ⓕ {t("Connect Facebook pages")}</a>
            <span className="muted small">{t("Connected pages can post reels automatically, track views and add the link comment.")}</span>
            <span className="muted small" style={{ flexBasis: "100%" }}>{t("Several Facebook profiles: log in to Facebook with one profile, click Connect, choose its pages; then switch profile in Facebook and click Connect again. Each profile needs a role on the Meta app (Tester).")}</span>
            <details>
              <summary className="small muted">{t("Or paste an access token")}</summary>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <input type="password" placeholder="EAAG…" value={tok} onChange={(e) => setTok(e.target.value)} />
                <button disabled={tok.length < 50} onClick={async () => { try { const r = await postJson("/api/meta/token", { token: tok }); setTok(""); setMsg({ cls: "ok", text: `${r.profile ? `${r.profile}: ` : ""}${t("Facebook pages connected: {p}. Check the country of each page below.", { p: r.pages.join(", ") })}` }); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } }}>{t("Connect")}</button>
              </div>
            </details>
          </div>
        )}
        {d.pages.length === 0 && <p className="muted">{t("No page yet.")}</p>}
        <div className="page-list">
          {d.pages.map((p) => (
            <div key={p.id} className="page-item">
              <div>
                <b dir="auto">{p.name}</b> <MarketChip m={p.market} />
                {p.url && <a className="small" dir="ltr" href={p.url} target="_blank" rel="noreferrer"> ↗</a>}
                <div className="muted small">{t("{n} reels posted", { n: p.posts })} · 🔥 {p.viral}{p.scheduled ? ` · 🕒 ${p.scheduled}` : ""}</div>
                {p.paused_at && <div className="small bad-text">⛔ {t("Paused")}: {p.paused_reason}</div>}
                {p.avg_views != null && <div className="muted small">👁 {t("average of the last reels")}: <b>{kfmt(p.avg_views)}</b></div>}
                <div className={`small ${p.token_error ? "bad-text" : p.connected ? "ok-text" : "muted"}`}>
                  {p.token_error ? `⚠ ${t("Reconnect needed")}` : p.connected ? `● ${t("Connected to Facebook")}` : (p.locked ? `○ ${t("Not connected yet")}` : `○ ${t("Not connected (manual posting only)")}`)}
                  {p.connected_by && <span className="muted"> · {t("profile")}: <b>{p.connected_by}</b></span>}
                </div>
                {p.locked && (() => {
                  const admin = p.admin_profile || d.viewsProfile?.name || "admin";
                  return (
                    <div className="page-lock">
                      <b>🔒 {t("You can't post on this page yet")}</b>
                      <ol className="small">
                        <li>{p.invite_state ? "✅" : "👉"} {t("Add {name} as admin with full control (Settings → Page access → Add New)", { name: admin })}
                          <div><AdminProfileChip name={admin} url={d.adminLinks?.[admin.toLowerCase()] || (admin === d.viewsProfile?.name ? d.viewsProfile?.url : "")} /></div>
                          {!p.invite_state && d.role !== "admin" && <div><button className="primary" onClick={() => savePage(p.id, { invite: true })}>✓ {t("Invitation sent")}</button></div>}
                        </li>
                        <li>{p.invite_state === "accepted" ? "✅" : "⏳"} {t("The admin accepts the invitation ({name})", { name: admin })}
                          {p.invite_state === "invited" && d.role === "admin" && <div><button className="primary" onClick={() => savePage(p.id, { invite_accepted: true })}>✓ {t("Accepted")}</button></div>}
                          {p.invite_state === "invited" && d.role !== "admin" && <div><button className="link small" onClick={() => savePage(p.id, { invite: false })}>{t("Cancel")}</button></div>}
                        </li>
                        <li>⏳ {t("The admin connects the page to the Meta app")}</li>
                      </ol>
                      <span className="muted small">{t("No reels go to this page until then. It unlocks by itself.")}</span>
                    </div>
                  );
                })()}
                {!p.connected && !p.token_error && !p.locked && (p.admin_profile || d.viewsProfile) && (
                  <div className="small views-hint">👀 {t("To read the views automatically: add {name} as admin of this page, then the admin clicks Connect.", { name: p.admin_profile || d.viewsProfile!.name })}</div>
                )}
                {p.admin_profile && p.connected && <div className="muted small">👤 {t("admin profile")}: <b>{p.admin_profile}</b></div>}
                <div className="post-mode">
                  <span className="small">{t("Posting")}:</span>
                  <select value={p.post_mode || "default"} onChange={(e) => savePage(p.id, { post_mode: e.target.value })}>
                    <option value="default">{t("Like the Settings")}</option>
                    <option value="manual">✋ {t("By hand (To post page)")}</option>
                    <option value="api" disabled={!p.connected}>🤖 {t("Automatic (Meta app)")}{!p.connected ? ` · ${t("connect the page first")}` : ""}</option>
                  </select>
                  <span className={`stage ${p.auto_on ? "stage-viral" : "stage-progress"}`}>{p.auto_on ? `🤖 ${t("automatic")}` : `✋ ${t("by hand")}`}</span>
                </div>
                {p.token_error && <div className="small bad-text" title={p.token_error}>{t("Facebook refused the token of this page. Log in to Facebook with the profile {p}, then click Connect Facebook pages again.", { p: p.connected_by || "?" })}</div>}
                {d.role === "admin" && (
                  <div className="page-rules">
                    <label>{t("Country")}<select value={p.market} onChange={(e) => savePage(p.id, { market: e.target.value })}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{mLabel(k)}</option>)}</select></label>
                    <label>{t("Agent")}<select value={d.agents.some((a) => a.id === p.created_by) ? p.created_by : "admin"} onChange={(e) => savePage(p.id, { owner: e.target.value })}><option value="admin">admin</option>{d.agents.map((a) => <option key={a.id} value={a.id}>{a.username}</option>)}</select></label>
                    {p.connected && <>
                      <label>{t("Link after (views)")}<input type="number" min={100} step={1000} defaultValue={p.threshold} onBlur={(e) => Number(e.target.value) !== p.threshold && savePage(p.id, { threshold: e.target.value })} /></label>
                      <label>{t("Then")}<select value={p.auto_link ? "auto" : "ask"} onChange={(e) => savePage(p.id, { auto_link: e.target.value === "auto" })}><option value="ask">{t("Ask me first")}</option><option value="auto">{t("Add the link automatically")}</option></select></label>
                      <label>{t("Max reels / day")}<input type="number" min={1} max={30} defaultValue={p.max_per_day} onBlur={(e) => Number(e.target.value) !== p.max_per_day && savePage(p.id, { max_per_day: e.target.value })} /></label>
                      <label>{t("Minutes between reels")}<input type="number" min={10} max={1440} step={10} defaultValue={p.gap_minutes} onBlur={(e) => Number(e.target.value) !== p.gap_minutes && savePage(p.id, { gap_minutes: e.target.value })} /></label>
                      <label>{t("Track views (days)")}<input type="number" min={1} max={14} defaultValue={p.track_days} onBlur={(e) => Number(e.target.value) !== p.track_days && savePage(p.id, { track_days: e.target.value })} /></label>
                    </>}
                  </div>
                )}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="link small" onClick={() => setF({ ...f, page: p.id })}>{t("See reels")}</button>
                {d.role === "admin" && p.connected && <button className="link small" onClick={() => savePage(p.id, { pause: !p.paused_at })}>{p.paused_at ? t("Resume the page") : t("Pause")}</button>}
                {(d.role === "admin") && <button className="link small" onClick={async () => { if (confirm(t("Remove {name}?", { name: p.name }))) { try { await api(`/api/pages/${p.id}`, { method: "DELETE" }); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } } }}>{t("remove")}</button>}
              </div>
            </div>
          ))}
        </div>
        <form className="grid g4" style={{ marginTop: 14, alignItems: "end" }} onSubmit={addPage}>
          <div className="field"><label>{t("Page name")}</label><input type="text" dir="auto" required value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} placeholder="Słodka Chwilka" /></div>
          <div className="field"><label>{t("Country")}</label><select value={np.market} onChange={(e) => setNp({ ...np, market: e.target.value })}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{mLabel(k)}</option>)}</select></div>
          <div className="field"><label>{t("Page link (optional)")}</label><input type="url" dir="ltr" value={np.url} onChange={(e) => setNp({ ...np, url: e.target.value })} placeholder="https://facebook.com/…" /></div>
          <div className="field"><button className="primary" style={{ width: "100%" }}>{t("Add page")}</button></div>
        </form>
      </div>
    </>
  );
}
