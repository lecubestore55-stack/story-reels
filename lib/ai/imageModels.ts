// The 3 image models offered for the reference image (top of the Image Arena text-to-image board, Dec 2026),
// all run on kie.ai with the same key. "" = the model chosen on the Settings page.
// Prices are kie.ai list prices at that resolution; check https://kie.ai/pricing if they change.
export interface ImageModelChoice {
  id: string;
  label: string;
  maker: string;
  note: string;
  model: string;
  template: Record<string, unknown>;
  priceUsd: number;
}

export const IMAGE_MODELS: ImageModelChoice[] = [
  { id: "gpt-image-2.6", label: "GPT Image 2.6", maker: "OpenAI", note: "Best quality", model: "gpt-image-2-6/flare-text-to-image",
    template: { prompt: "{{prompt}}", aspect_ratio: "9:16", resolution: "1K", quality: "medium", output_format: "png" }, priceUsd: 0.05 },
  // Same model at ChatGPT-like quality: "high" quality, 2K. kie bills by tokens, so this price is an estimate
  // (the Usage page shows the real spend after calibration).
  { id: "gpt-image-2.6-hd", label: "GPT Image 2.6 HD", maker: "OpenAI", note: "Like ChatGPT: high quality, 2K", model: "gpt-image-2-6/flare-text-to-image",
    template: { prompt: "{{prompt}}", aspect_ratio: "9:16", resolution: "2K", quality: "high", output_format: "png" }, priceUsd: 0.2 },
  { id: "nano-banana-3", label: "Nano Banana 3", maker: "Google", note: "Very realistic food", model: "nano-banana-3",
    template: { prompt: "{{prompt}}", aspect_ratio: "9:16", resolution: "1K" }, priceUsd: 0.02 },
  { id: "seedream-5.5", label: "Seedream 5.5", maker: "ByteDance", note: "Cheapest", model: "seedream/5-5-text-to-image",
    template: { prompt: "{{prompt}}", aspect_ratio: "9:16", size: "2K" }, priceUsd: 0.0315 },
];

export const imageModel = (id: string | null | undefined) => IMAGE_MODELS.find((m) => m.id === id) || null;

/** Old model names that kie.ai no longer accepts, and their current id. */
export const KIE_RENAMED: Record<string, string> = { "gpt-image-2.6": "gpt-image-2-6/flare-text-to-image" };
