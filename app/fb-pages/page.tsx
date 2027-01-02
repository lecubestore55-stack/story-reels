"use client";

// Facebook pages: one card per page with its status, posting mode, the admin invitation steps and its rules.
import { useEffect, useState } from "react";
import { AdminProfileChip, Flag, api, kfmt, postJson } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

interface Page { created_at: string; today?: number; locked: boolean; invite_state: string | null; post_mode: string | null; auto_on: boolean; admin_profile: string | null; paused_at: string | null; paused_reason: string | null; avg_views: number | null; connected_by: string | null; token_error: string | null; id: string; name: string; market: string; url: string | null; posts: number; viral: number; created_by: string; connected: boolean; auto_link: boolean; threshold: number; link_after_min?: number | null; max_per_day: number; gap_minutes: number; track_days: number; scheduled: number }
interface Data { profiles?: { name: string; synced_at: string | null; error: string | null }[]; adminLinks?: Record<string, string>; viewsProfile: { name: string; url: string } | null; role: string; pages: Page[]; agents: { id: string; username: string }[] }

const mLabel = (k: string) => { const d = (MARKETS as any)[k]; return d ? `${d.flag} ${d.label}` : k.toUpperCase(); };
type Kind = "auto" | "hand" | "wait" | "fix" | "paused";
const kindOf = (p: Page): Kind => p.paused_at ? "paused" : p.token_error ? "fix" : p.locked ? "wait" : p.auto_on ? "auto" : "hand";
const KIND: Record<Kind, { icon: string; label: string }> = {
  auto: { icon: "🤖", label: "Automatic" },
  hand: { icon: "✋", label: "By hand" },
  wait: { icon: "🔒", label: "Waiting for the admin" },
  fix: { icon: "⚠", label: "Reconnect needed" },
  paused: { icon: "⛔", label: "Paused" },
};

export default function FbPages() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [filter, setFilter] = useState<"" | Kind>("");
  const [q, setQ] = useState("");
  const [market, setMarket] = useState("");
  const [agentF, setAgentF] = useState("");
  const [sort, setSort] = useState<"new" | "name" | "today" | "views">("new");
  const [typing, setTyping] = useState(false); // the search box stays read-only until clicked, so the browser never fills it with a username
  const [np, setNp] = useState({ name: "", market: "pl", url: "" });
  const [tok, setTok] = useState("");

  const load = () => api<Data>("/api/dashboard?days=0").then(setD).catch((e) => setMsg({ cls: "bad", text: e.message }));
  useEffect(() => {
    load();
    const u = new URLSearchParams(window.location.search);
    if (u.get("fb_ok")) setMsg({ cls: "ok", text: t("Facebook pages connected: {p}. Check the country of each page below.", { p: u.get("fb_ok")! }) });
    if (u.get("fb_error")) setMsg({ cls: "bad", text: u.get("fb_error")! });
    if (u.get("fb_ok") || u.get("fb_error")) window.history.replaceState(null, "", "/fb-pages");
  }, []);
  const save = async (id: string, body: object) => {
    try { await postJson(`/api/pages/${id}`, body, "PATCH"); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  const addPage = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await postJson("/api/pages", np); setNp({ name: "", market: np.market, url: "" }); setMsg({ cls: "ok", text: t("Page added") }); load(); }
    catch (err: any) { setMsg({ cls: "bad", text: err.message }); }
  };

  if (!d) return msg ? <div className="alert bad">{msg.text}</div> : <p className="muted">{t("Loading…")}</p>;
  const admin = d.role === "admin";
  const agentName = (p: Page) => d.agents.find((a) => a.id === p.created_by)?.username || "admin";
  const needle = q.trim().toLowerCase();
  const match = (p: Page) => !needle || [p.name, agentName(p), p.connected_by, p.admin_profile].some((x) => String(x || "").toLowerCase().includes(needle));
  const base = d.pages.filter((p) => (!market || p.market === market) && (!agentF || agentName(p) === agentF) && match(p));
  const counts = (k: Kind) => base.filter((p) => kindOf(p) === k).length;
  const sorters: Record<typeof sort, (a: Page, b: Page) => number> = {
    new: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
    name: (a, b) => a.name.localeCompare(b.name),
    today: (a, b) => (b.today || 0) - (a.today || 0),
    views: (a, b) => (b.avg_views || 0) - (a.avg_views || 0),
  };
  const shown = base.filter((p) => !filter || kindOf(p) === filter).sort(sorters[sort]);
  const filtered = !!(filter || market || agentF || needle);
  const clear = () => { setFilter(""); setMarket(""); setAgentF(""); setQ(""); };
  const markets = MARKET_KEYS.filter((k) => d.pages.some((p) => p.market === k));

  return (
    <>
      <div className="row between">
        <h1>📘 {t("Facebook pages")}</h1>
        {admin && <a className="btn primary" href="/api/meta/connect">ⓕ {t("Connect Facebook pages")}</a>}
      </div>
      <p className="muted">{t("Each page, how it posts, and what is left to do before it can post.")}</p>
      {admin && (
        <div className="fbp-profiles">
          {d.profiles?.length ? <>
            <span>🔄 {t("New pages connect by themselves (every 10 min) through:")}</span>
            {d.profiles.map((pr) => <span key={pr.name} className={`chip${pr.error ? " bad" : ""}`} title={pr.error || ""}>{pr.error ? "⚠" : "✓"} {pr.name}</span>)}
            <button className="link small" onClick={async () => { try { const r = await postJson("/api/meta/sync", {}); setMsg({ cls: "ok", text: r.connected.length ? t("Connected now: {p}", { p: r.connected.join(", ") }) : t("No new page on these profiles yet.") }); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } }}>{t("Check now")}</button>
            {d.profiles.some((pr) => pr.error) && <span className="small bad-text">{t("A profile marked ⚠ needs Connect Facebook pages once again.")}</span>}
          </> : <span>🔄 {t("Press Connect Facebook pages once with each profile: after that, new pages connect by themselves.")}</span>}
        </div>
      )}
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}

      <div className="fbp-tabs">
        <button className={!filter ? "on" : ""} onClick={() => setFilter("")}>{t("All")} <b>{base.length}</b></button>
        {(["auto", "hand", "wait", "fix", "paused"] as Kind[]).filter((k) => k !== "fix" && k !== "paused" || counts(k)).map((k) => (
          <button key={k} className={`${filter === k ? "on" : ""} k-${k}`} onClick={() => setFilter(filter === k ? "" : k)}>{KIND[k].icon} {t(KIND[k].label)} <b>{counts(k)}</b></button>
        ))}
        <span className="fbp-filters">
          {markets.length > 1 && <select value={market} onChange={(e) => setMarket(e.target.value)}><option value="">{t("All countries")}</option>{markets.map((k) => <option key={k} value={k}>{mLabel(k)} ({d.pages.filter((p) => p.market === k).length})</option>)}</select>}
          {admin && d.agents.length > 0 && <select value={agentF} onChange={(e) => setAgentF(e.target.value)}><option value="">{t("All agents")}</option><option value="admin">admin</option>{d.agents.map((a) => <option key={a.id} value={a.username}>👤 {a.username}</option>)}</select>}
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} title={t("Sort")}>
            <option value="new">🆕 {t("Newest first")}</option><option value="name">🔤 {t("Name")}</option><option value="today">📅 {t("Most reels today")}</option><option value="views">👁 {t("Most views")}</option>
          </select>
          <input type="search" name="fbp-search" autoComplete="off" readOnly={!typing} onFocus={() => setTyping(true)} dir="auto" placeholder={`🔍 ${t("Search a page")}`} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
      </div>

      {d.pages.length === 0 && <div className="panel"><p className="muted" style={{ margin: 0 }}>{t("No page yet.")} {t("Add your first page below, or create one on New pages.")} <a href="/pages-kit">🧩 {t("New pages")}</a></p></div>}

      {d.pages.length > 0 && shown.length === 0 && (
        <div className="panel fbp-empty"><span>{t("No page matches these filters.")}</span><button onClick={clear}>✕ {t("Clear the filters")}</button></div>
      )}
      {filtered && shown.length > 0 && <p className="muted small" style={{ margin: "-6px 0 10px" }}>{t("{n} of {m} pages", { n: shown.length, m: d.pages.length })} · <button className="link small" onClick={clear}>{t("Clear the filters")}</button></p>}
      <div className="fbp-grid">
        {shown.map((p) => {
          const k = kindOf(p);
          const adminName = p.admin_profile || d.viewsProfile?.name || "admin";
          const adminUrl = d.adminLinks?.[adminName.toLowerCase()] || (adminName === d.viewsProfile?.name ? d.viewsProfile?.url : "");
          const agent = d.agents.find((a) => a.id === p.created_by)?.username;
          return (
            <article key={p.id} className={`fbp-card k-${k}`}>
              <header>
                <Flag m={p.market} size={22} />
                <div className="fbp-name">
                  <b dir="auto">{p.name}</b>
                  <span className="muted small">{[admin ? (agent ? `👤 ${agent}` : t("Admin page")) : "", p.connected_by ? `ⓕ ${p.connected_by}` : ""].filter(Boolean).join(" · ") || mLabel(p.market)}</span>
                </div>
                {p.url && <a className="fbp-open" href={p.url} target="_blank" rel="noreferrer" title={t("Open the page")}>↗</a>}
                {Date.now() - new Date(p.created_at).getTime() < 2 * 86400_000 && <span className="fbp-new">{t("New")}</span>}
                <span className={`fbp-badge k-${k}`}>{KIND[k].icon} {t(KIND[k].label)}</span>
              </header>

              <div className="fbp-stats">
                <div><b>{p.posts}</b><span>{t("reels")}</span></div>
                <div><b>🔥 {p.viral}</b><span>{t("viral")}</span></div>
                <div><b>{p.avg_views != null ? kfmt(p.avg_views) : "–"}</b><span>{t("avg. views")}</span></div>
                <div><b>{p.scheduled || 0}</b><span>{t("planned")}</span></div>
              </div>

              {k === "paused" && <p className="fbp-note bad-text">⛔ {p.paused_reason}</p>}
              {k === "fix" && <p className="fbp-note bad-text" title={p.token_error || ""}>{t("Facebook refused the token of this page. Log in to Facebook with the profile {p}, then click Connect Facebook pages again.", { p: p.connected_by || "?" })}</p>}

              {k === "wait" && (
                <ol className="fbp-steps">
                  <li className={p.invite_state ? "done" : "now"}>
                    <span className="dot">{p.invite_state ? "✓" : "1"}</span>
                    <div>
                      <b>{t("Add {name} as admin with full control (Settings → Page access → Add New)", { name: adminName })}</b>
                      {!p.invite_state && <AdminProfileChip name={adminName} url={adminUrl} />}
                      {!p.invite_state && !admin && <button className="primary" onClick={() => save(p.id, { invite: true })}>✓ {t("Invitation sent")}</button>}
                    </div>
                  </li>
                  <li className={p.invite_state === "accepted" ? "done" : p.invite_state ? "now" : ""}>
                    <span className="dot">{p.invite_state === "accepted" ? "✓" : "2"}</span>
                    <div>
                      <b>{t("The admin accepts the invitation ({name})", { name: adminName })}</b>
                      {p.invite_state === "invited" && admin && <button className="primary" onClick={() => save(p.id, { invite_accepted: true })}>✓ {t("Accepted")}</button>}
                      {p.invite_state === "invited" && !admin && <button className="link small" onClick={() => save(p.id, { invite: false })}>{t("Cancel")}</button>}
                    </div>
                  </li>
                  <li className={p.invite_state === "accepted" ? "now" : ""}>
                    <span className="dot">3</span>
                    <div>
                      <b>{t("The admin connects the page to the Meta app")}</b>
                      {p.invite_state === "accepted" && <span className="muted small">🔄 {t("Connects by itself within 10 minutes.")}</span>}
                    </div>
                  </li>
                </ol>
              )}
              {k === "wait" && (
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button className="btn small" onClick={() => save(p.id, { post_mode: "manual" })}>✋ {t("Post it by hand meanwhile")}</button>
                  <span className="muted small">{t("You post the reels yourself on Facebook and paste their link in the platform.")}</span>
                </div>
              )}

              {k !== "wait" && (
                <div className="fbp-mode" role="group" aria-label={t("Posting")}>
                  {[["default", t("Default")], ["manual", `✋ ${t("By hand")}`], ["api", `🤖 ${t("Automatic")}`]].map(([v, label]) => (
                    <button key={v} className={(p.post_mode || "default") === v ? "on" : ""} disabled={v === "api" && !p.connected} title={v === "api" && !p.connected ? t("connect the page first") : ""}
                      onClick={() => save(p.id, { post_mode: v })}>{label}</button>
                  ))}
                </div>
              )}

              {admin && (
                <details className="fbp-rules">
                  <summary>⚙ {t("Settings")}</summary>
                  <div className="page-rules">
                    <label>{t("Country")}<select value={p.market} onChange={(e) => save(p.id, { market: e.target.value })}>{MARKET_KEYS.map((m) => <option key={m} value={m}>{mLabel(m)}</option>)}</select></label>
                    <label>{t("Agent")}<select value={d.agents.some((a) => a.id === p.created_by) ? p.created_by : "admin"} onChange={(e) => save(p.id, { owner: e.target.value })}><option value="admin">admin</option>{d.agents.map((a) => <option key={a.id} value={a.id}>{a.username}</option>)}</select></label>
                    {p.connected && <>
                      <label>{t("Recipe link")}<select value={p.link_after_min ? "time" : "views"} onChange={(e) => save(p.id, { link_after_min: e.target.value === "time" ? 5 : "" })}><option value="views">{t("When the reel reaches its views")}</option><option value="time">{t("X minutes after posting")}</option></select></label>
                      {p.link_after_min ? <label>{t("Minutes after posting")}<input type="number" min={1} max={1440} defaultValue={p.link_after_min} onBlur={(e) => Number(e.target.value) !== p.link_after_min && save(p.id, { link_after_min: e.target.value })} /></label>
                        : <label>{t("Link after (views)")}<input type="number" min={100} step={1000} defaultValue={p.threshold} onBlur={(e) => Number(e.target.value) !== p.threshold && save(p.id, { threshold: e.target.value })} /></label>}
                      <label>{t("Then")}<select value={p.auto_link ? "auto" : "ask"} onChange={(e) => save(p.id, { auto_link: e.target.value === "auto" })}><option value="ask">{t("Ask me first")}</option><option value="auto">{t("Add the link automatically")}</option></select></label>
                      <label>{t("Max reels / day")}<input type="number" min={1} max={30} defaultValue={p.max_per_day} onBlur={(e) => Number(e.target.value) !== p.max_per_day && save(p.id, { max_per_day: e.target.value })} /></label>
                      <label>{t("Minutes between reels")}<input type="number" min={10} max={1440} step={10} defaultValue={p.gap_minutes} onBlur={(e) => Number(e.target.value) !== p.gap_minutes && save(p.id, { gap_minutes: e.target.value })} /></label>
                      <label>{t("Track views (days)")}<input type="number" min={1} max={14} defaultValue={p.track_days} onBlur={(e) => Number(e.target.value) !== p.track_days && save(p.id, { track_days: e.target.value })} /></label>
                    </>}
                  </div>
                </details>
              )}

              <footer>
                <a className="link small" href={`/dashboard?page=${p.id}`}>📊 {t("See reels")}</a>
                {admin && p.connected && <button className="link small" onClick={() => save(p.id, { pause: !p.paused_at })}>{p.paused_at ? t("Resume the page") : t("Pause")}</button>}
                {admin && <button className="link small danger" onClick={async () => { if (confirm(t("Remove {name}?", { name: p.name }))) { try { await api(`/api/pages/${p.id}`, { method: "DELETE" }); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } } }}>{t("remove")}</button>}
              </footer>
            </article>
          );
        })}
      </div>

      <div className="panel" style={{ marginTop: 18 }}>
        <h2>➕ {t("Add a page")}</h2>
        <form className="grid g4" style={{ alignItems: "end" }} onSubmit={addPage}>
          <div className="field"><label>{t("Page name")}</label><input type="text" dir="auto" required value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} placeholder="Słodka Chwilka" /></div>
          <div className="field"><label>{t("Country")}</label><select value={np.market} onChange={(e) => setNp({ ...np, market: e.target.value })}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{mLabel(k)}</option>)}</select></div>
          <div className="field"><label>{t("Page link (optional)")}</label><input type="url" dir="ltr" value={np.url} onChange={(e) => setNp({ ...np, url: e.target.value })} placeholder="https://facebook.com/…" /></div>
          <div className="field"><button className="primary" style={{ width: "100%" }}>{t("Add page")}</button></div>
        </form>
        {admin && (
          <details style={{ marginTop: 12 }}>
            <summary className="small muted">{t("Several Facebook profiles, or an access token")}</summary>
            <p className="muted small">{t("Several Facebook profiles: log in to Facebook with one profile, click Connect, choose its pages; then switch profile in Facebook and click Connect again. Each profile needs a role on the Meta app (Tester).")}</p>
            <div className="row" style={{ gap: 8 }}>
              <input type="password" placeholder="EAAG…" value={tok} onChange={(e) => setTok(e.target.value)} />
              <button disabled={tok.length < 50} onClick={async () => { try { const r = await postJson("/api/meta/token", { token: tok }); setTok(""); setMsg({ cls: "ok", text: `${r.profile ? `${r.profile}: ` : ""}${t("Facebook pages connected: {p}. Check the country of each page below.", { p: r.pages.join(", ") })}` }); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } }}>{t("Connect")}</button>
            </div>
          </details>
        )}
      </div>
    </>
  );
}
