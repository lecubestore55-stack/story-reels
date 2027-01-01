-- Story Reels schema. Safe to run many times.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- A proven competitor story video, uploaded once, analyzed once, reused for many new reels.
CREATE TABLE IF NOT EXISTS story_references (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL,
  video_path   text NOT NULL,          -- relative to DATA_DIR
  notes        text,                   -- pasted caption / story text / why it went viral
  analysis     jsonb,                  -- Gemini breakdown
  status       text NOT NULL DEFAULT 'uploaded', -- uploaded | analyzing | ready | failed
  error        text,
  cost_usd     numeric(10,4) NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- One new original reel generated from a reference.
CREATE TABLE IF NOT EXISTS projects (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_id  uuid NOT NULL REFERENCES story_references(id) ON DELETE CASCADE,
  title         text NOT NULL DEFAULT 'New reel',
  status        text NOT NULL DEFAULT 'writing',
  -- writing | story_review | characters | characters_review | frames | frames_review
  -- | clips | rendering | done | failed
  error         text,
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  story         jsonb,                 -- Claude's new original story (editable)
  music_path    text,
  final_path    text,
  cost_usd      numeric(10,4) NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS projects_reference_idx ON projects(reference_id);

-- Generated files: character reference images, scene start frames, scene video clips.
CREATE TABLE IF NOT EXISTS assets (
  id              bigserial PRIMARY KEY,
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind            text NOT NULL,       -- character | frame | clip
  ref             text NOT NULL,       -- character key, or scene index as text
  status          text NOT NULL DEFAULT 'pending', -- pending | generating | ready | failed
  path            text,
  remote_url      text,
  fal_endpoint    text,
  fal_request_id  text,
  prompt          text,
  error           text,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, kind, ref)
);

CREATE TABLE IF NOT EXISTS jobs (
  id            bigserial PRIMARY KEY,
  type          text NOT NULL,         -- analyze | write | characters | frames | clips | render
  reference_id  uuid REFERENCES story_references(id) ON DELETE CASCADE,
  project_id    uuid REFERENCES projects(id) ON DELETE CASCADE,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text NOT NULL DEFAULT 'queued', -- queued | running | done | failed
  attempts      int NOT NULL DEFAULT 0,
  error         text,
  run_after     timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  started_at    timestamptz,
  finished_at   timestamptz
);
CREATE INDEX IF NOT EXISTS jobs_queue_idx ON jobs(status, run_after, id);

-- Two sides of the studio: "story" reels and "recipe" reels.
ALTER TABLE story_references ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'story';

-- ---------------------------------------------------------------- Muse remakes + integrations
-- Integration settings edited on the Settings page. API keys are stored encrypted (lib/secrets.ts).
CREATE TABLE IF NOT EXISTS app_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- One proven video remade as a single Muse (or other model) clip: plan, reference image, video, review.
CREATE TABLE IF NOT EXISTS remakes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  source_path     text NOT NULL,
  notes           text,
  market          text NOT NULL DEFAULT 'pl',      -- pl | us
  target_seconds  int,                             -- null = same as the original (max 30)
  voice_mode      text NOT NULL DEFAULT 'in_model',-- in_model | elevenlabs
  status          text NOT NULL DEFAULT 'uploaded',
  -- uploaded | analyzing | plan_ready | image_generating | image_ready | video_generating
  -- | video_ready | reviewing | reviewed | failed
  error           text,
  plan            jsonb,
  reference_path  text,
  video_path      text,
  review          jsonb,
  video_attempt   int NOT NULL DEFAULT 0,
  image_attempt   int NOT NULL DEFAULT 0,
  provider_task   jsonb,                            -- {role, provider, id} of the task being waited on
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS remake_id uuid REFERENCES remakes(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------- agents + usage
-- Team members who log in with their own username and can only use Muse remakes.
CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username       text NOT NULL UNIQUE,
  name           text NOT NULL DEFAULT '',
  password_hash  text NOT NULL,
  role           text NOT NULL DEFAULT 'agent',   -- agent | admin
  active         boolean NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Every paid step, for the usage page (cost is an estimate from the prices on the Settings page).
CREATE TABLE IF NOT EXISTS usage_events (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL,                 -- users.id, or 'admin'
  remake_id   uuid REFERENCES remakes(id) ON DELETE SET NULL,
  kind        text NOT NULL,                 -- plan | image | video | review | caption
  provider    text,
  model       text,
  units       numeric(10,2) NOT NULL DEFAULT 1,   -- video: seconds, brain: 1 call
  cost_usd    numeric(10,4) NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_user_idx ON usage_events(user_id, created_at);

ALTER TABLE remakes ADD COLUMN IF NOT EXISTS owner_id text NOT NULL DEFAULT 'admin';
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS recipe_text text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS recipe_url text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS recipe_source jsonb;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS caption jsonb;
CREATE INDEX IF NOT EXISTS remakes_owner_idx ON remakes(owner_id, created_at);

-- ElevenLabs voice-over for remakes (voice name, the voice file and the final video with voice).
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS narrator text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS voice_path text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS final_path text;
-- CapCut-style captions timed on the voice.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS captions boolean NOT NULL DEFAULT true;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS voice_words jsonb;
-- WordPress article made from a remake: {siteId, postId, link, status, mediaId, at}.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS wp jsonb;

-- Where the captions sit: top (default, away from the food action), middle or bottom.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS captions_pos text NOT NULL DEFAULT 'top';
-- Start the final reel on the finished dish (its last seconds), then the whole video.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS hook_first boolean NOT NULL DEFAULT true;
-- This reel's music and start/end sound: NULL = as in Settings, true/false = chosen on the remake page.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS sound_music boolean;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS sound_fx boolean;
-- What the last final video got: { music, intro, outro } names (shown under the player).
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS final_sound jsonb;

-- ---------------------------------------------------------------- dashboard
-- Fingerprint of the uploaded original, to spot the same video uploaded twice.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS source_hash text;
CREATE INDEX IF NOT EXISTS remakes_source_hash_idx ON remakes(source_hash);
-- Work organisation: "skipped" (won't be posted) and free tags.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS skipped boolean NOT NULL DEFAULT false;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]';
-- The Facebook pages reels are posted on.
CREATE TABLE IF NOT EXISTS fb_pages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  market      text NOT NULL DEFAULT 'pl',
  url         text,
  created_by  text NOT NULL DEFAULT 'admin',
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Which reel was posted on which page (one row per page), and when the link comment went up.
CREATE TABLE IF NOT EXISTS remake_posts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  remake_id       uuid NOT NULL REFERENCES remakes(id) ON DELETE CASCADE,
  page_id         uuid REFERENCES fb_pages(id) ON DELETE SET NULL,
  page_name       text NOT NULL,
  reel_url        text,
  posted_by       text NOT NULL,
  posted_at       timestamptz NOT NULL DEFAULT now(),
  link_posted_at  timestamptz,
  UNIQUE (remake_id, page_id)
);
CREATE INDEX IF NOT EXISTS remake_posts_page_idx ON remake_posts(page_id);

-- ---------------------------------------------------------------- automatic Facebook posting
-- A page connected through the Meta app: its Facebook id, page token (encrypted) and automation rules.
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS fb_page_id text;
-- Facebook profiles that connected pages: their long-lived token lets the platform pick up NEW pages
-- (added later to the profile) by itself, without pressing Connect again.
CREATE TABLE IF NOT EXISTS fb_profiles (
  fb_user_id  text PRIMARY KEY,
  name        text,
  token       text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now(),
  synced_at   timestamptz,
  error       text
);
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS token text;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS connected_at timestamptz;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS auto_link boolean NOT NULL DEFAULT false;  -- false: ask before adding the link
ALTER TABLE fb_pages ALTER COLUMN auto_link SET DEFAULT true;  -- the link goes in by itself once the goal is passed
-- Once: every page switches to the automatic link (it used to ask first by default).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'mig_auto_link_v1') THEN
    UPDATE fb_pages SET auto_link = true;
    INSERT INTO app_settings (key, value) VALUES ('mig_auto_link_v1', 'true'::jsonb);
  END IF;
END $$;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS threshold int NOT NULL DEFAULT 10000;      -- views before the link goes in the comment
-- Per country: views before the recipe link goes in (Settings). New pages of that country, and a page moved
-- to that country, take it by themselves; each page can still be changed on its own.
CREATE TABLE IF NOT EXISTS country_settings (
  market         text PRIMARY KEY,
  link_threshold int CHECK (link_threshold BETWEEN 100 AND 100000000)
);
CREATE OR REPLACE FUNCTION fb_pages_country_threshold() RETURNS trigger AS $f$
DECLARE v int;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.market IS DISTINCT FROM OLD.market THEN
    SELECT link_threshold INTO v FROM country_settings WHERE market = NEW.market;
    IF v IS NOT NULL THEN NEW.threshold := v; END IF;
  END IF;
  RETURN NEW;
END $f$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS fb_pages_country_threshold ON fb_pages;
CREATE TRIGGER fb_pages_country_threshold BEFORE INSERT OR UPDATE OF market ON fb_pages FOR EACH ROW EXECUTE FUNCTION fb_pages_country_threshold();
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS max_per_day int NOT NULL DEFAULT 6;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS gap_minutes int NOT NULL DEFAULT 120;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS track_days int NOT NULL DEFAULT 3;
CREATE UNIQUE INDEX IF NOT EXISTS fb_pages_fb_id_idx ON fb_pages(fb_page_id) WHERE fb_page_id IS NOT NULL;
-- A post made by the platform: manual | scheduled | publishing | processing | published | failed.
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'manual';
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS fb_video_id text;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS fb_comment_id text;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS plays int;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS plays_checked_at timestamptz;
-- One reel sent by the Meta app even when its page posts by hand (chosen on the To post page).
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS auto_publish boolean NOT NULL DEFAULT false;
-- Uploaded ahead of time: Facebook itself publishes the reel at this time (on time, even if the upload is slow).
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS fb_scheduled_for timestamptz;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS uploaded_at timestamptz;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS no_early boolean NOT NULL DEFAULT false;  -- Facebook refused scheduling: post at the time instead
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS link_state text;  -- pending (waiting for OK) | no_link | posted
CREATE INDEX IF NOT EXISTS remake_posts_status_idx ON remake_posts(status, scheduled_at);
-- Which Facebook profile (or system user) connected the page, and a token that stopped working.
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS connected_by text;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS token_error text;

-- ---------------------------------------------------------------- new Facebook pages (agents)
-- A set of up to 3 new pages an agent creates on one Facebook profile: names, bios and logos made by AI,
-- and the setup checklist of each page. pages: [{name, username, category, bio, about, logo_prompt,
-- logo_path, logo_state, logo_error, logo_n, steps:{...}, fb_url}]
CREATE TABLE IF NOT EXISTS page_kits (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     text NOT NULL,
  profile_name text NOT NULL,
  market       text NOT NULL,
  niche        text NOT NULL DEFAULT '',
  count        int NOT NULL DEFAULT 3,
  status       text NOT NULL DEFAULT 'planning',   -- planning | ready | failed
  error        text,
  pages        jsonb NOT NULL DEFAULT '[]',
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS kit_id uuid REFERENCES page_kits(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------- autopilot
-- waiting (uploaded, not started) | running | done | stopped (auto_note says why)
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS autopilot text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS auto_note text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS auto_tries jsonb NOT NULL DEFAULT '{}';
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS auto_started_at timestamptz;
CREATE INDEX IF NOT EXISTS remakes_autopilot_idx ON remakes(autopilot, created_at);

-- ---------------------------------------------------------------- page health
-- A page whose last reels all stay under the views minimum is paused (possible shadow ban): the Autopilot
-- stops using it and moves its scheduled reels to another page of the country.
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS paused_at timestamptz;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS paused_reason text;
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS resumed_at timestamptz;

-- ---------------------------------------------------------------- import from a reel link
-- The original video can come from a link (Facebook / Instagram / TikTok reel) instead of a file:
-- the worker downloads it with yt-dlp and uses its description as the recipe.
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS import_state text;   -- pending | done | failed
CREATE INDEX IF NOT EXISTS remakes_source_url_idx ON remakes(source_url);

ALTER TABLE remakes ADD COLUMN IF NOT EXISTS image_model text;      -- reference image model id (lib/ai/imageModels.ts), NULL = Settings

-- Account balances read from kie.ai / yir.ai every 30 minutes: the drops between readings are the real spend.
CREATE TABLE IF NOT EXISTS provider_balances (
  id bigserial PRIMARY KEY,
  provider text NOT NULL,
  value double precision NOT NULL,   -- kie: credits, yir: account currency
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provider_balances_at ON provider_balances (provider, at);

ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS admin_profile text;   -- profile the agent added as admin on this page (views reader)

ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS admin_invited_at timestamptz;   -- the agent says he sent the admin invitation
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS admin_accepted_at timestamptz;  -- the admin accepted it
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS post_mode text;      -- 'api' = the Meta app posts, 'manual' = by hand, NULL = Settings default

-- ---------------------------------------------------------------- campaigns (the Autopilot)
-- A campaign = a list of reels + its own settings (pages, reels per day, hours, look of the reel, posting, budget).
-- status: running | paused | done.  config: see lib/remake/campaigns.ts (CampaignConfig).
CREATE TABLE IF NOT EXISTS campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  owner_id text NOT NULL,
  market text NOT NULL,
  status text NOT NULL DEFAULT 'paused',
  note text,
  config jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz
);
CREATE INDEX IF NOT EXISTS campaigns_owner_idx ON campaigns(owner_id, created_at DESC);
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES campaigns(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS remakes_campaign_idx ON remakes(campaign_id, autopilot);
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS link_views integer;   -- the campaign's "link after X views" (NULL = the page's goal)
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS by_hand boolean NOT NULL DEFAULT false;  -- the campaign posts by hand: the Meta app never publishes it

-- One time: the reels already in the old Autopilot go in a "Default" campaign per owner and country.
DO $$
DECLARE on_ boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'mig_campaigns_v1') THEN
    SELECT COALESCE((value->'autopilot'->>'on')::boolean, false) INTO on_ FROM app_settings WHERE key = 'integrations';
    INSERT INTO campaigns (name, owner_id, market, status, started_at)
      SELECT 'Default ' || upper(market), owner_id, market, CASE WHEN COALESCE(on_, false) THEN 'running' ELSE 'paused' END, now()
        FROM (SELECT DISTINCT owner_id, market FROM remakes WHERE autopilot IN ('waiting','running','stopped') AND campaign_id IS NULL AND owner_id IS NOT NULL) t;
    UPDATE remakes r SET campaign_id = c.id FROM campaigns c
     WHERE r.campaign_id IS NULL AND r.autopilot IN ('waiting','running','stopped') AND c.owner_id = r.owner_id AND c.market = r.market AND c.name = 'Default ' || upper(r.market);
    INSERT INTO app_settings (key, value) VALUES ('mig_campaigns_v1', 'true'::jsonb);
  END IF;
END $$;

ALTER TABLE country_settings ADD COLUMN IF NOT EXISTS hashtags text[];   -- big food hashtags of the country (NULL = built-in list)

-- Recipe link by time: the link comment goes up X minutes after the reel is posted (NULL = when it reaches its views goal).
ALTER TABLE fb_pages ADD COLUMN IF NOT EXISTS link_after_min integer;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS link_after_min integer;
-- Comment templates chosen for this post (ids from Settings → Comment templates; NULL = the default one).
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS comment_tpl text;
ALTER TABLE remake_posts ADD COLUMN IF NOT EXISTS link_tpl text;

-- Duplicate: a new remake of the same original video, in the same country (a fresh image, video and voice).
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS duplicate_of uuid;

-- Voice hook: the voice starts with "Stop scrolling!" (in the country's language).
ALTER TABLE remakes ADD COLUMN IF NOT EXISTS stop_line boolean NOT NULL DEFAULT false;
