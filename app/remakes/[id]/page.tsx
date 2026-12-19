"use client";

import { use, useEffect, useState } from "react";
import { Badge, api, postJson, usePolling } from "../../ui";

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

export default function RemakePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error, setData } = usePolling<any>(`/api/remakes/${id}`, (d) => RUNNING.includes(d.status) || d.jobs?.length > 0);
  const [msg, setMsg] = useState("");
  if (error) return <div className="alert bad">{error}</div>;
  if (!r) return <p className="muted">Loading…</p>;
  const p = r.plan;
  const busy = RUNNING.includes(r.status) || r.jobs?.length > 0;

  const patch = async (body: object) => { try { setData(await postJson(`/api/remakes/${id}`, body, "PATCH")); } catch (e: any) { setMsg(e.message); } };
  const run = async (step: string) => {
    setMsg("");
    try { await postJson(`/api/remakes/${id}/run`, { step }); setData({ ...r, status: { analyze: "analyzing", image: "image_generating", video: "video_generating", review: "reviewing" }[step] }); }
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
      {busy && <div className="alert run">Working: {r.jobs?.map((j: any) => j.type.replace("remake_", "")).join(", ") || r.status}… this page refreshes by itself.</div>}

      <div className="grid g3">
        <div className="panel">
          <h2>Original</h2>
          <video className="media vert" src={r.source_url} controls preload="metadata" />
          <div className="grid g2" style={{ marginTop: 10 }}>
            <select value={r.market} onChange={(e) => patch({ market: e.target.value })}><option value="pl">Poland</option><option value="us">USA</option></select>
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
          <div className="panel">
            <h2>Article link (for the first comment)</h2>
            <input type="url" placeholder="https://your-site.com/recipe-slug/" defaultValue={p.article_url || ""} onBlur={(e) => patch({ article_url: e.target.value.trim() })} />
          </div>
          <Block title="Facebook description" text={r.facebook_text} />
          <Block title="First comment" text={r.first_comment} />
          <div className="panel">
            <div className="row between"><h2>Website recipe: {p.website_recipe.title}</h2><Copy text={p.website_recipe.html} label="Copy HTML" /></div>
            <div className="kv small" style={{ marginBottom: 12 }}>
              <div>SEO title</div><div>{p.website_recipe.seo_title} <Copy text={p.website_recipe.seo_title} /></div>
              <div>Meta</div><div>{p.website_recipe.meta_description} <Copy text={p.website_recipe.meta_description} /></div>
              <div>Slug</div><div>{p.website_recipe.slug} <Copy text={p.website_recipe.slug} /></div>
            </div>
            <div style={{ maxHeight: 480, overflow: "auto", borderTop: "1px solid var(--line)", paddingTop: 10 }} dangerouslySetInnerHTML={{ __html: p.website_recipe.html }} />
            <p className="muted small">Quantities and times are suggestions from the video, not a tested recipe. Check them before publishing.</p>
          </div>
        </>
      )}
      <button className="danger" style={{ marginTop: 12 }} onClick={async () => { if (confirm("Delete this remake and its files?")) { await api(`/api/remakes/${id}`, { method: "DELETE" }); window.location.href = "/remakes"; } }}>Delete remake</button>
    </>
  );
}
