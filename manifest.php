<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

header('Content-Type: application/manifest+json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-cache');
header('Vary: Accept-Language');

echo json_encode([
    'name'             => t('Start page'),
    'short_name'       => t('Start page'),
    'lang'             => language(),
    'start_url'        => './',
    'scope'            => './',
    'display'          => 'standalone',
    'background_color' => '#101418',
    'theme_color'      => '#101418',
    'icons'            => [
        ['src' => 'assets/icon-180.png', 'sizes' => '180x180', 'type' => 'image/png'],
        ['src' => 'assets/icon-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any maskable'],
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
