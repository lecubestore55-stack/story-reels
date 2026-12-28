"use client";

// Campaigns (the Autopilot): each campaign has its reels and its own settings, and is launched or paused on its own.
import { useEffect, useRef, useState } from "react";
import { Flag, api, kfmt, money, postJson } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";
import { CampaignForm, Progress, STATUS, type Cfg, type ModelOpt, type PageOpt, type SiteOpt, type Stats, type TplOpt } from "./form";

interface Camp { id: string; name: string; market: string; status: string; note: string | null; owner: string; owner_id: string; created_at: string; config: Cfg; stats: Stats | null }
interface Data { role: string; campaigns: Camp[]; defaults: Cfg; pages: PageOpt[]; imageModels: ModelOpt[]; sites?: SiteOpt[]; templates?: TplOpt[] }

export default function Campaigns() {
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [market, setMarket] = useState("pl");
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [links, setLinks] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [statusF, setStatusF] = useState("");

  const load = () => api<Data>("/api/campaigns").then((x) => { setD(x); setCfg((c) => c || x.defaults); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); const i = setInterval(load, 15000); return () => clearInterval(i); }, []);

  async function create(launch: boolean) {
    if (!cfg) return;
    setBusy(true); setErr("");
    try {
      const { id } = await api<{ id: string }>("/api/campaigns", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, market, config: cfg, launch }) });
      const f = fileRef.current?.files;
      if (links.trim() || f?.length) {
        const fd = new FormData();
        fd.set("campaign", id); fd.set("urls", links);
        for (const x of Array.from(f || [])) fd.append("video", x);
        await api("/api/remakes", { method: "POST", body: fd }).catch((e) => alert(e.message));
      }
      window.location.href = `/campaigns/${id}`;
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  const list = (d?.campaigns || []).filter((c) => !statusF || c.status === statusF);
  const linkCount = links.split(/[\s,]+/).filter((x) => /^https?:\/\//.test(x)).length;
  return (
    <>
      <div className="row between" style={{ alignItems: "center" }}>
        <h1>🚀 {t("Campaigns")}</h1>
        <button className="primary" onClick={() => setOpen(!open)}>{open ? t("Close") : `＋ ${t("New campaign")}`}</button>
      </div>
      <p className="muted">{t("A campaign = the reels to make + how to make and post them. Launch it and the Autopilot makes and schedules its reels by itself, within its limits.")}</p>
      {err && <div className="alert bad">{err}</div>}

      {open && cfg && d && (
        <div className="panel">
          <h2>{t("New campaign")}</h2>
          <div className="grid g3">
            <div className="field"><label>{t("Name")}</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Christmas desserts US")} /></div>
            <div className="field"><label>{t("Country")}</label>
              <select value={market} onChange={(e) => { setMarket(e.target.value); setCfg({ ...cfg, pages: [] }); }}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].flag} {MARKETS[k].label} ({MARKETS[k].language})</option>)}</select></div>
          </div>
          <section className="camp-box">
            <h3>🎬 {t("Reels of the campaign")}</h3>
            <div className="grid g2">
              <div className="field"><label>🔗 {t("Reel links, one per line")}</label><textarea dir="ltr" rows={4} value={links} onChange={(e) => setLinks(e.target.value)} placeholder={"https://www.facebook.com/reel/…\nhttps://www.instagram.com/reel/…"} /></div>
              <div className="field"><label>📥 {t("Or videos")}</label>
                <label className={`dropzone${files.length ? " has" : ""}`} style={{ minHeight: 96 }}>
                  <input ref={fileRef} type="file" multiple accept="video/mp4,video/quicktime,video/webm,.m4v" onChange={(e) => setFiles(Array.from(e.target.files || []).map((f) => f.name))} />
                  <b>{files.length ? t("{n} videos chosen", { n: files.length }) : t("Choose the videos (up to 30)")}</b>
                </label></div>
            </div>
            <p className="muted small" style={{ margin: 0 }}>{t("You can add more reels later on the campaign page.")}</p>
          </section>
          <CampaignForm cfg={cfg} set={setCfg} pages={d.pages.filter((p) => p.market === market)} models={d.imageModels} sites={d.sites || []} market={market} templates={d.templates || []} />
          <div className="row" style={{ gap: 10, marginTop: 14 }}>
            <button className="primary big" disabled={busy || !name.trim()} onClick={() => create(true)}>🚀 {t("Launch the campaign")}{linkCount + files.length ? ` (${linkCount + files.length})` : ""}</button>
            <button className="btn" disabled={busy || !name.trim()} onClick={() => create(false)}>{t("Save without launching")}</button>
          </div>
        </div>
      )}

      <div className="row" style={{ gap: 6, margin: "10px 0" }}>
        {["", "running", "paused", "done"].map((k) => (
          <button key={k} className={`chip${statusF === k ? " page" : ""}`} onClick={() => setStatusF(k)}>
            {k ? `${STATUS[k].icon} ${t(STATUS[k].label)}` : t("All")} ({(d?.campaigns || []).filter((c) => !k || c.status === k).length})
          </button>
        ))}
      </div>

      {d && !list.length && <div className="panel muted">{t("No campaign yet. Create one to start the Autopilot.")}</div>}
      <div className="camp-grid">
        {list.map((c) => {
          const st = STATUS[c.status] || STATUS.paused;
          return (
            <a key={c.id} href={`/campaigns/${c.id}`} className="panel camp-card">
              <div className="row between" style={{ alignItems: "center", gap: 8 }}>
                <b className="camp-name"><Flag m={c.market} /> {c.name}</b>
                <span className={`camp-st ${st.cls}`}>{st.icon} {t(st.label)}</span>
              </div>
              {d?.role === "admin" && <div className="muted small">@{c.owner}</div>}
              <Progress s={c.stats} />
              <div className="camp-nums">
                <div><b>{c.stats?.posted || 0}</b><span>{t("posted")}</span></div>
                <div><b>{c.stats?.scheduled || 0}</b><span>{t("scheduled")}</span></div>
                <div><b>{kfmt(c.stats?.views || 0)}</b><span>{t("views")}</span></div>
                <div><b>{money(c.stats?.cost)}</b><span>{c.config.budgetTotal ? `/ ${money(c.config.budgetTotal)}` : t("spent")}</span></div>
              </div>
              {c.status === "running" && c.note && <div className="muted small">ℹ️ {t(c.note)}</div>}
              <div className="row" style={{ gap: 8 }} onClick={(e) => e.preventDefault()}>
                {c.status !== "running"
                  ? <button className="primary small" onClick={async () => { await postJson(`/api/campaigns/${c.id}`, { status: "running" }, "PATCH"); load(); }}>▶ {t("Launch")}</button>
                  : <button className="btn small" onClick={async () => { await postJson(`/api/campaigns/${c.id}`, { status: "paused" }, "PATCH"); load(); }}>⏸ {t("Pause")}</button>}
                <button className="btn small" onClick={() => { window.location.href = `/campaigns/${c.id}`; }}>{t("Open")} →</button>
              </div>
            </a>
          );
        })}
      </div>
    </>
  );
}
