import { one, q } from "../db";
import type { RemakeCaption, RemakePlan, RemakeReview, Market } from "./skill";
import type { ProviderTask } from "../ai/gen";

export interface RemakeRow {
  id: string;
  title: string;
  source_path: string;
  notes: string | null;
  market: Market;
  target_seconds: number | null;
  voice_mode: "in_model" | "elevenlabs";
  status: string;
  error: string | null;
  plan: RemakePlan | null;
  reference_path: string | null;
  video_path: string | null;
  review: (RemakeReview & { trimmed_from?: string }) | null;
  video_attempt: number;
  image_attempt: number;
  provider_task: (ProviderTask & { attempt: number }) | null;
  owner_id: string;
  recipe_text: string | null;
  recipe_url: string | null;
  recipe_source: { text?: string; error?: string; url?: string } | null;
  caption: RemakeCaption | null;
  narrator: string | null;
  voice_path: string | null;
  final_path: string | null;
  captions: boolean;
  captions_pos: "top" | "middle" | "bottom";
  hook_first: boolean;
  stop_line: boolean;
  sound_music: boolean | null;
  sound_fx: boolean | null;
  final_sound: { music: string | null; intro: string | null; outro: string | null } | null;
  skipped: boolean;
  tags: string[];
  autopilot: "waiting" | "running" | "done" | "stopped" | null;
  auto_note: string | null;
  auto_tries: Record<string, number>;
  auto_started_at: string | null;
  source_url: string | null;
  image_model: string | null;
  import_state: "pending" | "done" | "failed" | null;
  source_hash: string | null;
  wp: { siteId: string; postId: number | null; link: string | null; status: string | null; mediaId: number | null; mediaPath: string | null; at: string; state?: "queued" | "done" | "error"; error?: string; pokedAt?: string } | null;
  voice_words: { words: { text: string; start: number; end: number }[]; timed: boolean } | null;
  created_at: string;
}

export async function getRemake(id: string): Promise<RemakeRow> {
  const r = await one<RemakeRow>(`SELECT * FROM remakes WHERE id=$1`, [id]);
  if (!r) throw new Error(`Remake ${id} not found`);
  return r;
}

export async function setRemake(id: string, fields: Record<string, unknown>) {
  const keys = Object.keys(fields);
  const sets = keys.map((k, i) => `${k}=$${i + 2}`).join(", ");
  const values = keys.map((k) => {
    const v = fields[k];
    return v !== null && typeof v === "object" ? JSON.stringify(v) : v;
  });
  await q(`UPDATE remakes SET ${sets}, updated_at=now() WHERE id=$1`, [id, ...values]);
}
