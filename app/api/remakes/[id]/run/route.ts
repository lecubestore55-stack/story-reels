import { imageModel } from "@/lib/ai/imageModels";
import { fail, json, route } from "@/lib/http";
import { enqueueRemake } from "@/lib/jobs";
import { getRemake, setRemake } from "@/lib/remake/store";
import { getIntegrations } from "@/lib/settings";
import { canSee, currentUser } from "@/lib/currentUser";
import { usableSites } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Start one step. Each new image/video attempt gets its own number, so a worker restart resumes
// the same paid task instead of starting (and paying for) another one.
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const body = await req.json();
  const { step } = body;
  const u = await currentUser(req);
  const r = await getRemake(id);
  if (!canSee(u, r.owner_id)) return fail("Not found", 404);
  const s = await getIntegrations();
  if (step === "analyze") {
    await setRemake(id, { status: "analyzing", error: null });
    await enqueueRemake("remake_analyze", id);
  } else if (step === "image") {
    if (!r.plan) return fail("Analyze the video first");
    const model = body.imageModel === undefined ? r.image_model : (imageModel(body.imageModel)?.id || null);
    if (model && !s.kieApiKey) return fail("Add your kie key on the Settings page");
    if (!model && s[s.image.provider === "kie" ? "kieApiKey" : "yirApiKey"] === "") return fail(`Add your ${s.image.provider} key on the Settings page`);
    await setRemake(id, { status: "image_generating", error: null, image_attempt: r.image_attempt + 1, provider_task: null, image_model: model });
    await enqueueRemake("remake_image", id);
  } else if (step === "video") {
    if (!r.reference_path) return fail("Make or upload the reference image first");
    if (!s.publicBaseUrl) return fail("Set the public app URL on the Settings page first");
    if (s[s.video.provider === "kie" ? "kieApiKey" : "yirApiKey"] === "") return fail(`Add your ${s.video.provider} key on the Settings page`);
    await setRemake(id, { status: "video_generating", error: null, video_attempt: r.video_attempt + 1, provider_task: null });
    await enqueueRemake("remake_video", id);
  } else if (step === "publish") {
    if (!r.plan?.website_recipe) return fail("Write the website recipe first");
    const site = usableSites(u, s.wpSites).find((w) => w.id === (body.siteId || r.wp?.siteId));
    if (!site) return fail("Choose a WordPress site");
    await enqueueRemake("remake_publish", id, { siteId: body.siteId || r.wp?.siteId });
  } else if (step === "voice") {
    if (!r.video_path) return fail("Generate the video first");
    await enqueueRemake("remake_voice", id, { reuse: !!body.reuse });
  } else if (step === "recipe") {
    if (!r.plan) return fail("Analyze the video first");
    await enqueueRemake("remake_recipe", id);
  } else if (step === "caption") {
    if (!r.plan) return fail("Analyze the video first");
    await enqueueRemake("remake_caption", id);
  } else if (step === "review") {
    if (!r.video_path) return fail("Generate the video first");
    await enqueueRemake("remake_review", id);
  } else return fail("Unknown step");
  return json({ ok: true });
});
