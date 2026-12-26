<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

function reply(mixed $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

header('X-Content-Type-Options: nosniff');

if (!is_logged_in()) {
    reply(['error' => t('Not signed in.')], 401);
}

// Serve an image
if (isset($_GET['img'])) {
    $name = is_string($_GET['img']) ? $_GET['img'] : '';
    if (!is_image_name($name) || !is_file(IMG_DIR . '/' . $name)) {
        reply(['error' => t('Image not found.')], 404);
    }
    header('Content-Type: ' . IMAGE_TYPES[pathinfo($name, PATHINFO_EXTENSION)]);
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox");
    header('Cache-Control: private, max-age=31536000, immutable');
    header('Content-Length: ' . filesize(IMG_DIR . '/' . $name));
    readfile(IMG_DIR . '/' . $name);
    exit;
}

$action = $_GET['action'] ?? '';

try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'state') {
        reply(load_store());
    }

    // Custom header: other sites cannot set it without CORS permission.
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'homepage') {
        reply(['error' => t('Invalid request.')], 400);
    }
    $body = (string) file_get_contents('php://input');

    if ($action === 'upload') {
        $name = store_image($body);
        $name !== null ? reply(['image' => $name]) : reply(['error' => t('This image format is not supported.')], 415);
    }

    $input = json_decode($body, true);
    if (!is_array($input)) {
        reply(['error' => t('Invalid data.')], 400);
    }

    if ($action === 'lookup') {
        $url = is_string($input['url'] ?? null) ? $input['url'] : '';
        is_web_url($url) ? reply(lookup_site($url)) : reply(['error' => t('Invalid address.')], 400);
    }

    if ($action === 'password') {
        $text = fn(string $key): string => is_string($input[$key] ?? null) ? $input[$key] : '';
        $error = check_new_password($text('new'), $text('repeat')) ?? check_password($text('current'));
        if ($error !== null) {
            reply(['error' => $error], 403); // not 401: this device is still signed in
        }
        set_password($text('new'));
        reply(['ok' => true]);
    }

    if ($action === 'save') {
        if (!is_array($input['bookmarks'] ?? null) || !is_int($input['rev'] ?? null)) {
            reply(['error' => t('Invalid data.')], 400);
        }
        [$status, $store] = with_lock(function () use ($input): array {
            $current = load_store();
            if ($current['rev'] !== $input['rev']) {
                return [409, $current]; // Another device was faster
            }
            $next = [
                'rev'       => $current['rev'] + 1,
                'settings'  => clean_settings($input['settings'] ?? $current['settings']),
                'bookmarks' => clean_bookmarks($input['bookmarks']),
            ];
            write_atomic(STORE_FILE, json_encode(
                $next,
                JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
            ));
            prune_images($next['bookmarks'], $current['bookmarks']);
            return [200, $next];
        });
        reply($store, $status);
    }

    reply(['error' => t('Unknown action.')], 404);
} catch (Throwable $e) {
    error_log((string) $e);
    reply(['error' => $e instanceof RuntimeException ? $e->getMessage() : t('Server error.')], 500);
}
