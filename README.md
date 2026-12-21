# Story Reels Studio

**One API key:** with only `FAL_KEY`, fal.ai runs everything. Video analysis (Gemini) and story writing (Claude) go through fal's OpenRouter endpoints. A Gemini or Anthropic key is optional.

Turn proven viral story reels into **new, original** vertical story reels, all in one dashboard.

```
Competitor reel (MP4)
   │  Gemini watches it (picture + sound) → why it works: hook, pattern, twist, beats
   ▼
New original story   ← Claude keeps only the emotional pattern; new characters, setting, conflict, twist
   │  you review / edit / ask for a rewrite
   ▼
Character photos     ← fal.ai Seedream 5.0 Lite (default) or Nano Banana 2 (one reference photo per character)
   ▼
Scene start frames   ← Seedream 5.0 Lite Edit, using the character photos so faces/outfits stay the same
   ▼
Video clips          ← fal.ai Veo 3.1 Lite (default, cheapest) or Kling / Veo 3.1, image-to-video, 9:16
   ▼
Final MP4            ← ffmpeg: joins clips, 1080×1920, hook text on top, optional music
```

Every paid step stops for your review unless you tick **Run all steps without review**.

## Deploy to the cloud (Railway): recommended

The web app and the worker run together in **one container**, plus a Railway Postgres database and a 5 GB volume for the videos. Nothing runs on your own server.

1. Push this folder to a private GitHub repo.
2. On [railway.com](https://railway.com), create a project with **Deploy from GitHub repo** and pick the repo. Railway finds the `Dockerfile` and `railway.json` by itself.
3. In the same project, click **+ New → Database → PostgreSQL**.
4. Click your app service:
   - **Variables:** add `ADMIN_PASSWORD`, `SESSION_SECRET`, `FAL_KEY`, `COOKIE_SECURE=true` and `PORT=8080`. Also add `DATABASE_URL` with the value `${{Postgres.DATABASE_URL}}`. That's all you need: **one fal.ai key** runs everything.
   - **Volume:** right-click the service, choose **Attach volume**, and set the mount path to `/data`.
   - **Settings → Networking:** click **Generate domain**, or add your own subdomain such as `reels.yourdomain.com`.
5. Deploy. Open the domain and log in with `ADMIN_PASSWORD`.

**Cost:** the Hobby plan is $5/month and includes $5 of usage. The app plus Postgres usually lands around $5–10/month, mostly from the database and the worker staying on. Volumes on Hobby are 5 GB, which holds about 150 finished reels. Download your finals and delete old reels from the dashboard to free space.

The same `Dockerfile` also runs on Render, Fly.io or Google Cloud Run. It needs a Postgres `DATABASE_URL` and a persistent disk mounted at `/data`.

## Or run it on your own VPS (Docker Compose)

```bash
cp .env.example .env        # fill in the passwords and the 3 API keys
docker compose up -d --build
```

Compose runs the web and the worker as two containers with a local Postgres, listening on `127.0.0.1:3000`. Put Apache in front of it:

```apache
<VirtualHost *:443>
  ServerName reels.example.com
  ProxyPreserveHost On
  ProxyPass / http://127.0.0.1:3000/
  ProxyPassReverse / http://127.0.0.1:3000/
  LimitRequestBody 314572800
</VirtualHost>
```

## How to use it

1. **Proven stories** page: upload a competitor reel that already went viral. Add notes if you like (its caption, views, the blog story text). Gemini breaks it down in about 30 seconds.
2. On the reference page, choose the video model, number of scenes and seconds per clip. Then click **Write N new stories**. Each story is different from the reference and from the other stories made from it.
3. On each reel page:
   - **Story:** edit anything (hook text, characters' looks, each scene's frame and motion), or ask Claude for a rewrite with your notes. Check the *Originality check* box.
   - **Characters:** generate, then regenerate any face you don't like (you can add a note like "older, grey hair").
   - **Start frames:** check these carefully, because a good frame is the cheapest way to get a good clip.
   - **Video clips:** the paid step. You can regenerate a single clip, and the final MP4 rebuilds automatically.
   - **Final reel:** download the MP4, toggle the hook text, add background music.

## Costs per reel (fal.ai list prices, 720p; the app counts as you go)

| Video model | Price per second | 3 clips × 6 s |
| --- | --- | --- |
| **Veo 3.1 Lite** (default) | $0.05 with sound, $0.03 silent | $0.90 / $0.54 |
| Kling 2.5 Turbo Pro (silent) | $0.07 | $1.05 (3 × 5 s) |
| Kling 3 Turbo (sound) | $0.112 | $2.02 |
| Kling 3 Pro | $0.168 with sound | $3.02 |
| Veo 3.1 | $0.40 with sound | $7.20 (3 × 6 s) |

Images: Seedream 5.0 Lite costs $0.035 each (default), Nano Banana 2 about $0.08, Nano Banana Lite about $0.05 (estimated). A reel needs one image per character plus one per scene, usually 6.

| Setup | Total per reel |
| --- | --- |
| Veo 3.1 Lite + sound + Seedream (default) | about $1.11 |
| Veo 3.1 Lite silent + your music + Seedream | about $0.75 |
| Kling 3 Pro + sound (premium) | about $3.50 |

Ways to spend less:
- Generate a clip only after you've checked its start frame. A bad frame is a bad clip.
- Regenerate one clip, not all of them.
- Turn off AI sound and add one music track on the final step.
- Write 3–5 stories per reference (writing costs cents) and only make video for the best one.
- For cheaper writing, set `CLAUDE_MODEL=claude-haiku-5-5`. For cheaper analysis, set `GEMINI_MODEL` to a Flash-Lite model.

## Muse remakes (kie.ai + yir.ai)

A third workflow, next to story and recipe reels: **remake a proven food video as one clip (max 30 s)**, following the muse-video-remake rules.

1. **⚙️ Settings:** paste your kie.ai and yir.ai keys (stored encrypted), check the public app URL, press the Test buttons. Defaults:
   - Brain: Claude through kie.ai (`https://api.kie.ai/claude`, model `claude-opus-5-5`).
   - Reference image: kie.ai `gpt-image-2.6`.
   - Video: yir.ai Muse Video 2. Press **Load yir.ai models** to pick the exact model id and open its parameters, then adjust the JSON template if the fields differ.
2. **🎬 Muse remakes:** upload the video, pick Poland/USA, the length and the voice mode. Claude watches the frames and writes the plan: scene map, secret, reference image prompt, video prompt (with the timed voice), Facebook text, first comment (bold, built in code) and the website recipe.
3. On the remake page: edit any prompt, **Generate image** (or upload your own from ChatGPT), **Generate video**. Claude then reviews the clip, cuts a background jump at the start, and offers a corrected prompt.

### Agents (team members)

- **👥 Agents** (admin only): create an agent with a username and password, give a new password, disable or enable. The page shows usage per agent (remakes, plans, images, videos, video seconds, captions) and an estimated cost for today / 7 days / 30 days / all time. Set the prices on the Settings page.
- Agents log in with their username and only see **🎬 Muse remakes**, and only their own remakes. The admin logs in with an empty username and `ADMIN_PASSWORD`, and sees everything.
- On each remake, paste the **recipe description** (the original caption) and/or the **recipe website link**: Claude uses those exact ingredients and quantities.
- When the video is ready, the app writes the **reel description** (short, no emoji) and the **first comment with the ingredients** and your article link, ready to copy.

### WordPress sites (agents can do it alone)

**🌐 My sites** (agents and admin): add the site (address, country, category, draft or publish), click **Download plugin**, then in WordPress **Plugins → Add New → Upload Plugin → Activate**. The plugin comes already connected (its `config.php` holds the site id and key), so there is nothing to copy. The site checks the platform every 5 minutes, which works even behind hosting bot protection (LiteSpeed, Cloudflare). On a remake, **Publish to WordPress** sends the recipe with the reference image as the featured image, and the link goes into the first comment. Agents manage their own sites and can also publish to the admin's sites. Plugin source: `wordpress-plugin/`.

Paid tasks are resumed after a worker restart (same task id / Idempotency-Key), not paid twice. Files are downloaded to your volume right away (providers delete them after 7 to 14 days).

## Changing models

All model IDs live in `.env` (`GEMINI_MODEL`, `CLAUDE_MODEL`, `FAL_*`). To add another fal video model, add an entry to `VIDEO_MODELS` in `lib/config.ts` with its endpoint, input fields and price. You can switch the video model per reel on the Video clips step.

## Staying original and monetizable

- The writer is told to keep only the abstract pattern and change the plot, relationships, setting, key detail, discovery and twist. It never reuses dialogue, captions or shot compositions. Still read the *Originality check* before you generate video.
- Facebook demonetizes reposts and lightly edited copies, not AI itself. Post only the reels you generate here, never the reference videos, and turn on the **AI info** label when you upload.
- Content rules sent to the writer: no violence, injuries, nudity, or harm to children shown on screen.

## Project layout

```
app/                Next.js pages + API routes
  api/references    upload + list proven stories, re-analyze
  api/projects      create reels, edit story/settings, run steps, music
  api/files         serves stored media (with Range support for video)
lib/ai/             gemini.ts (analysis), claude.ts (story), fal.ts (images/video)
lib/ffmpeg.ts       final reel assembly
worker/             background job runner (npm run worker)
db/schema.sql       tables: story_references, projects, assets, jobs, app_settings, remakes
lib/remake/         Muse remake rules (skill.ts), brain, media helpers, first comment builder
worker/remakeSteps  remake pipeline: plan → reference image → video → review
```

`scripts/start-all.mjs` runs web + worker in one container (cloud). The worker is restart-safe. Interrupted jobs go back in the queue, and video requests already sent to fal are resumed rather than paid for twice.

## Automatic Facebook posting

The platform can post the reels on your Facebook pages, add the ingredients comment, read the views
every hour and, once a reel passes the page's threshold, edit the comment to add the recipe link.
It uses Meta's official Graph API (no browser bot, no cookies).

### 1. Create the Meta app (10 minutes, once)

1. Go to https://developers.facebook.com/apps → **Create app**.
2. Use case: **Manage everything on your Page**. App type: **Business**. Link it to your Business portfolio if you have one.
3. In the use case, **Customize** and make sure these permissions are added:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement`, `read_insights`, `business_management`.
4. **App settings → Basic**: copy the **App ID** and the **App secret**.
5. **Facebook Login for Business → Settings → Valid OAuth Redirect URIs**: paste the address shown in the platform's
   **Settings → Facebook (Meta app)** box, e.g. `https://story-reels-story.up.railway.app/api/meta/callback`.
6. **App roles**: the person who connects the pages must be **Admin** of the app (you). Agents do not need a role:
   they never log in to Facebook, the platform posts with the page tokens.

No App Review is needed as long as the app is only used with your own pages by people with a role on the app.

### 2. Save the app in the platform

**Settings → Facebook (Meta app)**: paste the App ID and App secret, then **Save**.
Check that **Public app URL** (in API keys) is your Railway address, so the redirect address is right.

### 3. Connect the pages

**Dashboard → Facebook pages → Connect Facebook pages**. Facebook opens: choose your pages and accept.
Back on the Dashboard each page shows **Connected to Facebook**. Set for each page:

- **Country** (new pages start as USA),
- **Link after (views)**: e.g. 10000,
- **Then**: *Ask me first* (the reel appears in "Waiting for your OK" on the Dashboard) or *Add the link automatically*,
- **Max reels / day** (1-30, Meta allows 30 API reels per page per 24 h) and **Minutes between reels**,
- **Track views (days)**: how long the views are checked (every hour).

If the login window does not work, open the Graph API Explorer, pick your app, add the permissions above,
**Generate Access Token**, and paste it under **Or paste an access token**.

### 4. Post

On a remake, step **Post on Facebook → Mark on which Facebook page you posted it**: choose a connected page,
**Post automatically**, optionally a date and time, then **Schedule the post**. The worker publishes it, adds the
ingredients comment, then follows the views. The duplicate checks run before scheduling, as for manual posts.

Notes:
- Meta may require the **AI info** label on photorealistic AI videos. The API publish does not set it: check your
  page's reels in Meta Business Suite.
- Page tokens are stored encrypted. To disconnect a page, remove the app in Facebook → Settings → Business integrations.

## Import from reel links

Instead of a video file, paste reel links (Facebook, Instagram, TikTok, YouTube Shorts), one per line, in the
Autopilot upload or the normal upload. The worker downloads each video with **yt-dlp** (installed by the
Dockerfile), and the reel's description becomes the recipe text. The same link is never imported twice.
If a site asks to log in for some reels, paste a cookies.txt (Netscape format) in Settings → Reel links,
from a separate account made for this.

## Posting by hand (until the Meta app is Live)

Reels and comments made by a Meta app in Development mode are only visible to the app's role users. Until the app is Live, keep **Settings → Facebook → How reels get posted** on **By hand** (the default):

- The Autopilot and the "post on page" button still plan each reel on a page and a time (2 per page per day).
- Agents open **📤 To post**: download the video, copy the description, post the reel (turn on the AI label), copy the ingredients comment, then paste the reel link and press **Posted**.
- The views are still read every hour. When a reel passes the page's goal, it shows in **To post → Add the link comment**: copy the text, edit the ingredients comment with it, press **Done**.

- **Posted reels: watching the views** lists every reel still under its goal. Connected pages are checked every hour; for other pages the agent opens the reel and types its views.
- A big alert with a sound (and a desktop notification, after **🔔 Turn on sound and alerts**) appears on every page when a reel must be posted now or needs its recipe link. **Later** hides it for 10 minutes.

When the app is Live, switch the setting to **Automatic**.
