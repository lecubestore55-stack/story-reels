"use client";

import { useEffect, useMemo, useState } from "react";
import { StageTag, api, postJson } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

interface Post { id: string; page_id: string | null; page: string; at: string; link: boolean; url: string | null }
interface Row { id: string; title: string; dish: string | null; market: string; created_at: string; tags: string[]; stage: string; owner: string | null; owner_id: string; posts: Post[]; same_video: number; thumb: string | null; video_url: string | null }
interface Page { id: string; name: string; market: string; url: string | null; posts: number; viral: number; created_by: string }
interface Data { role: string; rows: Row[]; pages: Page[]; agents: { id: string; username: string }[] }

const STAGES = ["progress", "ready", "posted", "viral", "skipped"];
const mLabel = (k: string) => (MARKETS as any)[k]?.label || k.toUpperCase();

export default function Dashboard() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [days, setDays] = useState(0);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [f, setF] = useState({ q: "", market: "", page: "", stage: "", agent: "", tag: "" });
  const [np, setNp] = useState({ name: "", market: "pl", url: "" });

  const load = () => api<Data>(`/api/dashboard?days=${days}`).then(setD).catch((e) => setMsg({ cls: "bad", text: e.message }));
  useEffect(() => { load(); }, [days]);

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
                    <td><b>{mLabel(k)}</b></td>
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
          <select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">{t("All stages")}</option>{STAGES.map((s) => <option key={s} value={s}>{t({ progress: "In progress", ready: "Ready to post", posted: "Posted", viral: "Viral", skipped: "Skipped" }[s]!)}</option>)}</select>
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
                  <span className="chip">{mLabel(r.market)}</span>
                  <StageTag stage={r.stage} />
                  {r.same_video > 0 && <span className="stage stage-dup">⚠ {t("Same video made {n}x", { n: r.same_video + 1 })}</span>}
                  {r.tags.map((x) => <span key={x} className="chip tagchip">#{x}</span>)}
                </div>
                <div className="pages">
                  {r.posts.length === 0 ? <span className="muted small">{t("Not posted on any page")}</span>
                    : r.posts.map((p) => <span key={p.id} className={`chip page${p.link ? " viral" : ""}`}>{p.link ? "🔥" : "📤"} {p.page}</span>)}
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
        {d.pages.length === 0 && <p className="muted">{t("No page yet.")}</p>}
        <div className="page-list">
          {d.pages.map((p) => (
            <div key={p.id} className="page-item">
              <div>
                <b dir="auto">{p.name}</b> <span className="chip">{mLabel(p.market)}</span>
                {p.url && <a className="small" dir="ltr" href={p.url} target="_blank" rel="noreferrer"> ↗</a>}
                <div className="muted small">{t("{n} reels posted", { n: p.posts })} · 🔥 {p.viral}</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="link small" onClick={() => setF({ ...f, page: p.id })}>{t("See reels")}</button>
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
