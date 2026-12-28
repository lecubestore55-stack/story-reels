import { z } from "zod";

// The muse-video-remake skill, as the system prompt of the "brain" (Claude).
// Edit the wording here to change how every remake is planned.
export { MARKETS, market, type Market } from "./markets";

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

Voice script (target language): one script for the whole video, timed to the beats. Hook in 0-3s matching the hook shot (follow the original's idea in new words if subtitles show it), short narration of each step when it appears, and in the final 3-4 seconds a short line that makes people want the recipe (over the finished dish) + the CTA given (the full recipe is in the first comment). The CTA always comes at the END. Respect the word budget given.

The secret: pick ONE real, genuine tip (technique, ingredient, ratio, temperature, timing) that truly makes this recipe succeed and that the website recipe will explain. Never reveal it in the video, script or caption; only tease it. Rotate tease wording ("one small step makes all the difference", "the trick is NOT what you think", "without one step it always cracks"...).

Facebook (target language, no emoji, simple): title, 1-2 sentences repeating the tease without revealing it + one question, main ingredients without quantities (use local names the market expects, e.g. Polish "twaróg sernikowy", "masa krówkowa"), CTA line, 5-7 hashtags for the target country. Also a short comment_tease question (target language) for the first comment.

Keep every field short and to the point (the website recipe is written later, separately).

Original recipe: when the user gives the recipe (pasted caption/description and/or text read from the recipe website), it is the source of truth. Use its exact ingredients and quantities in the website recipe and in the Facebook ingredients, follow its method in the scene map and the voice, and pick the secret from it when it has one. Never invent different quantities; only fill gaps the source leaves, and say so in the website recipe.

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
 "facebook": {"title": string, "body": string, "ingredients": [string], "cta": string, "hashtags": [string], "comment_tease": string}
}`;

export const REMAKE_REVIEW_SYSTEM = `You check an AI-generated food video against its plan. You receive the plan (scene map + video prompt) and frames of the GENERATED video in time order, plus frames of its first half second. Check: every beat present and in order; state chain correct (nothing whole after crushing, melted when it should be, coverage complete, no magic appearances or skipped steps); dish, container, hands and background identical through the whole clip; background jump in the first frames; no text or watermark; finished food shown at the end. If the plan opens with a stop-scroll hook (finished dish 0-3s, then "Cut, back to the beginning"), that one planned hard cut at about 3s is correct, not an error: check instead that the hook really moves (a cut, pull, pour, crack or drip, never a still plate) and that the last seconds show the same finished dish as the start. Be concrete and short. Then write a corrected full video prompt that fixes the problems (stronger state/coverage/texture wording, simpler beats where something failed, expanded Avoid line). Keep the same Audio line style as the plan.

Reply with ONLY one JSON object:
{
 "verdict": "good" | "fixable" | "regenerate",
 "issues": [{"time": string, "problem": string, "fix": string}],
 "first_frames_jump": boolean,
 "trim_start_seconds": number,
 "fixed_video_prompt": string
}`;

const num = z.coerce.number();
export const WebsiteRecipeSchema = z.object({
  title: z.string(),
  seo_title: z.string(),
  meta_description: z.string(),
  slug: z.string(),
  html: z.string(),
});

export const REMAKE_RECIPE_SYSTEM = `You write the full recipe article for a food website, in the target language, from a remake plan and the original recipe (when given, it is the source of truth: same ingredients and quantities). Simple HTML only (h2, h3, p, ul, ol, li, strong). Include: short appetizing intro, ingredients with quantities (grouped if the recipe has parts), numbered steps, prep/cook/chill/total times, servings, a section that clearly explains THE SECRET (given in the plan), tips, storage, 3-4 FAQ. If quantities are not from a given recipe, say they are suggestions. Plus SEO title, meta description (max 155 characters), URL slug.
Reply in EXACTLY this format (NOT JSON), nothing before or after:
TITLE: <title>
SEO_TITLE: <seo title>
META: <meta description>
SLUG: <url-slug>
===HTML===
<the whole article HTML, to the end>
===END===`;

/** Reads the recipe reply (header lines + HTML). A JSON reply still works. Throws if a part is missing or cut. */
export function parseRecipeReply(text: string) {
  const t = String(text || "").replace(/^```[a-z]*\n?|```\s*$/gim, "").trim();
  if (t.startsWith("{")) { try { return WebsiteRecipeSchema.parse(JSON.parse(t)); } catch { /* not JSON: read the format below */ } }
  const line = (k: string) => (t.match(new RegExp(`^\\s*${k}\\s*:\\s*(.+)$`, "mi"))?.[1] || "").trim();
  const i = t.indexOf("===HTML===");
  if (i < 0) throw new Error("the ===HTML=== line is missing");
  const end = t.indexOf("===END===", i);
  if (end < 0) throw new Error("the article was cut before ===END=== (too long?)");
  const html = t.slice(i + 10, end).trim();
  if (html.length < 300 || !/<(ol|ul)\b/i.test(html)) throw new Error("the article HTML has no ingredient or step list");
  const title = line("TITLE");
  return WebsiteRecipeSchema.parse({
    title, seo_title: line("SEO_TITLE") || title, meta_description: line("META").slice(0, 160),
    slug: (line("SLUG") || title).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80),
    html,
  });
}
/**
 * Stop-scroll hook (on by default): the video OPENS on the finished dish from the reference image with one strong action
 * for 3 seconds, then cuts to the start of the recipe, and ends on the finished dish again. Added to the plan request.
 */
export const STOP_SCROLL_HOOK = `STOP-SCROLL HOOK (most important, it overrides the rules above where they differ). People decide in the first second; a reel that opens on raw ingredients gets no views.
- The REFERENCE IMAGE is the FINISHED DISH at its most appetizing: macro close-up hero shot, the dish filling most of the frame, rich color, glossy/crispy/gooey textures, natural window light, the same counter/background the recipe will be made on. It shows the exact state at second 0 of the hook action (e.g. knife resting on top, spoon above the glaze, fork in the first piece). Still no text, no logo, no watermark, no collage.
- The video prompt starts with: "Vertical 9:16, <N> seconds. Keep the exact background, counter, lighting and camera framing from the reference image. The first 3 seconds are a hook on the finished dish, then ONE hard cut to the start of the recipe on the same counter. Authentic smartphone video, natural daylight, realistic hands only."
- 0-3s HOOK: ONE dramatic, satisfying action on the finished dish of the reference image, in slow motion, macro close-up, slow camera push-in, with a strong ASMR sound. Pick the best one for this dish: knife slicing through to reveal the inside (layers, gooey or molten center), cheese or chocolate pull stretching high, thick glaze or sauce poured and dripping down the sides, spoon cracking a crust or caramel top, fork lifting a piece with a long drip, a crunchy bite. Never a static shot, never a slow pan over a still plate.
- 3s: "Cut, back to the beginning:" then the recipe steps from the raw ingredients (state chain rules above), compressed to fit.
- The LAST 2-3 seconds: the finished dish again, looking exactly like the reference image (same dish, container, garnish), held on its most appetizing moment. This closes the loop.
- In "hook", say in a few words which hook action you chose. In scene_map, the first beat is the hook (0-3s).
- Voice script 0-3s: a stop-scroll line over the hook, short and punchy in the target language (surprise, curiosity, or a bold promise: "Only 3 ingredients and THIS is the result", "Stop scrolling: you need this for Christmas", "I'll never make it any other way"). Never start with "Today I'm making" or the dish name alone. Then narrate the steps from 3s, and end with the CTA (full recipe in the first comment) as usual.
- Avoid line: add static first frame, slow start, no movement at the start, still image.`;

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
  website_recipe: WebsiteRecipeSchema.optional(),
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

// After the video is generated: the short Facebook description and the first comment with the ingredients.
export const REMAKE_CAPTION_SYSTEM = `You write the Facebook Reel text for a food page. Target language and market are given. You receive the remake plan (dish, secret, scene map, voice) and the original recipe when available.

Write:
- description: a SHORT reel description, 2 or 3 short sentences, NO emoji, simple words: what it is and why it's irresistible, end with one question that invites comments.
- cta: one line pointing to the ingredients in the first comment, e.g. "All the ingredients are in the first comment!" / Polish "Wszystkie składniki w pierwszym komentarzu!" (target language with its normal accents). The first comment has only the ingredients; the recipe link is added later, so never promise a link or the full recipe in the description.
- hashtags: 5 to 7 hashtags for the target country, no emoji.
- comment_tease: one short line that leads to the full recipe, for the link comment (target language), e.g. "Want to make it tonight?" / "Save it for the weekend!".
- ingredients_title: "Ingredients" in the target language.
- ingredient_groups: the full ingredient list with quantities, grouped like the recipe (e.g. "For the crust", "For the filling"; one group with an empty title if there are no parts). Use the ORIGINAL recipe's exact quantities when given. When no recipe is given, use realistic suggested quantities and set quantities_from_source to false.
- quantities_from_source: true only if the quantities come from the given recipe.

Reply with ONLY one JSON object:
{"description": string, "cta": string, "hashtags": [string], "comment_tease": string, "ingredients_title": string, "ingredient_groups": [{"title": string, "items": [string]}], "quantities_from_source": boolean}`;

export const RemakeCaptionSchema = z.object({
  description: z.string(),
  cta: z.string(),
  hashtags: z.array(z.string()).default([]),
  comment_tease: z.string(),
  ingredients_title: z.string().default("Ingredients"),
  ingredient_groups: z.array(z.object({ title: z.string().default(""), items: z.array(z.string()) })).min(1),
  quantities_from_source: z.coerce.boolean().default(false),
});
export type RemakeCaption = z.infer<typeof RemakeCaptionSchema>;

/** Writes only the voice-over when the plan came back without one. */
export const VOICE_SCRIPT_SYSTEM = `You write the voice-over of a short vertical food reel (Facebook), read by ElevenLabs over a video that has no voice.
Write in the TARGET LANGUAGE given, as a native speaker would: warm, simple, spoken, short sentences.
- Respect the word budget (about 2.5 words per second of video). Never longer.
- Start with a hook in the first 2 seconds that matches the first shot.
- Then name each step when it appears on screen, following the scene map times.
- End with a short line that makes people want the recipe and the CTA given (the full recipe is in the first comment), landing on the final shot.
- No emojis, no hashtags, no stage directions, no quotes around lines.
Return JSON only: {"voice_script": [{"start": number, "end": number, "on_screen": string, "text": string}], "voice_text": string}
voice_text is all the lines joined, exactly what ElevenLabs reads. Times are seconds on the new video.`;

export const VoiceScriptSchema = z.object({
  voice_script: z.array(z.object({ start: num, end: num, on_screen: z.string().default(""), text: z.string() })).default([]),
  voice_text: z.string().default(""),
});
