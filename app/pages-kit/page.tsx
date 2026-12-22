"use client";

import { useEffect, useState } from "react";
import { MarketChip, api, postJson, usePolling, AdminProfileChip } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";
import { PAGE_THEMES } from "./themes";

interface KitPage { admin_invited_at?: string | null; admin_accepted_at?: string | null; admin_name?: string | null; fb_page_id?: string | null; name: string; username: string; category: string; bio: string; about: string; logo_url: string | null; logo_state: string; logo_error: string | null; steps: Record<string, boolean>; fb_url: string | null }
interface Kit { count: number; id: string; profile_name: string; market: string; niche: string; status: string; error: string | null; pages: KitPage[]; owner: string; busy: number; created_at: string }
interface Data { kits: Kit[]; pageAdmin: { name: string; url: string; note: string }; pageAdmins: { name: string; url: string; note: string; maxPages: number }[]; viewsProfile: { name: string; url: string } | null; role: string }

const STEP_KEYS = ["created", "category", "picture", "bio", "address", "admin", "link"];
const mLabel = (k: string) => { const d = (MARKETS as any)[k]; return d ? `${d.flag} ${d.label}` : k; };

function Copy({ text }: { text: string }) {
  const t = useT();
  const [ok, setOk] = useState(false);
  return <button className="link small" onClick={async () => { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1400); }}>{ok ? `✓ ${t("Copied")}` : t("Copy")}</button>;
}

function LinkSave({ url, added, onSave }: { url: string; added: boolean; onSave: (url: string) => Promise<void> | void }) {
  const t = useT();
  const [v, setV] = useState(url);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(url), [url]);
  const changed = v.trim() !== url;
  return (
    <div className="kp-link">
      <input type="url" dir="ltr" placeholder="https://www.facebook.com/…" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="primary" disabled={!v.trim() || busy || (added && !changed)} onClick={async () => { setBusy(true); try { await onSave(v.trim()); } finally { setBusy(false); } }}>
        {added && !changed ? `✓ ${t("Saved")}` : `💾 ${t("Save and add to my pages")}`}
      </button>
    </div>
  );
}

export default function PagesKit() {
  const t = useT();
  const { data, error, setData } = usePolling<Data>("/api/page-kits", (d) => d.kits.some((k) => k.status === "planning" || k.busy > 0 || k.pages.some((p) => ["pending", "making"].includes(p.logo_state))), 4000);
  const [form, setForm] = useState({ profile_name: "", market: "pl", niche: "", count: 3 });
  const [otherTheme, setOtherTheme] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg("");
    try { await postJson("/api/page-kits", form); setData(await api("/api/page-kits")); setForm({ ...form, profile_name: "" }); }
    catch (err: any) { setMsg(err.message); } finally { setBusy(false); }
  };
  const patch = async (id: string, body: object) => {
    try { const r = await postJson(`/api/page-kits/${id}`, body, "PATCH"); setData({ ...data!, kits: r.kits }); }
    catch (err: any) { setMsg(err.message); }
  };
  if (error) return <div className="alert bad">{error}</div>;
  if (!data) return <p className="muted">{t("Loading…")}</p>;
  const fallback = data.pageAdmin?.name ? data.pageAdmin : { name: data.viewsProfile?.name || "", url: data.viewsProfile?.url || "", note: "" };
  // Each page has its own admin profile (given in turn); older pages use the one from Settings.
  const adminOf = (p: KitPage) => (p.admin_name && (data.pageAdmins || []).find((a) => a.name === p.admin_name)) || (p.admin_name ? { name: p.admin_name, url: "", note: "" } : fallback);
  const admins = (data.pageAdmins || []).length ? data.pageAdmins : fallback.name ? [fallback] : [];

  const stepText = (key: string, p: KitPage) => {
    switch (key) {
      case "created": return <>{t("Create the page on Facebook with this name")} · <a href="https://www.facebook.com/pages/creation/" target="_blank" rel="noreferrer">facebook.com/pages/creation ↗</a></>;
      case "category": return <>{t("Category")}: <b>{p.category}</b></>;
      case "picture": return <>{t("Profile picture: download the logo and upload it")}</>;
      case "bio": return <>{t("Bio: copy it and paste it")}</>;
      case "address": return <>{t("Address: leave it empty. Never write an address that is not real.")}</>;
      case "admin": { const admin = adminOf(p); return admin.name
        ? <>{t("Add {name} as admin with full control (Settings → Page access → Add New)", { name: admin.name })}<div><AdminProfileChip name={admin.name} url={admin.url} /></div><div className="muted small">👀 {t("This profile reads the views of the reels automatically.")}{admin.note && <> · {admin.note}</>}</div></>
        : <span style={{ color: "var(--warn)" }}>{t("Ask the admin which profile to add as admin (not set in Settings yet)")}</span>; }
      case "link": return <>{t("Paste the link of the page")}</>;
    }
  };

  return (
    <>
      <h1>🧩 {t("New pages")}</h1>
      <p className="muted">{t("Create up to 3 new pages on one Facebook profile. Claude writes the names and bios in the language of the country, and makes a logo for each page. Then follow the checklist.")}</p>
      {admins.length > 0 && <div className="alert run">👤 {admins.length > 1 ? t("Admins this period (each page shows its own)") : t("Admin to add on every new page this period")}: <b>{admins.map((a) => a.name).join(" · ")}</b>{admins.length === 1 && admins[0].note && ` · ${admins[0].note}`}</div>}
      {msg && <div className="alert bad">{msg}</div>}

      <form className="panel" onSubmit={create}>
        <h2>{t("New set of pages")}</h2>
        <div className="grid g4">
          <div className="field"><label>{t("Facebook profile used")}</label><input type="text" dir="auto" required value={form.profile_name} onChange={(e) => setForm({ ...form, profile_name: e.target.value })} placeholder="Chaimae Damaoune" /></div>
          <div className="field"><label>{t("Country of the pages")}</label><select value={form.market} onChange={(e) => setForm({ ...form, market: e.target.value })}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].flag} {MARKETS[k].label} ({MARKETS[k].language})</option>)}</select></div>
          <div className="field"><label>{t("Theme (optional)")}</label>
            <select value={otherTheme ? "__other" : form.niche} onChange={(e) => { const v = e.target.value; setOtherTheme(v === "__other"); setForm({ ...form, niche: v === "__other" ? "" : v }); }}>
              <option value="">{t("All food (no theme)")}</option>
              {PAGE_THEMES.map((g) => <optgroup key={g.group} label={t(g.group)}>{g.items.map((x) => <option key={x} value={x}>{t(x)}</option>)}</optgroup>)}
              <option value="__other">✏️ {t("Other (type it)…")}</option>
            </select>
            {otherTheme && <input type="text" dir="auto" autoFocus style={{ marginTop: 6 }} value={form.niche} onChange={(e) => setForm({ ...form, niche: e.target.value })} placeholder={t("e.g. no-bake desserts")} />}
          </div>
          <div className="field"><label>{t("How many pages")}</label><select value={form.count} onChange={(e) => setForm({ ...form, count: Number(e.target.value) })}><option value={3}>3</option><option value={2}>2</option><option value={1}>1</option></select></div>
        </div>
        <button className="primary big" disabled={busy}>{busy ? t("Working…") : t("Create the page ideas")}</button>
      </form>

      {data.kits.length === 0 && <p className="muted">{t("No pages yet.")}</p>}
      {data.kits.map((k) => {
        const done = k.pages.filter((p) => STEP_KEYS.every((s) => p.steps?.[s])).length;
        return (
          <div key={k.id} className="panel kit">
            <div className="row between">
              <div>
                <h2 style={{ margin: 0 }} dir="auto">👤 {k.profile_name} <MarketChip m={k.market} /></h2>
                <div className="muted small">{data.role === "admin" && `${k.owner} · `}{new Date(k.created_at).toLocaleDateString(t.lang === "ar" ? "ar-MA" : t.lang)}{k.niche && ` · ${t(k.niche)}`} · {t("{d} of {n} pages ready", { d: done, n: k.pages.length || k.count })}</div>
              </div>
              <div className="row" style={{ gap: 8 }}>
                {k.status !== "planning" && <button className="link small" onClick={() => { if (confirm(t("Make new names? The current ones are replaced."))) patch(k.id, { action: "retry" }); }}>{t("Other names")}</button>}
                <button className="link small" onClick={async () => { if (confirm(t("Delete this set of pages?"))) { const r = await api(`/api/page-kits/${k.id}`, { method: "DELETE" }); setData({ ...data, kits: r.kits }); } }}>{t("remove")}</button>
              </div>
            </div>
            {k.status === "planning" && <div className="alert run" style={{ marginTop: 12 }}><span className="spin" style={{ width: 11, height: 11, verticalAlign: -1 }} /> {t("Claude is writing the names and bios (about 30 s)…")}</div>}
            {k.status === "failed" && <div className="alert bad" style={{ marginTop: 12 }}>{k.error} <button className="link" onClick={() => patch(k.id, { action: "retry" })}>{t("Try again")}</button></div>}
            <div className="kit-pages">
              {k.pages.map((p, i) => {
                const all = STEP_KEYS.every((s) => p.steps?.[s]);
                return (
                  <div key={i} className={`kit-page${all ? " done" : ""}`}>
                    <div className="kp-head">
                      <div className="kp-logo">
                        {p.logo_url ? <img src={p.logo_url} alt="" /> : <div className="placeholder">{p.logo_state === "failed" ? "⚠" : <span className="spin" />}</div>}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="kp-name" dir="auto">{p.name} <Copy text={p.name} /></div>
                        <div className="muted small" dir="ltr">@{p.username} <Copy text={p.username} /></div>
                        <div className="row" style={{ gap: 8, marginTop: 6 }}>
                          {p.logo_url && <a className="btn small-btn" href={`${p.logo_url}?download`}>⬇ {t("Logo")}</a>}
                          <button className="link small" disabled={["pending", "making"].includes(p.logo_state)} onClick={() => patch(k.id, { idx: i, action: "logo" })}>{["pending", "making"].includes(p.logo_state) ? t("Making the logo…") : t("Another logo")}</button>
                        </div>
                        {p.logo_error && <div className="small" style={{ color: "var(--bad)" }}>{t(p.logo_error)}</div>}
                      </div>
                    </div>
                    <div className="kp-text">
                      <div className="row between"><b className="small">{t("Bio")}</b><Copy text={p.bio} /></div>
                      <div dir="auto">{p.bio}</div>
                      {p.about && <details><summary className="small muted">{t("Long description (About)")}</summary><div dir="auto" className="small">{p.about} <Copy text={p.about} /></div></details>}
                    </div>
                    <ol className="kp-steps">
                      {STEP_KEYS.map((s) => (
                        <li key={s} className={p.steps?.[s] ? "on" : ""}>
                          {s === "link" ? (
                            <div style={{ width: "100%" }}>
                              <div>{stepText(s, p)}</div>
                              <LinkSave url={p.fb_url || ""} added={!!p.fb_page_id} onSave={(url) => patch(k.id, { idx: i, fb_url: url, publish: true })} />
                            </div>
                          ) : (
                            <label className="check" style={{ marginTop: 0 }}>
                              <input type="checkbox" checked={!!p.steps?.[s]} onChange={(e) => patch(k.id, { idx: i, steps: { [s]: e.target.checked } })} />
                              <span>{stepText(s, p)}</span>
                            </label>
                          )}
                          {s === "admin" && p.steps?.admin && (
                            p.admin_accepted_at
                              ? <div className="small" style={{ color: "var(--ok)" }}>✅ {t("The admin accepted the invitation.")}</div>
                              : <div className="small row" style={{ gap: 8, alignItems: "center" }}>
                                  <span style={{ color: "var(--warn)" }}>⏳ {t("Waiting for the admin to accept (he got an alert).")}</span>
                                  {data.role === "admin" && <button className="primary" onClick={() => patch(k.id, { idx: i, action: "admin_accepted" })}>✓ {t("Accepted")}</button>}
                                </div>
                          )}
                        </li>
                      ))}
                    </ol>
                    {p.fb_page_id ? <div className="alert ok" style={{ margin: 0 }}>✅ {t("Added to your pages. You can post on it once the admin accepts the invitation and connects it: follow it on the Dashboard.")} <a href="/dashboard">{t("See it on the Dashboard")}</a></div>
                      : all && <div className="alert ok" style={{ margin: 0 }}>✅ {t("Page ready. Tell the admin: he connects it on the Dashboard (Connect Facebook pages).")}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
