<?php
/**
 * Plugin Name: Story Reels Connector
 * Description: Receives recipe articles from your Story Reels platform: creates or updates the post, with the reference image as featured image, and sends the link back. Your site asks the platform (every 5 minutes or "Sync now"), so bot protection on the site does not block it.
 * Version: 1.3.0
 * Requires at least: 5.6
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) exit;

const SRC_OPT = 'src_settings';
const SRC_LOG = 'src_log';
const SRC_HOOK = 'src_sync_event';

// A plugin downloaded from the platform's "My sites" page comes with its connection built in (config.php).
if (file_exists(__DIR__ . '/config.php')) require_once __DIR__ . '/config.php';

function src_builtin() {
    return defined('SRC_PLATFORM') && defined('SRC_SITE') && defined('SRC_KEY');
}

/** The platform's host name (from the built-in connection or the saved settings). */
function src_platform_host() {
    $o = get_option(SRC_OPT, []);
    $url = defined('SRC_PLATFORM') ? SRC_PLATFORM : ($o['platform'] ?? '');
    return $url ? wp_parse_url($url, PHP_URL_HOST) : '';
}

/*
 * Sites with WP_HTTP_BLOCK_EXTERNAL block every outgoing request except WP_ACCESSIBLE_HOSTS.
 * If the site has no allow-list yet, allow only the platform (everything else stays blocked).
 * If it already has one, src_http() reaches the platform directly with cURL instead.
 */
if (defined('WP_HTTP_BLOCK_EXTERNAL') && WP_HTTP_BLOCK_EXTERNAL && !defined('WP_ACCESSIBLE_HOSTS')) {
    $src_host = src_platform_host();
    if ($src_host) define('WP_ACCESSIBLE_HOSTS', $src_host);
}

function src_blocked($url) {
    if (!defined('WP_HTTP_BLOCK_EXTERNAL') || !WP_HTTP_BLOCK_EXTERNAL) return false;
    $host = wp_parse_url($url, PHP_URL_HOST);
    $allowed = defined('WP_ACCESSIBLE_HOSTS') ? array_map('trim', explode(',', WP_ACCESSIBLE_HOSTS)) : [];
    return !in_array($host, $allowed, true);
}

/**
 * HTTP to the platform: WordPress HTTP API normally; direct cURL (same SSL checks) when the site's
 * allow-list can't include the platform. Returns ['code' => int, 'body' => string, 'type' => string] or WP_Error.
 */
function src_http($method, $url, $headers = [], $body = null, $timeout = 30) {
    if (!src_blocked($url)) {
        $args = ['timeout' => $timeout, 'headers' => $headers];
        if ($method === 'POST') { $args['body'] = $body; $res = wp_remote_post($url, $args); }
        else $res = wp_remote_get($url, $args);
        if (is_wp_error($res)) return $res;
        return ['code' => (int) wp_remote_retrieve_response_code($res), 'body' => (string) wp_remote_retrieve_body($res), 'type' => (string) wp_remote_retrieve_header($res, 'content-type')];
    }
    if (!function_exists('curl_init')) return new WP_Error('src', 'This site blocks outgoing connections and PHP cURL is not available.');
    $ch = curl_init($url);
    $h = [];
    foreach ($headers as $k => $v) $h[] = "$k: $v";
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3,
        CURLOPT_TIMEOUT => $timeout, CURLOPT_HTTPHEADER => $h, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
    ]);
    if ($method === 'POST') { curl_setopt($ch, CURLOPT_POST, true); curl_setopt($ch, CURLOPT_POSTFIELDS, $body); }
    $out = curl_exec($ch);
    if ($out === false) { $e = curl_error($ch); curl_close($ch); return new WP_Error('src', 'Connection failed: ' . $e); }
    $r = ['code' => (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE), 'body' => (string) $out, 'type' => (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE)];
    curl_close($ch);
    return $r;
}

function src_opts() {
    $o = wp_parse_args(get_option(SRC_OPT, []), ['platform' => '', 'site' => '', 'key' => '', 'author' => 0]);
    if (src_builtin()) { $o['platform'] = SRC_PLATFORM; $o['site'] = SRC_SITE; $o['key'] = SRC_KEY; }
    return $o;
}

function src_log($msg) {
    $log = get_option(SRC_LOG, []);
    array_unshift($log, '[' . current_time('mysql') . '] ' . $msg);
    update_option(SRC_LOG, array_slice($log, 0, 30), false);
}

/* ---------------------------------------------------------------- schedule: every 5 minutes */
add_filter('cron_schedules', function ($s) {
    $s['src_5min'] = ['interval' => 300, 'display' => 'Every 5 minutes (Story Reels)'];
    return $s;
});
register_activation_hook(__FILE__, function () {
    if (!wp_next_scheduled(SRC_HOOK)) wp_schedule_event(time() + 60, 'src_5min', SRC_HOOK);
    // First check right away, so the platform shows the site as connected.
    wp_schedule_single_event(time() + 5, SRC_HOOK);
});
register_deactivation_hook(__FILE__, function () {
    wp_clear_scheduled_hook(SRC_HOOK);
});
add_action(SRC_HOOK, 'src_sync');

/*
 * Instant publishing: the platform calls this right after it queues an article, so the site doesn't
 * wait for WordPress cron (which only runs when the site gets visits). Same key as the feed.
 */
/**
 * Link preview on Facebook: Open Graph tags on posts (picture, title, description), so the recipe link
 * in the reel comment shows a big card. Skipped when an SEO plugin already prints them.
 */
add_action('wp_head', function () {
    if (!is_singular('post')) return;
    if (defined('WPSEO_VERSION') || class_exists('RankMath') || defined('RANK_MATH_VERSION') || defined('AIOSEO_VERSION') || defined('SEOPRESS_VERSION') || class_exists('Jetpack')) return;
    $id = get_queried_object_id();
    $title = get_post_meta($id, 'rank_math_title', true) ?: get_the_title($id);
    $desc = get_post_meta($id, '_yoast_wpseo_metadesc', true) ?: get_the_excerpt($id);
    $wide = get_post_meta($id, '_src_og_image', true);
    $img = $wide ?: get_the_post_thumbnail_url($id, 'full');
    $tags = [
        'og:type' => 'article', 'og:site_name' => get_bloginfo('name'), 'og:url' => get_permalink($id),
        'og:title' => wp_strip_all_tags($title), 'og:description' => wp_trim_words(wp_strip_all_tags($desc), 40),
    ];
    if ($img) {
        $tags['og:image'] = $img;
        $meta = $wide ? ['width' => 1200, 'height' => 630] : wp_get_attachment_metadata(get_post_thumbnail_id($id));
        if (!empty($meta['width'])) { $tags['og:image:width'] = $meta['width']; $tags['og:image:height'] = $meta['height']; }
    }
    foreach ($tags as $k => $v) if ($v !== '' && $v !== null) echo '<meta property="' . esc_attr($k) . '" content="' . esc_attr($v) . '" />' . "\n";
    echo '<meta name="twitter:card" content="summary_large_image" />' . "\n";
}, 5);

add_action('rest_api_init', function () {
    register_rest_route('story-reels/v1', '/sync', [
        'methods'             => 'POST',
        'permission_callback' => function ($req) {
            $o = src_opts();
            $k = (string) $req->get_header('x-sr-key');
            return $o['key'] !== '' && $k !== '' && hash_equals((string) $o['key'], $k);
        },
        'callback'            => function () {
            if (function_exists('set_time_limit')) @set_time_limit(180);
            return ['ok' => true, 'result' => src_sync(), 'version' => '1.2.0'];
        },
    ]);
});

/* ---------------------------------------------------------------- calls to the platform */
function src_call($method, $path, $body = null) {
    $o = src_opts();
    if (!$o['platform'] || !$o['site'] || !$o['key']) return new WP_Error('src', 'Fill in the platform URL, site id and key.');
    $url = untrailingslashit($o['platform']) . $path;
    $headers = ['x-sr-key' => $o['key'], 'Content-Type' => 'application/json'];
    $res = $method === 'GET'
        ? src_http('GET', add_query_arg('site', rawurlencode($o['site']), $url), $headers)
        : src_http('POST', $url, $headers, wp_json_encode(array_merge(['site' => $o['site']], (array) $body)));
    if (is_wp_error($res)) return $res;
    $data = json_decode($res['body'], true);
    if ($res['code'] >= 400) return new WP_Error('src', 'Platform ' . $res['code'] . ': ' . ($data['error'] ?? substr($res['body'], 0, 200)));
    return $data;
}

function src_category_id($name) {
    if (!$name) return 0;
    if (ctype_digit($name)) return (int) $name;
    $t = term_exists($name, 'category');
    if ($t) return (int) (is_array($t) ? $t['term_id'] : $t);
    $t = wp_insert_term($name, 'category');
    return is_wp_error($t) ? 0 : (int) $t['term_id'];
}

function src_author() {
    $o = src_opts();
    if ($o['author'] && get_userdata((int) $o['author'])) return (int) $o['author'];
    $admins = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
    return $admins ? (int) $admins[0] : 1;
}

/** Download the image from the platform's signed link and add it to the media library. */
function src_sideload($url, $post_id, $slug, $alt) {
    $res = src_http('GET', $url, [], null, 60);
    if (is_wp_error($res)) return $res;
    if ($res['code'] !== 200) return new WP_Error('src', 'HTTP ' . $res['code'] . ' (the link may have expired: click Publish again on the platform)');
    $type = $res['type'];
    $ext = strpos($type, 'jpeg') !== false ? 'jpg' : (strpos($type, 'webp') !== false ? 'webp' : 'png');
    $tmp = wp_tempnam('src-image');
    file_put_contents($tmp, $res['body']);
    $file = ['name' => sanitize_file_name(($slug ?: 'recipe') . '.' . $ext), 'tmp_name' => $tmp];
    $id = media_handle_sideload($file, $post_id, sanitize_text_field($alt));
    if (is_wp_error($id)) { @unlink($tmp); return $id; }
    update_post_meta($id, '_wp_attachment_image_alt', sanitize_text_field($alt));
    return $id;
}

/** Create or update one article. Returns [post_id, media_id] or WP_Error. */
function src_publish_item($it) {
    require_once ABSPATH . 'wp-admin/includes/media.php';
    require_once ABSPATH . 'wp-admin/includes/file.php';
    require_once ABSPATH . 'wp-admin/includes/image.php';

    $post_id = !empty($it['post_id']) && get_post((int) $it['post_id']) ? (int) $it['post_id'] : 0;
    $media_id = !empty($it['media_id']) && get_post((int) $it['media_id']) ? (int) $it['media_id'] : 0;

    if (!empty($it['image_url']) && (!$media_id || !empty($it['image_changed']))) {
        $m = src_sideload($it['image_url'], $post_id, (string) ($it['slug'] ?? 'recipe'), (string) ($it['image_alt'] ?? ''));
        if (is_wp_error($m)) return new WP_Error('src', 'Image download failed: ' . $m->get_error_message());
        $media_id = (int) $m;
    }

    $html = (string) ($it['html'] ?? '');
    if (!empty($it['image_in_content']) && $media_id) {
        $html = '<figure class="wp-block-image size-large">' . wp_get_attachment_image($media_id, 'large') . "</figure>\n" . $html;
    }
    $data = [
        'post_title'   => sanitize_text_field($it['title'] ?? ''),
        'post_content' => wp_kses_post($html),
        'post_excerpt' => sanitize_text_field($it['excerpt'] ?? ''),
        'post_name'    => sanitize_title($it['slug'] ?? ''),
        'post_status'  => ($it['status'] ?? '') === 'publish' ? 'publish' : 'draft',
        'post_type'    => 'post',
    ];
    $cat = src_category_id($it['category'] ?? '');
    if ($cat) $data['post_category'] = [$cat];

    if ($post_id) {
        $data['ID'] = $post_id;
        $r = wp_update_post($data, true);
    } else {
        $data['post_author'] = src_author();
        $r = wp_insert_post($data, true);
    }
    if (is_wp_error($r)) return $r;
    $post_id = (int) $r;
    if ($media_id) {
        set_post_thumbnail($post_id, $media_id);
        wp_update_post(['ID' => $media_id, 'post_parent' => $post_id]);
    }
    // Wide picture for the Facebook link preview (1200x630), downloaded once per new picture.
    if (!empty($it['og_image_url']) && get_post_meta($post_id, '_src_og_path', true) !== (string) ($it['og_image_path'] ?? '')) {
        $og = src_sideload($it['og_image_url'], $post_id, (string) ($it['slug'] ?? 'recipe') . '-share', (string) ($it['image_alt'] ?? ''));
        if (!is_wp_error($og)) {
            update_post_meta($post_id, '_src_og_image', wp_get_attachment_url((int) $og));
            update_post_meta($post_id, '_src_og_path', (string) ($it['og_image_path'] ?? ''));
        }
    }
    // SEO plugins, if present.
    if (!empty($it['seo_title'])) {
        update_post_meta($post_id, '_yoast_wpseo_title', sanitize_text_field($it['seo_title']));
        update_post_meta($post_id, 'rank_math_title', sanitize_text_field($it['seo_title']));
    }
    if (!empty($it['excerpt'])) {
        update_post_meta($post_id, '_yoast_wpseo_metadesc', sanitize_text_field($it['excerpt']));
        update_post_meta($post_id, 'rank_math_description', sanitize_text_field($it['excerpt']));
    }
    return [$post_id, $media_id];
}

function src_sync() {
    if (get_transient('src_running')) return 'A sync is already running.';
    set_transient('src_running', 1, 5 * MINUTE_IN_SECONDS);
    $feed = src_call('GET', '/api/wp-feed?wp=' . rawurlencode(get_bloginfo('version')) . '&url=' . rawurlencode(home_url('/')));
    if (is_wp_error($feed)) { delete_transient('src_running'); src_log('Error: ' . $feed->get_error_message()); return $feed->get_error_message(); }
    $done = 0;
    foreach (($feed['items'] ?? []) as $it) {
        $res = src_publish_item($it);
        if (is_wp_error($res)) {
            src_call('POST', '/api/wp-feed/ack', ['remake_id' => $it['remake_id'], 'error' => $res->get_error_message()]);
            src_log('Failed "' . ($it['title'] ?? '') . '": ' . $res->get_error_message());
            continue;
        }
        [$post_id, $media_id] = $res;
        src_call('POST', '/api/wp-feed/ack', [
            'remake_id'  => $it['remake_id'],
            'post_id'    => $post_id,
            'media_id'   => $media_id,
            'image_path' => $it['image_path'] ?? null,
            'link'       => get_permalink($post_id),
            'status'     => get_post_status($post_id),
        ]);
        src_log('Saved "' . ($it['title'] ?? '') . '" (#' . $post_id . ', ' . get_post_status($post_id) . ')');
        $done++;
    }
    delete_transient('src_running');
    if (!$done) src_log('Checked: nothing new.');
    return $done ? "$done article(s) saved." : 'Nothing new.';
}

/* ---------------------------------------------------------------- settings page */
add_action('admin_menu', function () {
    add_options_page('Story Reels', 'Story Reels', 'manage_options', 'story-reels', 'src_page');
});

function src_page() {
    if (!current_user_can('manage_options')) return;
    $msg = '';
    if (isset($_POST['src_save']) && check_admin_referer('src_save')) {
        $prev = get_option(SRC_OPT, []);
        update_option(SRC_OPT, [
            'platform' => src_builtin() ? '' : esc_url_raw(trim(wp_unslash($_POST['platform'] ?? ''))),
            'site'     => src_builtin() ? '' : sanitize_text_field(wp_unslash($_POST['site'] ?? '')),
            'key'      => src_builtin() ? '' : sanitize_text_field(wp_unslash($_POST['key'] ?? '')),
            'author'   => (int) ($_POST['author'] ?? ($prev['author'] ?? 0)),
        ]);
        if (!wp_next_scheduled(SRC_HOOK)) wp_schedule_event(time() + 60, 'src_5min', SRC_HOOK);
        $msg = 'Saved.';
    }
    if (isset($_POST['src_sync']) && check_admin_referer('src_save')) $msg = src_sync();
    $o = src_opts();
    $log = get_option(SRC_LOG, []);
    ?>
    <div class="wrap">
      <h1>Story Reels Connector</h1>
      <?php if ($msg) echo '<div class="notice notice-info"><p>' . esc_html($msg) . '</p></div>'; ?>
      <form method="post">
        <?php wp_nonce_field('src_save'); ?>
        <?php if (src_builtin()): ?>
          <p>✅ Connected to <b><?php echo esc_html(SRC_PLATFORM); ?></b> as site <code><?php echo esc_html(SRC_SITE); ?></code>. Nothing to fill in.</p>
        <?php else: ?>
          <p>Copy these 3 values from your platform (My sites), or download the plugin from there: it comes already connected.</p>
        <?php endif; ?>
        <table class="form-table">
          <?php if (!src_builtin()): ?>
          <tr><th>Platform URL</th><td><input class="regular-text" name="platform" value="<?php echo esc_attr($o['platform']); ?>" placeholder="https://your-platform.up.railway.app"></td></tr>
          <tr><th>Site id</th><td><input class="regular-text" name="site" value="<?php echo esc_attr($o['site']); ?>"></td></tr>
          <tr><th>Site key</th><td><input class="regular-text" type="password" name="key" value="<?php echo esc_attr($o['key']); ?>"></td></tr>
          <?php endif; ?>
          <tr><th>Post author</th><td><?php wp_dropdown_users(['name' => 'author', 'selected' => $o['author'], 'show_option_none' => 'First administrator', 'option_none_value' => 0, 'capability' => ['edit_posts']]); ?></td></tr>
        </table>
        <p><button class="button button-primary" name="src_save" value="1">Save</button>
           <button class="button" name="src_sync" value="1">Sync now</button></p>
      </form>
      <p class="description">The site checks the platform every 5 minutes (WordPress cron runs when the site gets visits).</p>
      <h2>Last activity</h2>
      <pre style="background:#fff;padding:10px;max-height:320px;overflow:auto"><?php echo esc_html(implode("\n", $log) ?: 'Nothing yet.'); ?></pre>
    </div>
    <?php
}
