"use client";

import { useEffect, useState } from "react";
import { api, money, postJson } from "../ui";

interface Agent { id: string; username: string; name: string; role: string; active: boolean; last_login_at: string | null }
interface Usage { user_id: string; username: string; name: string; remakes: number; plans: number; images: number; videos: number; video_seconds: number; reviews: number; captions: number; voices: number; cost_usd: number }

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [usage, setUsage] = useState<{ rows: Usage[]; daily: any[] } | null>(null);
  const [days, setDays] = useState(30);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [form, setForm] = useState({ username: "", name: "", password: "" });

  const load = async () => {
    try {
      setAgents(await api("/api/agents"));
      setUsage(await api(`/api/usage?days=${days}`));
    } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  useEffect(() => { load(); }, [days]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await postJson("/api/agents", form);
      setMsg({ cls: "ok", text: `Agent "${form.username}" created. Send them the app link, their username and password.` });
      setForm({ username: "", name: "", password: "" });
      load();
    } catch (err: any) { setMsg({ cls: "bad", text: err.message }); }
  }
  const patch = async (id: string, body: object, ok: string) => {
    try { await postJson(`/api/agents/${id}`, body, "PATCH"); setMsg({ cls: "ok", text: ok }); load(); }
    catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  const total = usage?.rows.reduce((a, r) => a + r.cost_usd, 0) || 0;

  return (
    <>
      <h1>Agents</h1>
      <p className="muted">Agents log in with their own username and can only use Muse remakes. They see their own remakes; you see everyone's.</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}

      <div className="panel">
        <div className="row between">
          <h2>Usage per agent</h2>
          <select style={{ width: 180 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={0}>All time</option>
          </select>
        </div>
        <table style={{ width: "100%", fontSize: 14 }}>
          <thead><tr className="muted" style={{ textAlign: "left" }}>
            <th>Agent</th><th>Remakes</th><th>Plans</th><th>Images</th><th>Videos</th><th>Video sec</th><th>Reviews</th><th>Captions</th><th>Voices</th><th>Est. cost</th>
          </tr></thead>
          <tbody>
            {usage?.rows.map((r) => (
              <tr key={r.user_id}>
                <td><b>{r.username}</b> <span className="muted">{r.name}</span></td>
                <td>{r.remakes}</td><td>{r.plans}</td><td>{r.images}</td><td>{r.videos}</td><td>{Math.round(r.video_seconds)}</td>
                <td>{r.reviews}</td><td>{r.captions}</td><td>{r.voices}</td><td>{money(r.cost_usd)}</td>
              </tr>
            ))}
            <tr><td colSpan={9} className="muted">Total</td><td><b>{money(total)}</b></td></tr>
          </tbody>
        </table>
        <p className="muted small">Cost is an estimate from the prices on the Settings page. Check your kie.ai and yir.ai dashboards for the exact bill.</p>
        {usage && usage.daily.length > 0 && (
          <details style={{ marginTop: 10 }}>
            <summary className="small">Last 14 days, per day</summary>
            <table style={{ width: "100%", fontSize: 13, marginTop: 8 }}><tbody>
              {usage.daily.map((d, i) => <tr key={i}><td>{d.day}</td><td>{d.username}</td><td>{d.videos} videos</td><td>{money(d.cost_usd)}</td></tr>)}
            </tbody></table>
          </details>
        )}
      </div>

      <form className="panel" onSubmit={add}>
        <h2>Add an agent</h2>
        <div className="grid g3">
          <div className="field"><label>Username</label><input type="text" autoCapitalize="none" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="e.g. sara" /></div>
          <div className="field"><label>Name</label><input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Sara B." /></div>
          <div className="field"><label>Password (8+ characters)</label><input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
        </div>
        <button className="primary" disabled={!form.username || form.password.length < 8}>Create agent</button>
      </form>

      <div className="panel">
        <h2>All agents</h2>
        {agents.length === 0 && <p className="muted">No agents yet.</p>}
        {agents.map((a) => (
          <div key={a.id} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <div>
              <b>{a.username}</b> <span className="muted">{a.name} · {a.role}{!a.active && " · disabled"}</span>
              <div className="muted small">Last login: {a.last_login_at ? new Date(a.last_login_at).toLocaleString() : "never"}</div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button onClick={() => { const pw = prompt(`New password for ${a.username} (8+ characters)`); if (pw) patch(a.id, { password: pw }, `Password changed for ${a.username}`); }}>New password</button>
              <button className={a.active ? "danger" : ""} onClick={() => patch(a.id, { active: !a.active }, `${a.username} ${a.active ? "disabled" : "enabled"}`)}>{a.active ? "Disable" : "Enable"}</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
