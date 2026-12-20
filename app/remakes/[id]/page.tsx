"use client";

import { use, useEffect, useState } from "react";
import { Badge, api, postJson, usePolling } from "../../ui";
import { MARKETS, MARKET_KEYS, market as marketDef } from "@/lib/remake/markets";

const RUNNING = ["uploaded", "analyzing", "image_generating", "video_generating", "reviewing"];

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button className="link small" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? "Copied" : label}</button>;
}

function Block({ title, text, edit, onSave }: { title: string; text: string; edit?: boolean; onSave?: (v: string) => void }) {
  const [v, setV] = useState(text);
  useEffect(() => setV(text), [text]);
  return (
    <div className="panel">
      <div className="row between"><h2>{title}</h2><Copy text={v} /></div>
      {edit ? (
        <>
          <textarea rows={Math.min(22, Math.max(6, v.split("\n").length + 2))} style={{ fontFamily: "monospace", fontSize: 13 }} value={v} onChange={(e) => setV(e.target.value)} />
          {v !== text && <button onClick={() => onSave?.(v)}>Save changes</button>}
        </>
      ) : <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>{text}</pre>}
    </div>
  );
}

function PublishBox({ r, busy, run }: { r: any; busy: boolean; run: (step: string, extra?: object) => void }) {
  const sites: any[] = r.wp_sites || [];
  const [siteId, setSiteId] = useState<string>(r.wp?.siteId || sites[0]?.id || "");
  if (!sites.length) return <p className="muted small">Add your WordPress site on the <a className="link" href="/sites">🌐 My sites</a> page to publish this recipe in one click.</p>;
  const same = r.wp && r.wp.siteId === siteId;
  return (
    <div className="row" style={{ gap: 8, flexWrap: "wrap", margin: "8px 0 12px" }}>
      <select style={{ width: 260 }} value={siteId} onChange={(e) => setSiteId(e.target.value)}>
        {sites.map((w) => <option key={w.id} value={w.id}>{w.name}{w.forMarket ? "" : " (other market)"} · {w.status === "publish" ? "publish" : "draft"}</option>)}
      </select>
      <button className="primary" disabled={busy || !siteId} onClick={() => run("publish", { siteId })}>{same ? "Update on WordPress" : "Publish to WordPress"}</button>
      {!r.reference_url && <span className="small muted">No reference image yet: the post will have no featured image.</span>}
      {r.wp?.state === "queued" && <span className="small">Waiting for the site to pick it up (within 5 minutes, or click <b>Sync now</b> in WordPress → Settings → Story Reels).</span>}
      {r.wp?.state === "error" && <span className="small" style={{ color: "var(--bad)" }}>WordPress: {r.wp.error}</span>}
      {r.wp?.link && r.wp?.state !== "queued" && (
        <span className="small">
          {r.wp.status === "publish" ? "Published" : `Saved as ${r.wp.status}`}: <a className="link" href={r.wp.link} target="_blank" rel="noreferrer">{r.wp.link}</a>
          {r.wp.status !== "publish" && <span className="muted"> (publish it in WordPress before posting the reel: the link works once it's public)</span>}
        </span>
      )}
    </div>
  );
}

function RecipeBox({ r, busy, onSave, onReplan }: { r: any; busy: boolean; onSave: (b: object) => Promise<void>; onReplan: () => void }) {
  const [text, setText] = useState(r.recipe_text || "");
  const [url, setUrl] = useState(r.recipe_url || "");
  const changed = text !== (r.recipe_text || "") || url !== (r.recipe_url || "");
  return (
    <div className="panel">
      <h2>Original recipe</h2>
      <p className="muted small">Claude uses these exact ingredients and quantities for the plan, the website recipe and the first comment.</p>
      <div className="field"><label>Recipe description</label><textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="field"><label>Recipe website link</label><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></div>
      {r.recipe_source?.error && <p className="small" style={{ color: "var(--bad)" }}>Could not read the website: {r.recipe_source.error}</p>}
      {r.recipe_source?.text && <details><summary className="small">What was read from the website</summary><pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{r.recipe_source.text}</pre></details>}
      {changed && <button disabled={busy} onClick={async () => { await onSave({ recipe_text: text, recipe_url: url }); onReplan(); }}>Save and re-plan</button>}
    </div>
  );
}

export default function RemakePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error, setData } = usePolling<any>(`/api/remakes/${id}`, (d) => RUNNING.includes(d.status) || d.jobs?.length > 0 || d.wp?.state === "queued");
  const [msg, setMsg] = useState("");
  if (error) return <div className="alert bad">{error}</div>;
  if (!r) return <p className="muted">Loading…</p>;
  const p = r.plan;
  const busy = RUNNING.includes(r.status) || r.jobs?.length > 0;
  const since = (j: any) => Math.max(0, Math.round((new Date(j.now).getTime() - new Date(j.started_at || j.created_at).getTime()) / 1000));
  const fmt = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`);
  const STEP: Record<string, string> = { remake_analyze: "planning (usually 30-90 s)", remake_image: "making the image (about 1 min)", remake_video: "making the video (3-10 min)", remake_review: "reviewing the video", remake_caption: "writing the Facebook text", remake_recipe: "writing the website recipe", remake_voice: "adding the ElevenLabs voice", remake_publish: "publishing to WordPress" };

  const patch = async (body: object) => { try { setData(await postJson(`/api/remakes/${id}`, body, "PATCH")); } catch (e: any) { setMsg(e.message); } };
  const run = async (step: string, extra: object = {}) => {
    setMsg("");
    try { await postJson(`/api/remakes/${id}/run`, { step, ...extra }); setData({ ...r, status: { analyze: "analyzing", image: "image_generating", video: "video_generating", review: "reviewing" }[step] }); }
    catch (e: any) { setMsg(e.message); }
  };
  const uploadRef = async (f: File) => {
    const fd = new FormData(); fd.append("image", f);
    try { await api(`/api/remakes/${id}/reference`, { method: "POST", body: fd }); setData(await api(`/api/remakes/${id}`)); } catch (e: any) { setMsg(e.message); }
  };

  return (
    <>
      <div className="row between">
        <h1>{r.title}</h1>
        <div className="row" style={{ gap: 8 }}><Badge status={r.status} /><a className="link small" href="/remakes">All remakes</a></div>
      </div>
      {r.error && <div className="alert bad">{r.error}</div>}
      {msg && <div className="alert bad">{msg}</div>}
      {busy && (
        <div className="alert run">
          {r.jobs?.length ? r.jobs.map((j: any) => <div key={j.type}>{STEP[j.type] || j.type}: {j.status === "running" ? `running for ${fmt(since(j))}` : "waiting in line"}{j.error ? ` (retrying: ${String(j.error).slice(0, 120)})` : ""}</div>) : r.status}
          <div className="small muted">This page refreshes by itself.</div>
        </div>
      )}

      <div className="grid g3">
        <div className="panel">
          <h2>Original</h2>
          <video className="media vert" src={r.source_url} controls preload="metadata" />
          <div className="grid g2" style={{ marginTop: 10 }}>
            <select value={r.market} onChange={(e) => patch({ market: e.target.value })}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].label}</option>)}</select>
            <input type="number" min={3} max={30} placeholder="length s" defaultValue={r.target_seconds || ""} onBlur={(e) => patch({ target_seconds: Number(e.target.value) || null })} />
          </div>
          <select style={{ marginTop: 8 }} value={r.voice_mode} onChange={(e) => patch({ voice_mode: e.target.value })}>
            <option value="in_model">Voice inside the video model</option>
            <option value="elevenlabs">Sounds only + ElevenLabs script</option>
          </select>
          <button style={{ marginTop: 10, width: "100%" }} disabled={busy} onClick={() => run("analyze")}>{p ? "Re-plan with Claude" : "Plan with Claude"}</button>
        </div>
        <div className="panel">
          <h2>Reference image</h2>
          {r.reference_url ? <img className="media vert" src={r.reference_url} alt="" /> : <div className="placeholder">No image yet</div>}
          <button className="primary" style={{ marginTop: 10, width: "100%" }} disabled={busy || !p} onClick={() => run("image")}>{r.reference_url ? "Generate again" : "Generate image"}</button>
          <label className="small muted" style={{ display: "block", marginTop: 8 }}>Or upload your own (e.g. from ChatGPT):
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => e.target.files?.[0] && uploadRef(e.target.files[0])} />
          </label>
        </div>
        <div className="panel">
          <h2>Video</h2>
          {r.video_url ? <video className="media vert" src={r.video_url} controls preload="metadata" /> : <div className="placeholder">No video yet</div>}
          <button className="primary" style={{ marginTop: 10, width: "100%" }} disabled={busy || !r.reference_url} onClick={() => run("video")}>{r.video_url ? "Generate again" : "Generate video"}</button>
          {r.video_url && <a className="btn" style={{ marginTop: 8, width: "100%" }} href={`${r.video_url}?download`}>Download MP4</a>}
          {r.video_url && <button style={{ marginTop: 8, width: "100%" }} disabled={busy} onClick={() => run("review")}>Review with Claude</button>}
        </div>
      </div>

      {r.video_url && (
        <div className="panel">
          <div className="row between">
            <h2>Voice-over (ElevenLabs)</h2>
            <div className="row" style={{ gap: 8 }}>
              <select style={{ width: 220 }} value={r.narrator || r.default_voice || "Jessica"} onChange={(e) => patch({ narrator: e.target.value })}>
                {(r.voices || []).map((v: any) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </select>
              <label className="small row" style={{ gap: 6 }}>
                <input type="checkbox" checked={!!r.captions} disabled={busy} onChange={async (e) => { await patch({ captions: e.target.checked }); if (r.voice_path) run("voice", { reuse: true }); }} />
                Captions (CapCut style)
              </label>
              <select style={{ width: 120 }} value={r.captions_pos || "top"} disabled={busy || !r.captions} title="Where the captions sit" onChange={async (e) => { await patch({ captions_pos: e.target.value }); if (r.voice_path) run("voice", { reuse: true }); }}>
                <option value="top">Top</option>
                <option value="middle">Middle</option>
                <option value="bottom">Bottom</option>
              </select>
              <button className="primary" disabled={busy} onClick={() => run("voice")}>{r.final_url ? "Make the voice again" : "Add the voice"}</button>
            </div>
          </div>
          <p className="muted small">Reads the voice script below ({marketDef(r.market).language}) and puts it on the video, with the video's natural sounds kept quietly underneath.{r.voice_mode === "elevenlabs" ? " Done automatically after each new video." : " Tip: choose \"Sounds only + ElevenLabs script\" and re-plan, so the video model doesn't speak too."}</p>
          {r.final_url && (
            <div className="grid g3">
              <div>
                <video className="media vert" src={r.final_url} controls preload="metadata" />
                <a className="btn primary" style={{ marginTop: 8, width: "100%" }} href={`${r.final_url}?download`}>Download final MP4 (with voice)</a>
              </div>
            </div>
          )}
        </div>
      )}

      {r.video_url && (
        <div className="panel" style={{ borderColor: "var(--accent)" }}>
          <div className="row between">
            <h2>Ready to post on Facebook</h2>
            <button className="link small" disabled={busy} onClick={() => run("caption")}>{r.reel_description ? "Write again" : "Write now"}</button>
          </div>
          {!r.reel_description && <p className="muted">{busy ? "Writing the description and the first comment…" : "Not written yet."}</p>}
          {r.reel_description && (
            <div className="grid g2">
              <div>
                <div className="row between"><b>Reel description</b><Copy text={r.reel_description} /></div>
                <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{r.reel_description}</pre>
              </div>
              <div>
                <div className="row between"><b>First comment (with ingredients)</b><Copy text={r.reel_comment} /></div>
                <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{r.reel_comment}</pre>
                {r.caption && !r.caption.quantities_from_source && <p className="small" style={{ color: "var(--warn, #b7791f)" }}>Quantities are suggestions (no recipe was given). Check them before posting.</p>}
                {!p?.article_url && <p className="muted small">Add the article link below so it appears in the comment.</p>}
              </div>
            </div>
          )}
        </div>
      )}

      {r.review && (
        <div className="panel">
          <div className="row between"><h2>Review: {r.review.verdict}</h2>{r.review.trimmed_from && <span className="muted small">First {r.review.trim_start_seconds}s cut (background jump)</span>}</div>
          {r.review.issues.length === 0 ? <p className="muted">No problems found.</p> : (
            <ol>{r.review.issues.map((i: any, n: number) => <li key={n}><b>{i.time}</b> {i.problem} {i.fix && <span className="muted">→ {i.fix}</span>}</li>)}</ol>
          )}
          {r.review.verdict !== "good" && <button onClick={() => patch({ use_fixed_prompt: true })}>Use the corrected video prompt</button>}
        </div>
      )}

      {p && (
        <>
          <div className="panel">
            <h2>Plan</h2>
            <div className="kv">
              <div>Dish</div><div>{p.dish}</div>
              <div>Length</div><div>{p.original_seconds}s original → {p.target_seconds}s clip</div>
              <div>Hook</div><div>{p.hook}</div>
              <div>Don't copy</div><div>{(p.do_not_copy || []).join(", ") || "-"}</div>
            </div>
            <table style={{ width: "100%", marginTop: 12, fontSize: 14 }}><tbody>
              {p.scene_map.map((s: any, i: number) => <tr key={i}><td className="muted" style={{ whiteSpace: "nowrap", paddingRight: 10 }}>{s.start}-{s.end}s</td><td>{s.on_screen}</td><td className="muted">{s.state}</td></tr>)}
            </tbody></table>
          </div>
          <Block title="Secret (must be explained in the website recipe)" text={p.secret} edit onSave={(v) => patch({ secret: v })} />
          <Block title="Reference image prompt" text={p.reference_image_prompt} edit onSave={(v) => patch({ reference_image_prompt: v })} />
          <Block title="Video prompt" text={p.video_prompt} edit onSave={(v) => patch({ video_prompt: v })} />
          <div className="panel">
            <div className="row between"><h2>Voice script</h2><Copy text={p.voice_text} label="Copy full text" /></div>
            <table style={{ width: "100%", fontSize: 14 }}><tbody>
              {p.voice_script.map((v: any, i: number) => <tr key={i}><td className="muted" style={{ whiteSpace: "nowrap", paddingRight: 10 }}>{v.start}-{v.end}s</td><td className="muted">{v.on_screen}</td><td>{v.text}</td></tr>)}
            </tbody></table>
            {p.voice_translation_en && <p className="muted small" style={{ marginTop: 8 }}>EN: {p.voice_translation_en}</p>}
          </div>
          <RecipeBox r={r} busy={busy} onSave={patch} onReplan={() => run("analyze")} />
          <div className="panel">
            <h2>Article link (for the first comment)</h2>
            <input type="url" placeholder="https://your-site.com/recipe-slug/" defaultValue={p.article_url || ""} onBlur={(e) => patch({ article_url: e.target.value.trim() })} />
          </div>
          {!r.reel_description && <Block title="Facebook description (draft from the plan)" text={r.facebook_text} />}
          {!r.reel_comment && <Block title="First comment (draft from the plan)" text={r.first_comment} />}
          {!p.website_recipe && (
            <div className="panel">
              <div className="row between"><h2>Website recipe</h2><button disabled={busy} onClick={() => run("recipe")}>Write it now</button></div>
              <p className="muted">{r.jobs?.some((j: any) => j.type === "remake_recipe") ? "Being written in the background…" : "Not written yet."}</p>
            </div>
          )}
          {p.website_recipe && <div className="panel">
            <div className="row between"><h2>Website recipe: {p.website_recipe.title}</h2><Copy text={p.website_recipe.html} label="Copy HTML" /></div>
            <PublishBox r={r} busy={busy} run={run} />
            <div className="kv small" style={{ marginBottom: 12 }}>
              <div>SEO title</div><div>{p.website_recipe.seo_title} <Copy text={p.website_recipe.seo_title} /></div>
              <div>Meta</div><div>{p.website_recipe.meta_description} <Copy text={p.website_recipe.meta_description} /></div>
              <div>Slug</div><div>{p.website_recipe.slug} <Copy text={p.website_recipe.slug} /></div>
            </div>
            <div style={{ maxHeight: 480, overflow: "auto", borderTop: "1px solid var(--line)", paddingTop: 10 }} dangerouslySetInnerHTML={{ __html: p.website_recipe.html }} />
            <p className="muted small">Quantities and times are suggestions from the video, not a tested recipe. Check them before publishing.</p>
          </div>}
        </>
      )}
      <button className="danger" style={{ marginTop: 12 }} onClick={async () => { if (confirm("Delete this remake and its files?")) { await api(`/api/remakes/${id}`, { method: "DELETE" }); window.location.href = "/remakes"; } }}>Delete remake</button>
    </>
  );
}
