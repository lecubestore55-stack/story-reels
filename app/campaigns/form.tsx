"use client";

// The settings of a campaign, in 4 boxes: pages & rhythm, look of the reel, posting, budget.
import { useState } from "react";
import { useT } from "../i18n";

export interface Cfg {
  pages: string[]; times: string[]; perPage: number; from: number; to: number; tz: string; parallel: number; startAt: string | null;
  imageModel: string | null; voice: "elevenlabs" | "in_model"; seconds: number | null; captions: boolean; captionsPos: "top" | "middle" | "bottom";
  music: boolean | null; fx: boolean | null; hook: boolean; stopLine?: boolean;
  facebook: boolean; posting: "page" | "auto" | "hand"; website: boolean; site?: string | null; linkViews: number | null; linkAfterMin?: number | null; commentTpl?: string | null; linkTpl?: string | null;
  budgetDay: number; budgetTotal: number;
}
export interface PageOpt { id: string; name: string; market: string; paused: boolean; agent?: string | null }
export interface ModelOpt { id: string; label: string; note: string }
export interface SiteOpt { id: string; name: string; url: string; markets: string[] }
export interface TplOpt { id: string; name: string; kind: "ingredients" | "link"; market: string }

const triVal = (v: boolean | null) => (v === null ? "" : v ? "on" : "off");
const triOf = (s: string) => (s === "on" ? true : s === "off" ? false : null);
const localInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export function CampaignForm({ cfg, set, pages, models, sites = [], market, templates = [] }: { cfg: Cfg; set: (c: Cfg) => void; pages: PageOpt[]; models: ModelOpt[]; sites?: SiteOpt[]; market?: string; templates?: TplOpt[] }) {
  const t = useT();
  const up = (x: Partial<Cfg>) => set({ ...cfg, ...x });
  const togglePage = (id: string) => up({ pages: cfg.pages.includes(id) ? cfg.pages.filter((p) => p !== id) : [...cfg.pages, id] });
  const mine = pages.filter((p) => !p.agent);
  const agents = pages.filter((p) => p.agent);
  const usable = mine.filter((p) => !p.paused);
  const [newTime, setNewTime] = useState("16:00");
  const times = cfg.times || [];
  const addTime = (x: string) => { if (/^\d{2}:\d{2}$/.test(x) && !times.includes(x)) up({ times: [...times, x].sort() }); };
  const perDay = times.length || cfg.perPage;
  const nPages = cfg.pages.length || usable.length;
  const picked = cfg.pages.filter((id) => agents.some((p) => p.id === id)).length;
  return (
    <div className="camp-form">
      <section className="camp-box">
        <h3>📘 {t("Pages and rhythm")}</h3>
        <div className="field">
          <label>{t("Facebook pages of the campaign")}</label>
          <div className="camp-pages">
            <button type="button" className={`chip${cfg.pages.length === 0 ? " page" : ""}`} onClick={() => up({ pages: [] })}>✓ {t("All my pages of the country")} ({usable.length})</button>
            {mine.map((p) => (
              <button type="button" key={p.id} className={`chip${cfg.pages.includes(p.id) ? " page" : ""}`} onClick={() => togglePage(p.id)} title={p.paused ? t("Paused") : ""}>
                {cfg.pages.includes(p.id) ? "✓ " : ""}{p.name}{p.paused ? " ⛔" : ""}
              </button>
            ))}
            {!pages.length && <span className="muted small">{t("No Facebook page for this country yet.")}</span>}
          </div>
          {agents.length > 0 && <>
            <label style={{ marginTop: 10 }}>👥 {t("Agents' pages (admin): choose them to add them to this campaign")}</label>
            <div className="camp-pages">
              {agents.map((p) => (
                <button type="button" key={p.id} className={`chip${cfg.pages.includes(p.id) ? " page" : ""}`} onClick={() => togglePage(p.id)} title={p.paused ? t("Paused") : ""}>
                  {cfg.pages.includes(p.id) ? "✓ " : ""}{p.name} <span className="muted">@{p.agent}</span>{p.paused ? " ⛔" : ""}
                </button>
              ))}
            </div>
          </>}
        </div>
        <div className="field">
          <label>🕓 {t("Publish times (each page gets one reel at each time)")}</label>
          <div className="camp-pages" style={{ alignItems: "center" }}>
            {times.map((x) => <span key={x} className="chip page">{x} <button type="button" className="x" onClick={() => up({ times: times.filter((y) => y !== x) })}>×</button></span>)}
            <input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} style={{ width: 140, padding: "6px 10px" }} />
            <button type="button" className="btn small" onClick={() => addTime(newTime)}>＋ {t("Add")}</button>
            {!times.length && <span className="muted small">{t("No time: the reels are spread over the day by each page's rules.")}</span>}
          </div>
        </div>
        <div className="grid g4">
          <div className="field"><label>{t("Reels per page per day")}</label>
            {times.length ? <input type="text" readOnly value={`${times.length} (${t("one per publish time")})`} />
              : <input type="number" min={1} max={30} value={cfg.perPage} onChange={(e) => up({ perPage: Number(e.target.value) })} />}</div>
          <div className="field"><label>{t("Starts new reels from (hour)")}</label><input type="number" min={0} max={23} value={cfg.from} onChange={(e) => up({ from: Number(e.target.value) })} /></div>
          <div className="field"><label>{t("Until (hour)")}</label><input type="number" min={1} max={24} value={cfg.to} onChange={(e) => up({ to: Number(e.target.value) })} /></div>
          <div className="field"><label>{t("At the same time")}</label><input type="number" min={1} max={5} value={cfg.parallel} onChange={(e) => up({ parallel: Number(e.target.value) })} /></div>
          <div className="field"><label>{t("Start date (empty = now)")}</label><input type="datetime-local" value={localInput(cfg.startAt)} onChange={(e) => up({ startAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></div>
          <div className="field"><label>{t("Time zone")}</label><input type="text" value={cfg.tz} onChange={(e) => up({ tz: e.target.value })} /></div>
        </div>
        <p className="muted small" style={{ margin: 0 }}>{t("Up to {n} new reels a day ({p} pages × {r}).", { n: nPages * perDay, p: nPages, r: perDay })}{times.length ? ` ${t("Reels that don't find a free page at today's times go to the next day.")}` : ""}{picked ? ` ${t("{n} agents' pages: their reels go in the agent's To post when the page posts by hand.", { n: picked })}` : ""}</p>
      </section>

      <section className="camp-box">
        <h3>🎨 {t("Look of the reel")}</h3>
        <div className="grid g4">
          <div className="field"><label>{t("Image model")}</label>
            <select value={cfg.imageModel || ""} onChange={(e) => up({ imageModel: e.target.value || null })}>
              <option value="">{t("Settings default")}</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.note}</option>)}
            </select></div>
          <div className="field"><label>{t("Voice")}</label>
            <select value={cfg.voice} onChange={(e) => up({ voice: e.target.value as Cfg["voice"] })}>
              <option value="elevenlabs">ElevenLabs</option><option value="in_model">{t("Voice made by the video model")}</option>
            </select></div>
          <div className="field"><label>{t("Length")}</label>
            <select value={cfg.seconds || ""} onChange={(e) => up({ seconds: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t("Like the original")}</option>{[10, 15, 20, 25, 30].map((n) => <option key={n} value={n}>{n} s</option>)}
            </select></div>
          <div className="field"><label>{t("Captions")}</label>
            <select value={cfg.captions ? cfg.captionsPos : ""} onChange={(e) => up(e.target.value ? { captions: true, captionsPos: e.target.value as Cfg["captionsPos"] } : { captions: false })}>
              <option value="">{t("No captions")}</option><option value="top">{t("Top")}</option><option value="middle">{t("Middle")}</option><option value="bottom">{t("Bottom")}</option>
            </select></div>
          <div className="field"><label>🎵 {t("Background music")}</label>
            <select value={triVal(cfg.music)} onChange={(e) => up({ music: triOf(e.target.value) })}><option value="">{t("Settings default")}</option><option value="on">{t("On")}</option><option value="off">{t("Off")}</option></select></div>
          <div className="field"><label>🔊 {t("Start and end sounds")}</label>
            <select value={triVal(cfg.fx)} onChange={(e) => up({ fx: triOf(e.target.value) })}><option value="">{t("Settings default")}</option><option value="on">{t("On")}</option><option value="off">{t("Off")}</option></select></div>
          <div className="field"><label>&nbsp;</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={cfg.hook} onChange={(e) => up({ hook: e.target.checked })} /> {t("Stop-scroll hook: finished dish 0-3 s, then the recipe")}</label></div>
          <div className="field"><label>&nbsp;</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={!!cfg.stopLine} onChange={(e) => up({ stopLine: e.target.checked })} /> 🛑 {t("The voice starts with \"Stop scrolling!\"")}</label></div>
        </div>
      </section>

      <section className="camp-box">
        <h3>📤 {t("Posting")}</h3>
        <div className="grid g4">
          <div className="field"><label>{t("Facebook")}</label>
            <select value={cfg.facebook ? cfg.posting : "off"} onChange={(e) => up(e.target.value === "off" ? { facebook: false } : { facebook: true, posting: e.target.value as Cfg["posting"] })}>
              <option value="page">{t("Each page's own mode")}</option>
              <option value="auto">🤖 {t("Automatic (Meta app)")}</option>
              <option value="hand">✋ {t("By hand (To post)")}</option>
              <option value="off">{t("Don't schedule on Facebook")}</option>
            </select></div>
          <div className="field"><label>🔗 {t("Recipe link comment")}</label>
            <select value={cfg.linkAfterMin ? "time" : "views"} onChange={(e) => up(e.target.value === "time" ? { linkAfterMin: cfg.linkAfterMin || 5 } : { linkAfterMin: null })}>
              <option value="views">{t("When the reel reaches its views")}</option><option value="time">{t("X minutes after posting")}</option>
            </select></div>
          {cfg.linkAfterMin
            ? <div className="field"><label>{t("Minutes after posting")}</label><input type="number" min={1} max={1440} value={cfg.linkAfterMin} onChange={(e) => up({ linkAfterMin: Math.max(1, Number(e.target.value) || 5) })} /></div>
            : <div className="field"><label>{t("Recipe link after (views)")}</label><input type="number" min={0} step={1000} placeholder={t("Page goal")} value={cfg.linkViews ?? ""} onChange={(e) => up({ linkViews: e.target.value ? Number(e.target.value) : null })} /></div>}
          {(["ingredients", "link"] as const).map((k) => {
            const opts = templates.filter((x) => x.kind === k && (x.market === "all" || !market || x.market === market));
            const key = k === "link" ? "linkTpl" : "commentTpl";
            return (
              <div className="field" key={k}><label>{k === "link" ? `💬 ${t("Link comment template")}` : `🧾 ${t("Ingredients comment template")}`}</label>
                <select value={(cfg as any)[key] || ""} onChange={(e) => up({ [key]: e.target.value || null } as any)}>
                  <option value="">{t("Default")}</option>{opts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select></div>
            );
          })}
          <div className="field"><label>🌐 {t("Recipe website (WordPress)")}</label>
            <select value={cfg.website ? cfg.site || "" : "off"} onChange={(e) => up(e.target.value === "off" ? { website: false } : { website: true, site: e.target.value || null })}>
              <option value="">{t("The site of the country")}{(() => { const d = sites.find((w) => market && w.markets.includes(market)); return d ? ` (${d.name})` : ""; })()}</option>
              {[...sites].sort((x, y) => Number(!!market && y.markets.includes(market)) - Number(!!market && x.markets.includes(market))).map((w) => (
                <option key={w.id} value={w.id}>{w.name} · {w.url.replace(/^https?:\/\//, "")}{market && !w.markets.includes(market) ? ` (${t("other country")})` : ""}</option>
              ))}
              <option value="off">{t("Don't publish on a website")}</option>
            </select>
            {cfg.website && !sites.length && <span className="muted small">{t("No WordPress site yet: add one in Settings.")}</span>}
          </div>
        </div>
        {cfg.posting === "auto" && cfg.facebook && <p className="muted small" style={{ margin: 0 }}>{t("Pages not connected yet stay in To post until the admin connects them.")}</p>}
      </section>

      <section className="camp-box">
        <h3>💰 {t("Budget")}</h3>
        <div className="grid g4">
          <div className="field"><label>{t("Per day (USD, 0 = no limit)")}</label><input type="number" min={0} step={1} value={cfg.budgetDay} onChange={(e) => up({ budgetDay: Number(e.target.value) })} /></div>
          <div className="field"><label>{t("Total (USD, 0 = no limit)")}</label><input type="number" min={0} step={5} value={cfg.budgetTotal} onChange={(e) => up({ budgetTotal: Number(e.target.value) })} /></div>
        </div>
        <p className="muted small" style={{ margin: 0 }}>{t("Estimated costs. At the total budget the campaign pauses by itself.")}</p>
      </section>
    </div>
  );
}

export interface Stats { total: number; waiting: number; running: number; done: number; stopped: number; today: number; posted: number; scheduled: number; views: number; cost: number; cost_today: number }

export const STATUS: Record<string, { icon: string; label: string; cls: string }> = {
  running: { icon: "▶", label: "Running", cls: "run" },
  paused: { icon: "⏸", label: "Paused", cls: "pause" },
  done: { icon: "✓", label: "Finished", cls: "done" },
};

export function Progress({ s }: { s: Stats | null }) {
  const t = useT();
  if (!s || !s.total) return <div className="muted small">{t("No reels yet")}</div>;
  const w = (n: number) => `${(100 * n) / s.total}%`;
  return (
    <div>
      <div className="camp-bar"><i className="b-done" style={{ width: w(s.done) }} /><i className="b-run" style={{ width: w(s.running) }} /><i className="b-stop" style={{ width: w(s.stopped) }} /></div>
      <div className="row small muted" style={{ gap: 12, flexWrap: "wrap", marginTop: 6 }}>
        <span>✅ {s.done} {t("ready")}</span><span>⚙️ {s.running} {t("in progress")}</span><span>⏳ {s.waiting} {t("waiting")}</span>
        {s.stopped > 0 && <span style={{ color: "var(--bad)" }}>⛔ {s.stopped} {t("stopped")}</span>}
      </div>
    </div>
  );
}

