"use client";

import { useEffect, useState } from "react";
import { api, money, postJson } from "../ui";
import { useT } from "../i18n";

interface Agent { id: string; username: string; name: string; role: string; active: boolean; last_login_at: string | null; site_id: string | null; own_sites: string[]; sites: string[] }
interface Usage { user_id: string; username: string; name: string; remakes: number; plans: number; images: number; videos: number; video_seconds: number; reviews: number; captions: number; voices: number; cost_usd: number }
interface Site { id: string; name: string; url: string; owner: string | null; assigned: boolean }

export default function AgentsPage() {
  const t = useT();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [usage, setUsage] = useState<{ rows: Usage[]; daily: any[] } | null>(null);
  const [days, setDays] = useState(30);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [form, setForm] = useState({ username: "", name: "", password: "", siteId: "" });

  const load = async () => {
    try {
      const [a, s, u] = await Promise.all([api<Agent[]>("/api/agents"), api<Site[]>("/api/sites"), api(`/api/usage?days=${days}`)]);
      setAgents(a); setSites(s); setUsage(u);
    } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  useEffect(() => { load(); }, [days]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await postJson("/api/agents", form);
      setMsg({ cls: "ok", text: t("Agent \"{u}\" created. Send them the app link, their username and password.", { u: form.username }) });
      setForm({ username: "", name: "", password: "", siteId: "" });
      load();
    } catch (err: any) { setMsg({ cls: "bad", text: err.message }); }
  }
  const patch = async (id: string, body: object, ok: string) => {
    try { await postJson(`/api/agents/${id}`, body, "PATCH"); setMsg({ cls: "ok", text: ok }); load(); }
    catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  const total = usage?.rows.reduce((a, r) => a + r.cost_usd, 0) || 0;
  // A site already given to another agent is shown with that agent's name.
  const siteLabel = (w: Site, forAgent?: string) => w.owner && w.owner !== forAgent ? `${w.name} (${w.owner})` : w.name;

  return (
    <>
      <h1>{t("Agents")}</h1>
      <p className="muted">{t("Agents log in with their own username and only see Muse remakes and their website. Give each agent their website below: they only publish there.")}</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}

      <div className="panel">
        <h2>{t("All agents")}</h2>
        {agents.length === 0 && <p className="muted">{t("No agents yet.")}</p>}
        <div className="agent-list">
          {agents.map((a) => (
            <div key={a.id} className="agent-row">
              <div className="who">
                <b>{a.username}</b> <span className="muted">{a.name}{!a.active && ` · ${t("disabled")}`}</span>
                <div className="muted small">{t("Last login")}: {a.last_login_at ? new Date(a.last_login_at).toLocaleString(t.lang === "ar" ? "ar-MA" : t.lang) : t("never")}</div>
              </div>
              <div className="field site-pick">
                <label>🌐 {t("Websites")} ({a.sites.length})</label>
                <div className="small">{a.sites.length ? a.sites.join(" · ") : <span className="bad-text">{t("No website: he can't publish recipes")}</span>}</div>
                <select value="" onChange={(e) => e.target.value && patch(a.id, { siteId: e.target.value }, t("Website saved for {u}", { u: a.username }))}>
                  <option value="">+ {t("Give him a website")}</option>
                  {sites.filter((w) => !a.sites.includes(w.name)).map((w) => <option key={w.id} value={w.id}>{siteLabel(w, a.username)}</option>)}
                </select>
                <a className="small" href="/sites">{t("Change or take back on My sites")}</a>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button onClick={() => { const pw = prompt(t("New password for {u} (8+ characters)", { u: a.username })); if (pw) patch(a.id, { password: pw }, t("Password changed for {u}", { u: a.username })); }}>{t("New password")}</button>
                <button className={a.active ? "danger" : ""} onClick={() => patch(a.id, { active: !a.active }, a.active ? t("{u} disabled", { u: a.username }) : t("{u} enabled", { u: a.username }))}>{a.active ? t("Disable") : t("Enable")}</button>
              </div>
            </div>
          ))}
        </div>
        {sites.length === 0 && <p className="muted small">{t("Add your websites on the My sites page first, then choose one for each agent here.")} <a href="/sites">🌐 {t("My sites")}</a></p>}
      </div>

      <form className="panel" onSubmit={add}>
        <h2>{t("Add an agent")}</h2>
        <div className="grid g4">
          <div className="field"><label>{t("Username")}</label><input type="text" dir="ltr" autoCapitalize="none" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="sara" /></div>
          <div className="field"><label>{t("Name")}</label><input type="text" dir="auto" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sara B." /></div>
          <div className="field"><label>{t("Password (8+ characters)")}</label><input type="text" dir="ltr" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
          <div className="field"><label>🌐 {t("Website")}</label>
            <select value={form.siteId} onChange={(e) => setForm({ ...form, siteId: e.target.value })}>
              <option value="">{t("None for now")}</option>
              {sites.map((w) => <option key={w.id} value={w.id}>{siteLabel(w)}</option>)}
            </select>
          </div>
        </div>
        <button className="primary" disabled={!form.username || form.password.length < 8}>{t("Create agent")}</button>
      </form>

      <div className="panel">
        <div className="row between">
          <h2>{t("Usage per agent")}</h2>
          <select style={{ width: 180 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>{t("Today")}</option><option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option><option value={0}>{t("All time")}</option>
          </select>
        </div>
        <div className="table-scroll">
          <table className="usage">
            <thead><tr className="muted">
              <th>{t("Agent")}</th><th>{t("Remakes")}</th><th>{t("Plans")}</th><th>{t("Images")}</th><th>{t("Videos")}</th><th>{t("Video sec")}</th><th>{t("Reviews")}</th><th>{t("Captions")}</th><th>{t("Voices")}</th><th>{t("Est. cost")}</th>
            </tr></thead>
            <tbody>
              {usage?.rows.map((r) => (
                <tr key={r.user_id}>
                  <td><b>{r.username}</b> <span className="muted">{r.name}</span></td>
                  <td>{r.remakes}</td><td>{r.plans}</td><td>{r.images}</td><td>{r.videos}</td><td>{Math.round(r.video_seconds)}</td>
                  <td>{r.reviews}</td><td>{r.captions}</td><td>{r.voices}</td><td>{money(r.cost_usd)}</td>
                </tr>
              ))}
              <tr><td colSpan={9} className="muted">{t("Total")}</td><td><b>{money(total)}</b></td></tr>
            </tbody>
          </table>
        </div>
        <p className="muted small">{t("Cost is an estimate from the prices on the Settings page. Check your provider dashboards for the exact bill.")}</p>
        {usage && usage.daily.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary className="small">{t("Last 14 days, per day")}</summary>
            <table style={{ width: "100%", fontSize: 13, marginTop: 8 }}><tbody>
              {usage.daily.map((d, i) => <tr key={i}><td>{d.day}</td><td>{d.username}</td><td>{d.videos} {t("videos")}</td><td>{money(d.cost_usd)}</td></tr>)}
            </tbody></table>
          </details>
        )}
      </div>
    </>
  );
}
