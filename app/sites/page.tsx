"use client";

import { useEffect, useState } from "react";
import { api, postJson } from "../ui";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";
import { useT } from "../i18n";

interface Site { ownerId?: string; owner: string | null; assigned: boolean; id: string; name: string; url: string; markets: string[]; category: string; status: "draft" | "publish"; imageInContent: boolean; mode: string; lastSeen: string | null; homeUrl: string | null; mine: boolean; histats: string; histatsUrl: string | null }

const ago = (iso: string, t: (s: string, v?: any) => string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? t("just now") : m < 60 ? t("{n} min ago", { n: m }) : m < 1440 ? t("{n} h ago", { n: Math.round(m / 60) }) : t("{n} days ago", { n: Math.round(m / 1440) });
};

export default function SitesPage() {
  const t = useT();
  const [sites, setSites] = useState<Site[] | null>(null);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [form, setForm] = useState({ name: "", url: "https://", market: "pl", category: "", status: "draft" });

  const [agents, setAgents] = useState<{ id: string; username: string; role: string }[]>([]);
  const load = () => {
    api<Site[]>("/api/sites").then((l) => {
      setSites(l);
      // The admin gets the owner of each site: one agent can have many sites.
      if (l.some((w) => w.ownerId)) api<any[]>("/api/agents").then((a) => setAgents(a.filter((x) => x.role !== "admin"))).catch(() => {});
    }).catch((e) => setMsg({ cls: "bad", text: e.message }));
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 15000); // shows "Connected" as soon as the plugin checks in
    return () => clearInterval(t);
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await postJson("/api/sites", { name: form.name, url: form.url, markets: [form.market], category: form.category, status: form.status });
      setMsg({ cls: "ok", text: t("Site added. Now download its plugin below and install it in WordPress.") });
      setForm({ ...form, name: "", url: "https://", category: "" });
      load();
    } catch (err: any) { setMsg({ cls: "bad", text: err.message }); }
  }
  const patch = async (id: string, body: object) => { try { await postJson(`/api/sites/${id}`, body, "PATCH"); load(); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } };

  return (
    <>
      <h1>{t("My WordPress sites")}</h1>
      <div className="panel">
        <h2>{t("How to connect a site (3 steps, 2 minutes)")}</h2>
        <ol style={{ lineHeight: 1.8, margin: 0 }}>
          <li>{t("Add the site below: its name and address. (Skip this if the admin already gave you a site.)")}</li>
          <li>{t("Download its plugin (the button next to the site). It is already connected: nothing to copy or paste.")}</li>
          <li>{t("In WordPress: Plugins → Add New → Upload Plugin → choose the file → Install → Activate. After about a minute the site shows Connected here.")}</li>
        </ol>
        <p className="muted small" style={{ marginTop: 8 }}>{t("Then on any remake, click Publish to the website: the recipe goes to your site with the reference image as the main image.")}</p>
      </div>

      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}

      <form className="panel" onSubmit={add}>
        <h2>{t("Add a site")}</h2>
        <div className="grid g3">
          <div className="field"><label>{t("Site address")}</label><input type="url" dir="ltr" required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://my-recipes.com" /></div>
          <div className="field"><label>{t("Name (for you)")}</label><input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("e.g. Polish recipes")} /></div>
          <div className="field"><label>{t("Country of the site")}</label><select value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value })}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].flag} {MARKETS[k].label}</option>)}</select></div>
          <div className="field"><label>{t("Category (optional, created if missing)")}</label><input type="text" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="e.g. Desery" /></div>
          <div className="field"><label>{t("When I click Publish")}</label><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="draft">{t("Save as draft (I check it in WordPress)")}</option><option value="publish">{t("Publish directly")}</option></select></div>
        </div>
        <button className="primary" disabled={form.url.length < 12}>{t("Add site")}</button>
      </form>

      <div className="panel">
        <h2>{t("Sites")}</h2>
        {!sites && <p className="muted">{t("Loading…")}</p>}
        {sites?.length === 0 && <p className="muted">{t("No site yet.")}</p>}
        {sites?.map((w) => (
          <div key={w.id} style={{ borderTop: "1px solid var(--line)", padding: "12px 0" }}>
            <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
              <div>
                <b dir="auto">{w.name}</b> <a className="link small" dir="ltr" href={w.url} target="_blank" rel="noreferrer">{w.url}</a>
                {w.histatsUrl && <a className="btn small histats-btn" href={w.histatsUrl} target="_blank" rel="noreferrer">📊 {t("Histats: see the visits")} ↗</a>}
                <div className="small">
                  {w.mode !== "plugin" ? <span className="muted">{t("REST API connection (set by the admin)")}</span>
                    : w.lastSeen ? <span style={{ color: "var(--ok, #2f855a)" }}>● {t("Connected")} · {t("last check")} {ago(w.lastSeen, t)}</span>
                    : <span style={{ color: "var(--warn, #b7791f)" }}>● {t("Not connected yet: install and activate the plugin")}</span>}
                  {" · "}{w.markets.map((m) => (MARKETS as any)[m]?.label || m).join(", ")}{" · "}{w.status === "publish" ? t("Publish directly") : t("Drafts")}
                  {w.owner && <span className="muted"> · {t("agent")}: <b>{w.owner}</b></span>}
                  {!w.owner && w.mine && w.ownerId && <span className="muted"> · {t("admin only (give it to an agent so he can use it)")}</span>}
                </div>
                {w.mine && <HistatsField site={w} onSave={(v) => patch(w.id, { histats: v })} />}
              </div>
              {w.mine && w.mode === "plugin" && (
                <div className="row" style={{ gap: 8 }}>
                  {w.ownerId && agents.length > 0 && (
                    <select style={{ width: 170 }} value={w.ownerId} title={t("Agent")} onChange={(e) => patch(w.id, { owner: e.target.value })}>
                      <option value="admin">👤 admin</option>
                      {agents.map((a) => <option key={a.id} value={a.id}>👤 {a.username}</option>)}
                    </select>
                  )}
                  <a className="btn primary" href={`/api/sites/${w.id}/plugin`}>⬇ {t("Download plugin")}</a>
                  <select style={{ width: 170 }} value={w.status} onChange={(e) => patch(w.id, { status: e.target.value })}><option value="draft">{t("Drafts")}</option><option value="publish">{t("Publish directly")}</option></select>
                  <button className="link small" onClick={() => { if (confirm(t("Make a new key? The plugin already installed stops working until you install the new download."))) patch(w.id, { newKey: true }); }}>{t("new key")}</button>
                  <button className="link small" onClick={async () => { if (confirm(t("Remove {name}?", { name: w.name }))) { await api(`/api/sites/${w.id}`, { method: "DELETE" }); load(); } }}>{t("remove")}</button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Histats link (or site ID) of a site: the agent opens it to check the visits of his domain. */
function HistatsField({ site, onSave }: { site: Site; onSave: (v: string) => Promise<void> | void }) {
  const t = useT();
  const [v, setV] = useState(site.histats);
  const [open, setOpen] = useState(false);
  if (!open) return <button className="link small" onClick={() => setOpen(true)}>📊 {site.histats ? t("Change the Histats link") : t("Add the Histats link")}</button>;
  return (
    <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
      <input type="text" dir="ltr" style={{ maxWidth: 420 }} value={v} onChange={(e) => setV(e.target.value)} placeholder="https://www.histats.com/viewstats/?SID=… or 4812345" />
      <button className="primary" onClick={async () => { await onSave(v.trim()); setOpen(false); }}>{t("Save")}</button>
      <button className="link small" onClick={() => setOpen(false)}>{t("Cancel")}</button>
    </div>
  );
}
