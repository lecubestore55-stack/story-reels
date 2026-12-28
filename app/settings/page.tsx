"use client";

import { useEffect, useState } from "react";
import { api, postJson } from "../ui";
import { useT } from "../i18n";
import { MARKETS, MARKET_KEYS } from "@/lib/remake/markets";

type Role = { provider: "kie" | "yir"; model: string; template: string };
interface S {
  kieApiKey: string; yirApiKey: string; hasKie: boolean; hasYir: boolean;
  pageAdmin: { name: string; url: string; note: string };
  pageAdmins: { name: string; url: string; note: string; maxPages: number }[];
  downloadCookies: string; hasDownloadCookies: boolean;
  autopilot: { perPage: number; healthReels: number; healthViews: number; on: boolean; from: number; to: number; tz: string; perDay: number; parallel: number; budgetUsd: number; website: boolean; facebook: boolean };
  metaAppId: string; metaAppSecret: string; hasMetaSecret: boolean; metaGraphVersion: string; metaConfigId: string; fbMode: "manual" | "api";
  brainBaseUrl: string; brainModel: string; image: Role; video: Role; publicBaseUrl: string;
  brainFallbackModels: string; brainProvider: "fal" | "kie"; falBrainModel: string;
  voices: { name: string; id: string; market: string }[];
  defaultVoice: Record<string, string>;
  ttsProvider?: "kie" | "fal"; kieTtsModel?: string; voiceSpeed?: number;
  wpSites: { id: string; name: string; url: string; username: string; appPassword: string; hasPassword?: boolean; markets: string[]; category: string; status: "draft" | "publish"; imageInContent: boolean; mode: "plugin" | "rest"; siteKey?: string }[];
  captionsDefault: { on: boolean; pos: "top" | "middle" | "bottom" };
  prices: { brainInputPerM: number; brainOutputPerM: number; imageUsd: number; videoPerSecondUsd: number };
}

function RoleBox({ name, help, value, onChange }: { name: string; help: string; value: Role; onChange: (r: Role) => void }) {
  return (
    <div className="panel">
      <h2>{name}</h2>
      <p className="muted small">{help}</p>
      <div className="grid g2">
        <div className="field">
          <label>Provider</label>
          <select value={value.provider} onChange={(e) => onChange({ ...value, provider: e.target.value as Role["provider"] })}>
            <option value="yir">yir.ai</option>
            <option value="kie">kie.ai</option>
          </select>
        </div>
        <div className="field">
          <label>Model id (exactly as the provider names it)</label>
          <input type="text" value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })} />
        </div>
      </div>
      <div className="field">
        <label>Request template (JSON). Placeholders: {"{{prompt}}"} {"{{image_url}}"} {"{{duration}}"} {"{{model}}"}. kie: the "input" object. yir: the request body.</label>
        <textarea rows={9} style={{ fontFamily: "monospace", fontSize: 13 }} value={value.template} onChange={(e) => onChange({ ...value, template: e.target.value })} />
      </div>
    </div>
  );
}

const PRESET_VOICES = ["Jessica", "Sarah", "Laura", "Charlotte", "Alice", "Matilda", "Aria", "Rachel", "Lily", "George", "Brian", "Daniel", "Eric", "Chris", "Roger", "Bill", "Callum", "Liam", "Will", "Charlie", "Adam", "River"];

function WpBox({ s, setS, test }: { s: S; setS: (s: S) => void; test: (target: string, extra?: object) => void }) {
  const upd = (i: number, f: Partial<S["wpSites"][number]>) => setS({ ...s, wpSites: s.wpSites.map((w, j) => (j === i ? { ...w, ...f } : w)) });
  const add = () => setS({ ...s, wpSites: [...s.wpSites, { id: Math.random().toString(36).slice(2, 8), name: "", url: "https://", username: "", appPassword: "", markets: ["pl"], category: "", status: "draft", imageInContent: false, mode: "plugin" }] });
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return (
    <div className="panel">
      <div className="row between"><h2>WordPress sites</h2><button onClick={add}>Add a site</button></div>
      <p className="muted small">The reference image becomes the featured image of the post. <b>Plugin</b> (recommended): your site picks up the articles itself, so hosting bot protection (LiteSpeed, Cloudflare) can't block it. Easiest: add the site on <a className="link" href="/sites">🌐 My sites</a> and download its plugin, already connected. <b>REST API</b>: the platform sends the article with an Application Password (blocked if the site has bot verification).</p>
      {s.wpSites.map((w, i) => (
        <div key={w.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, marginTop: 10 }}>
          <div className="grid g3">
            <div className="field"><label>Name</label><input type="text" value={w.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="e.g. Polish recipes" /></div>
            <div className="field"><label>Site URL</label><input type="url" value={w.url} onChange={(e) => upd(i, { url: e.target.value })} placeholder="https://your-site.com" /></div>
            <div className="field"><label>Connection</label><select value={w.mode || "plugin"} onChange={(e) => upd(i, { mode: e.target.value as "plugin" | "rest" })}><option value="plugin">Plugin (recommended)</option><option value="rest">REST API + Application Password</option></select></div>
          </div>
          {(w.mode || "plugin") === "plugin" ? (
            <div className="alert" style={{ margin: "6px 0" }}>
              <div className="small"><b>Paste in WordPress → Settings → Story Reels:</b></div>
              <div className="small">Platform URL: <code>{s.publicBaseUrl || origin}</code></div>
              <div className="small">Site id: <code>{w.id}</code></div>
              <div className="small">Site key: {w.siteKey ? <code>{w.siteKey}</code> : <span className="muted">click "Save settings" to create it</span>}</div>
            </div>
          ) : (
          <div className="grid g3">
            <div className="field"><label>WordPress username</label><input type="text" value={w.username} onChange={(e) => upd(i, { username: e.target.value })} /></div>
            <div className="field"><label>Application password {w.hasPassword && <span className="muted">(saved)</span>}</label><input type="password" value={w.hasPassword && w.appPassword.includes("…") ? "" : w.appPassword} placeholder={w.hasPassword ? "keep saved password" : "xxxx xxxx xxxx xxxx xxxx xxxx"} onChange={(e) => upd(i, { appPassword: e.target.value })} /></div>
          </div>
          )}
          <div className="grid g3">
            <div className="field"><label>Category (name, created if missing)</label><input type="text" value={w.category} onChange={(e) => upd(i, { category: e.target.value })} placeholder="e.g. Desery" /></div>
            <div className="field"><label>Status</label><select value={w.status} onChange={(e) => upd(i, { status: e.target.value as "draft" | "publish" })}><option value="draft">Draft (you check, then publish)</option><option value="publish">Publish directly</option></select></div>
          </div>
          <div className="field">
            <label>Markets for this site</label>
            <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
              {MARKET_KEYS.map((m) => (
                <label key={m} className="small row" style={{ gap: 4 }}>
                  <input type="checkbox" checked={w.markets.includes(m)} onChange={(e) => upd(i, { markets: e.target.checked ? [...w.markets, m] : w.markets.filter((x) => x !== m) })} />
                  {MARKETS[m].label}
                </label>
              ))}
            </div>
          </div>
          <div className="row between">
            <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={w.imageInContent} onChange={(e) => upd(i, { imageInContent: e.target.checked })} /> Also put the image at the top of the article</label>
            <span className="row" style={{ gap: 8 }}>
              {w.mode === "rest" && <button onClick={() => test("wp", { siteId: w.id })}>Test (save first)</button>}
              <button className="link" onClick={() => setS({ ...s, wpSites: s.wpSites.filter((_, j) => j !== i) })}>remove</button>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function VoicesBox({ s, setS }: { s: S; setS: (s: S) => void }) {
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [market, setMarket] = useState<string>("pl");
  const validId = /^[A-Za-z0-9]{15,40}$/.test(id.trim());
  const add = () => { setS({ ...s, voices: [...s.voices, { name: name.trim(), id: id.trim(), market }] }); setName(""); setId(""); };
  const choices = (m: string) => [...s.voices.filter((v) => v.market === m).map((v) => ({ value: v.id, label: v.name })), ...PRESET_VOICES.map((v) => ({ value: v, label: `${v} (preset)` }))];
  return (
    <div className="panel">
      <h2>ElevenLabs voices</h2>
      <p className="muted small">For native voices (Polish, Hungarian, Hebrew, German…): on elevenlabs.io open the Voice Library, filter by Language, open a voice you like and copy its <b>Voice ID</b>, then add it here. Voices are read through your fal.ai key.</p>
      <div className="grid g4">
        <div className="field"><label>Name (for you)</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kasia – warm" /></div>
        <div className="field"><label>ElevenLabs Voice ID</label><input type="text" value={id} onChange={(e) => setId(e.target.value)} placeholder="e.g. 21m00Tcm4TlvDq8ikWAM" /></div>
        <div className="field"><label>Market</label><select value={market} onChange={(e) => setMarket(e.target.value)}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].label}</option>)}</select></div>
        <div className="field"><label>&nbsp;</label><button disabled={!name.trim() || !validId} onClick={add}>Add voice</button></div>
      </div>
      {id && !validId && <p className="small" style={{ color: "var(--bad)" }}>A voice ID is 15-40 letters and digits, with no spaces.</p>}
      {s.voices.map((v, i) => (
        <div key={i} className="row between small" style={{ padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
          <span><b>{v.name}</b> <span className="muted">{v.market.toUpperCase()} · <code>{v.id}</code></span></span>
          <button className="link" onClick={() => setS({ ...s, voices: s.voices.filter((_, j) => j !== i) })}>remove</button>
        </div>
      ))}
      <div className="grid g4" style={{ marginTop: 12 }}>
        {MARKET_KEYS.map((m) => (
          <div className="field" key={m}>
            <label>Default voice: {MARKETS[m].label}</label>
            <select value={s.defaultVoice[m] || "Jessica"} onChange={(e) => setS({ ...s, defaultVoice: { ...s.defaultVoice, [m]: e.target.value } })}>
              {choices(m).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
        ))}
      </div>
      <div className="grid g3" style={{ marginTop: 12 }}>
        <div className="field"><label>Who makes the voice (ElevenLabs)</label>
          <select value={s.ttsProvider || "kie"} onChange={(e) => setS({ ...s, ttsProvider: e.target.value as "kie" | "fal" })}>
            <option value="kie">kie.ai (cheaper) · fal.ai as backup</option>
            <option value="fal">fal.ai · kie.ai as backup</option>
          </select></div>
        <div className="field"><label>Voice speed (viral reels talk fast)</label>
          <select value={String(s.voiceSpeed ?? 1.15)} onChange={(e) => setS({ ...s, voiceSpeed: Number(e.target.value) })}>
            {[1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3].map((v) => <option key={v} value={v}>{v === 1 ? "1× normal" : `${v}×`}{v === 1.15 ? " (recommended)" : ""}</option>)}
          </select></div>
        <div className="field"><label>kie.ai voice model</label>
          <input type="text" value={s.kieTtsModel || "elevenlabs/text-to-speech-v4"} onChange={(e) => setS({ ...s, kieTtsModel: e.target.value })} placeholder="elevenlabs/text-to-speech-v4" /></div>
      </div>
      <p className="muted small">kie.ai models: elevenlabs/text-to-speech-v4, elevenlabs/text-to-speech-v4-turbo, elevenlabs/text-to-speech-turbo-2-5, elevenlabs/text-to-speech-multilingual-v2. kie gives no word timings: the captions are then timed from the voice length.</p>
      <p className="muted small">Click "Save settings" at the bottom after adding or removing voices.</p>
    </div>
  );
}

export default function SettingsPage() {
  const t = useT();
  const [s, setS] = useState<S | null>(null);
  const [kieKey, setKieKey] = useState("");
  const [yirKey, setYirKey] = useState("");
  const [metaSecret, setMetaSecret] = useState("");
  const [redirect, setRedirect] = useState("");
  useEffect(() => { api<{ redirectUri: string }>("/api/meta/token").then((r) => setRedirect(r.redirectUri)).catch(() => {}); }, []);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [models, setModels] = useState<{ id: string; type?: string; name?: string }[] | null>(null);
  const [params, setParams] = useState<string>("");

  const [loads, setLoads] = useState<Record<string, { pages: number; making: number; waiting: number; total: number; names: string[] }>>({});
  useEffect(() => { api<{ loads: typeof loads }>("/api/settings/admin-loads").then((r) => setLoads(r.loads)).catch(() => {}); }, []);
  useEffect(() => { api<S>("/api/settings").then(setS).catch((e) => setMsg({ cls: "bad", text: e.message })); }, []);
  if (!s) return <p className="muted">Loading…</p>;

  async function save() {
    setMsg(null);
    try {
      const next = await postJson("/api/settings", {
        ...s, kieApiKey: kieKey, yirApiKey: yirKey, metaAppSecret: metaSecret,
        publicBaseUrl: s!.publicBaseUrl || window.location.origin,
      }, "PUT");
      setS(next); setKieKey(""); setYirKey(""); setMetaSecret("");
      setMsg({ cls: "ok", text: "Saved." });
    } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  }
  async function test(target: string, extra: object = {}) {
    setMsg({ cls: "run", text: `Testing ${target}…` });
    const r = await postJson("/api/settings/test", { target, ...extra });
    setMsg(r.ok ? { cls: "ok", text: `${target}: OK ${JSON.stringify(r.result).slice(0, 300)}` } : { cls: "bad", text: `${target}: ${r.error}` });
  }
  async function loadModels() {
    const r = await api("/api/settings/models");
    if (!r.ok) return setMsg({ cls: "bad", text: r.error });
    setModels(r.models);
  }
  async function showParams(model: string) {
    const r = await api(`/api/settings/models?model=${encodeURIComponent(model)}`);
    setParams(r.ok ? JSON.stringify(r.params, null, 2).slice(0, 6000) : r.error);
  }

  return (
    <>
      <h1>Settings · Integrations</h1>
      <p className="muted">Keys are stored encrypted in your database. Leave a key field empty to keep the saved key, type <code>-</code> to remove it.</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}

      <div className="panel">
        <div className="panel-head"><h2>API keys</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <div className="grid g2">
          <div className="field">
            <label>kie.ai API key {s.hasKie && <span className="muted">(saved: {s.kieApiKey})</span>}</label>
            <input type="password" value={kieKey} placeholder={s.hasKie ? "keep saved key" : "paste key"} onChange={(e) => setKieKey(e.target.value)} />
          </div>
          <div className="field">
            <label>yir.ai API key {s.hasYir && <span className="muted">(saved: {s.yirApiKey})</span>}</label>
            <input type="password" value={yirKey} placeholder={s.hasYir ? "keep saved key" : "paste key"} onChange={(e) => setYirKey(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label>Public app URL (providers download the reference image from here)</label>
          <input type="url" value={s.publicBaseUrl} placeholder="https://reels.yourdomain.com" onChange={(e) => setS({ ...s, publicBaseUrl: e.target.value })} />
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button onClick={() => test("kie")}>Test kie.ai</button>
          <button onClick={() => test("yir")}>Test yir.ai</button>
          <button onClick={() => test("brain")}>Test brain (Claude)</button>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head"><h2>Autopilot: defaults for new campaigns</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <p className="muted small">Videos uploaded with "Add to the Autopilot" go through every step by themselves (plan, image, video, AI check, voice, Facebook text, website recipe, WordPress) and get scheduled on the connected Facebook page of their country with the fewest reels. A video the AI check finds bad is made again once; if it is still bad, it stops and waits for you.</p>
        {(() => { const a = s.autopilot; const set = (x: Partial<S["autopilot"]>) => setS({ ...s, autopilot: { ...a, ...x } }); return (<>
          <p className="small" style={{ marginBottom: 12 }}>The Autopilot now runs by campaign: each campaign has its own pages, hours, reels per day, look, posting and budget, and is launched or paused on its own. <a href="/campaigns">🚀 Campaigns →</a> The values below are what a new campaign starts with.</p>
          <div className="grid g4">
            <div className="field"><label>Starts new reels from (hour)</label><input type="number" min={0} max={23} value={a.from} onChange={(e) => set({ from: Number(e.target.value) })} /></div>
            <div className="field"><label>Until (hour)</label><input type="number" min={1} max={24} value={a.to} onChange={(e) => set({ to: Number(e.target.value) })} /></div>
            <div className="field"><label>Time zone</label><input type="text" value={a.tz} onChange={(e) => set({ tz: e.target.value })} /></div>
            <div className="field"><label>Reels per page per day</label><input type="number" min={1} max={30} value={a.perPage} onChange={(e) => set({ perPage: Number(e.target.value) })} /></div>
            <div className="field"><label>Total new reels per day (0 = pages decide)</label><input type="number" min={0} max={200} value={a.perDay} onChange={(e) => set({ perDay: Number(e.target.value) })} /></div>
            <div className="field"><label>At the same time</label><input type="number" min={1} max={5} value={a.parallel} onChange={(e) => set({ parallel: Number(e.target.value) })} /></div>
            <div className="field"><label>Daily budget (USD, 0 = no limit)</label><input type="number" min={0} step={1} value={a.budgetUsd} onChange={(e) => set({ budgetUsd: Number(e.target.value) })} /></div>
            <div className="field"><label>&nbsp;</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={a.website} onChange={(e) => set({ website: e.target.checked })} /> Publish the recipe on WordPress</label></div>
            <div className="field"><label>&nbsp;</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={a.facebook} onChange={(e) => set({ facebook: e.target.checked })} /> Schedule on a Facebook page</label></div>
          </div>
          <p className="muted small">Each country makes, each day, as many reels as its active pages can take: 2 pages × 2 reels = 4. The other videos wait for the next day. The budget counts the estimated costs (Prices box).</p>
          <h3 style={{ marginTop: 18 }}>Low views: pause the page (possible shadow ban)</h3>
          <div className="grid g3">
            <div className="field"><label>Last reels checked (0 = off)</label><input type="number" min={0} max={50} value={a.healthReels} onChange={(e) => set({ healthReels: Number(e.target.value) })} /></div>
            <div className="field"><label>Minimum views (each reel after 24 h)</label><input type="number" min={0} step={100} value={a.healthViews} onChange={(e) => set({ healthViews: Number(e.target.value) })} /></div>
          </div>
          <p className="muted small">If the last {a.healthReels} reels of a page, each counted at least 24 h after it was posted, all stayed under {a.healthViews} views, the page is paused: no new reels, and its scheduled reels move to another active page of the same country. Resume it on the Dashboard when you want to try again (views count again from that moment).</p>
        </>); })()}
      </div>

      <div className="panel">
        <div className="panel-head"><h2>Reel links: download cookies (optional)</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <p className="muted small">Public reels download without anything. If Facebook or Instagram asks to log in for some reels, paste a cookies.txt file here (Netscape format, exported with a browser extension such as "Get cookies.txt"). Use a separate account made for this, not your main profile or a page admin: downloading many videos with an account can get it checked by Facebook. Stored encrypted. Type - to remove.</p>
        <textarea rows={4} style={{ fontFamily: "monospace", fontSize: 12 }} placeholder={s.hasDownloadCookies ? "(saved: leave empty to keep)" : "# Netscape HTTP Cookie File\n.facebook.com\tTRUE\t/\tTRUE\t…"} value={s.downloadCookies === "(saved)" ? "" : s.downloadCookies || ""} onChange={(e) => setS({ ...s, downloadCookies: e.target.value })} />
        {s.hasDownloadCookies && <p className="small ok-text">● Cookies saved</p>}
      </div>

      <CountryLinks />
      <CountryTags />
      <CommentTemplates />
      <SoundPanel />
      <div className="panel">
        <div className="panel-head"><h2>New pages: admins to add</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <p className="muted small">Each new page gets one of these profiles as admin (full control), in turn: the profile with the fewest pages goes first, so no profile carries all the pages. Agents see the name on each page of the New pages screen. Max pages = 0 means no limit. Each profile must also have a role in the Meta app (App roles) so it can connect its pages.</p>
        {(s.pageAdmins || []).map((a, i) => (
          <div key={i}>
          <div className="grid g4" style={{ alignItems: "end", marginBottom: 6 }}>
            <div className="field"><label>Profile name</label><input type="text" value={a.name} placeholder="Sanae Mourikan" onChange={(e) => { const l = [...s.pageAdmins]; l[i] = { ...a, name: e.target.value }; setS({ ...s, pageAdmins: l }); }} /></div>
            <div className="field"><label>Profile link or ID (shown to agents)</label><input type="text" dir="ltr" value={a.url} placeholder="https://www.facebook.com/… or 1000123456789" onChange={(e) => { const l = [...s.pageAdmins]; l[i] = { ...a, url: e.target.value }; setS({ ...s, pageAdmins: l }); }} /></div>
            <div className="field"><label>Note for agents</label><input type="text" value={a.note} placeholder="until end of January" onChange={(e) => { const l = [...s.pageAdmins]; l[i] = { ...a, note: e.target.value }; setS({ ...s, pageAdmins: l }); }} /></div>
            <div className="field row" style={{ gap: 6 }}>
              <div style={{ flex: 1 }}><label>Max pages</label><input type="number" min={0} value={a.maxPages || 0} onChange={(e) => { const l = [...s.pageAdmins]; l[i] = { ...a, maxPages: Number(e.target.value) }; setS({ ...s, pageAdmins: l }); }} /></div>
              <button type="button" onClick={() => setS({ ...s, pageAdmins: s.pageAdmins.filter((_, j) => j !== i) })}>✕</button>
            </div>
          </div>
            {(() => { const l = loads[a.name.trim().toLowerCase()]; return a.name.trim() && (
              <p className="small" style={{ margin: "0 0 12px" }} title={l?.names.join(", ")}>
                📊 <b>{l?.pages || 0}</b> pages in the platform · <b>{l?.making || 0}</b> new pages being made
                {(l?.waiting || 0) > 0 && <> · <span style={{ color: "var(--warn)" }}>⏳ {l!.waiting} invitations to accept</span></>}
                {" · "}<b>{l?.total || 0}{a.maxPages ? ` / ${a.maxPages}` : ""}</b> counted{a.maxPages && (l?.total || 0) >= a.maxPages ? <span style={{ color: "var(--warn)" }}> · full: new pages go to the other profiles</span> : null}
              </p>); })()}
          </div>
        ))}
        {(() => { const listed = new Set((s.pageAdmins || []).map((a) => a.name.trim().toLowerCase())); const other = Object.entries(loads).filter(([k]) => !listed.has(k)); return other.length > 0 && (
          <p className="small muted">Other profiles that hold pages (connected before, not in this list): {other.map(([k, l]) => <span key={k} title={l.names.join(", ")}><b>{k}</b> {l.total}</span>).reduce((a: any[], x, j) => (j ? [...a, " · ", x] : [x]), [])}</p>); })()}
        <button type="button" onClick={() => setS({ ...s, pageAdmins: [...(s.pageAdmins || []), { name: "", url: "", note: "", maxPages: 0 }] })}>+ Add a profile</button>
      </div>

      <div className="panel">
        <div className="panel-head"><h2>Facebook (Meta app): automatic posting</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <p className="muted small">Used to post reels on your pages, read their views and add the link comment. Setup steps are in the README (section "Automatic Facebook posting"). After saving, connect the pages on the Dashboard.</p>
        <div className="field">
          <label>{t("How reels get posted")} · {t("default for pages (each page can choose on the Dashboard)")}</label>
          <select value={s.fbMode || "manual"} onChange={(e) => setS({ ...s, fbMode: e.target.value as S["fbMode"] })}>
            <option value="manual">{t("By hand: the platform prepares each reel, agents post it from the To post page (they can still press Publish auto on one reel)")}</option>
            <option value="api">{t("Automatic: the Meta app posts every reel by itself (the app is Live)")}</option>
          </select>
        </div>
        <div className="grid g4">
          <div className="field"><label>App ID</label><input type="text" value={s.metaAppId || ""} placeholder="1234567890" onChange={(e) => setS({ ...s, metaAppId: e.target.value })} /></div>
          <div className="field">
            <label>App secret {s.hasMetaSecret && <span className="muted">(saved: {s.metaAppSecret})</span>}</label>
            <input type="password" value={metaSecret} placeholder={s.hasMetaSecret ? "keep saved secret" : "paste secret"} onChange={(e) => setMetaSecret(e.target.value)} />
          </div>
          <div className="field"><label>Configuration ID (Facebook Login for Business)</label><input type="text" value={s.metaConfigId || ""} placeholder="e.g. 1122334455" onChange={(e) => setS({ ...s, metaConfigId: e.target.value })} /></div>
          <div className="field"><label>Graph API version</label><input type="text" value={s.metaGraphVersion || "v25.0"} onChange={(e) => setS({ ...s, metaGraphVersion: e.target.value })} /></div>
        </div>
        {redirect && (
          <div className="field">
            <label>Paste this in the Meta app: Facebook Login → Settings → Valid OAuth Redirect URIs</label>
            <div className="row" style={{ gap: 8 }}><input type="text" readOnly value={redirect} onFocus={(e) => e.target.select()} /><button onClick={() => navigator.clipboard.writeText(redirect)}>Copy</button></div>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head"><h2>Brain: watches the video and writes the plan</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <div className="grid g2">
          <div className="field">
            <label>Provider</label>
            <select value={s.brainProvider} onChange={(e) => setS({ ...s, brainProvider: e.target.value as S["brainProvider"] })}>
              <option value="fal">fal.ai (uses your FAL_KEY)</option>
              <option value="kie">kie.ai</option>
            </select>
          </div>
          <div className="field">
            <label>fal.ai model (OpenRouter name)</label>
            <input type="text" value={s.falBrainModel} disabled={s.brainProvider !== "fal"} onChange={(e) => setS({ ...s, falBrainModel: e.target.value })} placeholder="anthropic/claude-sonnet-5" />
          </div>
        </div>
        <div className="grid g2" style={{ opacity: s.brainProvider === "kie" ? 1 : 0.5 }}>
          <div className="field">
            <label>kie.ai Anthropic-compatible base URL</label>
            <input type="text" value={s.brainBaseUrl} onChange={(e) => setS({ ...s, brainBaseUrl: e.target.value })} />
          </div>
          <div className="field">
            <label>kie.ai model</label>
            <input type="text" value={s.brainModel} onChange={(e) => setS({ ...s, brainModel: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label>Fallback models (comma separated, used when the main model keeps failing; for fal use names like anthropic/claude-haiku-5)</label>
          <input type="text" value={s.brainFallbackModels} onChange={(e) => setS({ ...s, brainFallbackModels: e.target.value })} />
        </div>
      </div>

      <div className="panel">
        <div className="panel-head"><h2>Captions for new remakes</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <div className="grid g2">
          <div className="field">
            <label>By default</label>
            <select value={s.captionsDefault.on ? "on" : "off"} onChange={(e) => setS({ ...s, captionsDefault: { ...s.captionsDefault, on: e.target.value === "on" } })}>
              <option value="on">Show captions</option>
              <option value="off">No captions</option>
            </select>
          </div>
          <div className="field">
            <label>Position</label>
            <select value={s.captionsDefault.pos} onChange={(e) => setS({ ...s, captionsDefault: { ...s.captionsDefault, pos: e.target.value as S["captionsDefault"]["pos"] } })}>
              <option value="top">Top (recommended: doesn't cover the food)</option>
              <option value="middle">Middle</option>
              <option value="bottom">Bottom</option>
            </select>
          </div>
        </div>
        <p className="muted small">Agents can still change it on each remake (upload form, or the Captions checkbox on the remake page).</p>
      </div>

      <VoicesBox s={s} setS={setS} />
      <WpBox s={s} setS={setS} test={test} />

      <div className="panel">
        <div className="panel-head"><h2>Prices (for the usage counter per agent)</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <p className="muted small">Estimates only. Put the prices from your kie.ai and yir.ai dashboards.</p>
        <div className="grid g4">
          {([
            ["brainInputPerM", "Brain input $ / 1M tokens"],
            ["brainOutputPerM", "Brain output $ / 1M tokens"],
            ["imageUsd", "Image $ each"],
            ["videoPerSecondUsd", "Video $ / second"],
          ] as const).map(([k, label]) => (
            <div className="field" key={k}>
              <label>{label}</label>
              <input type="number" step="0.001" value={s.prices[k]} onChange={(e) => setS({ ...s, prices: { ...s.prices, [k]: Number(e.target.value) } })} />
            </div>
          ))}
        </div>
      </div>

      <RoleBox name="Reference image" help="Makes the first frame from the plan's image prompt (e.g. GPT Image on kie.ai). You can also upload your own image on each remake." value={s.image} onChange={(image) => setS({ ...s, image })} />
      <RoleBox name="Video" help="Makes the clip from the reference image + video prompt (e.g. Muse Video 2 on yir.ai, up to 30 s)." value={s.video} onChange={(video) => setS({ ...s, video })} />

      <div className="panel">
        <div className="panel-head"><h2>yir.ai models</h2><button type="button" className="primary small" onClick={save}>💾 Save</button></div>
        <p className="muted small">Load the list to copy the exact model id, then open its parameters to adjust the video template.</p>
        <button onClick={loadModels}>Load yir.ai models</button>
        {models && (
          <div style={{ maxHeight: 300, overflow: "auto", marginTop: 12 }}>
            {models.map((m) => (
              <div key={m.id} className="row between small" style={{ padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                <span><code>{m.id}</code> <span className="muted">{m.type || ""} {m.name && m.name !== m.id ? `· ${m.name}` : ""}</span></span>
                <span className="row" style={{ gap: 6 }}>
                  <button className="link" onClick={() => showParams(m.id)}>parameters</button>
                  <button className="link" onClick={() => setS({ ...s, video: { ...s.video, provider: "yir", model: m.id } })}>use for video</button>
                </span>
              </div>
            ))}
          </div>
        )}
        {params && <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, maxHeight: 360, overflow: "auto", marginTop: 12 }}>{params}</pre>}
      </div>

      <div className="save-bar">
        {msg && <span className={`save-msg ${msg.cls}`}>{msg.cls === "ok" ? "✓ " : ""}{msg.text.slice(0, 140)}</span>}
        <button className="primary" onClick={save}>💾 Save settings</button>
      </div>
    </>
  );
}

/** Views before the recipe link goes in the comment, per country: saved and applied to every page of the country. */
function CountryLinks() {
  const t = useT();
  const [rows, setRows] = useState<{ market: string; link_threshold: number | null; pages: number; different: number }[]>([]);
  const [val, setVal] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  useEffect(() => { api<{ countries: typeof rows }>("/api/settings/countries").then((r) => setRows(r.countries)).catch(() => {}); }, []);
  const save = async (m: string) => {
    try {
      const r = await postJson("/api/settings/countries", { market: m, threshold: Number(val[m]) }, "PUT");
      setRows(r.countries); setVal({ ...val, [m]: "" });
      setMsg({ cls: "ok", text: t("Saved: every page of this country now adds the link after {n} views.", { n: Number(val[m]).toLocaleString() }) });
    } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  return (
    <div className="panel">
      <div className="panel-head"><h2>🔗 {t("Recipe link: views per country")}</h2><span className="muted small">{t("each country has its own Save")}</span></div>
      <p className="muted small">{t("When a reel passes this number of views, the ingredients comment becomes the secret + recipe link. Saving applies it to every page of the country, and new pages of that country take it by themselves. You can still change one page on Facebook pages → Settings.")}</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}
      <div className="country-links">
        {[...rows].sort((a, b) => b.pages - a.pages).map((c) => {
          const d = (MARKETS as any)[c.market];
          const v = val[c.market] ?? "";
          return (
            <div key={c.market} className="cl-row">
              <span className="cl-name">{d?.flag} {d?.label || c.market} <span className="muted small">· {t("{n} pages", { n: c.pages })}</span></span>
              <input type="number" min={100} step={1000} placeholder={c.link_threshold ? String(c.link_threshold) : "10000"} value={v} onChange={(e) => setVal({ ...val, [c.market]: e.target.value })} />
              <span className="muted small">{t("views")}</span>
              <button className="primary" disabled={!v || Number(v) < 100 || Number(v) === c.link_threshold} onClick={() => save(c.market)}>{t("Save")}</button>
              <span className="small muted">{c.link_threshold ? `✓ ${c.link_threshold.toLocaleString()}` : t("not set (10,000)")}{c.different ? ` · ${t("{n} pages changed by hand", { n: c.different })}` : ""}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The big food hashtags of each country, added after each reel's own hashtags. */
function CountryTags() {
  const t = useT();
  const [rows, setRows] = useState<{ market: string; hashtags: string[] | null; pages: number }[]>([]);
  const [defs, setDefs] = useState<Record<string, string[]>>({});
  const [val, setVal] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const take = (r: any) => { setRows(r.countries); setDefs(r.defaults || {}); setVal(Object.fromEntries(r.countries.map((c: any) => [c.market, (c.hashtags?.length ? c.hashtags : r.defaults?.[c.market] || []).join(" ")]))); };
  useEffect(() => { api("/api/settings/countries").then(take).catch(() => {}); }, []);
  const save = async (m: string, v: string) => {
    try { take(await postJson("/api/settings/countries", { market: m, hashtags: v }, "PUT")); setMsg({ cls: "ok", text: t("Saved") }); }
    catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  return (
    <div className="panel">
      <div className="panel-head"><h2># {t("Food hashtags per country")}</h2><span className="muted small">{t("each country has its own Save")}</span></div>
      <p className="muted small">{t("Every new reel gets its own dish hashtags, then these big recipe and food hashtags of its country (10 hashtags at most).")}</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}
      <div className="country-links">
        {[...rows].sort((a, b) => b.pages - a.pages).map((c) => {
          const d = (MARKETS as any)[c.market];
          const saved = (c.hashtags?.length ? c.hashtags : defs[c.market] || []).join(" ");
          return (
            <div key={c.market} className="cl-row">
              <span className="cl-name">{d?.flag} {d?.label || c.market}</span>
              <input type="text" dir="auto" style={{ flex: 1, minWidth: 260 }} value={val[c.market] ?? ""} onChange={(e) => setVal({ ...val, [c.market]: e.target.value })} />
              <button className="primary" disabled={(val[c.market] ?? "") === saved} onClick={() => save(c.market, val[c.market] || "")}>{t("Save")}</button>
              {c.hashtags?.length ? <button className="link small" onClick={() => save(c.market, "")}>{t("Built-in list")}</button> : <span className="muted small">{t("built-in")}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Comment templates: the ingredients comment and the recipe-link comment, with {placeholders}. */
function CommentTemplates() {
  const t = useT();
  type Tpl = { id?: string; name: string; kind: "ingredients" | "link"; market: string; text: string; isDefault: boolean };
  const [list, setList] = useState<Tpl[]>([]);
  const [ph, setPh] = useState<Record<string, string[]>>({});
  const [builtin, setBuiltin] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<Tpl | null>(null);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const take = (r: any) => { setList(r.templates); if (r.placeholders) setPh(r.placeholders); if (r.builtin) setBuiltin(r.builtin); };
  useEffect(() => { api("/api/settings/comments").then(take).catch(() => {}); }, []);
  const save = async () => {
    try { take(await postJson("/api/settings/comments", { template: edit })); setEdit(null); setMsg({ cls: "ok", text: t("Saved") }); }
    catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  const del = async (id: string) => { if (!confirm(t("Delete this template?"))) return; take(await api(`/api/settings/comments?id=${id}`, { method: "DELETE" })); };
  const fileIn = (f: File | undefined) => f && f.text().then((txt) => setEdit((e) => ({ ...(e || { name: f.name.replace(/\.[^.]+$/, ""), kind: "link", market: "all", isDefault: false }), text: txt } as Tpl)));
  return (
    <div className="panel">
      <div className="panel-head"><h2>💬 {t("Comment templates")}</h2>
        <button className="primary small" onClick={() => setEdit({ name: "", kind: "link", market: "all", text: builtin.link || "", isDefault: false })}>＋ {t("New template")}</button></div>
      <p className="muted small">{t("Write (or upload a .txt) the first comment (ingredients) and the recipe-link comment your way. **text** = bold letters. A default template is used when a campaign chooses none.")}</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}
      {!list.length && !edit && <p className="muted small">{t("No template yet: the built-in comments are used.")}</p>}
      {list.map((x) => (
        <div key={x.id} className="row between small" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)", gap: 8 }}>
          <span><b>{x.name}</b> <span className="muted">{x.kind === "link" ? `🔗 ${t("Link comment")}` : `🧾 ${t("Ingredients comment")}`} · {x.market === "all" ? t("All countries") : (MARKETS as any)[x.market]?.label || x.market}</span>{x.isDefault && <span className="chip page small" style={{ marginInlineStart: 6 }}>{t("Default")}</span>}</span>
          <span className="row" style={{ gap: 8 }}><button className="link" onClick={() => setEdit(x)}>{t("Edit")}</button><button className="link" onClick={() => del(x.id!)}>{t("Delete")}</button></span>
        </div>
      ))}
      {edit && (
        <div className="camp-box" style={{ marginTop: 12 }}>
          <div className="grid g4">
            <div className="field"><label>{t("Name")}</label><input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
            <div className="field"><label>{t("Comment")}</label>
              <select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Tpl["kind"] })}><option value="link">🔗 {t("Link comment")}</option><option value="ingredients">🧾 {t("Ingredients comment")}</option></select></div>
            <div className="field"><label>{t("Country")}</label>
              <select value={edit.market} onChange={(e) => setEdit({ ...edit, market: e.target.value })}><option value="all">{t("All countries")}</option>{MARKET_KEYS.map((m) => <option key={m} value={m}>{MARKETS[m].flag} {MARKETS[m].label}</option>)}</select></div>
            <div className="field"><label>&nbsp;</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={edit.isDefault} onChange={(e) => setEdit({ ...edit, isDefault: e.target.checked })} /> {t("Default")}</label></div>
          </div>
          <div className="field"><label>{t("Text")} · <span className="muted">{(ph[edit.kind] || []).join("  ")}</span></label>
            <textarea rows={7} dir="auto" value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button className="primary" onClick={save}>💾 {t("Save")}</button>
            <label className="btn small" style={{ cursor: "pointer" }}>📄 {t("Upload a .txt")}<input type="file" accept=".txt,text/plain" hidden onChange={(e) => fileIn(e.target.files?.[0])} /></label>
            <button className="btn small" onClick={() => setEdit(null)}>{t("Cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Music under the voice and an intro sound on every final reel (built-in effects or your own files). */
function SoundPanel() {
  const t = useT();
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState<{ cls: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [track, setTrack] = useState<{ name: string; markets: string[] }>({ name: "", markets: [] });
  const [cut, setCut] = useState({ start: "0", length: "0.35" });
  useEffect(() => { api<{ sound: any }>("/api/settings/sound").then((r) => setS(r.sound)).catch(() => {}); }, []);
  const patch = async (b: object) => {
    try { const r = await postJson("/api/settings/sound", b, "PATCH"); setS(r.sound); } catch (e: any) { setMsg({ cls: "bad", text: e.message }); }
  };
  const upload = async (kind: "intro" | "outro" | "music", f: File) => {
    setBusy(true); setMsg(null);
    try {
      const fd = new FormData(); fd.set("kind", kind); fd.set("file", f);
      if (kind === "music") { fd.set("name", track.name || f.name); fd.set("markets", track.markets.join(",")); }
      else { fd.set("start", cut.start); fd.set("length", cut.length); }
      const r = await fetch("/api/settings/sound", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Upload failed");
      setS(d.sound); setTrack({ name: "", markets: [] });
      setMsg({ cls: "ok", text: kind === "music" ? t("Music added.") : t("Sound saved.") });
    } catch (e: any) { setMsg({ cls: "bad", text: e.message }); } finally { setBusy(false); }
  };
  if (!s) return null;
  const mk = (m: string) => { const d = (MARKETS as any)[m]; return d ? `${d.flag} ${d.label}` : m; };
  return (
    <div className="panel">
      <div className="panel-head"><h2>🎵 {t("Music and intro sound")}</h2><span className="muted small">✓ {t("saved by itself")}</span></div>
      <p className="muted small">{t("Added to every final reel when you make or redo the voice: an intro effect at the very start, and music under the voice (it gets quieter while someone speaks). Use sounds you are allowed to use: Facebook can mute reels with music from other people.")}</p>
      {msg && <div className={`alert ${msg.cls}`}>{msg.text}</div>}
      <label className="hook-opt"><input type="checkbox" checked={s.on} onChange={(e) => patch({ on: e.target.checked })} /> <span>{t("Add music and the intro sound to the reels")}</span></label>

      <h3 style={{ marginTop: 16 }}>✨ {t("Intro sound (first second)")}</h3>
      <div className="snd-intros">
        {[["none", `🔇 ${t("None")}`], ["tak", "🪵 Tak"], ["snap", "⚡ Snap"], ["whoosh", "💨 Whoosh"], ["impact", "💥 Whoosh + boom"], ["pop", "🫧 Pop"], ["custom", `📁 ${t("My file")}`]].map(([k, label]) => (
          <button key={k} className={s.intro === k ? "on" : ""} disabled={k === "custom" && !s.introFile} onClick={() => patch({ intro: k })}>{label}</button>
        ))}
      </div>
      <div className="row" style={{ gap: 12, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
        {s.intro !== "none" && s.introUrl && <audio controls src={s.introUrl} style={{ height: 34 }} />}
        <span className="small snd-cut">{t("Take from")} <input type="number" min={0} step={0.05} value={cut.start} onChange={(e) => setCut({ ...cut, start: e.target.value })} /> s, {t("length")} <input type="number" min={0.1} max={4} step={0.05} value={cut.length} onChange={(e) => setCut({ ...cut, length: e.target.value })} /> s</span>
        <label className="btn small">{busy ? t("Sending…") : `⬆ ${t("Upload my intro sound (sound or video)")}`}<input type="file" accept="audio/*,video/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload("intro", f); e.target.value = ""; }} /></label>
        <label className="small">{t("Volume")} <input type="range" min={0} max={1.5} step={0.05} defaultValue={s.introVolume} onMouseUp={(e) => patch({ introVolume: (e.target as HTMLInputElement).value })} onTouchEnd={(e) => patch({ introVolume: (e.target as HTMLInputElement).value })} /> {Math.round(s.introVolume * 100)}%</label>
      </div>

      <h3 style={{ marginTop: 18 }}>🔚 {t("Ending sound (last second)")}</h3>
      <div className="snd-intros">
        {[["none", `🔇 ${t("None")}`], ["tak_echo", `🪵 ${t("Tak + room echo")}`], ["custom", `📁 ${t("My file")}`]].map(([k, label]) => (
          <button key={k} className={s.outro === k ? "on" : ""} disabled={k === "custom" && !s.outroFile} onClick={() => patch({ outro: k })}>{label}</button>
        ))}
      </div>
      <div className="row" style={{ gap: 12, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
        {s.outro !== "none" && s.outroUrl && <audio controls src={s.outroUrl} style={{ height: 34 }} />}
        <label className="btn small">{busy ? t("Sending…") : `⬆ ${t("Upload my ending sound (sound or video)")}`}<input type="file" accept="audio/*,video/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload("outro", f); e.target.value = ""; }} /></label>
        <label className="small">{t("Volume")} <input type="range" min={0} max={1.5} step={0.05} defaultValue={s.outroVolume} onMouseUp={(e) => patch({ outroVolume: (e.target as HTMLInputElement).value })} onTouchEnd={(e) => patch({ outroVolume: (e.target as HTMLInputElement).value })} /> {Math.round((s.outroVolume ?? 0.9) * 100)}%</label>
      </div>

      <h3 style={{ marginTop: 18 }}>🎶 {t("Music under the voice")}</h3>
      <label className="small">{t("Volume")} <input type="range" min={0} max={0.6} step={0.02} defaultValue={s.musicVolume} onMouseUp={(e) => patch({ musicVolume: (e.target as HTMLInputElement).value })} onTouchEnd={(e) => patch({ musicVolume: (e.target as HTMLInputElement).value })} /> {Math.round(s.musicVolume * 100)}%</label>
      {s.tracks.length === 0 && <p className="muted small">{t("No music yet: add one or more tracks. Each reel gets one of them (the same one if you redo it), the tracks of its country first.")}</p>}
      <div className="snd-tracks">
        {s.tracks.map((tr: any) => (
          <div key={tr.id} className="snd-track">
            <b dir="auto">{tr.name}</b>
            <audio controls src={tr.url} style={{ height: 34 }} />
            <span className="small muted">{tr.markets.length ? tr.markets.map(mk).join(", ") : t("All countries")}</span>
            <button className="link small danger" onClick={() => patch({ removeTrack: tr.id })}>{t("remove")}</button>
          </div>
        ))}
      </div>
      <div className="snd-add">
        <input type="text" dir="auto" placeholder={t("Name (e.g. Cozy kitchen)")} value={track.name} onChange={(e) => setTrack({ ...track, name: e.target.value })} />
        <select multiple value={track.markets} onChange={(e) => setTrack({ ...track, markets: [...e.target.selectedOptions].map((o) => o.value) })} title={t("Countries (none = all)")}>
          {MARKET_KEYS.map((m) => <option key={m} value={m}>{mk(m)}</option>)}
        </select>
        <label className="btn primary">{busy ? t("Sending…") : `⬆ ${t("Add a music file")}`}<input type="file" accept="audio/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload("music", f); e.target.value = ""; }} /></label>
      </div>
      <p className="muted small">{t("Free music and effects you can use: Pixabay Music and Sound Effects (pixabay.com/music), YouTube Audio Library, or a paid library like Epidemic Sound. Download the MP3 and add it here.")}</p>
    </div>
  );
}
