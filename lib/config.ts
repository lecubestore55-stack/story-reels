// Central place for API keys, model IDs and prices. Every model ID can be overridden in .env,
// so when fal or Google ship a new version you change one line, not the code.

export const config = {
  dataDir: process.env.DATA_DIR || "./data",
  falKey: process.env.FAL_KEY || "",
  beatApiKey: process.env.BEATAPI_API_KEY || "",
  geminiKey: process.env.GEMINI_API_KEY || "",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.8-flash",
  // Tried in order when the main model is busy (503) or not available for your key.
  geminiFallbackModels: (process.env.GEMINI_FALLBACK_MODELS || "")
    .split(",").map((m) => m.trim()).filter(Boolean),
  claudeModel: process.env.CLAUDE_MODEL || "claude-sonnet-5-5",
  // Used when GEMINI_API_KEY / ANTHROPIC_API_KEY are empty: everything goes through fal.ai.
  falLlmEndpoint: process.env.FAL_LLM_ENDPOINT || "openrouter/router",
  falLlmModel: process.env.FAL_LLM_MODEL || "anthropic/claude-sonnet-5",
  falVideoLlmEndpoint: process.env.FAL_VIDEO_LLM_ENDPOINT || "openrouter/router/video",
  falVideoLlmModel: process.env.FAL_VIDEO_LLM_MODEL || "google/gemini-3.8-flash",
  fontFile: process.env.FONT_FILE || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  workerConcurrency: Number(process.env.WORKER_CONCURRENCY || 2),
};

// ---------------------------------------------------------------- images
export type ImageTierId = "nano-pro" | "standard" | "gpt-image" | "flux2-pro" | "seedream" | "seedream-pro" | "lite";
export type Aspect = "9:16" | "3:4";

export interface ImageTier {
  id: ImageTierId;
  label: string;
  textToImage: string;   // used for character photos and scenes with nobody in them
  edit: string;          // used for scenes, with the character photos as references
  priceUsd: number;      // approximate, only for the cost counter
  /** Each model family names its size fields differently. */
  buildInput: (a: { prompt: string; aspect: Aspect; imageUrls?: string[] }) => Record<string, unknown>;
}

const SEEDREAM_SIZE: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1440, height: 2560 },
  "3:4": { width: 1920, height: 2560 },
};

// Seedream 5.0 Pro is billed $0.0675 up to 1536x1536 pixels of area, so stay just under it.
const SEEDREAM_PRO_SIZE: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1152, height: 2048 },
  "3:4": { width: 1296, height: 1728 },
};

// FLUX.2 is billed per megapixel: ~1.3 MP keeps it cheap and still above Veo's 720p minimum.
const FLUX_SIZE: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 864, height: 1536 },
  "3:4": { width: 960, height: 1280 },
};

const nanoInput: ImageTier["buildInput"] = ({ prompt, aspect, imageUrls }) => ({
  prompt, aspect_ratio: aspect, num_images: 1, output_format: "png",
  ...(imageUrls?.length ? { image_urls: imageUrls } : {}),
});

export const IMAGE_TIERS: Record<ImageTierId, ImageTier> = {
  "nano-pro": {
    id: "nano-pro",
    label: "Nano Banana Pro — most realistic skin & faces ($0.15/image)",
    textToImage: process.env.FAL_NANO_PRO_T2I || "fal-ai/nano-banana-pro",
    edit: process.env.FAL_NANO_PRO_EDIT || "fal-ai/nano-banana-pro/edit",
    priceUsd: Number(process.env.FAL_NANO_PRO_PRICE_USD || 0.15),
    buildInput: ({ prompt, aspect, imageUrls }) => ({
      prompt, aspect_ratio: aspect, resolution: "2K", num_images: 1, output_format: "png",
      ...(imageUrls?.length ? { image_urls: imageUrls } : {}),
    }),
  },
  "gpt-image": {
    id: "gpt-image",
    label: "GPT Image 2.5 (OpenAI) — natural light & textures (~$0.10/image)",
    textToImage: process.env.FAL_GPT_IMAGE_T2I || "openai/gpt-image-2.5/flare/text-to-image",
    edit: process.env.FAL_GPT_IMAGE_EDIT || "openai/gpt-image-2.5/flare/edit",
    priceUsd: Number(process.env.FAL_GPT_IMAGE_PRICE_USD || 0.1),
    buildInput: ({ prompt, aspect, imageUrls }) => ({
      prompt,
      image_size: aspect === "9:16" ? { width: 1024, height: 1792 } : { width: 1152, height: 1536 },
      quality: process.env.FAL_GPT_IMAGE_QUALITY || "high",
      output_format: "png",
      ...(imageUrls?.length ? { image_urls: imageUrls } : {}),
    }),
  },
  "flux2-pro": {
    id: "flux2-pro",
    label: "FLUX.2 Pro — realistic places/objects, permissive filter (~$0.05/image)",
    textToImage: process.env.FAL_FLUX2_T2I || "fal-ai/flux-2-pro",
    edit: process.env.FAL_FLUX2_EDIT || "fal-ai/flux-2-pro/edit",
    priceUsd: Number(process.env.FAL_FLUX2_PRICE_USD || 0.05),
    buildInput: ({ prompt, aspect, imageUrls }) => ({
      prompt,
      image_size: FLUX_SIZE[aspect],
      output_format: "png",
      // 1 = strictest, 5 = most permissive: dramatic (non-graphic) scenes get blocked less often.
      safety_tolerance: process.env.FAL_FLUX2_SAFETY || "5",
      ...(imageUrls?.length ? { image_urls: imageUrls.slice(-8) } : {}),
    }),
  },
  seedream: {
    id: "seedream",
    label: "Seedream 5.0 Lite — cheapest, realistic ($0.035/image)",
    textToImage: process.env.FAL_SEEDREAM_T2I || "fal-ai/bytedance/seedream/v5/lite/text-to-image",
    edit: process.env.FAL_SEEDREAM_EDIT || "fal-ai/bytedance/seedream/v5/lite/edit",
    priceUsd: Number(process.env.FAL_SEEDREAM_PRICE_USD || 0.035),
    buildInput: ({ prompt, aspect, imageUrls }) => ({
      prompt, image_size: SEEDREAM_SIZE[aspect], num_images: 1, output_format: "png",
      ...(imageUrls?.length ? { image_urls: imageUrls } : {}),
    }),
  },
  "seedream-pro": {
    id: "seedream-pro",
    label: "Seedream 5.0 Pro — best realism (~$0.07/image)",
    textToImage: process.env.FAL_SEEDREAM_PRO_T2I || "bytedance/seedream/v5/pro/text-to-image",
    edit: process.env.FAL_SEEDREAM_PRO_EDIT || "bytedance/seedream/v5/pro/edit",
    priceUsd: Number(process.env.FAL_SEEDREAM_PRO_PRICE_USD || 0.075),
    buildInput: ({ prompt, aspect, imageUrls }) => ({
      prompt, image_size: SEEDREAM_PRO_SIZE[aspect], num_images: 1, output_format: "png",
      ...(imageUrls?.length ? { image_urls: imageUrls } : {}),
    }),
  },
  standard: {
    id: "standard",
    label: "Nano Banana 2 — very realistic people, best value (~$0.08/image)",
    textToImage: process.env.FAL_IMAGE_MODEL || "fal-ai/nano-banana-2",
    edit: process.env.FAL_IMAGE_EDIT_MODEL || "fal-ai/nano-banana-2/edit",
    priceUsd: Number(process.env.FAL_IMAGE_PRICE_USD || 0.08),
    buildInput: nanoInput,
  },
  lite: {
    id: "lite",
    label: "Nano Banana Lite — 1K images (~$0.05/image)",
    // The lite edit endpoint also works with no reference images, so it covers both jobs.
    textToImage: process.env.FAL_IMAGE_LITE_MODEL || "google/nano-banana-lite/edit",
    edit: process.env.FAL_IMAGE_LITE_MODEL || "google/nano-banana-lite/edit",
    priceUsd: Number(process.env.FAL_IMAGE_LITE_PRICE_USD || 0.05),
    buildInput: nanoInput,
  },
};

// ---------------------------------------------------------------- video
export type VideoModelId = "veo3.1-lite" | "kling-2.5-turbo" | "kling-v3-turbo" | "kling-v3-pro" | "veo3.1" | "seedance-2-fast" | "happy-horse" | "magi-2" | "omni-flash-360" | "omni-flash-720" | "omni-flash-1080" | "omni-flash-4k" | "fal-omni-360" | "fal-omni-720" | "fal-omni-1080" | "fal-omni-4k";

export interface VideoModel {
  id: VideoModelId;
  label: string;
  endpoint: string;
  minSeconds: number;
  maxSeconds: number;
  supportsAudio: boolean;
  /** Snap a requested clip length to what the model accepts. */
  snapSeconds: (s: number) => number;
  buildInput: (a: { prompt: string; imageUrl: string; seconds: number; audio: boolean; negative?: string }) => Record<string, unknown>;
  pricePerSecond: (audio: boolean) => number;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const veoSeconds = (s: number) => (s <= 5 ? 4 : s <= 7 ? 6 : 8);
const NEG = "blur, distort, low quality, text, subtitles, watermark, extra fingers";

// Gemini Omni 1.2 Flash through the Gemini API (GEMINI_API_KEY, billing on). Not the Flow subscription.
const omni = (id: VideoModelId, resolution: string, price: number, label: string): VideoModel => ({
  id,
  label,
  endpoint: "omni:gemini-omni-1.2-flash",
  minSeconds: 3,
  maxSeconds: 15,
  supportsAudio: true,
  snapSeconds: (s) => clamp(s, 3, 15),
  buildInput: ({ prompt, imageUrl, seconds }) => ({
    model: "gemini-omni-1.2-flash",
    prompt: `The attached image is the exact first frame of the video: start on it with the same people, place, framing and light. ${prompt}`.slice(0, 6000),
    images: [imageUrl],
    duration: clamp(seconds, 3, 15),
    resolution,
  }),
  pricePerSecond: () => price,
});

// Same Gemini Omni 1.2 Flash, but through fal.ai (paid from the FAL_KEY balance, no Google billing needed).
const falOmni = (id: VideoModelId, resolution: string, price: number, label: string): VideoModel => ({
  id,
  label,
  endpoint: "google/gemini-omni-flash/v1.2/image-to-video",
  minSeconds: 3,
  maxSeconds: 15,
  supportsAudio: true,
  snapSeconds: (s) => clamp(s, 3, 15),
  buildInput: ({ prompt, imageUrl, seconds }) => ({
    prompt: prompt.slice(0, 6000),
    image_url: imageUrl,
    duration: clamp(seconds, 3, 15),
    aspect_ratio: "9:16",
    resolution,
  }),
  pricePerSecond: () => price,
});

// Prices are fal.ai list prices per second of output (720p) at the time of writing.
export const VIDEO_MODELS: Record<VideoModelId, VideoModel> = {
  "fal-omni-720": falOmni("fal-omni-720", "720p", 0.0819, "Gemini Omni 1.2 Flash 720p (fal) — up to 15 s, sound ($0.082/s)"),
  "fal-omni-1080": falOmni("fal-omni-1080", "1080p", 0.1229, "Gemini Omni 1.2 Flash 1080p (fal) — sharper ($0.123/s)"),
  "fal-omni-4k": falOmni("fal-omni-4k", "4k", 0.2457, "Gemini Omni 1.2 Flash 4K (fal) — best detail ($0.246/s)"),
  "fal-omni-360": falOmni("fal-omni-360", "360p", 0.0273, "Gemini Omni 1.2 Flash 360p (fal) — cheap test ($0.027/s)"),
  "omni-flash-720": omni("omni-flash-720", "720p", 0.07, "Gemini Omni 1.2 Flash 720p (Google API) — up to 15 s, sound ($0.07/s)"),
  "omni-flash-1080": omni("omni-flash-1080", "1080p", 0.104, "Gemini Omni 1.2 Flash 1080p (Google API) — sharper ($0.104/s)"),
  "omni-flash-4k": omni("omni-flash-4k", "4k", 0.209, "Gemini Omni 1.2 Flash 4K (Google API) — best detail ($0.209/s)"),
  "omni-flash-360": omni("omni-flash-360", "360p", 0.023, "Gemini Omni 1.2 Flash 360p (Google API) — cheap test ($0.023/s)"),
  "magi-2": {
    id: "magi-2",
    label: "MAGI-2 (BeatAPI) — #1 image-to-video, 1080p + sound ($0.088/s)",
    endpoint: "beatapi:magi-2",
    minSeconds: 4,
    maxSeconds: 30,
    supportsAudio: true,
    snapSeconds: (s) => Math.min(30, Math.max(4, Math.round(s))),
    // MAGI-2 returns 16:9 by default even from a vertical start frame, so ask for 9:16 explicitly
    // (lib/ai/beatapi.ts falls back to reference mode if the API refuses aspect_ratio with a first frame).
    buildInput: ({ prompt, imageUrl, seconds, audio }) => ({
      model: "magi-2",
      prompt: prompt.slice(0, 5000),
      images: [imageUrl],
      aspect_ratio: "9:16",
      duration: Math.min(30, Math.max(4, Math.round(seconds))),
      resolution: "1080p",
      generate_audio: audio,
    }),
    pricePerSecond: () => 0.088,
  },
  "happy-horse": {
    id: "happy-horse",
    label: "Happy Horse 1.0 — top quality, sound always on ($0.14/s)",
    endpoint: process.env.FAL_HAPPY_HORSE_ENDPOINT || "alibaba/happy-horse/image-to-video",
    minSeconds: 3,
    maxSeconds: 15,
    supportsAudio: true,
    snapSeconds: (s) => Math.min(15, Math.max(3, Math.round(s))),
    buildInput: ({ prompt, imageUrl, seconds }) => ({
      image_url: imageUrl,
      prompt: prompt.slice(0, 2500),
      duration: Math.min(15, Math.max(3, Math.round(seconds))),
      resolution: "720p",
    }),
    pricePerSecond: () => 0.14,
  },
  "seedance-2-fast": {
    id: "seedance-2-fast",
    label: "Seedance 2.0 Fast — best physics, hands & food, with sound ($0.24/s)",
    endpoint: process.env.FAL_SEEDANCE_ENDPOINT || "bytedance/seedance-2.0/fast/image-to-video",
    minSeconds: 4,
    maxSeconds: 15,
    supportsAudio: true,
    snapSeconds: (s) => Math.min(15, Math.max(4, Math.round(s))),
    buildInput: ({ prompt, imageUrl, seconds, audio }) => ({
      image_url: imageUrl,
      prompt,
      duration: String(Math.min(15, Math.max(4, Math.round(seconds)))),
      aspect_ratio: "9:16",
      resolution: "720p",
      generate_audio: audio,
    }),
    pricePerSecond: () => 0.2419,
  },
  "veo3.1-lite": {
    id: "veo3.1-lite",
    label: "Veo 3.1 Lite — cheapest with sound ($0.05/s, $0.03/s silent)",
    endpoint: process.env.FAL_VEO_LITE_ENDPOINT || "fal-ai/veo3.1/lite/image-to-video",
    minSeconds: 4,
    maxSeconds: 8,
    supportsAudio: true,
    snapSeconds: veoSeconds,
    buildInput: ({ prompt, imageUrl, seconds, audio, negative }) => ({
      image_url: imageUrl,
      prompt,
      duration: `${veoSeconds(seconds)}s`,
      aspect_ratio: "9:16",
      resolution: "720p",
      generate_audio: audio,
      negative_prompt: negative || NEG,
    }),
    pricePerSecond: (audio) => (audio ? 0.05 : 0.03),
  },
  "kling-2.5-turbo": {
    id: "kling-2.5-turbo",
    label: "Kling 2.5 Turbo Pro — good motion, no sound ($0.07/s)",
    endpoint: process.env.FAL_KLING25_ENDPOINT || "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
    minSeconds: 5,
    maxSeconds: 10,
    supportsAudio: false,
    snapSeconds: (s) => (s <= 7 ? 5 : 10),
    buildInput: ({ prompt, imageUrl, seconds, negative }) => ({
      image_url: imageUrl,
      prompt,
      duration: seconds <= 7 ? "5" : "10",
      negative_prompt: negative || NEG,
    }),
    pricePerSecond: () => 0.07,
  },
  "kling-v3-turbo": {
    id: "kling-v3-turbo",
    label: "Kling 3 Turbo — people + sound ($0.112/s)",
    endpoint: process.env.FAL_KLING3_TURBO_ENDPOINT || "fal-ai/kling-video/v3/turbo/standard/image-to-video",
    minSeconds: 3,
    maxSeconds: 15,
    supportsAudio: true,
    snapSeconds: (s) => clamp(s, 3, 15),
    buildInput: ({ prompt, imageUrl, seconds }) => ({
      image_url: imageUrl,
      prompt,
      duration: String(clamp(seconds, 3, 15)),
    }),
    pricePerSecond: () => 0.112,
  },
  "kling-v3-pro": {
    id: "kling-v3-pro",
    label: "Kling 3 Pro — premium people ($0.168/s, $0.112/s silent)",
    endpoint: process.env.FAL_KLING_ENDPOINT || "fal-ai/kling-video/v3/pro/image-to-video",
    minSeconds: 3,
    maxSeconds: 15,
    supportsAudio: true,
    snapSeconds: (s) => clamp(s, 3, 15),
    buildInput: ({ prompt, imageUrl, seconds, audio, negative }) => ({
      start_image_url: imageUrl,
      prompt,
      duration: String(clamp(seconds, 3, 15)),
      generate_audio: audio,
      negative_prompt: negative || NEG,
    }),
    pricePerSecond: (audio) => (audio ? 0.168 : 0.112),
  },
  "veo3.1": {
    id: "veo3.1",
    label: "Veo 3.1 — premium cinematic ($0.40/s, $0.20/s silent)",
    endpoint: process.env.FAL_VEO_ENDPOINT || "fal-ai/veo3.1/image-to-video",
    minSeconds: 4,
    maxSeconds: 8,
    supportsAudio: true,
    snapSeconds: veoSeconds,
    buildInput: ({ prompt, imageUrl, seconds, audio, negative }) => ({
      image_url: imageUrl,
      prompt,
      duration: `${veoSeconds(seconds)}s`,
      aspect_ratio: "9:16",
      resolution: "720p",
      generate_audio: audio,
      negative_prompt: negative || "text, subtitles, watermark, blur",
    }),
    pricePerSecond: (audio) => (audio ? 0.4 : 0.2),
  },
};

export interface ProjectSettings {
  videoModel: VideoModelId;
  imageTier: ImageTierId;
  sceneCount: number;      // number of clips
  shotSeconds: number;     // 0 = use whole clip; otherwise keep only the first N seconds of each clip (fast cuts)
  matchShots: boolean;     // one scene per reference shot, each generated long enough and cut to that shot's exact length
  clipSeconds: number;     // seconds per clip
  audio: boolean;          // model-generated sound (ambience, sfx, short lines)
  hookText: boolean;       // burn the hook text at the top of the reel
  subtitles: boolean;      // burn each scene's dialogue as subtitles
  endCard: boolean;        // curiosity card over the last seconds, pointing to the full story
  autoRun: boolean;        // run every step without stopping for review
  segments: number[][] | null; // Google Flow plan: reference shots grouped into clips of ≤ maxSegment s (one clip = several cuts)
  narration: boolean;      // write a voice-over and read it with ElevenLabs over the whole reel
  autoMusic: boolean;      // generate background music for the reel (ElevenLabs Music) when none is uploaded
  language: string;        // language of the hook text and any dialogue
  country: string;         // target market: names, homes, clothes and situations are adapted to it ("" = no adaptation)
  instructions: string;    // extra direction for the writer (audience, country, tone…)
  kind: ReelKind;          // story reel or recipe reel (comes from the reference)
  storyMode: StoryMode;    // original = new story with the same emotion; remake = same story, new look
  drama: DramaLevel;       // safe = no physical conflict; strong = slaps/pushes between adults, kids only implied in danger
  look: LookId;            // photographic style added to every image prompt
  narrator: string;        // ElevenLabs voice for the recipe voice-over ("" = Jessica)
  voice: VoiceMode;        // how dialogue is spoken: auto | native (video model speaks) | dub (TTS + lip sync)
}

/**
 * Video models only speak English well (Kling 3 also Spanish/Chinese/Japanese/Korean). For any other
 * language we "dub": the clip is made silent, an ElevenLabs voice says the line in the right language,
 * and a lip-sync model moves the speaker's mouth to that audio.
 */
export type ReelKind = "story" | "recipe";
export type VoiceMode = "auto" | "native" | "dub";
export const TTS_ENDPOINT = "fal-ai/elevenlabs/tts/eleven-v3";
export const TTS_PRICE_PER_CHAR = 0.0001; // $0.10 per 1000 characters
// sync lipsync-2: much better mouths than 1.9 (teeth, natural shapes). 1.9 stays as a cheap fallback.
export const LIPSYNC_ENDPOINT = "fal-ai/sync-lipsync/v2";
export const LIPSYNC_MODEL = "lipsync-2";
export const LIPSYNC_PRICE_PER_SECOND = 3 / 60;
export const LIPSYNC_FALLBACK = "fal-ai/sync-lipsync";
// Demucs splits the video model's soundtrack: we drop its (English) voice and keep slaps, steps, doors, ambience.
export const STEMS_ENDPOINT = "fal-ai/demucs";
export const STEMS_PRICE_PER_SECOND = 0.0007;
export const FEMALE_VOICES = ["Sarah", "Laura", "Jessica", "Charlotte", "Alice", "Matilda", "Aria"];
export const MALE_VOICES = ["George", "Brian", "Daniel", "Eric", "Chris", "Roger", "Bill", "Callum", "Liam", "Will", "Charlie"];
export const CHILD_VOICES = ["Lily", "River"];
export const ALL_VOICES = [...FEMALE_VOICES, ...MALE_VOICES, ...CHILD_VOICES];

const LANG_CODES: [RegExp, string][] = [
  [/^english/i, "en"], [/^romanian/i, "ro"], [/^polish/i, "pl"], [/^french/i, "fr"], [/^german/i, "de"],
  [/^italian/i, "it"], [/^spanish/i, "es"], [/^portuguese/i, "pt"], [/^dutch/i, "nl"], [/^czech/i, "cs"],
  [/^hungarian/i, "hu"], [/^greek/i, "el"], [/^bulgarian/i, "bg"], [/^serbian/i, "sr"], [/^croatian/i, "hr"],
  [/^turkish/i, "tr"], [/^ukrainian/i, "uk"], [/^swedish/i, "sv"], [/^arabic/i, "ar"], [/^russian/i, "ru"],
];
export function languageCode(language: string): string | undefined {
  return LANG_CODES.find(([re]) => re.test(language.trim()))?.[1];
}
/** Should this project's dialogue be dubbed (TTS + lip sync) instead of spoken by the video model? */
export function useDub(s: ProjectSettings): boolean {
  if (s.voice === "dub") return true;
  if (s.voice === "native") return false;
  return !/^english/i.test(s.language.trim());
}

export type LookId = "tv-drama" | "natural" | "golden";

/** Photography style added to every image prompt. This is what makes stills look like a real TV drama. */
export const LOOKS: Record<LookId, { label: string; prompt: string }> = {
  "tv-drama": {
    label: "TV drama — cinematic, blurred background (recommended)",
    prompt:
      "Real photograph, shot like a high-end American TV drama: cinema camera with an 85mm lens at f/1.8, shallow depth of field with a softly " +
      "blurred background, soft natural daylight, gentle contrast, realistic color grade. Real skin texture with pores and fine " +
      "lines, natural hair strands, detailed fabric. Expressive, believable acting. Sharp focus on the main face. " +
      "Unedited look: muted natural color grading like Kodak Portra film, no beauty retouching, no plastic or waxy skin, " +
      "no HDR, no over-sharpening, no glossy CGI look.",
  },
  natural: {
    label: "Natural — realistic everyday look",
    prompt:
      "Realistic everyday photo look, 35mm lens, natural indoor or outdoor light, true-to-life colors, real skin texture, " +
      "candid believable expressions, sharp focus on the faces. Unedited photo, no retouching, no plastic skin, no HDR, no CGI look.",
  },
  golden: {
    label: "Golden hour — warm emotional light",
    prompt:
      "Cinematic golden-hour light, warm backlight and soft glow, 85mm lens, shallow depth of field, real skin texture, " +
      "emotional film still with a gentle film grain. No retouching, no plastic skin, no CGI look.",
  },
};

export type DramaLevel = "safe" | "strong";

export type StoryMode = "original" | "remake";

export const DEFAULT_SETTINGS: ProjectSettings = {
  videoModel: "veo3.1-lite",
  imageTier: "standard",
  sceneCount: 3,
  shotSeconds: 0,
  matchShots: false,
  clipSeconds: 6,
  audio: true,
  hookText: true,
  subtitles: true,
  endCard: true,
  autoRun: false,
  narration: false,
  autoMusic: false,
  segments: null,
  language: "English",
  country: "United States",
  instructions: "",
  kind: "story",
  storyMode: "original",
  drama: "safe",
  look: "tv-drama",
  voice: "auto",
  narrator: "",
};

export function normalizeSettings(input: Partial<ProjectSettings> | null | undefined): ProjectSettings {
  const s = { ...DEFAULT_SETTINGS, ...(input || {}) };
  const model = VIDEO_MODELS[s.videoModel] ? s.videoModel : DEFAULT_SETTINGS.videoModel;
  return {
    ...s,
    videoModel: model,
    imageTier: IMAGE_TIERS[s.imageTier] ? s.imageTier : DEFAULT_SETTINGS.imageTier,
    sceneCount: clamp(Number(s.sceneCount) || 3, 1, 16),
    matchShots: Boolean(s.matchShots),
    shotSeconds: Math.max(0, Math.min(15, Math.round((Number(s.shotSeconds) || 0) * 2) / 2)),
    clipSeconds: VIDEO_MODELS[model].snapSeconds(Number(s.clipSeconds) || 6),
    audio: Boolean(s.audio) && VIDEO_MODELS[model].supportsAudio,
    hookText: Boolean(s.hookText),
    subtitles: s.subtitles === undefined ? true : Boolean(s.subtitles),
    endCard: s.endCard === undefined ? true : Boolean(s.endCard),
    autoRun: Boolean(s.autoRun),
    narration: Boolean(s.narration),
    segments: Array.isArray(s.segments) && s.segments.every((x: unknown) => Array.isArray(x))
      ? (s.segments as unknown[][]).slice(0, 16).map((g) => g.map(Number).filter((n) => n > 0).slice(0, 12)).filter((g) => g.length)
      : null,
    autoMusic: Boolean(s.autoMusic),
    language: String(s.language || "English").slice(0, 40),
    country: String(s.country ?? "").slice(0, 60),
    instructions: String(s.instructions || "").slice(0, 8000),
    kind: s.kind === "recipe" ? "recipe" : "story",
    storyMode: s.storyMode === "remake" ? "remake" : "original",
    drama: s.drama === "strong" ? "strong" : "safe",
    look: LOOKS[s.look as LookId] ? (s.look as LookId) : "tv-drama",
    voice: s.voice === "native" || s.voice === "dub" ? s.voice : "auto",
    narrator: typeof s.narrator === "string" && ALL_VOICES.includes(s.narrator) ? s.narrator : "",
  };
}

export function estimateVideoCost(s: ProjectSettings, characterCount = 3): number {
  const m = VIDEO_MODELS[s.videoModel];
  const clips = s.sceneCount * s.clipSeconds * m.pricePerSecond(s.audio);
  const images = (characterCount + s.sceneCount) * IMAGE_TIERS[s.imageTier].priceUsd;
  // Dubbing: a short voice line + lip sync over each clip (roughly every scene has a line).
  const dub = useDub(s) && s.kind !== "recipe" ? s.sceneCount * (s.clipSeconds * LIPSYNC_PRICE_PER_SECOND + 0.01) : 0;
  return Math.round((clips + images + dub) * 100) / 100;
}

/**
 * Pick scene count, clip length and shot length that reproduce the reference's rhythm
 * with a given video model (each model has its own min/max clip length).
 */
export function recommendTiming(
  shots: { duration: number; count: number; avg: number; durations?: number[] } | null | undefined,
  videoModel: VideoModelId,
) {
  const m = VIDEO_MODELS[videoModel];
  if (!shots || !shots.duration) return null;
  const D = shots.duration;
  const N = Math.max(1, shots.count);
  // Several cuts with different lengths (a wide 5 s shot, then 1 s reaction close-ups…): copy the rhythm shot by shot.
  if (N >= 3 && N <= 16 && shots.durations?.length === N) {
    return { sceneCount: N, clipSeconds: m.minSeconds, shotSeconds: 0, matchShots: true };
  }
  const avg = D / N;
  let sceneCount: number, clipSeconds: number, shotSeconds = 0;
  if (avg < m.minSeconds) {
    // Fast cuts: generate the shortest clip the model allows and keep only the first part of each.
    shotSeconds = Math.max(1.5, Math.round(avg * 2) / 2);
    sceneCount = Math.min(16, Math.max(1, Math.round(D / shotSeconds)));
    shotSeconds = Math.max(1.5, Math.round((D / sceneCount) * 2) / 2);
    clipSeconds = m.minSeconds;
  } else if (avg > m.maxSeconds) {
    // One long take: choose the fewest clips whose allowed lengths add up closest to the reference.
    let best = { n: 1, len: m.maxSeconds, err: Infinity };
    for (let n = Math.max(1, Math.ceil(D / m.maxSeconds)); n <= 16; n++) {
      const len = m.snapSeconds(D / n);
      const err = Math.abs(n * len - D);
      if (err < best.err - 0.5) best = { n, len, err };
    }
    sceneCount = best.n;
    clipSeconds = best.len;
  } else {
    sceneCount = Math.min(16, N);
    clipSeconds = m.snapSeconds(D / sceneCount);
  }
  if (shotSeconds >= clipSeconds) shotSeconds = 0;
  return { sceneCount, clipSeconds, shotSeconds, matchShots: false };
}

/**
 * Google Flow makes at most ~8 s per video. Group the reference's consecutive shots into clips of ≤ max seconds:
 * each clip is generated once and contains its cuts (timed in the prompt).
 */
export function groupShots(durations: number[], max = 8): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  let sum = 0;
  for (const d of durations) {
    if (cur.length && sum + d > max) { out.push(cur); cur = []; sum = 0; }
    cur.push(d);
    sum += d;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Generated length of scene i when copying the reference shot by shot: long enough for that shot (+0.3 s margin). */
export function sceneSeconds(s: ProjectSettings, index: number, refDurations?: number[] | null): number {
  const m = VIDEO_MODELS[s.videoModel];
  const d = s.matchShots && refDurations?.length === s.sceneCount ? refDurations[index] : 0;
  return m.snapSeconds(Math.max(s.clipSeconds, d ? Math.ceil(d + 0.3) : 0));
}

/** Target markets. All use scripts the burn-in font supports (Latin, Cyrillic, Greek). */
export const MARKETS: { id: string; flag: string; country: string; language: string }[] = [
  { id: "us", flag: "🇺🇸", country: "United States", language: "English" },
  { id: "uk", flag: "🇬🇧", country: "United Kingdom", language: "English (British)" },
  { id: "ro", flag: "🇷🇴", country: "Romania", language: "Romanian" },
  { id: "pl", flag: "🇵🇱", country: "Poland", language: "Polish" },
  { id: "fr", flag: "🇫🇷", country: "France", language: "French" },
  { id: "de", flag: "🇩🇪", country: "Germany", language: "German" },
  { id: "it", flag: "🇮🇹", country: "Italy", language: "Italian" },
  { id: "es", flag: "🇪🇸", country: "Spain", language: "Spanish (Spain)" },
  { id: "mx", flag: "🇲🇽", country: "Mexico", language: "Spanish (Latin America)" },
  { id: "br", flag: "🇧🇷", country: "Brazil", language: "Portuguese (Brazil)" },
  { id: "pt", flag: "🇵🇹", country: "Portugal", language: "Portuguese (Portugal)" },
  { id: "nl", flag: "🇳🇱", country: "Netherlands", language: "Dutch" },
  { id: "cz", flag: "🇨🇿", country: "Czech Republic", language: "Czech" },
  { id: "hu", flag: "🇭🇺", country: "Hungary", language: "Hungarian" },
  { id: "gr", flag: "🇬🇷", country: "Greece", language: "Greek" },
  { id: "bg", flag: "🇧🇬", country: "Bulgaria", language: "Bulgarian" },
  { id: "rs", flag: "🇷🇸", country: "Serbia", language: "Serbian" },
  { id: "hr", flag: "🇭🇷", country: "Croatia", language: "Croatian" },
  { id: "tr", flag: "🇹🇷", country: "Turkey", language: "Turkish" },
  { id: "ua", flag: "🇺🇦", country: "Ukraine", language: "Ukrainian" },
  { id: "se", flag: "🇸🇪", country: "Sweden", language: "Swedish" },
  { id: "ci", flag: "🇨🇮", country: "Côte d'Ivoire", language: "French (West Africa)" },
  { id: "sn", flag: "🇸🇳", country: "Senegal", language: "French (West Africa)" },
];
