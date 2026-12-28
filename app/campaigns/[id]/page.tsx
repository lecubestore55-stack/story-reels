"use client";

// One campaign: launch / pause / finish, its numbers, add reels, the reels and where they go, and its settings.
import { use, useEffect, useRef, useState } from "react";
import { Flag, api, kfmt, money, postJson } from "../../ui";
import { useT } from "../../i18n";
import { CampaignForm, Progress, STATUS, type Cfg, type ModelOpt, type PageOpt, type SiteOpt, type Stats, type TplOpt } from "../form";

interface Reel { id: string; title: string; dish: string | null; status: string; autopilot: string | null; auto_note: string | null; error: string | null; created_at: string; reference_url: string | null; source_url: string | null; posts: { page: string; status: string; at: string | null; plays: number | null }[] | null }
interface Data { campaign: { id: string; name: string; market: string; status: string; note: string | null; owner: string; config: Cfg; created_at: string }; stats: Stats; reels: Reel[]; pages: PageOpt[]; imageModels: ModelOpt[]; sites?: SiteOpt[]; templates?: TplOpt[] }

const REEL: Record<string, { icon: string; label: string }> = {
  waiting: { icon: "⏳", label: "Waiting" }, running: { icon: "⚙️", label: "In progress" }, done: { icon: "✅", label: "Ready" }, stopped: { icon: "⛔", label: "Stopped" },
};
const when = (s: string | null) => (s ? new Date(s).toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useT();
  const [d, setD] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [name, setName] = useState("");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [links, setLinks] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"reels" | "settings">("reels");
  const [reelF, setReelF] = useState("");

  const load = () => api<Data>(`/api/campaigns/${id}`).then((x) => {
    setD(x);
    if (!dirty) { setCfg(x.campaign.config); setName(x.campaign.name); }
  }).catch((e) => setMsg({ cls: "bad", text: e.message }));
  useEffect(() => { load(); const i = setInterval(load, 10000); return () => clearInterval(i); }, [dirty]);

  const patch = async (body: any, ok?: string) => {
    try { await postJson(`/api/campaigns/${id}`, body, "PATCH"); if (ok) setMsg({ cls: "ok", text: ok }); await load(); }
    catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  async function save() { await patch({ name, config: cfg }, t("Saved")); setDirty(false); }
  async function addReels(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      const fd = new FormData(); fd.set("campaign", id); fd.set("urls", links);
      for (const x of Array.from(fileRef.current?.files || [])) fd.append("video", x);
      const r = await api<{ ids: string[]; skipped: string[] }>("/api/remakes", { method: "POST", body: fd });
      setMsg({ cls: "ok", text: t("{n} reels added to the campaign.", { n: r.ids.length }) + (r.skipped?.length ? ` ${t("{n} links were already imported and were skipped.", { n: r.skipped.length })}` : "") });
      setLinks(""); setFiles([]); if (fileRef.current) fileRef.current.value = "";
      load();
    } catch (err: any) { setMsg({ cls: "bad", text: err.message }); }
    finally { setBusy(false); }
  }

  if (!d || !cfg) return <p className="muted">{msg?.text || t("Loading…")}</p>;
  const c = d.campaign, s = d.stats, st = STATUS[c.status] || STATUS.paused;
  const linkCount = links.split(/[\s,]+/).filter((x) => /^https?:\/\//.test(x)).length;
  const reels = d.reels.filter((r) => !reelF || r.autopilot === reelF);
  return (
    <>
      <a href="/campaigns" className="muted small">← {t("Campaigns")}</a>
      <div className="row between" style={{ alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h1 style={{ margin: "6px 0" }}><Flag m={c.market} size={26} /> {c.name} <span className={`camp-st ${st.cls}`}>{st.icon} {t(st.label)}</span></h1>
        <div className="row" style={{ gap: 8 }}>
          {c.status !== "running"
            ? <button className="primary big" onClick={() => patch({ status: "running" }, t("The campaign is running."))}>🚀 {t("Launch")}</button>
            : <button className="btn" onClick={() => patch({ status: "paused" }, t("Paused: reels already started still finish."))}>⏸ {t("Pause")}</button>}
          {c.status !== "done" && <button className="btn" onClick={() => patch({ status: "done" })}>✓ {t("Finish")}</button>}
        </div>
      </div>
      <div className="muted small">@{c.owner} · {t("created")} {when(c.created_at)}</div>
      {c.status === "running" && c.note && <div className="alert" style={{ marginTop: 10 }}>ℹ️ {t(c.note)}</div>}
      {msg && <div className={`alert ${msg.cls}`} style={{ marginTop: 10 }}>{msg.text}</div>}

      <div className="panel">
        <Progress s={s} />
        <div className="camp-nums big">
          <div><b>{s.today}</b><span>{t("started today")}</span></div>
          <div><b>{s.scheduled}</b><span>{t("scheduled")}</span></div>
          <div><b>{s.posted}</b><span>{t("posted")}</span></div>
          <div><b>{kfmt(s.views)}</b><span>{t("views")}</span></div>
          <div><b>{money(s.cost_today)}</b><span>{t("today")}{cfg.budgetDay ? ` / ${money(cfg.budgetDay)}` : ""}</span></div>
          <div><b>{money(s.cost)}</b><span>{t("in total")}{cfg.budgetTotal ? ` / ${money(cfg.budgetTotal)}` : ""}</span></div>
        </div>
      </div>

      <div className="row" style={{ gap: 6, marginBottom: 10 }}>
        <button className={`chip${tab === "reels" ? " page" : ""}`} onClick={() => setTab("reels")}>🎬 {t("Reels")} ({s.total})</button>
        <button className={`chip${tab === "settings" ? " page" : ""}`} onClick={() => setTab("settings")}>⚙️ {t("Settings")}{dirty ? " •" : ""}</button>
      </div>

      {tab === "reels" && <>
        <form className="panel" onSubmit={addReels}>
          <h2>＋ {t("Add reels")}</h2>
          <div className="grid g2">
            <div className="field"><label>🔗 {t("Reel links, one per line")}</label><textarea dir="ltr" rows={3} value={links} onChange={(e) => setLinks(e.target.value)} placeholder={"https://www.facebook.com/reel/…"} /></div>
            <div className="field"><label>📥 {t("Or videos")}</label>
              <label className={`dropzone${files.length ? " has" : ""}`} style={{ minHeight: 80 }}>
                <input ref={fileRef} type="file" multiple accept="video/mp4,video/quicktime,video/webm,.m4v" onChange={(e) => setFiles(Array.from(e.target.files || []).map((f) => f.name))} />
                <b>{files.length ? t("{n} videos chosen", { n: files.length }) : t("Choose the videos (up to 30)")}</b>
              </label></div>
          </div>
          <button className="primary" disabled={busy || !(linkCount || files.length)}>{busy ? t("Uploading…") : t("Add to the campaign")}{linkCount + files.length ? ` (${linkCount + files.length})` : ""}</button>
        </form>

        <div className="panel">
          <div className="row between" style={{ alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {["", "waiting", "running", "done", "stopped"].map((k) => (
                <button key={k} className={`chip${reelF === k ? " page" : ""}`} onClick={() => setReelF(k)}>{k ? `${REEL[k].icon} ${t(REEL[k].label)}` : t("All")} ({d.reels.filter((r) => !k || r.autopilot === k).length})</button>
              ))}
            </div>
            {s.stopped > 0 && <button className="btn small" onClick={() => patch({ retryStopped: true }, t("The stopped reels are back in line."))}>↻ {t("Retry the stopped reels")}</button>}
          </div>
          {!reels.length && <p className="muted">{t("No reels here.")}</p>}
          <div className="camp-reels">
            {reels.map((r) => {
              const k = REEL[r.autopilot || ""] || { icon: "•", label: r.autopilot || "Out of the Autopilot" };
              return (
                <div key={r.id} className="camp-reel">
                  <a href={`/remakes/${r.id}`} className="thumb">{r.reference_url ? <img src={r.reference_url} alt="" /> : <span>🎬</span>}</a>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <a href={`/remakes/${r.id}`}><b>{r.dish || r.title}</b></a>
                    <div className="small"><span className={`camp-rs ${r.autopilot || ""}`}>{k.icon} {t(k.label)}</span> {r.auto_note && <span className="muted">· {r.auto_note}</span>}</div>
                    {(r.posts || []).map((p, i) => (
                      <div key={i} className="small muted">📘 {p.page} · {t(p.status)} {when(p.at)}{p.plays != null ? ` · ${kfmt(p.plays)} ${t("views")}` : ""}</div>
                    ))}
                  </div>
                  {r.autopilot === "waiting" && <button className="link small" title={t("Remove from the campaign")} onClick={() => patch({ removeReel: r.id })}>✕</button>}
                </div>
              );
            })}
          </div>
        </div>
      </>}

      {tab === "settings" && (
        <div className="panel">
          <div className="panel-head"><h2>⚙️ {t("Settings")}</h2><button className="primary small" disabled={!dirty} onClick={save}>💾 {t("Save")}</button></div>
          <div className="field"><label>{t("Name")}</label><input type="text" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></div>
          <CampaignForm cfg={cfg} set={(x) => { setCfg(x); setDirty(true); }} pages={d.pages} models={d.imageModels} sites={d.sites || []} market={c.market} templates={d.templates || []} />
          <p className="muted small">{t("The new settings count for the reels that have not started yet.")}</p>
          <div className="row between" style={{ marginTop: 10 }}>
            <button className="primary" disabled={!dirty} onClick={save}>💾 {t("Save")}</button>
            <button className="btn danger small" onClick={async () => {
              if (!confirm(t("Delete this campaign? Its reels stay in Muse remakes."))) return;
              try { await api(`/api/campaigns/${id}`, { method: "DELETE" }); window.location.href = "/campaigns"; } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
            }}>🗑 {t("Delete the campaign")}</button>
          </div>
        </div>
      )}
    </>
  );
}
