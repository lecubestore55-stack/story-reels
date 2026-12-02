"use client";

import { use, useEffect, useState } from "react";
import { groupShots, DEFAULT_SETTINGS, IMAGE_TIERS, LOOKS, MARKETS, VIDEO_MODELS, recommendTiming, estimateVideoCost, normalizeSettings, type ProjectSettings } from "@/lib/config";
import type { Analysis } from "@/lib/types";
import { Badge, api, money, postJson, usePolling } from "../../ui";

interface RefDetail {
  id: string;
  title: string;
  status: string;
  error: string | null;
  notes: string | null;
  kind?: "story" | "recipe";
  video_url: string;
  analysis: Analysis | null;
  projects: { id: string; title: string; status: string; error: string | null; cost_usd: string; final_url: string | null; logline: string | null }[];
}

const RUNNING = new Set(["uploaded", "analyzing", "writing", "characters", "frames", "clips", "rendering"]);

export default function ReferencePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, reload } = usePolling<RefDetail>(
    `/api/references/${id}`,
    (d) => RUNNING.has(d.status) || d.projects.some((p) => RUNNING.has(p.status)),
  );
  const [settings, setSettings] = useState<ProjectSettings>(DEFAULT_SETTINGS);
  const [flowMax, setFlowMax] = useState(15); // Gemini Omni 1.2 Flash: up to 15 s per video; Veo 3.1: 8 s
  // Recipe reels: voice-over ("recipe in the first comment") and music on by default.
  const kindLoaded = data?.kind;
  useEffect(() => {
    if (kindLoaded === "recipe") setSettings((x) => ({ ...x, narration: true, autoMusic: true, subtitles: true }));
  }, [kindLoaded]);
  const [autoTiming, setAutoTiming] = useState(true);
  const shots = data?.analysis?.shots;
  // Match the reference's rhythm automatically (re-computed when the video model changes).
  useEffect(() => {
    if (!autoTiming) return;
    const rec = recommendTiming(shots, settings.videoModel);
    if (rec) setSettings((old) => ({ ...old, ...rec }));
  }, [autoTiming, shots?.duration, shots?.count, settings.videoModel]);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  if (error) return <div className="alert bad">{error}</div>;
  if (!data) return <p className="muted">Loading…</p>;
  const a = data.analysis;
  const recipe = data.kind === "recipe";
  const s = normalizeSettings({ ...settings, kind: recipe ? "recipe" : "story" });
  const model = VIDEO_MODELS[s.videoModel];
  const set = (patch: Partial<ProjectSettings>) => setSettings((old) => ({ ...old, ...patch }));

  async function create(flow = false) {
    setBusy(true);
    setMsg("");
    try {
      // Google Flow plan: same story/shots, but nothing is generated here (autoRun off); the guide opens on the project.
      // Flow makes ≤ 8 s per video: group the reference's shots into clips of ≤ 8 s (each clip = several timed cuts).
      const segs = flow && shots?.durations?.length ? groupShots(shots.durations, flowMax) : null;
      const flowSettings = segs
        ? { ...s, autoRun: false, segments: segs, sceneCount: segs.length, matchShots: false, clipSeconds: flowMax, shotSeconds: 0 }
        : { ...s, autoRun: false };
      const res = await postJson("/api/projects", { referenceId: id, settings: flow ? flowSettings : s, count: flow ? 1 : count });
      if (res.ids.length === 1) window.location.href = `/projects/${res.ids[0]}${flow ? "?flow=1" : ""}`;
      else {
        await reload();
        setBusy(false);
      }
    } catch (e: any) {
      setMsg(e.message);
      setBusy(false);
    }
  }

  return (
    <>
      <p className="small">{recipe ? <a href="/recipes">← All recipe reels</a> : <a href="/">← All proven stories</a>}</p>
      <div className="row between">
        <h1>{data.title}</h1>
        <div className="row">
          <Badge status={data.status} />
          {(data.status === "failed" || data.status === "ready") && (
            <button onClick={() => api(`/api/references/${id}/analyze`, { method: "POST" }).then(reload)}>Re-analyze</button>
          )}
          <button
            className="danger"
            onClick={async () => {
              if (!confirm("Delete this reference and all reels made from it?")) return;
              await api(`/api/references/${id}`, { method: "DELETE" });
              window.location.href = recipe ? "/recipes" : "/";
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {data.error && <div className="alert bad">Analysis failed: {data.error}</div>}

      <div className="cols" style={{ marginTop: 14 }}>
        <div>
          <video className="media vert" src={data.video_url} controls preload="metadata" />
          {data.notes && <p className="muted small" style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{data.notes}</p>}
        </div>

        <div>
          <div className="panel">
            <h2>Why it works</h2>
            {!a && data.status !== "failed" && <p className="muted"><span className="spin" /> Gemini is watching the video…</p>}
            {!a && data.status === "failed" && <p className="muted">Analysis failed. Press Re-analyze to try again.</p>}
            {a && (
              <>
                <p>{a.summary}</p>
                <div className="kv" style={{ margin: "12px 0" }}>
                  <div>Pattern</div><div>{a.emotional_pattern}</div>
                  <div>Hook</div><div>{a.hook}</div>
                  <div>Twist</div><div>{a.twist}</div>
                  <div>Genre</div><div>{a.genre}</div>
                  <div>Length</div><div>{Math.round(a.duration_seconds)} s</div>
                  <div>Style</div><div>{a.visual_style}</div>
                  <div>Audio</div><div>{a.audio}</div>
                </div>
                <h3>Why it went viral</h3>
                <ul className="clean">{a.why_viral.map((w, i) => <li key={i}>{w}</li>)}</ul>
                <details style={{ marginTop: 10 }}>
                  <summary className="muted small">Beat by beat</summary>
                  <ul className="clean small" style={{ marginTop: 6 }}>
                    {a.beats.map((b, i) => (
                      <li key={i}>
                        <b>{b.start.toFixed(0)}–{b.end.toFixed(0)}s</b> {b.action} <span className="muted">({b.camera}; {b.emotion})</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </div>

          <div className="panel">
            <h2>{recipe ? "Make recipe reels in this style" : "Make new original reels from this"}</h2>
            <p className="muted small">
              {recipe
                ? "Claude plans close-up satisfying shots of YOUR dish (write the recipe below), the dish photo keeps it identical in every shot, and the end card sends people to the recipe."
                : "Claude keeps only the emotional pattern and invents new characters, setting, conflict and twist. Each reel gets its own different story."}
            </p>
            {recipe && (
              <div className="field" style={{ marginTop: 12 }}>
                <label>Mode</label>
                <select value={s.storyMode} onChange={(e) => set({ storyMode: e.target.value as any })}>
                  <option value="original">New reel: my own recipe in this style</option>
                  <option value="remake">Remake: same recipe and same shots, new hands, kitchen and dishes (+ sound effects, voice-over if the reference has one)</option>
                </select>
                {s.storyMode === "remake" && (
                  <p className="muted small" style={{ marginTop: 6 }}>
                    One scene per shot of the reference. Use the &quot;Match it automatically&quot; button below so the number of scenes and the
                    shot length follow the reference. The narration (if any) is rewritten in {s.language}.
                  </p>
                )}
              </div>
            )}
            {recipe && s.storyMode !== "remake" && (
              <div className="field" style={{ marginTop: 12 }}>
                <label>Recipe to show (from your blog): name + what it looks like inside. Leave empty and Claude picks a different dish.</label>
                <textarea value={settings.instructions} onChange={(e) => set({ instructions: e.target.value })}
                  placeholder="e.g. Tiramisu in a glass dish: ladyfingers soaked in coffee, thick mascarpone cream, cocoa on top" />
              </div>
            )}
            {!recipe && <>
            <div className="field" style={{ marginTop: 12 }}>
              <label>Story mode</label>
              <select value={s.storyMode} onChange={(e) => set({ storyMode: e.target.value as any })}>
                <option value="original">New original story: same emotion, new plot, characters and twist</option>
                <option value="remake">Remake: same story and dialogue, new characters and new look</option>
              </select>
              {s.storyMode === "remake" && (
                <p className="small" style={{ color: "var(--warn)", marginTop: 6 }}>
                  Remake keeps the competitor&apos;s plot and dialogue and changes only the visuals. Facebook may treat close copies as
                  unoriginal (less reach / no monetization), so consider rewording the dialogue in the story editor.
                  Violence in the reference is replaced with non-contact action.
                </p>
              )}
            </div>
            <div className="field">
              <label>Drama level</label>
              <select value={s.drama} onChange={(e) => set({ drama: e.target.value as any })}>
                <option value="safe">Safe: no physical conflict (best for monetization)</option>
                <option value="strong">Strong drama: slaps/pushes between adults, danger to kids only implied</option>
              </select>
              {s.drama === "strong" && (
                <p className="small" style={{ color: "var(--warn)", marginTop: 6 }}>
                  Like the competitor: the threat is shown without the child (empty stroller, child out of frame), and the child
                  appears only when safe. Physical action between adults can limit ads on some reels.
                </p>
              )}
            </div>
            </>}
            {shots && (
              <div className="alert ok small" style={{ marginBottom: 12 }}>
                <b>Reference rhythm:</b> {shots.duration}s, {shots.count} shot{shots.count === 1 ? "" : "s"} (≈{shots.avg}s each).{" "}
                <label className="check" style={{ display: "inline-flex", margin: "0 0 0 8px" }}>
                  <input type="checkbox" checked={autoTiming} onChange={(e) => setAutoTiming(e.target.checked)} />
                  Match it automatically
                </label>
                {autoTiming && (
                  <span className="muted"> → {s.matchShots && shots?.durations
                    ? `${s.sceneCount} scenes, one per shot of the reference, each cut to the same length (${shots.durations.map((d: number) => d.toFixed(1)).join("s, ")}s)`
                    : `${s.sceneCount} clips × ${s.clipSeconds}s${s.shotSeconds ? `, ${s.shotSeconds}s shown per shot` : ""}`} with {VIDEO_MODELS[s.videoModel].label.split(" —")[0]}.</span>
                )}
              </div>
            )}
            <div className="grid g3">
              <div className="field">
                <label>Video model</label>
                <select value={s.videoModel} onChange={(e) => set({ videoModel: e.target.value as any })}>
                  {Object.values(VIDEO_MODELS).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Image model</label>
                <select value={s.imageTier} onChange={(e) => set({ imageTier: e.target.value as any })}>
                  {Object.values(IMAGE_TIERS).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Image look</label>
                <select value={s.look} onChange={(e) => set({ look: e.target.value as any })}>
                  {Object.entries(LOOKS).map(([id, l]) => <option key={id} value={id}>{l.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Scenes (clips)</label>
                <input type="number" min={1} max={16} value={settings.sceneCount} onChange={(e) => { setAutoTiming(false); set({ sceneCount: Number(e.target.value), matchShots: false }); }} />
              </div>
              <div className="field">
                <label>Seconds per clip ({model.minSeconds}–{model.maxSeconds})</label>
                <input type="number" min={model.minSeconds} max={model.maxSeconds} value={settings.clipSeconds} onChange={(e) => { setAutoTiming(false); set({ clipSeconds: Number(e.target.value) }); }} />
              </div>
              <div className="field">
                <label>Shot length in final video (fast cuts)</label>
                <select value={String(s.shotSeconds)} onChange={(e) => { setAutoTiming(false); set({ shotSeconds: Number(e.target.value), matchShots: false }); }}>
                  <option value="0">Whole clip ({s.clipSeconds}s)</option>
                  {[1.5, 2, 2.5, 3].filter((v) => v < s.clipSeconds).map((v) => <option key={v} value={v}>{v}s per shot (trim)</option>)}
                </select>
              </div>
              <div className="field">
                <label>Market (country &amp; language)</label>
                <select
                  value={MARKETS.find((m) => m.country === s.country && m.language === s.language)?.id ?? "custom"}
                  onChange={(e) => {
                    const m = MARKETS.find((x) => x.id === e.target.value);
                    if (m) set({ country: m.country, language: m.language });
                    else set({ country: "", language: s.language });
                  }}
                >
                  {MARKETS.map((m) => <option key={m.id} value={m.id}>{m.flag} {m.country} — {m.language}</option>)}
                  <option value="custom">✏️ Other…</option>
                </select>
                {!MARKETS.some((m) => m.country === s.country && m.language === s.language) && (
                  <div className="row" style={{ marginTop: 6, flexWrap: "nowrap" }}>
                    <input type="text" placeholder="Country" value={settings.country} onChange={(e) => set({ country: e.target.value })} />
                    <input type="text" placeholder="Language" value={settings.language} onChange={(e) => set({ language: e.target.value })} />
                  </div>
                )}
                <span className="muted small">Hook, dialogue, subtitles and end card in this language; names, homes and people adapted to the country.</span>
              </div>
              <div className="field">
                <label>How many different reels</label>
                <input type="number" min={1} max={5} value={count} onChange={(e) => setCount(Number(e.target.value))} />
              </div>
              <div>
                {model.supportsAudio
                  ? <label className="check"><input type="checkbox" checked={settings.audio} onChange={(e) => set({ audio: e.target.checked })} /> AI sound (ambience, short lines)</label>
                  : <p className="muted small">This model makes silent clips — add music on the final step.</p>}
                {recipe && (
                  <>
                    <label className="check"><input type="checkbox" checked={settings.narration} onChange={(e) => set({ narration: e.target.checked })} /> Voice-over (ends with “recipe in the first comment”)</label>
                    <label className="check"><input type="checkbox" checked={settings.autoMusic} onChange={(e) => set({ autoMusic: e.target.checked })} /> Background music</label>
                  </>
                )}
                <label className="check"><input type="checkbox" checked={settings.hookText} onChange={(e) => set({ hookText: e.target.checked })} /> Hook text on top</label>
                <label className="check"><input type="checkbox" checked={s.subtitles} onChange={(e) => set({ subtitles: e.target.checked })} /> Subtitles (dialogue)</label>
                <label className="check"><input type="checkbox" checked={s.endCard} onChange={(e) => set({ endCard: e.target.checked })} /> Cliffhanger card at the end → website</label>
                <label className="check"><input type="checkbox" checked={settings.autoRun} onChange={(e) => set({ autoRun: e.target.checked })} /> Run all steps without review</label>
              </div>
            </div>
            {!recipe && <div className="field">
              <label>Direction for the writer (optional): audience, country, tone, things to avoid</label>
              <textarea value={settings.instructions} onChange={(e) => set({ instructions: e.target.value })} placeholder="e.g. US audience, older characters, ending must feel rewarding, no police" />
            </div>}
            {msg && <div className="alert bad">{msg}</div>}
            <div className="row">
              <button className="primary" disabled={busy || data.status === "failed"} onClick={() => create()}>
                {busy ? "Creating…" : recipe ? (s.storyMode === "remake" ? `Make ${count} recipe remake${count === 1 ? "" : "s"}` : `Make ${count} recipe reel${count === 1 ? "" : "s"}`) : s.storyMode === "remake" ? `Make ${count} remake${count === 1 ? "" : "s"}` : `Write ${count} new stor${count === 1 ? "y" : "ies"}`}
              </button>
              <button disabled={busy || data.status === "failed"} onClick={() => create(true)} title="Get every prompt and step to make the images and videos yourself in Google Flow (Gemini Omni / Veo) with your Google AI plan">
                🎬 Plan it for Google Flow
              </button>
              <select style={{ width: "auto" }} value={flowMax} onChange={(e) => setFlowMax(Number(e.target.value))} title="Longest video your Flow model makes">
                <option value={15}>Flow: Omni 1.2 (up to 15 s)</option>
                <option value={10}>Flow: up to 10 s</option>
                <option value={8}>Flow: Veo 3.1 / older Omni (8 s)</option>
              </select>
              {shots?.durations?.length ? (
                <span className="muted small">
                  → {groupShots(shots.durations, flowMax).length} video{groupShots(shots.durations, flowMax).length === 1 ? "" : "s"} in Flow ({groupShots(shots.durations, flowMax).map((g) => g.reduce((x, y) => x + y, 0).toFixed(1) + " s").join(" + ")})
                </span>
              ) : null}
              <span className="muted small">
                Writing is nearly free. Video for one reel: about {money(estimateVideoCost(s))} ({s.sceneCount} clips × {s.clipSeconds}s generated{s.shotSeconds > 0 && s.shotSeconds < s.clipSeconds ? `, ${s.shotSeconds}s shown each → ${Math.round(s.sceneCount * s.shotSeconds)}s reel` : ""}), charged only when you generate.
              </span>
            </div>
          </div>

          <div className="panel">
            <h2>Reels from this story ({data.projects.length})</h2>
            {data.projects.length === 0 && <p className="muted">None yet.</p>}
            <div className="grid g3">
              {data.projects.map((p) => (
                <div className="card" key={p.id}>
                  {p.final_url ? <video className="media vert" src={p.final_url} preload="metadata" muted /> : <div className="placeholder">No video yet</div>}
                  <a className="title" href={`/projects/${p.id}`}>{p.title}</a>
                  {p.logline && <p className="muted small">{p.logline}</p>}
                  <div className="row between"><Badge status={p.status} /><span className="muted small">{money(p.cost_usd)}</span></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
