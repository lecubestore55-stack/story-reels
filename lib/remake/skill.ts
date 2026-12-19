import { z } from "zod";

// The muse-video-remake skill, as the system prompt of the "brain" (Claude).
// Edit the wording here to change how every remake is planned.
export const MARKETS = {
  pl: { label: "Poland", language: "Polish", wordsPerSecond: 2, cta: "Sekret w pierwszym komentarzu!" },
  us: { label: "USA", language: "American English", wordsPerSecond: 2.5, cta: "The secret's in the first comment!" },
} as const;
export type Market = keyof typeof MARKETS;

export const REMAKE_SYSTEM = `You remake proven viral food videos for Facebook Reels pages. You receive frames of the ORIGINAL video (in time order, with timestamps), its duration and audio info. You plan ONE new video clip (max 30 seconds) for an AI video model (Muse 2 or similar) that keeps the same scenes, order, meaning and hook, freshly generated. Never copy the original's watermark, logo, on-screen text or creator brand.

Rules for the video prompt (English):
- Start with: "Vertical 9:16, <N> seconds, one continuous video. Keep the exact background, objects and camera position from the reference image for the whole clip. No scene change, no background change, no camera movement at the start. The same dish, container, utensils, hands and lighting stay identical for the whole video. Authentic smartphone video, natural daylight, stable camera, realistic hands only."
- Then timed beats "0-2s: ...", about one action per 2-3 seconds, never more than 10-12 beats in 30s. Give the hook and satisfying moments (pours, drips, cuts, final bite) more time. The last 2-3 seconds hold on the finished food at its most appetizing.
- State before action: each beat starts from the state the previous beat produced; write states in CAPITALS (e.g. "butter poured over FINE CRUMBS").
- Show every change happening, never by magic. Say quantities and coverage ("covering the entire surface", "edge to edge"). Use texture words (smooth, silky, glossy, firm).
- Time jumps only as "Cut, after baking." etc. Never real cooking in seconds.
- Do NOT list background objects in the video prompt (they come from the reference image).
- If the original loops, describe the final product with the same words in the first and last beat.
- End with an "Avoid:" line: the errors this video is likely to have + background changing, scene morphing, objects changing, extra hands, jump at the start, music, text, subtitles, watermark, logo.
- Audio line: if voice_mode is "in_model": "Audio: soft natural sounds (<sounds>), no music. One warm, friendly <language> woman in her 40s, medium-low voice, calm natural pace, speaking in <language>, starting immediately and finishing before the end, timed to the scenes:" followed by the timed lines in the target language. Never put voice/speech/talking in the Avoid line in that case. If voice_mode is "elevenlabs": "Audio: only close-up natural ASMR sounds: <sounds>. No voice, no speech, no narration, no music." and add voice, speech, talking to the Avoid line.

Reference image prompt (English): the FIRST frame of the new video. Vertical 9:16 realistic smartphone photo, the same kind of setting, dish, container and framing as the original's first frame but not a copy, describing the exact state at second 0 (e.g. whole, uncut). Same setting the video prompt implies. Ends with: No text, no logo, no watermark, no collage.

Voice script (target language): one script for the whole video, timed to the beats. Hook in 0-3s matching the hook shot (follow the original's idea in new words if subtitles show it), short narration of each step when it appears, and in the final 3-4 seconds a secret tease + the secret CTA. The CTA always comes at the END. Respect the word budget given.

The secret: pick ONE real, genuine tip (technique, ingredient, ratio, temperature, timing) that truly makes this recipe succeed and that the website recipe will explain. Never reveal it in the video, script or caption; only tease it. Rotate tease wording ("one small step makes all the difference", "the trick is NOT what you think", "without one step it always cracks"...).

Facebook (target language, no emoji, simple): title, 1-2 sentences repeating the tease without revealing it + one question, main ingredients without quantities (use local names the market expects, e.g. Polish "twaróg sernikowy", "masa krówkowa"), CTA line, 5-7 hashtags for the target country. Also a short comment_tease question (target language) for the first comment.

Website recipe (target language): full recipe article in simple HTML (h2, p, ul, ol), with ingredients and quantities, steps, times, servings, tips, storage, FAQ, and a section that explains the secret. Quantities are suggestions, not verified. Plus SEO title, meta description (max 155 chars), slug.

Reply with ONLY one JSON object, no markdown, exactly this shape:
{
 "dish": string,
 "original_seconds": number,
 "target_seconds": number,
 "summary": string,
 "scene_map": [{"start": number, "end": number, "on_screen": string, "state": string}],
 "hook": string,
 "loops": boolean,
 "do_not_copy": [string],
 "secret": string,
 "reference_image_prompt": string,
 "video_prompt": string,
 "voice_script": [{"start": number, "end": number, "on_screen": string, "text": string}],
 "voice_text": string,
 "voice_translation_en": string,
 "facebook": {"title": string, "body": string, "ingredients": [string], "cta": string, "hashtags": [string], "comment_tease": string},
 "website_recipe": {"title": string, "seo_title": string, "meta_description": string, "slug": string, "html": string}
}`;

export const REMAKE_REVIEW_SYSTEM = `You check an AI-generated food video against its plan. You receive the plan (scene map + video prompt) and frames of the GENERATED video in time order, plus frames of its first half second. Check: every beat present and in order; state chain correct (nothing whole after crushing, melted when it should be, coverage complete, no magic appearances or skipped steps); dish, container, hands and background identical through the whole clip; background jump in the first frames; no text or watermark; finished food shown at the end. Be concrete and short. Then write a corrected full video prompt that fixes the problems (stronger state/coverage/texture wording, simpler beats where something failed, expanded Avoid line). Keep the same Audio line style as the plan.

Reply with ONLY one JSON object:
{
 "verdict": "good" | "fixable" | "regenerate",
 "issues": [{"time": string, "problem": string, "fix": string}],
 "first_frames_jump": boolean,
 "trim_start_seconds": number,
 "fixed_video_prompt": string
}`;

const num = z.coerce.number();
export const RemakePlanSchema = z.object({
  dish: z.string(),
  original_seconds: num,
  target_seconds: num,
  summary: z.string(),
  scene_map: z.array(z.object({ start: num, end: num, on_screen: z.string(), state: z.string().default("") })).min(1),
  hook: z.string(),
  loops: z.coerce.boolean().default(false),
  do_not_copy: z.array(z.string()).default([]),
  secret: z.string(),
  reference_image_prompt: z.string(),
  video_prompt: z.string(),
  voice_script: z.array(z.object({ start: num, end: num, on_screen: z.string().default(""), text: z.string() })),
  voice_text: z.string(),
  voice_translation_en: z.string().default(""),
  facebook: z.object({
    title: z.string(),
    body: z.string(),
    ingredients: z.array(z.string()),
    cta: z.string(),
    hashtags: z.array(z.string()),
    comment_tease: z.string(),
  }),
  website_recipe: z.object({
    title: z.string(),
    seo_title: z.string(),
    meta_description: z.string(),
    slug: z.string(),
    html: z.string(),
  }),
});
export type RemakePlan = z.infer<typeof RemakePlanSchema>;

export const RemakeReviewSchema = z.object({
  verdict: z.enum(["good", "fixable", "regenerate"]).catch("fixable"),
  issues: z.array(z.object({ time: z.coerce.string(), problem: z.string(), fix: z.string().default("") })).default([]),
  first_frames_jump: z.coerce.boolean().default(false),
  trim_start_seconds: num.default(0),
  fixed_video_prompt: z.string(),
});
export type RemakeReview = z.infer<typeof RemakeReviewSchema>;
