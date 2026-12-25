<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

header("Content-Security-Policy: default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');

$error = null;
$fatal = null;
$store = null;
$post = $_SERVER['REQUEST_METHOD'] === 'POST';

try {
    if (!ensure_dirs()) {
        throw new RuntimeException('The "data" folder is not writable. Please give the web server write access.');
    }
    $setup = auth_config() === null;

    if ($post) {
        $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
        if (isset($_POST['logout'])) {
            send_cookie(null);
        } elseif (!$setup) {
            $error = try_login($password);
        } elseif (strlen($password) < MIN_PASSWORD) {
            $error = 'Please use at least ' . MIN_PASSWORD . ' characters.';
        } elseif ($password !== ($_POST['repeat'] ?? '')) {
            $error = 'The passwords do not match.';
        } else {
            set_password($password);
        }
        if ($error === null) {
            header('Location: ./', true, 303);
            exit;
        }
    }
    $app = is_logged_in();
    if ($app) {
        $store = load_store();
    }
} catch (RuntimeException $e) {
    $fatal = $e->getMessage();
    http_response_code(500);
}

$e = fn(string $s): string => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
$asset = fn(string $f): string => "assets/$f?v=" . filemtime(__DIR__ . "/assets/$f");
?>
<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#101418">
<meta name="robots" content="noindex, nofollow">
<title>Start page</title>
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/icon-180.png">
<link rel="manifest" href="assets/manifest.webmanifest">
<link rel="stylesheet" href="<?= $asset('style.css') ?>">
<script src="<?= $asset('theme.js') ?>"></script>
</head>
<?php if ($fatal !== null): ?>
<body class="gate">
<main class="gate-box"><h1>Something is wrong</h1><p><?= $e($fatal) ?></p></main>
</body>
<?php elseif (!$app): ?>
<body class="gate">
<main class="gate-box">
  <h1><?= $setup ? 'Set a password' : 'Sign in' ?></h1>
  <?php if ($setup): ?><p>It protects your bookmarks. At least <?= MIN_PASSWORD ?> characters.</p><?php endif ?>
  <form method="post" action="./">
    <input type="text" name="username" value="homepage" autocomplete="username" hidden>
    <label>Password
      <input type="password" name="password" required autofocus autocomplete="<?= $setup ? 'new-password' : 'current-password' ?>">
    </label>
    <?php if ($setup): ?>
    <label>Repeat password
      <input type="password" name="repeat" required autocomplete="new-password">
    </label>
    <?php endif ?>
    <?php if ($error !== null): ?><p class="error" role="alert"><?= $e($error) ?></p><?php endif ?>
    <button class="btn primary"><?= $setup ? 'Save password' : 'Sign in' ?></button>
  </form>
</main>
</body>
<?php else: ?>
<body>
<header class="top">
  <h1 id="clock"><span id="date"></span> <time id="time"></time></h1>
  <button id="gear" class="icon-btn" aria-label="Edit" aria-pressed="false">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.88 1.2V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-2.9-1.2l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.2-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 2.88 1.2l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.91 10H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/></svg>
  </button>
</header>

<main>
  <div id="settings" class="settings" hidden>
    <?php foreach (['date' => 'Date', 'time' => 'Time'] as $key => $name): ?>
    <fieldset>
      <legend><?= $name ?></legend>
      <div class="choice">
        <?php foreach (['on' => 'On', 'off' => 'Off', 'pc' => 'PC only'] as $value => $label): ?>
        <label><input type="radio" name="<?= $key ?>" value="<?= $value ?>"><span><?= $label ?></span></label>
        <?php endforeach ?>
      </div>
    </fieldset>
    <?php endforeach ?>
  </div>
  <p id="hint" class="hint" hidden><span class="mouse">Drag to sort, click to edit.</span><span class="touch">Hold and drag to sort, tap to edit.</span></p>
  <ul id="grid" class="grid"></ul>
  <div id="empty" class="empty" hidden>
    <p id="empty-text"></p>
    <button id="first" class="btn primary">Add bookmark</button>
  </div>
</main>

<div id="bar" class="bar" hidden>
  <button id="theme" class="btn"></button>
  <form method="post" action="./"><button class="btn" name="logout" value="1">Sign out</button></form>
  <button id="done" class="btn primary">Done</button>
</div>

<dialog id="editor" aria-labelledby="editor-title">
  <form method="dialog" novalidate>
    <h2 id="editor-title" tabindex="-1" autofocus></h2>
    <label id="url-row">Address
      <input id="f-url" type="text" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="example.com">
    </label>
    <p id="url-error" class="error" role="alert" hidden>This is not a valid web address.</p>
    <label>Name
      <input id="f-title" type="text" autocomplete="off" maxlength="80">
    </label>
    <label id="parent-row">Location
      <select id="f-parent"></select>
    </label>
    <div class="image-row">
      <div id="preview" class="thumb"></div>
      <div class="image-actions">
        <button type="button" id="pick" class="btn">Custom image</button>
        <button type="button" id="use-favicon" class="btn">Get favicon</button>
        <button type="button" id="clear-image" class="btn">Remove image</button>
        <span id="image-status" role="status"></span>
      </div>
      <input id="file" type="file" accept="image/*" hidden>
    </div>
    <button type="button" id="open-group" class="btn wide">Open group</button>
    <div class="actions">
      <button type="button" id="delete" class="btn danger">Delete</button>
      <button type="button" id="cancel" class="btn">Cancel</button>
      <button type="submit" class="btn primary">Save</button>
    </div>
  </form>
</dialog>

<div id="toast" class="toast" role="status" hidden><span></span><button class="btn" hidden></button></div>

<script type="application/json" id="store"><?= json_encode($store, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) ?></script>
<script src="assets/sortable.min.js"></script>
<script src="<?= $asset('app.js') ?>"></script>
</body>
<?php endif ?>
</html>
