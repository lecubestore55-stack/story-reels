// Checks the voice-over script before any video is made: a bad script (stage directions like "(ASMR only, no voice)",
// wrong language, far too short or long, no CTA at the end) would give a bad reel, above all on the Autopilot.
import type { MarketDef as Market } from "./markets";

const STAGE = /\basmr\b|\bno (voice|narration|speech|talking)\b|\bvoice[- ]?over\b|\bnarrator\b|\[[^\]]*\]/i;
const EN_WORDS = new Set(["the", "and", "with", "you", "your", "this", "it's", "is", "of", "to", "in", "on", "for", "just", "then", "it", "that", "secret's"]);
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
const words = (s: string) => norm(s).split(" ").filter(Boolean);

export interface VoiceLine { start: number; end: number; on_screen?: string; text: string }

/** The problems of a voice script, in plain words for the model and the user ([] = good). */
export function voiceProblems(lines: VoiceLine[] | undefined, text: string | undefined, m: Market, seconds: number, opts: { mustStart?: string | null } = {}): string[] {
  const out: string[] = [];
  const ls = (lines || []).filter((l) => l && typeof l.text === "string");
  const full = String(text || ls.map((l) => l.text).join(" ")).replace(/\s+/g, " ").trim();
  if (!full) return ["The voice script is empty."];
  ls.forEach((l, i) => {
    const t = l.text.trim();
    if (/^[([{].*[)\]}]$/.test(t) || STAGE.test(t)) out.push(`Line ${i + 1} (${l.start}-${l.end}s) is a stage direction, not words to read: "${t.slice(0, 60)}". Every line must be spoken text.`);
  });
  if (/^[([{].*[)\]}]$/.test(full) || (!ls.length && STAGE.test(full))) out.push(`The text is a stage direction ("${full.slice(0, 60)}"), not spoken words.`);
  const w = words(full);
  const budget = Math.max(8, Math.round(seconds * m.wordsPerSecond));
  if (w.length < Math.max(6, Math.round(budget * 0.45))) out.push(`Too short: ${w.length} words for a ${Math.round(seconds)} s video (about ${budget} words expected).`);
  if (w.length > Math.ceil(budget * 1.35)) out.push(`Too long: ${w.length} words for a ${Math.round(seconds)} s video (at most about ${budget}).`);
  // Language: a Polish/French… script full of English words is wrong (and the reverse for English pages).
  if (m.code !== "en") {
    const en = w.filter((x) => EN_WORDS.has(x)).length;
    if (w.length >= 6 && en / w.length > 0.15) out.push(`Not written in ${m.language}: it looks like English.`);
  } else {
    const nonAscii = (full.match(/[^\x00-\x7F’'“”—–…]/g) || []).length;
    if (nonAscii / full.length > 0.08) out.push("Not written in English.");
  }
  // The CTA closes the voice (secret in the first comment).
  const cta = words(m.cta).filter((x) => x.length > 2);
  const tail = new Set(words(ls.length ? ls.slice(-2).map((l) => l.text).join(" ") : full.split(/\s+/).slice(-14).join(" ")));
  if (cta.length && cta.filter((x) => tail.has(x)).length < Math.ceil(cta.length * 0.6)) out.push(`The end must be the CTA "${m.cta}" (or very close to it).`);
  // Chosen hook: the voice opens with the exact words ("Stop scrolling!").
  if (opts.mustStart) {
    const want = words(opts.mustStart), first = words(full).slice(0, want.length + 1);
    if (want.some((x) => !first.includes(x))) out.push(`The voice must START with exactly "${opts.mustStart}" (first words of the first line).`);
  }
  // Timing: lines inside the video, in order.
  if (ls.some((l) => !(Number(l.end) > Number(l.start)))) out.push("Some lines have an end time before their start.");
  if (ls.length && Math.max(...ls.map((l) => Number(l.end) || 0)) > seconds + 1.5) out.push(`Lines go past the end of the video (${Math.round(seconds)} s).`);
  return [...new Set(out)];
}
