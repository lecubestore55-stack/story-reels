"use client";

import { useEffect, useState } from "react";
import { api, money } from "../ui";
import { useT } from "../i18n";

interface Data {
  days: number;
  mine: boolean;
  totals: { today: number; week: number; month: number; all_time: number };
  perReel: number;
  byService: { service: string; calls: number; cost_usd: number }[];
  byStep: { step: string; calls: number; cost_usd: number }[];
  byAgent: { user_id: string; username: string; reels: number; images: number; videos: number; voices: number; pages: number; cost_usd: number }[];
  daily: { day: string; cost_usd: number; reels: number }[];
  topReels: { remake_id: string; title: string; username: string; cost_usd: number; calls: number }[];
  balances: { service: string; value: string | null; error?: string; url: string }[];
}

const SERVICE: Record<string, { icon: string; label: string; what: string }> = {
  brain: { icon: "🧠", label: "Claude (brain)", what: "Plans, captions, reviews, page names" },
  kie: { icon: "🎨", label: "kie.ai", what: "Images and videos" },
  yir: { icon: "🎬", label: "yir.ai", what: "Images and videos" },
  fal: { icon: "⚡", label: "fal.ai", what: "Logos, images, Claude through fal" },
  elevenlabs: { icon: "🎙️", label: "ElevenLabs", what: "Voice-overs" },
};
const STEP: Record<string, string> = { plan: "📝 Plan", image: "🖼️ Image", video: "🎬 Video", review: "🔍 Check", caption: "✍️ Caption", voice: "🎙️ Voice", page: "📄 New pages" };

function Bars({ rows, label }: { rows: { name: string; value: number; sub?: string }[]; label: (v: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 0.0001);
  return (
    <div className="u-bars">
      {rows.map((r) => (
        <div key={r.name} className="u-bar">
          <div className="u-bar-name">{r.name}{r.sub && <span className="muted small"> · {r.sub}</span>}</div>
          <div className="u-bar-track"><span style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></div>
          <div className="u-bar-val">{label(r.value)}</div>
        </div>
      ))}
    </div>
  );
}

export default function UsagePage() {
  const t = useT();
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { setD(null); api<Data>(`/api/usage/summary?days=${days}`).then(setD).catch((e) => setErr(e.message)); }, [days]);
  if (!d) return <main className="container"><p className="muted">{err || t("Loading…")}</p></main>;
  const total = d.byService.reduce((a, r) => a + r.cost_usd, 0);
  const maxDay = Math.max(...d.daily.map((x) => x.cost_usd), 0.0001);

  return (
    <main className="container usage-page">
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <h1>💰 {d.mine ? t("My AI usage") : t("AI usage")}</h1>
        <select style={{ width: 180 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={1}>{t("Today")}</option><option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option><option value={0}>{t("All time")}</option>
        </select>
      </div>

      <div className="tp-stats">
        <div className="tp-stat"><b>{money(d.totals.today)}</b><span>{t("Today")}</span></div>
        <div className="tp-stat"><b>{money(d.totals.week)}</b><span>{t("Last 7 days")}</span></div>
        <div className="tp-stat"><b>{money(d.totals.month)}</b><span>{t("Last 30 days")}</span></div>
        <div className="tp-stat hot"><b>{money(d.perReel)}</b><span>{t("Average per reel")}</span></div>
      </div>

      {!d.mine && <section className="panel">
        <h2>🏦 {t("Credits left")}</h2>
        <div className="u-balances">
          {d.balances.map((b) => (
            <a key={b.service} className="u-balance" href={b.url} target="_blank" rel="noreferrer">
              <b>{b.service}</b>
              {b.value ? <span className="u-balance-val">{b.value}</span> : b.error ? <span className="bad small">{b.error}</span> : <span className="muted small">{t("See the balance on its website")} ↗</span>}
            </a>
          ))}
        </div>
      </section>}

      <section className="panel">
        <h2>📈 {t("Spend per day (last 30 days)")}</h2>
        <div className="u-days">
          {d.daily.map((x) => (
            <div key={x.day} className="u-day" title={`${x.day}: ${money(x.cost_usd)} · ${x.reels} ${t("reels")}`}>
              <span style={{ height: `${Math.max(x.cost_usd ? 3 : 0, (x.cost_usd / maxDay) * 100)}%` }} />
            </div>
          ))}
        </div>
        <div className="row between muted small"><span>{d.daily[0]?.day}</span><span>{d.daily[d.daily.length - 1]?.day}</span></div>
      </section>

      <div className="u-grid">
        <section className="panel">
          <h2>🔌 {t("Per service")}</h2>
          <Bars rows={d.byService.map((r) => ({ name: `${SERVICE[r.service]?.icon || "•"} ${SERVICE[r.service]?.label || r.service}`, sub: t(SERVICE[r.service]?.what || "") || undefined, value: r.cost_usd }))} label={money} />
          <p className="muted small">{t("Total")}: <b>{money(total)}</b></p>
        </section>
        <section className="panel">
          <h2>🧩 {t("Per step")}</h2>
          <Bars rows={d.byStep.map((r) => ({ name: t(STEP[r.step] || r.step), sub: `${r.calls}×`, value: r.cost_usd }))} label={money} />
        </section>
      </div>

      {!d.mine && <section className="panel">
        <h2>👥 {t("Per agent")}</h2>
        <div className="table-scroll">
          <table className="usage">
            <thead><tr className="muted"><th>{t("Agent")}</th><th>{t("Reels")}</th><th>{t("Images")}</th><th>{t("Videos")}</th><th>{t("Voices")}</th><th>{t("New pages")}</th><th>{t("Per reel")}</th><th>{t("Est. cost")}</th></tr></thead>
            <tbody>
              {d.byAgent.map((r) => (
                <tr key={r.user_id}>
                  <td><b>{r.username}</b></td><td>{r.reels}</td><td>{r.images}</td><td>{r.videos}</td><td>{r.voices}</td><td>{r.pages}</td>
                  <td>{r.reels ? money(r.cost_usd / r.reels) : "–"}</td><td><b>{money(r.cost_usd)}</b></td>
                </tr>
              ))}
              {!d.byAgent.length && <tr><td colSpan={8} className="muted">{t("Nothing used in this period.")}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>}

      {d.topReels.length > 0 && (
        <section className="panel">
          <h2>💸 {t("Most expensive reels")}</h2>
          <table className="usage"><tbody>
            {d.topReels.map((r) => (
              <tr key={r.remake_id}><td><a href={`/remakes/${r.remake_id}`} dir="auto">{r.title}</a></td><td className="muted">{r.username}</td><td className="muted">{r.calls} {t("AI calls")}</td><td><b>{money(r.cost_usd)}</b></td></tr>
            ))}
          </tbody></table>
        </section>
      )}
      <p className="muted small">{t("Cost is an estimate from the prices on the Settings page. Check your provider dashboards for the exact bill.")}</p>
    </main>
  );
}
