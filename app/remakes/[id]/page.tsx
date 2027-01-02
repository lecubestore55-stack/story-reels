"use client";

import { use, useEffect, useState } from "react";
import { Badge, StageTag, api, kfmt, postJson, usePolling } from "../../ui";
import { useT } from "../../i18n";
import { MARKETS, MARKET_KEYS, market as marketDef } from "@/lib/remake/markets";
import { IMAGE_MODELS } from "@/lib/ai/imageModels";

const RUNNING = ["importing", "uploaded", "analyzing", "image_generating", "video_generating", "reviewing"];

function Copy({ text, label, big }: { text: string; label?: string; big?: boolean }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <button className={big ? "copy-big" : "link small"} onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? `✓ ${t("Copied")}` : label || t("Copy")}
    </button>
  );
}

function Block({ title, text, edit, onSave }: { title: string; text: string; edit?: boolean; onSave?: (v: string) => void }) {
  const t = useT();
  const [v, setV] = useState(text);
  useEffect(() => setV(text), [text]);
  return (
    <div className="sub">
      <div className="row between"><h3>{title}</h3><Copy text={v} /></div>
      {edit ? (
        <>
          <textarea dir="auto" rows={Math.min(22, Math.max(6, v.split("\n").length + 2))} style={{ fontFamily: "monospace", fontSize: 13 }} value={v} onChange={(e) => setV(e.target.value)} />
          {v !== text && <button onClick={() => onSave?.(v)}>{t("Save changes")}</button>}
        </>
      ) : <pre dir="auto" className="pre">{text}</pre>}
    </div>
  );
}

function PublishBox({ r, busy, run, siteId, setSiteId }: { r: any; busy: boolean; run: (step: string, extra?: object) => void; siteId: string; setSiteId: (v: string) => void }) {
  const t = useT();
  const sites: any[] = r.wp_sites || [];
  if (!r.plan?.website_recipe) {
    const writing = (r.jobs || []).some((j: any) => j.type === "remake_recipe" && ["queued", "running"].includes(j.status));
    return writing ? <p className="muted small">{t("The website recipe is being written. It appears here when ready.")}</p>
      : <p className="muted small">{t("The website recipe is not written.")} <button className="primary small" disabled={busy} onClick={() => run("recipe")}>✍️ {t("Write the recipe again")}</button></p>;
  }
  if (!sites.length) return <p className="muted small">{t("No website yet. Ask the admin to give you a website, or add yours on the My sites page.")} <a href="/sites">🌐 {t("My sites")}</a></p>;
  const same = r.wp && r.wp.siteId === siteId;
  return (
    <div>
      <div className="row" style={{ gap: 8 }}>
        {sites.length > 1 ? (
          <select style={{ maxWidth: 280 }} value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            {sites.map((w) => <option key={w.id} value={w.id}>{w.name}{w.forMarket ? "" : ` (${t("other country")})`}</option>)}
          </select>
        ) : <b>🌐 {sites[0].name}</b>}
        <button className="primary" disabled={busy || !siteId} onClick={() => run("publish", { siteId })}>{same ? t("Update on the website") : t("Publish to the website")}</button>
      </div>
      {!r.reference_url && <p className="small muted">{t("No reference image yet: the post will have no main image.")}</p>}
      {r.wp?.state === "queued" && <p className="small">⏳ {t("Waiting for the site to pick it up (under a minute with plugin 1.2, else within 5 minutes).")}</p>}
      {r.wp?.state === "error" && <p className="small" style={{ color: "var(--bad)" }}>WordPress: {r.wp.error}</p>}
      {r.wp?.link && r.wp?.state !== "queued" && (
        <p className="small">
          ✓ {r.wp.status === "publish" ? t("Published") : t("Saved as draft")}: <a href={r.wp.link} target="_blank" rel="noreferrer" dir="ltr">{r.wp.link}</a>
          {r.wp.status !== "publish" && <span className="muted"> · {t("Publish it in WordPress before posting the reel.")}</span>}
        </p>
      )}
    </div>
  );
}

function RecipeBox({ r, busy, onSave, onReplan }: { r: any; busy: boolean; onSave: (b: object) => Promise<void>; onReplan: () => void }) {
  const t = useT();
  const [text, setText] = useState(r.recipe_text || "");
  const [url, setUrl] = useState(r.recipe_url || "");
  const changed = text !== (r.recipe_text || "") || url !== (r.recipe_url || "");
  return (
    <div className="sub">
      <h3>{t("Original recipe")}</h3>
      <p className="muted small">{t("Claude uses these exact ingredients and quantities.")}</p>
      <div className="field"><label>{t("Recipe description")}</label><textarea dir="auto" rows={6} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="field"><label>{t("Recipe website link")}</label><input type="url" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></div>
      {r.recipe_source?.error && <p className="small" style={{ color: "var(--bad)" }}>{t("Could not read the website")}: {r.recipe_source.error}</p>}
      {r.recipe_source?.text && <details><summary className="small">{t("What was read from the website")}</summary><pre dir="auto" className="pre small">{r.recipe_source.text}</pre></details>}
      {changed && <button disabled={busy} onClick={async () => { await onSave({ recipe_text: text, recipe_url: url }); onReplan(); }}>{t("Save and re-plan")}</button>}
    </div>
  );
}

function TagsBar({ r, patch }: { r: any; patch: (b: object) => Promise<void> }) {
  const t = useT();
  const [v, setV] = useState("");
  const tags: string[] = r.tags || [];
  const add = () => { const x = v.trim(); if (x) patch({ tags: [...tags, x] }); setV(""); };
  return (
    <div className="tagsbar">
      {tags.map((x) => <span key={x} className="chip tagchip">#{x} <button className="x" title={t("remove")} onClick={() => patch({ tags: tags.filter((y) => y !== x) })}>×</button></span>)}
      <input className="tag-input" dir="auto" value={v} placeholder={t("+ add a tag")} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }} onBlur={add} />
      <button className="link small" onClick={() => patch({ skipped: !r.skipped })}>{r.skipped ? t("Put back in the work") : t("Skip (won't be posted)")}</button>
    </div>
  );
}

/** Where the reel was posted. Warns before a second page, the same video posted twice, or a page of another country. */
function PostedOn({ r, onChange }: { r: any; onChange: () => void }) {
  const t = useT();
  const pages: any[] = r.fb_pages || [];
  const posts: any[] = r.posts || [];
  const [otherCountries, setOtherCountries] = useState(false);
  // Pages of the reel's country only (others on request), the freshest first: fewest reels today.
  const notUsed = pages.filter((p) => !posts.some((x) => x.page_id === p.id));
  const sameCountry = notUsed.filter((p) => p.market === r.market);
  const free = (otherCountries || !sameCountry.length ? notUsed : sameCountry)
    .sort((a, b) => Number(b.market === r.market) - Number(a.market === r.market) || Number(!!a.locked) - Number(!!b.locked) || (a.today || 0) / Math.max(1, a.max_per_day || 1) - (b.today || 0) / Math.max(1, b.max_per_day || 1) || (a.today || 0) - (b.today || 0));
  const [pageId, setPageId] = useState("");
  const [url, setUrl] = useState("");
  const [when, setWhen] = useState("");
  const [ok, setOk] = useState("");
  const [warn, setWarn] = useState<{ t: string; v: Record<string, string> }[] | null>(null);
  const [err, setErr] = useState("");
  const chosen = pageId || free.find((p) => p.market === r.market && !p.locked)?.id || "";
  const page = pages.find((p) => p.id === chosen);
  const [auto, setAuto] = useState(true);
  const isAuto = !!page?.connected && auto;
  const send = async (force = false) => {
    setErr(""); setOk("");
    try {
      const res = await postJson(`/api/remakes/${r.id}/posts`, { pageId: chosen, reelUrl: url, force, auto: isAuto, at: isAuto && when ? new Date(when).toISOString() : undefined });
      setWarn(null); setUrl(""); setPageId(""); setWhen("");
      if (res.scheduledAt) setOk(t("Scheduled on {page}: {time}", { page: page?.name || "", time: new Date(res.scheduledAt).toLocaleString(t.lang === "ar" ? "ar-MA" : t.lang) }));
      onChange();
    }
    catch (e: any) { if (e.status === 409 && e.warnings) setWarn(e.warnings); else setErr(e.message); }
  };
  const act = async (postId: string, action: string) => {
    setErr("");
    try { await postJson(`/api/remakes/${r.id}/posts`, { postId, action }, "PATCH"); onChange(); } catch (e: any) { setErr(e.message); }
  };
  const fmt = (d: string) => new Date(d).toLocaleString(t.lang === "ar" ? "ar-MA" : t.lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const del = async (id: string) => { if (confirm(t("Remove this page from the reel?"))) { await api(`/api/remakes/${r.id}/posts?postId=${id}`, { method: "DELETE" }); onChange(); } };
  return (
    <div>
      {posts.map((x) => (
        <div key={x.id} className="posted">
          <span>{x.status === "scheduled" ? "🕒" : x.status === "failed" ? "❌" : ["publishing", "processing"].includes(x.status) ? "⏫" : x.link_posted_at ? "🔥" : "📤"} <b dir="auto">{x.page_name}</b> · {x.posted_by}</span>
          <span className={`post-status${x.status === "failed" ? " failed" : ""}`}>
            {x.status === "scheduled" && x.post_auto ? <>🤖 {t("Planned: {time}", { time: fmt(x.scheduled_at) })} · {t("the Meta app posts it by itself")}</>
              : x.status === "scheduled" && x.locked ? <>🔒 {t("Planned: {time}", { time: fmt(x.scheduled_at) })} · {t("page not connected yet: the admin must connect it")}</>
              : x.status === "scheduled" ? <>✋ {t("Planned: {time}", { time: fmt(x.scheduled_at) })} · {t("this page posts by hand: the agent posts it from")} <a href="/to-post">📤 {t("To post")}</a></>
              : x.status === "publishing" ? t("Sending to Facebook…")
              : x.status === "processing" && x.fb_scheduled_for && new Date(x.fb_scheduled_for) > new Date() ? `✓ ${t("Uploaded: Facebook publishes it at {time}", { time: fmt(x.fb_scheduled_for) })}`
              : x.status === "processing" ? t("Facebook is processing the reel…")
              : x.status === "failed" ? `${t("Failed")}: ${x.error}`
              : fmt(x.posted_at)}
          </span>
          {x.plays != null && <b>👁 {kfmt(x.plays)} {t("views")}</b>}
          {x.status === "published" && x.error && <span className="small" style={{ color: "var(--warn)" }}>{x.error}</span>}
          {x.reel_url && <a className="small" href={x.reel_url} target="_blank" rel="noreferrer">{t("Open the reel")} ↗</a>}
          {x.status === "scheduled" && x.post_auto && <button className="link small" onClick={() => act(x.id, "now")}>{t("Post now")}</button>}
          {x.status === "scheduled" && !x.post_auto && x.can_auto && <button className="primary" onClick={() => act(x.id, "auto")}>🤖 {t("Let the Meta app post it at this time")}</button>}
          {x.status === "failed" && <button className="link small" onClick={() => act(x.id, "retry")}>{t("Try again")}</button>}
          {x.link_state === "pending" && !x.link_posted_at && <button className="primary" onClick={() => act(x.id, "add_link")}>🔥 {t("Add the link now")}</button>}
          <button className="link small" onClick={() => del(x.id)}>{x.status === "scheduled" ? t("Cancel") : t("remove")}</button>
        </div>
      ))}
      {!r.viewer_admin && posts.length > 0 ? (
        <div className="alert bad one-page-alert">
          <b>⛔ {t("This reel is already on the page \"{page}\".", { page: posts[0].page_name })}</b>
          <div>{t("One reel = one page. Never put the same reel on a second page: Facebook sees it as reused content and both pages lose reach.")}</div>
        </div>
      ) : pages.length === 0 ? <p className="muted small">{t("No Facebook page yet. Add your pages on the Dashboard.")} <a href="/fb-pages">📘 {t("Facebook pages")}</a></p>
        : free.length === 0 ? null : (
        <div className="auto-box" style={{ marginTop: posts.length ? 10 : 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <select style={{ maxWidth: 280 }} value={chosen} onChange={(e) => setPageId(e.target.value)}>
              <option value="" disabled>{t("Choose the page")}</option>
              {free.map((p) => {
                const full = p.max_per_day && (p.today || 0) >= p.max_per_day;
                return <option key={p.id} value={p.id} disabled={!!p.locked}>
                  {p.locked ? "🔒 " : p.connected ? "ⓕ " : ""}{p.name}{p.market !== r.market ? ` (${p.market.toUpperCase()})` : ""} · {t("{n} today", { n: p.today || 0 })}{p.max_per_day ? ` / ${p.max_per_day}` : ""}{full ? ` · ${t("full today")}` : (p.today || 0) === 0 ? " · 🟢" : ""}
                </option>;
              })}
            </select>
            {free.some((p) => p.locked) && (
              <div className="manual-switch small">
                {free.filter((p) => p.locked).slice(0, 4).map((p) => (
                  <span key={p.id}>🔒 <b>{p.name}</b> {t("not connected")} ·{" "}
                    <button type="button" className="link" onClick={async () => {
                      if (!confirm(t("Post \"{name}\" by hand? You post the reel yourself on Facebook and paste its link here. The admin can still connect it later.", { name: p.name }))) return;
                      try { await postJson(`/api/pages/${p.id}`, { post_mode: "manual" }, "PATCH"); setPageId(p.id); onChange(); } catch (e: any) { alert(e.message); }
                    }}>✋ {t("Post it by hand")}</button>
                  </span>
                ))}
              </div>
            )}
            {sameCountry.length > 0 && notUsed.length > sameCountry.length && (
              <label className="small muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="checkbox" checked={otherCountries} onChange={(e) => setOtherCountries(e.target.checked)} /> {t("Show other countries")}
              </label>
            )}
            {page?.connected && (
              <div className="seg" style={{ marginTop: 0, minWidth: 280 }}>
                <button className={auto ? "on" : ""} onClick={() => setAuto(true)}>🤖 {t("Post automatically")}</button>
                <button className={!auto ? "on" : ""} onClick={() => setAuto(false)}>✋ {t("I posted it myself")}</button>
              </div>
            )}
          </div>
          {isAuto ? (
            <div className="row" style={{ gap: 8 }}>
              <input type="datetime-local" style={{ maxWidth: 240 }} value={when} onChange={(e) => setWhen(e.target.value)} />
              <span className="muted small">{when ? "" : t("Empty = as soon as possible.")} {t("The time moves if the page needs a gap ({gap} min, max {max}/day).", { gap: page.gap_minutes, max: page.max_per_day })}</span>
            </div>
          ) : (
            <input type="url" dir="ltr" style={{ maxWidth: 420 }} placeholder={t("Reel link (optional)")} value={url} onChange={(e) => setUrl(e.target.value)} />
          )}
          {isAuto && <p className="muted small" style={{ margin: 0 }}>{t("The platform posts the final video with the description, adds the ingredients comment, then checks the views every hour. Past {n} views the link is added to the comment ({mode}).", { n: kfmt(page.threshold), mode: page.auto_link ? t("automatically") : t("after your OK on the Dashboard") })}</p>}
          <div><button className="primary" disabled={!chosen} onClick={() => send(false)}>{isAuto ? t("Schedule the post") : posts.length ? t("Also posted on this page") : t("Mark as posted")}</button></div>
        </div>
      )}
      {err && <p className="small" style={{ color: "var(--bad)" }}>{err}</p>}
      {ok && <p className="small" style={{ color: "var(--ok)" }}>✓ {ok}</p>}
      {warn && (
        <div className="alert warn" style={{ marginTop: 10 }}>
          <b>⚠ {t("Possible duplicate")}</b>
          <ul className="clean">{warn.map((w, i) => <li key={i} dir="auto">{t(w.t, w.v)}</li>)}</ul>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button onClick={() => setWarn(null)}>{t("Cancel")}</button>
            <button className="danger" onClick={() => send(true)}>{t("It's not a duplicate, save anyway")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RemakePage({ params }: { params: Promise<{ id: string }> }) {
  const t = useT();
  const { id } = use(params);
  const { data: r, error, setData } = usePolling<any>(`/api/remakes/${id}`, (d) => RUNNING.includes(d.status) || d.jobs?.length > 0 || d.autopilot === "running" || d.wp?.state === "queued" || d.posts?.some((x: any) => ["publishing", "processing"].includes(x.status)));
  const [msg, setMsg] = useState("");
  const [siteId, setSiteId] = useState("");
  const [imgModel, setImgModel] = useState<string | null>(null);
  useEffect(() => { if (r && !siteId) setSiteId(r.wp?.siteId || r.wp_sites?.[0]?.id || ""); }, [r, siteId]);
  useEffect(() => { if (r && imgModel === null) setImgModel(r.image_model || ""); }, [r, imgModel]);
  if (error) return <div className="alert bad">{error}</div>;
  if (!r) return <p className="muted">{t("Loading…")}</p>;
  const p = r.plan;
  const busy = RUNNING.includes(r.status) || r.jobs?.length > 0;
  const since = (j: any) => Math.max(0, Math.round((new Date(j.now).getTime() - new Date(j.started_at || j.created_at).getTime()) / 1000));
  const fmt = (sec: number) => (sec >= 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`);
  const STEP: Record<string, string> = {
    remake_analyze: "Planning (usually 30-90 s)", remake_image: "Making the image (about 1 min)", remake_video: "Making the video (3-10 min)",
    remake_review: "Checking the video", remake_caption: "Writing the Facebook text", remake_recipe: "Writing the website recipe",
    remake_voice: "Adding the voice", remake_publish: "Publishing to the website",
  };

  const patch = async (body: object) => { try { setData(await postJson(`/api/remakes/${id}`, body, "PATCH")); } catch (e: any) { setMsg(e.message); } };
  const run = async (step: string, extra: object = {}) => {
    setMsg("");
    try { await postJson(`/api/remakes/${id}/run`, { step, ...extra }); setData({ ...r, status: { analyze: "analyzing", image: "image_generating", video: "video_generating", review: "reviewing" }[step] || r.status, jobs: [...(r.jobs || []), { type: `remake_${step}`, status: "queued" }] }); }
    catch (e: any) { setMsg(e.message); }
  };
  const uploadRef = async (f: File) => {
    const fd = new FormData(); fd.append("image", f);
    try { await api(`/api/remakes/${id}/reference`, { method: "POST", body: fd }); setData(await api(`/api/remakes/${id}`)); } catch (e: any) { setMsg(e.message); }
  };
  const reload = async () => setData(await api(`/api/remakes/${id}`));
  const posts: any[] = r.posts || [];
  const stage = r.skipped ? "skipped" : posts.some((x) => x.link_posted_at) ? "viral" : posts.length ? "posted" : r.final_url || (r.voice_mode === "in_model" && r.video_url) ? "ready" : "progress";
  const linkPosted = async (postId: string, link: boolean) => { await postJson(`/api/remakes/${id}/posts`, { postId, link }, "PATCH"); reload(); };
  const rerender = async (body: object) => { await patch(body); if (r.voice_path) run("voice", { reuse: true }); };

  // The 5 steps an agent follows, and the one thing to do next.
  const steps = [
    { label: "Plan", done: !!p },
    { label: "Image", done: !!r.reference_url },
    { label: "Video", done: !!r.video_url },
    // Voice inside the video model: the generated video already speaks, no voice step.
    { label: "Voice", done: !!r.final_url || (r.voice_mode === "in_model" && !!r.video_url) },
    { label: "Post", done: posts.length > 0 },
  ];
  const now = steps.findIndex((s) => !s.done);
  const canPublish = !!p?.website_recipe && (r.wp_sites || []).length > 0;
  const next: { label: string; go?: () => void; href?: string } | null =
    !p ? { label: "Plan with Claude", go: () => run("analyze") }
    : !r.reference_url ? { label: "Generate the image", go: () => run("image") }
    : !r.video_url ? { label: "Generate the video", go: () => run("video") }
    : !r.final_url && r.voice_mode !== "in_model" ? { label: "Add the voice", go: () => run("voice") }
    : !r.wp?.link && canPublish ? { label: "Publish to the website", go: () => run("publish", { siteId }) }
    : !posts.length ? { label: "Mark as posted", go: () => document.querySelector(".panel.post")?.scrollIntoView({ behavior: "smooth" }) }
    : { label: "Download the final video", href: `${r.final_url}?download` };
  const finalUrl = r.final_url || r.video_url;

  return (
    <div className="has-actionbar">
      <a className="back small" href="/remakes">{t.lang === "ar" ? "→" : "←"} {t("All remakes")}</a>
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <h1 dir="auto">{r.title}</h1>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small" title={t("Make this reel again in the same country: new plan, image, video and voice from the same original video. It goes on another page.")}
            onClick={async () => {
              if (!confirm(t("Make this reel again in {country}? Everything is made new (plan, image, video, voice), and it will be posted on another page.", { country: r.market.toUpperCase() }))) return;
              try { const d = await api<{ id: string }>(`/api/remakes/${r.id}/duplicate`, { method: "POST" }); window.location.href = `/remakes/${d.id}`; }
              catch (e: any) { alert(e.message); }
            }}>⧉ {t("Duplicate")}</button>
          <StageTag stage={stage} /><Badge status={r.status} />
        </div>
      </div>
      <TagsBar r={r} patch={patch} />
      {r.autopilot ? (
        <div className={`alert ${r.autopilot === "stopped" ? "warn" : r.autopilot === "done" ? "ok" : "run"} autobar`}>
          <span>🤖 <b>{t("Autopilot")}</b>: {t(r.autopilot === "waiting" ? "waiting in line" : r.autopilot === "running" ? "working" : r.autopilot === "done" ? "done" : "stopped")}{r.auto_note ? ` · ${r.auto_note}` : ""}</span>
          {r.autopilot === "stopped" && <button className="primary" onClick={() => patch({ autopilot: "resume" })}>{t("Resume")}</button>}
          {["waiting", "running"].includes(r.autopilot) && <button onClick={() => patch({ autopilot: "stop" })}>{t("Stop")}</button>}
        </div>
      ) : (!posts.length && <button className="link small" onClick={() => patch({ autopilot: "start" })}>🤖 {t("Let the Autopilot finish this reel")}</button>)}
      {r.same_video?.length > 0 && (
        <div className="alert warn">
          ⚠ <b>{t("This original video was already uploaded before")}:</b>
          <ul className="clean">{r.same_video.map((o: any) => (
            <li key={o.id} dir="auto">{o.title} · {o.owner} · {(MARKETS as any)[o.market]?.label || o.market} · {o.pages.length ? `${t("posted on")}: ${o.pages.join(", ")}` : t("not posted yet")}</li>
          ))}</ul>
        </div>
      )}

      <ol className="stepper">
        {steps.map((s, i) => (
          <li key={s.label} className={s.done ? "done" : i === now ? "now" : ""}>
            <span className="dot">{s.done ? "✓" : i + 1}</span><span>{t(s.label)}</span>
          </li>
        ))}
      </ol>

      {r.error && <div className="alert bad">{r.error}</div>}
      {msg && <div className="alert bad">{msg}</div>}
      {busy && (
        <div className="alert run">
          {r.jobs?.length ? r.jobs.map((j: any, i: number) => (
            <div key={j.type + i}><span className="spin" style={{ width: 11, height: 11, verticalAlign: -1 }} /> {t(STEP[j.type] || j.type)}: {j.status === "running" ? t("running for {time}", { time: fmt(since(j)) }) : t("waiting in line")}{j.error ? ` (${t("retrying")})` : ""}</div>
          )) : t("Working…")}
          <div className="small muted">{t("This page refreshes by itself. You can leave and come back.")}</div>
        </div>
      )}

      <div className="media-row">
        <div className="panel tile">
          <h3>1 · {t("Original")}</h3>
          {r.import_state === "pending" ? <div className="placeholder"><span><span className="spin" /> {t("Downloading the reel…")}</span></div>
            : <video className="media vert" src={r.source_url} controls preload="metadata" playsInline />}
          {r.source_link && <a className="small" dir="ltr" href={r.source_link} target="_blank" rel="noreferrer" style={{ marginTop: 6, wordBreak: "break-all" }}>🔗 {r.source_link}</a>}
          <div className="grid g2 tight" style={{ marginTop: 10 }}>
            <select value={r.market} onChange={(e) => patch({ market: e.target.value })} title={t("Country")}>{MARKET_KEYS.map((k) => <option key={k} value={k}>{MARKETS[k].flag} {MARKETS[k].label}</option>)}</select>
            <input type="number" min={3} max={30} placeholder={t("length s")} defaultValue={r.target_seconds || ""} onBlur={(e) => patch({ target_seconds: Number(e.target.value) || null })} />
          </div>
          <button style={{ marginTop: 8, width: "100%" }} disabled={busy} onClick={() => run("analyze")}>{p ? t("Re-plan with Claude") : t("Plan with Claude")}</button>
        </div>
        <div className="panel tile">
          <h3>2 · {t("Reference image")}</h3>
          {r.reference_url ? <img className="media vert" src={r.reference_url} alt="" /> : <div className="placeholder">{t("No image yet")}</div>}
          <div className="img-models" role="radiogroup" aria-label={t("Image model")}>
            {[{ id: "", label: t("Default"), maker: t("Settings"), note: "", priceUsd: 0 }, ...IMAGE_MODELS].map((m) => (
              <button key={m.id || "default"} type="button" role="radio" aria-checked={(imgModel ?? "") === m.id}
                className={`img-model${(imgModel ?? "") === m.id ? " on" : ""}`} disabled={busy} onClick={() => setImgModel(m.id)}>
                <b>{m.label}</b>
                <span className="muted small">{m.maker}{m.priceUsd ? ` · ~$${m.priceUsd.toFixed(m.priceUsd < 0.03 ? 3 : 2)}` : ""}</span>
                {m.note && <span className="img-model-note">{t(m.note)}</span>}
              </button>
            ))}
          </div>
          <button style={{ marginTop: 10, width: "100%" }} disabled={busy || !p} onClick={() => run("image", { imageModel: imgModel ?? "" })}>{r.reference_url ? t("Generate again") : t("Generate image")}</button>
          {p?.reference_image_prompt && <div className="copy-ref"><Copy text={p.reference_image_prompt} label={`📋 ${t("Copy the reference image prompt")}`} /></div>}
          <label className="upload-own">
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => e.target.files?.[0] && uploadRef(e.target.files[0])} />
            <span>⬆ {t("Upload my own image")}</span>
          </label>
        </div>
        <div className="panel tile">
          <h3>3 · {t("Video")}</h3>
          {r.video_url ? <video className="media vert" src={r.video_url} controls preload="metadata" playsInline /> : <div className="placeholder">{t("No video yet")}</div>}
          <button style={{ marginTop: 10, width: "100%" }} disabled={busy || !r.reference_url} onClick={() => run("video")}>{r.video_url ? t("Generate again") : t("Generate video")}</button>
          {r.video_url && <button className="link small" style={{ marginTop: 6 }} disabled={busy} onClick={() => run("review")}>{t("Check it with Claude")}</button>}
        </div>
        <div className="panel tile final">
          <h3>4 · {t("Final video (with voice)")}</h3>
          {r.final_url ? <video className="media vert" src={r.final_url} controls preload="metadata" playsInline /> : <div className="placeholder">{r.video_url ? t("Add the voice to get the final video") : t("Comes after the video")}</div>}
          {r.video_url && (
            <>
              <select style={{ marginTop: 10 }} value={r.narrator || r.default_voice || "Jessica"} onChange={(e) => patch({ narrator: e.target.value })} title={t("Voice")}>
                {(r.voices || []).map((v: any) => <option key={v.value} value={v.value}>🎙 {v.label}</option>)}
              </select>
              {r.final_sound && <p className="muted small" style={{ margin: "6px 0 0" }}>
                🎧 {t("In this video:")} {r.final_sound.music ? `🎵 ${r.final_sound.music}` : `🎵 ${t("no music")}`} · {r.final_sound.intro ? `✨ ${r.final_sound.intro}` : `✨ ${t("no start sound")}`}{r.final_sound.outro ? ` · 🔚 ${r.final_sound.outro}` : ""}
              </p>}
              {r.sound_default && (r.sound_default.music || r.sound_default.fx) && <div className="sound-opts">
                {r.sound_default.music && <label className="hook-opt"><input type="checkbox" checked={r.sound_music ?? r.sound_default.on} disabled={busy} onChange={(e) => rerender({ sound_music: e.target.checked })} /><span>🎵 {t("Background music")}</span></label>}
                {r.sound_default.fx && <label className="hook-opt"><input type="checkbox" checked={r.sound_fx ?? r.sound_default.on} disabled={busy} onChange={(e) => rerender({ sound_fx: e.target.checked })} /><span>✨ {t("Sound effect at the start and the end")}</span></label>}
              </div>}
              {r.viewer_admin && r.sound_default && !r.sound_default.music && !r.sound_default.fx && <p className="muted small" style={{ margin: "8px 0 0" }}>🎵 <a href="/settings">{t("Add music or a start sound in Settings")}</a></p>}
              {r.plan?.hook_in_video ? <span className="hook-opt" title={t("The video was planned to open on the finished dish for 3 seconds, then show the recipe.")}><span>🎯 {t("Stop-scroll hook is in the video (0-3 s)")}{r.plan.hook ? `: ${r.plan.hook}` : ""}</span></span> : <label className="hook-opt" title={t("The reel opens on the finished dish (its last 2 seconds), then plays the whole video. People decide in the first second.")}>
                <input type="checkbox" checked={r.hook_first !== false} disabled={busy} onChange={(e) => rerender({ hook_first: e.target.checked })} />
                <span>🔥 {t("Start with the finished dish (hook)")}</span>
              </label>}
              {r.voice_mode !== "in_model" && <label className="hook-opt" title={t("The voice opens with these words. Changing it makes the voice again.")}>
                <input type="checkbox" checked={!!r.stop_line} disabled={busy} onChange={async (e) => { await patch({ stop_line: e.target.checked }); if (r.plan) run("voice"); }} />
                <span>🛑 {t("The voice starts with \"Stop scrolling!\"")}</span>
              </label>}
              <div className="seg" role="group" aria-label={t("Captions")}>
                <button className={!r.captions ? "on" : ""} disabled={busy} onClick={() => rerender({ captions: false })}>{t("No captions")}</button>
                {(["top", "middle", "bottom"] as const).map((pos) => (
                  <button key={pos} className={r.captions && (r.captions_pos || "top") === pos ? "on" : ""} disabled={busy} onClick={() => rerender({ captions: true, captions_pos: pos })}>{t(pos === "top" ? "Top" : pos === "middle" ? "Middle" : "Bottom")}</button>
                ))}
              </div>
              <button style={{ marginTop: 8, width: "100%" }} disabled={busy} onClick={() => run("voice")}>{r.final_url ? t("Make the voice again") : t("Add the voice")}</button>
              {finalUrl && <a className="btn primary" style={{ marginTop: 8, width: "100%" }} href={`${finalUrl}?download`}>⬇ {t("Download MP4")}</a>}
            </>
          )}
        </div>
      </div>

      {r.video_url && (
        <div className="panel post">
          <h2>5 · {t("Post on Facebook")}</h2>
          <ol className="todo">
            <li>
              <b>{t("Publish the recipe on the website")}</b>
              <PublishBox r={r} busy={busy} run={run} siteId={siteId} setSiteId={setSiteId} />
            </li>
            <li>
              <div className="row between"><b>{t("Post the final video with this description")}</b>{r.reel_description && <Copy big text={r.reel_description} label={t("Copy description")} />}</div>
              {r.reel_description ? <DescriptionEditor r={r} onSaved={reload} />
                : <p className="muted small">{busy ? t("Being written…") : <button className="link" onClick={() => run("caption")}>{t("Write it now")}</button>}</p>}
            </li>
            <li>
              <b>{t("Mark on which Facebook page you posted it")}</b>
              <PostedOn r={r} onChange={reload} />
            </li>
            <li>
              <div className="row between"><b>{t("Right after, add this first comment (ingredients only)")}</b>{r.reel_comment && <Copy big text={r.reel_comment} label={t("Copy comment")} />}</div>
              {r.reel_comment && <pre dir="auto" className="pre box">{r.reel_comment}</pre>}
              {r.caption && !r.caption.quantities_from_source && <p className="small" style={{ color: "var(--warn)" }}>{t("Quantities are suggestions (no recipe was given). Check them before posting.")}</p>}
            </li>
            {r.reel_link_comment && (
              <li>
                <div className="row between"><b>{t("When the reel reaches 5K-10K views, add the link comment")}</b><Copy big text={r.reel_link_comment} label={t("Copy link comment")} /></div>
                <p className="muted small">{t("Post it only on reels that take off. Until then, no link.")}</p>
                <pre dir="auto" className="pre box">{r.reel_link_comment}</pre>
                {!p?.article_url && <p className="small" style={{ color: "var(--warn)" }}>{t("No website link yet: publish the recipe on the website (step 1) and the link is filled in here.")}</p>}
                {posts.map((x) => (
                  <label key={x.id} className="check">
                    <input type="checkbox" checked={!!x.link_posted_at} onChange={(e) => linkPosted(x.id, e.target.checked)} />
                    {t("Link comment posted on {page} (marks the reel as viral 🔥)", { page: x.page_name })}
                  </label>
                ))}
              </li>
            )}
          </ol>
          {r.reel_description && <button className="link small" disabled={busy} onClick={() => run("caption")}>{t("Write the Facebook text again")}</button>}
        </div>
      )}

      {r.review && (
        <div className="panel">
          <div className="row between"><h2>{t("Video check")}: {r.review.verdict}</h2>{r.review.trimmed_from && <span className="muted small">{t("First {s}s cut (background jump)", { s: r.review.trim_start_seconds })}</span>}</div>
          {r.review.issues.length === 0 ? <p className="muted">{t("No problems found.")}</p> : (
            <ol dir="auto">{r.review.issues.map((i: any, n: number) => <li key={n}><b>{i.time}</b> {i.problem} {i.fix && <span className="muted">→ {i.fix}</span>}</li>)}</ol>
          )}
          {r.review.verdict !== "good" && <button onClick={() => patch({ use_fixed_prompt: true })}>{t("Use the corrected video prompt")}</button>}
        </div>
      )}

      {p && (
        <details className="panel expert">
          <summary><h2>{t("Details: plan, prompts, recipe")}</h2><span className="muted small">{t("For checking or changing the prompts. Not needed to make a video.")}</span></summary>
          <div className="sub">
            <h3>{t("Plan")}</h3>
            <div className="kv" dir="auto">
              <div>{t("Dish")}</div><div>{p.dish}</div>
              <div>{t("Length")}</div><div>{p.original_seconds}s → {p.target_seconds}s</div>
              <div>{t("Hook")}</div><div>{p.hook}</div>
            </div>
            <table className="scenes" dir="auto"><tbody>
              {p.scene_map.map((s: any, i: number) => <tr key={i}><td className="muted nowrap">{s.start}-{s.end}s</td><td>{s.on_screen}</td><td className="muted">{s.state}</td></tr>)}
            </tbody></table>
          </div>
          <select style={{ maxWidth: 320, margin: "0 0 14px" }} value={r.voice_mode} onChange={(e) => patch({ voice_mode: e.target.value })}>
            <option value="in_model">{t("Voice inside the video model")}</option>
            <option value="elevenlabs">{t("Sounds only + ElevenLabs voice")}</option>
          </select>
          <p className="muted small">{t("Voice language")}: {marketDef(r.market).language}</p>
          <Block title={t("Secret (explained in the website recipe)")} text={p.secret} edit onSave={(v) => patch({ secret: v })} />
          <Block title={t("Reference image prompt")} text={p.reference_image_prompt} edit onSave={(v) => patch({ reference_image_prompt: v })} />
          <Block title={t("Video prompt")} text={p.video_prompt} edit onSave={(v) => patch({ video_prompt: v })} />
          <div className="sub">
            <div className="row between"><h3>{t("Voice script")} {p.voice_check?.ok ? <span className="chip page small" title={p.voice_check.fixed ? t("Claude rewrote it because the first one had errors") : ""}>✓ {t("Checked")}{p.voice_check.fixed ? ` · ${t("fixed")}` : ""}</span> : p.voice_check ? <span className="chip failed small">⚠ {t("Errors")}</span> : null}</h3><Copy text={p.voice_text} label={t("Copy full text")} /></div>
            {p.voice_check && !p.voice_check.ok && <div className="alert bad small">{(p.voice_check.problems || []).join(" ")}</div>}
            <table className="scenes" dir="auto"><tbody>
              {p.voice_script.map((v: any, i: number) => <tr key={i}><td className="muted nowrap">{v.start}-{v.end}s</td><td className="muted">{v.on_screen}</td><td>{v.text}</td></tr>)}
            </tbody></table>
            {p.voice_translation_en && <p className="muted small" style={{ marginTop: 8 }}>EN: {p.voice_translation_en}</p>}
          </div>
          <RecipeBox r={r} busy={busy} onSave={patch} onReplan={() => run("analyze")} />
          <div className="sub">
            <h3>{t("Article link (for the first comment)")}</h3>
            <input type="url" dir="ltr" placeholder="https://your-site.com/recipe-slug/" defaultValue={p.article_url || ""} onBlur={(e) => patch({ article_url: e.target.value.trim() })} />
          </div>
          {!p.website_recipe ? (
            <div className="sub">
              <div className="row between"><h3>{t("Website recipe")}</h3><button disabled={busy} onClick={() => run("recipe")}>{t("Write it now")}</button></div>
              <p className="muted">{r.jobs?.some((j: any) => j.type === "remake_recipe") ? t("Being written…") : t("Not written yet.")}</p>
            </div>
          ) : (
            <div className="sub">
              <div className="row between"><h3 dir="auto">{t("Website recipe")}: {p.website_recipe.title}</h3><Copy text={p.website_recipe.html} label={t("Copy HTML")} /></div>
              <div className="kv small" dir="auto" style={{ marginBottom: 12 }}>
                <div>{t("SEO title")}</div><div>{p.website_recipe.seo_title} <Copy text={p.website_recipe.seo_title} /></div>
                <div>Meta</div><div>{p.website_recipe.meta_description} <Copy text={p.website_recipe.meta_description} /></div>
                <div>Slug</div><div dir="ltr">{p.website_recipe.slug} <Copy text={p.website_recipe.slug} /></div>
              </div>
              <div dir="auto" style={{ maxHeight: 480, overflow: "auto", borderTop: "1px solid var(--line)", paddingTop: 10 }} dangerouslySetInnerHTML={{ __html: p.website_recipe.html }} />
              <p className="muted small">{t("Quantities and times are suggestions from the video, not a tested recipe. Check them before publishing.")}</p>
            </div>
          )}
          {!r.reel_description && <Block title={t("Facebook description (draft from the plan)")} text={r.facebook_text} />}
        </details>
      )}

      <button className="danger" style={{ marginTop: 12 }} onClick={async () => { if (confirm(t("Delete this remake and its files?"))) { await api(`/api/remakes/${id}`, { method: "DELETE" }); window.location.href = "/remakes"; } }}>{t("Delete remake")}</button>

      <div className="actionbar">
        <div className="ab-text">
          {busy ? <><span className="spin" /> {t(STEP[r.jobs?.[0]?.type] || "Working…")}</>
            : <span>{now >= 0 ? t("Step {n} of 5", { n: now + 1 }) + " · " + t(steps[now].label) : "✓ " + t("All done")}</span>}
        </div>
        {next && (next.href
          ? <a className="btn primary big" href={next.href}>⬇ {t(next.label)}</a>
          : <button className="primary big" disabled={busy} onClick={next.go}>{t(next.label)} {t.lang === "ar" ? "←" : "→"}</button>)}
      </div>
    </div>
  );
}

/** The reel description, editable before posting. Saved on the remake: To post and the Meta app use the edited text. */
function DescriptionEditor({ r, onSaved }: { r: any; onSaved: () => void }) {
  const t = useT();
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(r.reel_description as string);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (v: string) => {
    setBusy(true); setErr("");
    try { await postJson(`/api/remakes/${r.id}`, { reel_description: v }, "PATCH"); setEdit(false); onSaved(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  if (!edit) return (
    <>
      <pre dir="auto" className="pre box">{r.reel_description}</pre>
      <div className="row" style={{ gap: 12, marginTop: 6 }}>
        <button className="link small" onClick={() => { setText(r.reel_description); setEdit(true); }}>✏️ {t("Edit the description")}</button>
        {r.reel_description_edited && <><span className="muted small">✓ {t("edited by hand")}</span><button className="link small" disabled={busy} onClick={() => save("")}>↺ {t("Back to the written one")}</button></>}
      </div>
    </>
  );
  return (
    <div className="desc-edit">
      <textarea dir="auto" rows={Math.min(16, Math.max(6, text.split("\n").length + 2))} value={text} onChange={(e) => setText(e.target.value)} maxLength={2200} />
      <div className="row between" style={{ marginTop: 6 }}>
        <span className="muted small">{text.length} / 2200</span>
        <span className="row" style={{ gap: 8 }}>
          <button onClick={() => setEdit(false)} disabled={busy}>{t("Cancel")}</button>
          <button className="primary" onClick={() => save(text)} disabled={busy || !text.trim()}>{busy ? t("Saving…") : t("Save")}</button>
        </span>
      </div>
      {err && <p className="bad small">{err}</p>}
    </div>
  );
}
