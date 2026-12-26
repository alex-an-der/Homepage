<?php
declare(strict_types=1);

const DATA_DIR   = __DIR__ . '/data';
const IMG_DIR    = DATA_DIR . '/img';
const STORE_FILE = DATA_DIR . '/bookmarks.json';
const AUTH_FILE  = DATA_DIR . '/auth.php';
const FAIL_FILE  = DATA_DIR . '/logins.json';
const LANG_DIR   = __DIR__ . '/lang';

const COOKIE         = 'homepage_login';
const LOGIN_DAYS     = 180;
const MIN_PASSWORD   = 10;
const MAX_FAILS      = 10;
const FAIL_WINDOW    = 900;
const MAX_IMAGE_SIZE = 2_000_000;

ini_set('display_errors', '0');

// ---------- Language ----------

/** First language from the browser settings that has a file in lang/, otherwise English. */
function language(): string
{
    static $language = null;
    if ($language !== null) {
        return $language;
    }
    $wanted = [];
    foreach (explode(',', strtolower($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '')) as $part) {
        if (preg_match('/^\s*([a-z]{2})(?:-[a-z0-9-]+)?\s*(?:;\s*q=([0-9.]+))?\s*$/', $part, $m)) {
            $wanted[$m[1]] = max($wanted[$m[1]] ?? 0.0, (float) ($m[2] ?? 1));
        }
    }
    arsort($wanted);
    foreach (array_filter($wanted) as $code => $quality) {
        $code = ['no' => 'nb', 'nn' => 'nb'][$code] ?? $code; // Norwegian has several codes
        if ($code === 'en' || is_file(LANG_DIR . "/$code.json")) {
            return $language = $code;
        }
    }
    return $language = 'en';
}

/** Translations keyed by the English text. Empty for English. */
function texts(): array
{
    static $texts = null;
    if ($texts === null) {
        $file = LANG_DIR . '/' . language() . '.json';
        $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : [];
        $texts = is_array($data) ? $data : [];
    }
    return $texts;
}

/** Translates an English text and fills in placeholders such as {n}. */
function t(string $text, array $values = []): string
{
    $out = texts()[$text] ?? $text;
    foreach ($values as $key => $value) {
        $out = str_replace('{' . $key . '}', (string) $value, $out);
    }
    return $out;
}

// ---------- Storage ----------

function ensure_dirs(): bool
{
    foreach ([DATA_DIR, IMG_DIR] as $dir) {
        if (!is_dir($dir) && !@mkdir($dir, 0750, true)) {
            return false;
        }
    }
    if (!is_file(DATA_DIR . '/.htaccess')) {
        @file_put_contents(DATA_DIR . '/.htaccess', "Require all denied\n");
    }
    return is_writable(DATA_DIR) && is_writable(IMG_DIR);
}

/** Writes to a temporary file first, so a half-written file is never left behind. */
function write_atomic(string $file, string $content): void
{
    $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (file_put_contents($tmp, $content) !== strlen($content) || !rename($tmp, $file)) {
        @unlink($tmp);
        throw new RuntimeException(t('Could not write the file.'));
    }
}

function with_lock(callable $fn): mixed
{
    $lock = fopen(DATA_DIR . '/.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) {
        throw new RuntimeException(t('Storage is locked.'));
    }
    try {
        return $fn();
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}

function load_store(): array
{
    if (!is_file(STORE_FILE)) {
        return ['rev' => 0, 'settings' => clean_settings(null), 'bookmarks' => []];
    }
    $data = json_decode((string) file_get_contents(STORE_FILE), true);
    if (!is_array($data) || !is_array($data['bookmarks'] ?? null)) {
        // Do not treat this as empty: the next save would overwrite everything.
        throw new RuntimeException(t('data/bookmarks.json is not valid JSON.'));
    }
    return [
        'rev'       => (int) ($data['rev'] ?? 0),
        'settings'  => clean_settings($data['settings'] ?? null),
        'bookmarks' => clean_bookmarks($data['bookmarks']),
    ];
}

/** Date and time display: on, off or pc (hidden on phones). */
function clean_settings(mixed $settings): array
{
    $out = [];
    foreach (['date', 'time'] as $key) {
        $value = is_array($settings) ? ($settings[$key] ?? null) : null;
        $out[$key] = in_array($value, ['on', 'off', 'pc'], true) ? $value : 'on';
    }
    return $out;
}

/**
 * Flat list of bookmarks and groups. "parent" is the ID of the group an item is in,
 * empty means the home page. Groups can be nested to any depth.
 */
function clean_bookmarks(array $list): array
{
    $out = [];
    $ids = [];
    $parents = []; // group => group above it
    foreach ($list as $item) {
        if (!is_array($item)) {
            continue;
        }
        $text = fn(string $key): string => is_string($item[$key] ?? null) ? trim($item[$key]) : '';
        $group = ($item['group'] ?? false) === true;
        $url = $group ? '' : $text('url');
        if (!$group && !is_web_url($url)) {
            continue;
        }
        $id = $text('id');
        if (!preg_match('/^[a-z0-9]{6,32}$/', $id) || isset($ids[$id])) {
            $id = bin2hex(random_bytes(6));
        }
        $ids[$id] = true;
        if ($group) {
            $parents[$id] = $text('parent');
        }
        $image = $text('image');
        $out[] = [
            'id'     => $id,
            'title'  => $text('title') !== '' ? $text('title') : ($group ? t('Group') : (string) parse_url($url, PHP_URL_HOST)),
            'url'    => $url,
            'image'  => is_image_name($image) ? $image : '',
            'custom' => ($item['custom'] ?? false) === true,
            'group'  => $group,
            'parent' => $text('parent'),
        ];
    }
    foreach ($out as &$item) {
        // The way up must end at the home page. If a group is missing or the path loops,
        // the item moves to the home page; otherwise it would be unreachable.
        $seen = [$item['id']];
        for ($up = $item['parent']; $up !== ''; $up = $parents[$up]) {
            if (!isset($parents[$up]) || in_array($up, $seen, true)) {
                $item['parent'] = '';
                if ($item['group']) {
                    $parents[$item['id']] = '';
                }
                break;
            }
            $seen[] = $up;
        }
    }
    unset($item);
    return $out;
}

/**
 * Removes images that have been unused for a day. Until then they may still be needed,
 * by an open editor or to undo a change.
 */
function prune_images(array $bookmarks, array $before): void
{
    $used = array_flip(array_column($bookmarks, 'image'));
    $usedBefore = array_flip(array_column($before, 'image'));
    foreach (glob(IMG_DIR . '/*') ?: [] as $file) {
        $name = basename($file);
        if (isset($used[$name])) {
            continue;
        }
        if (isset($usedBefore[$name])) {
            @touch($file); // unused from now on
        } elseif (filemtime($file) < time() - 86400) {
            @unlink($file);
        }
    }
}

// ---------- Images ----------

const IMAGE_TYPES = [
    'png'  => 'image/png',
    'jpg'  => 'image/jpeg',
    'gif'  => 'image/gif',
    'webp' => 'image/webp',
    'ico'  => 'image/x-icon',
    'svg'  => 'image/svg+xml',
];

function is_image_name(string $name): bool
{
    return preg_match('/^[a-f0-9]{40}\.(png|jpg|gif|webp|ico|svg)$/D', $name) === 1;
}

/** Detects the type from the content, not from the name or header. */
function image_type(string $bytes): ?string
{
    return match (true) {
        str_starts_with($bytes, "\x89PNG\r\n\x1a\n") => 'png',
        str_starts_with($bytes, "\xFF\xD8\xFF") => 'jpg',
        str_starts_with($bytes, 'GIF8') => 'gif',
        str_starts_with($bytes, 'RIFF') && substr($bytes, 8, 4) === 'WEBP' => 'webp',
        str_starts_with($bytes, "\0\0\1\0") => 'ico',
        preg_match('/^(\xEF\xBB\xBF)?\s*(<\?xml.*?\?>\s*|<!--.*?-->\s*|<!DOCTYPE svg.*?>\s*)*<svg[\s>]/is', $bytes) === 1 => 'svg',
        default => null,
    };
}

function store_image(string $bytes): ?string
{
    $type = strlen($bytes) <= MAX_IMAGE_SIZE ? image_type($bytes) : null;
    if ($type === null) {
        return null;
    }
    $name = sha1($bytes) . '.' . $type;
    if (is_file(IMG_DIR . '/' . $name)) {
        touch(IMG_DIR . '/' . $name);
    } else {
        write_atomic(IMG_DIR . '/' . $name, $bytes);
    }
    return $name;
}

// ---------- Favicon ----------

function is_web_url(string $url): bool
{
    return preg_match('~^https?://[^\s/?#]+~i', $url) === 1 && (string) parse_url($url, PHP_URL_HOST) !== '';
}

/** @return array{body:string,url:string,status:int}|null */
function fetch_url(string $url, int $limit, float $deadline): ?array
{
    $left = (int) ceil($deadline - microtime(true));
    if ($left < 1 || !is_web_url($url) || !function_exists('curl_init')) {
        return null;
    }
    $body = '';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION  => true,
        CURLOPT_MAXREDIRS       => 5,
        CURLOPT_PROTOCOLS       => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT  => 4,
        CURLOPT_TIMEOUT         => min(7, $left),
        CURLOPT_ENCODING        => '',
        CURLOPT_COOKIEFILE      => '',
        CURLOPT_USERAGENT       => 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
        CURLOPT_HTTPHEADER      => ['Accept: text/html,image/*,*/*;q=0.8', 'Accept-Language: ' . ($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? 'en')],
        CURLOPT_WRITEFUNCTION   => function ($ch, string $chunk) use (&$body, $limit): int {
            $body .= $chunk;
            return strlen($body) > $limit ? 0 : strlen($chunk); // 0 aborts the download
        },
    ]);
    curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $final = (string) curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
    return $status === 0 ? null : ['body' => $body, 'url' => $final, 'status' => $status];
}

function resolve_url(string $base, string $ref): string
{
    if (preg_match('~^[a-z][a-z0-9+.-]*:~i', $ref)) {
        return $ref;
    }
    $p = parse_url($base);
    if (str_starts_with($ref, '//')) {
        return $p['scheme'] . ':' . $ref;
    }
    $origin = $p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '');
    if (str_starts_with($ref, '/')) {
        return $origin . $ref;
    }
    $path = $p['path'] ?? '/';
    return $origin . substr($path, 0, (int) strrpos($path, '/') + 1) . $ref;
}

function html_attributes(string $tag): array
{
    preg_match_all('/([a-z:-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'>]+))/i', $tag, $m, PREG_SET_ORDER);
    $out = [];
    foreach ($m as $a) {
        $out[strtolower($a[1])] = html_entity_decode($a[4] ?? $a[3] ?? $a[2] ?? '', ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }
    return $out;
}

/** Fetches the page title and the best icon directly from the target site. */
function lookup_site(string $url): array
{
    $deadline = microtime(true) + 14;
    $page = fetch_url($url, 1_000_000, $deadline);
    $base = $page['url'] ?? $url;
    $title = '';
    $icons = [];

    if ($page !== null) {
        $html = $page['body'];
        if ($page['status'] < 400 && preg_match('~<title[^>]*>(.*?)</title>~is', $html, $m)) {
            $raw = $m[1];
            if (!preg_match('//u', $raw)) {
                $raw = function_exists('mb_convert_encoding') ? mb_convert_encoding($raw, 'UTF-8', 'Windows-1252') : '';
            }
            $title = trim((string) preg_replace('/\s+/u', ' ', html_entity_decode($raw, ENT_QUOTES | ENT_HTML5, 'UTF-8')));
        }
        preg_match_all('/<link\b(?:"[^"]*"|\'[^\']*\'|[^>])*>/i', $html, $tags);
        foreach ($tags[0] as $tag) {
            $a = html_attributes($tag);
            $rel = preg_split('/\s+/', strtolower($a['rel'] ?? ''));
            $apple = (bool) array_intersect($rel, ['apple-touch-icon', 'apple-touch-icon-precomposed']);
            if (empty($a['href']) || (!$apple && !in_array('icon', $rel, true))) {
                continue;
            }
            $size = $apple ? 180 : 32;
            if (preg_match('/(\d+)x\d+/i', $a['sizes'] ?? '', $s)) {
                $size = (int) $s[1];
            } elseif (preg_match('/\.svg($|\?)/i', $a['href']) || ($a['type'] ?? '') === 'image/svg+xml') {
                $size = 170;
            }
            // More than 256 px adds nothing on a tile but costs loading time.
            $icons[resolve_url($base, $a['href'])] = $size > 256 ? 100 : $size;
        }
    }
    arsort($icons);
    $candidates = array_slice(array_keys($icons), 0, 3);
    $candidates[] = resolve_url($base, '/favicon.ico');

    foreach (array_unique($candidates) as $candidate) {
        $icon = fetch_url($candidate, MAX_IMAGE_SIZE, $deadline);
        if ($icon !== null && $icon['status'] < 400 && ($name = store_image($icon['body'])) !== null) {
            return ['title' => $title, 'image' => $name];
        }
    }
    return ['title' => $title, 'image' => ''];
}

// ---------- Sign-in ----------

function auth_config(): ?array
{
    return is_file(AUTH_FILE) ? require AUTH_FILE : null;
}

/** Also creates a new signing key, which signs out all other devices. */
function set_password(string $password): void
{
    $config = ['hash' => password_hash($password, PASSWORD_DEFAULT), 'secret' => bin2hex(random_bytes(32))];
    write_atomic(AUTH_FILE, "<?php\nreturn " . var_export($config, true) . ";\n");
    if (function_exists('opcache_invalidate')) {
        @opcache_invalidate(AUTH_FILE, true);
    }
    send_cookie($config);
}

function send_cookie(?array $config): void
{
    $expires = $config ? time() + LOGIN_DAYS * 86400 : 1;
    $value = $config ? $expires . '.' . hash_hmac('sha256', (string) $expires, $config['secret']) : '';
    setcookie(COOKIE, $value, [
        'expires'  => $expires,
        'path'     => rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'])), '/') . '/',
        'secure'   => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function is_https(): bool
{
    return !in_array(strtolower($_SERVER['HTTPS'] ?? ''), ['', 'off'], true)
        || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

function is_logged_in(): bool
{
    $config = auth_config();
    $cookie = $_COOKIE[COOKIE] ?? '';
    if ($config === null || !is_string($cookie) || !preg_match('/^(\d+)\.([a-f0-9]{64})$/D', $cookie, $m)) {
        return false;
    }
    return (int) $m[1] > time() && hash_equals(hash_hmac('sha256', $m[1], $config['secret']), $m[2]);
}

/** @return string|null Error message, or null if the new password can be used */
function check_new_password(string $password, mixed $repeat): ?string
{
    if (strlen($password) < MIN_PASSWORD) {
        return t('Please use at least {n} characters.', ['n' => MIN_PASSWORD]);
    }
    return $password === $repeat ? null : t('The passwords do not match.');
}

/**
 * Checks the password and limits the number of attempts.
 * @return string|null Error message, or null if it is correct
 */
function check_password(string $password): ?string
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    // Count the attempt before checking it, so parallel requests cannot bypass the limit.
    $blocked = with_lock(function () use ($ip): bool {
        $fails = read_fails();
        if (count($fails[$ip] ?? []) >= MAX_FAILS) {
            return true;
        }
        $fails[$ip][] = time();
        write_atomic(FAIL_FILE, json_encode($fails));
        return false;
    });
    if ($blocked) {
        return t('Too many attempts. Please try again in 15 minutes.');
    }
    if (!password_verify($password, auth_config()['hash'])) {
        return t('Wrong password.');
    }
    with_lock(function () use ($ip): void {
        $fails = read_fails();
        unset($fails[$ip]);
        write_atomic(FAIL_FILE, json_encode($fails ?: new stdClass()));
    });
    return null;
}

function read_fails(): array
{
    $fails = is_file(FAIL_FILE) ? json_decode((string) file_get_contents(FAIL_FILE), true) : [];
    $since = time() - FAIL_WINDOW;
    return array_filter(array_map(
        fn($times) => array_values(array_filter((array) $times, fn($t) => $t > $since)),
        is_array($fails) ? $fails : []
    ));
}
