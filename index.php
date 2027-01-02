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
        throw new RuntimeException(t('The "data" folder is not writable. Please give the web server write access.'));
    }
    $setup = auth_config() === null;

    if ($post) {
        $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
        if (isset($_POST['logout'])) {
            send_cookie(null);
        } elseif (!$setup) {
            $error = check_password($password);
            if ($error === null) {
                send_cookie(auth_config());
            }
        } else {
            $error = check_new_password($password, $_POST['repeat'] ?? null);
            if ($error === null) {
                set_password($password);
            }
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
// Translated and escaped for HTML
$t = fn(string $text, array $values = []): string => $e(t($text, $values));
$asset = fn(string $f): string => "assets/$f?v=" . filemtime(__DIR__ . "/assets/$f");
?>
<!doctype html>
<html lang="<?= language() ?>" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#101418">
<meta name="robots" content="noindex, nofollow">
<title><?= $t('Start page') ?></title>
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/icon-180.png">
<link rel="manifest" href="manifest.php">
<link rel="stylesheet" href="<?= $asset('style.css') ?>">
<script src="<?= $asset('theme.js') ?>"></script>
</head>
<?php if ($fatal !== null): ?>
<body class="gate">
<main class="gate-box"><h1><?= $t('Something is wrong') ?></h1><p><?= $e($fatal) ?></p></main>
</body>
<?php elseif (!$app): ?>
<body class="gate">
<main class="gate-box">
  <h1><?= $t($setup ? 'Set a password' : 'Sign in') ?></h1>
  <?php if ($setup): ?><p><?= $t('It protects your links. At least {n} characters.', ['n' => MIN_PASSWORD]) ?></p><?php endif ?>
  <form method="post" action="./">
    <input id="username" class="username" type="text" name="username" value="homepage" autocomplete="username" tabindex="-1" aria-hidden="true">
    <label><?= $t('Password') ?>
      <input id="password" type="password" name="password" required autofocus autocomplete="<?= $setup ? 'new-password' : 'current-password' ?>">
    </label>
    <?php if ($setup): ?>
    <label><?= $t('Repeat password') ?>
      <input type="password" name="repeat" required autocomplete="new-password">
    </label>
    <?php endif ?>
    <?php if ($error !== null): ?><p class="error" role="alert"><?= $e($error) ?></p><?php endif ?>
    <button class="btn primary"><?= $t($setup ? 'Save password' : 'Sign in') ?></button>
  </form>
</main>
</body>
<?php else: ?>
<body>
<header class="top">
  <h1 id="clock"><span id="date"></span> <time id="time"></time></h1>
  <button id="gear" class="icon-btn" aria-label="<?= $t('Edit') ?>" aria-pressed="false">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.88 1.2V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-2.9-1.2l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.2-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 2.88 1.2l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.91 10H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/></svg>
  </button>
  <button id="theme" class="icon-btn">
    <svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>
    <svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2Z"/></svg>
  </button>
</header>

<main>
  <div id="settings" class="settings" hidden>
    <?php foreach (['date' => 'Date', 'time' => 'Time'] as $key => $name): ?>
    <fieldset>
      <legend><?= $t($name) ?></legend>
      <div class="choice">
        <?php foreach (['on' => 'On', 'off' => 'Off', 'pc' => 'PC only'] as $value => $label): ?>
        <label><input type="radio" name="<?= $key ?>" value="<?= $value ?>"><span><?= $t($label) ?></span></label>
        <?php endforeach ?>
      </div>
    </fieldset>
    <?php endforeach ?>
    <fieldset>
      <legend><?= $t('Backup') ?></legend>
      <div class="backup">
        <button type="button" id="export" class="btn"><?= $t('Export') ?></button>
        <button type="button" id="import" class="btn"><?= $t('Import') ?></button>
      </div>
      <input id="backup-file" type="file" accept=".json,application/json" hidden>
    </fieldset>
    <button type="button" id="change-password" class="btn"><?= $t('Change password') ?></button>
  </div>
  <p id="hint" class="hint" hidden><span class="mouse"><?= $t('Drag to sort, click to edit.') ?></span><span class="touch"><?= $t('Hold and drag to sort, tap to edit.') ?></span></p>
  <ul id="grid" class="grid"></ul>
  <div id="empty" class="empty" hidden>
    <p id="empty-text"></p>
    <button id="first" class="btn primary"><?= $t('Add link') ?></button>
  </div>
</main>

<div id="bar" class="bar" hidden>
  <form method="post" action="./"><button class="btn" name="logout" value="1"><?= $t('Sign out') ?></button></form>
  <button id="done" class="btn primary"><?= $t('Done') ?></button>
</div>

<dialog id="editor" aria-labelledby="editor-title">
  <form method="dialog" novalidate>
    <h2 id="editor-title" tabindex="-1" autofocus></h2>
    <label id="url-row"><?= $t('Address') ?>
      <input id="f-url" type="text" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="example.com">
    </label>
    <p id="url-error" class="error" role="alert" hidden><?= $t('This is not a valid web address.') ?></p>
    <label><?= $t('Name') ?>
      <input id="f-title" type="text" autocomplete="off" maxlength="80">
    </label>
    <label id="parent-row"><?= $t('Location') ?>
      <select id="f-parent"></select>
    </label>
    <div class="image-row">
      <div id="preview" class="thumb"></div>
      <div class="image-actions">
        <button type="button" id="pick" class="btn"><?= $t('Custom image') ?></button>
        <button type="button" id="use-favicon" class="btn"><?= $t('Get favicon') ?></button>
        <button type="button" id="clear-image" class="btn"><?= $t('Remove image') ?></button>
        <span id="image-status" role="status"></span>
      </div>
      <input id="file" type="file" accept="image/*" hidden>
    </div>
    <button type="button" id="open-group" class="btn wide"><?= $t('Open group') ?></button>
    <div class="actions">
      <button type="button" id="delete" class="btn danger"><?= $t('Delete') ?></button>
      <button type="button" id="cancel" class="btn"><?= $t('Cancel') ?></button>
      <button type="submit" class="btn primary"><?= $t('Save') ?></button>
    </div>
  </form>
</dialog>

<dialog id="password-dialog" aria-labelledby="password-title">
  <form method="dialog">
    <h2 id="password-title"><?= $t('Change password') ?></h2>
    <input id="p-username" class="username" type="text" name="username" value="homepage" autocomplete="username" tabindex="-1" aria-hidden="true">
    <label><?= $t('Current password') ?>
      <input id="p-current" type="password" required autofocus autocomplete="current-password">
    </label>
    <label><?= $t('New password') ?>
      <input id="p-new" type="password" required autocomplete="new-password">
    </label>
    <label><?= $t('Repeat password') ?>
      <input id="p-repeat" type="password" required autocomplete="new-password">
    </label>
    <p id="password-error" class="error" role="alert" hidden></p>
    <div class="actions">
      <button type="button" id="password-cancel" class="btn"><?= $t('Cancel') ?></button>
      <button type="submit" id="password-save" class="btn primary"><?= $t('Save') ?></button>
    </div>
  </form>
</dialog>

<div id="toast" class="toast" role="status" hidden><span></span><button class="btn" hidden></button></div>

<script type="application/json" id="texts"><?= json_encode((object) texts(), JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) ?></script>
<script type="application/json" id="store"><?= json_encode($store, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE) ?></script>
<script src="assets/sortable.min.js"></script>
<script src="<?= $asset('app.js') ?>"></script>
</body>
<?php endif ?>
</html>
