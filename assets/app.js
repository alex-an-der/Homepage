'use strict';

const $ = id => document.getElementById(id);
const grid = $('grid');
const editor = $('editor');
const texts = JSON.parse($('texts').textContent);

/** Translates an English text and fills in placeholders such as {name}. */
const t = (text, values = {}) => (texts[text] ?? text).replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);

let { rev, settings, bookmarks } = JSON.parse($('store').textContent);
let editing = false;

// ---------- Server ----------

async function api(action, body) {
  const isBlob = body instanceof Blob;
  const res = await fetch(`api.php?action=${action}`, body === undefined ? {} : {
    method: 'POST',
    headers: { 'X-Requested-With': 'homepage', 'Content-Type': isBlob ? 'application/octet-stream' : 'application/json' },
    body: isBlob ? body : JSON.stringify(body),
  });
  if (res.status === 401) {
    location.reload();
    return new Promise(() => {});
  }
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || t('Server error.')), { status: res.status, data });
  return data;
}

let queue = Promise.resolve();
let pending = 0;   // saves waiting in the queue
let dirty = false; // last attempt failed

function save() {
  pending++;
  queue = queue.then(async () => {
    try {
      const sent = JSON.stringify({ settings, bookmarks });
      ({ rev } = await api('save', { rev, ...JSON.parse(sent) }));
      dirty = false;
    } catch (err) {
      if (err.status === 409) {
        ({ rev, settings, bookmarks } = err.data);
        dirty = false;
        render();
        toast(t('Changed on another device. The latest version is loaded, please repeat your last change.'));
      } else {
        dirty = true;
        toast(t('Not saved: {reason}', { reason: err.status ? err.message : t('no connection.') }), t('Try again'), save);
      }
    } finally {
      pending--;
    }
  });
  return queue;
}

// When returning (e.g. to the app on a phone), pick up changes from other devices.
document.addEventListener('visibilitychange', async () => {
  const idle = () => !document.hidden && !editing && !pending && !dirty;
  if (!idle()) return;
  try {
    const data = await api('state');
    if (idle() && data.rev > rev) {
      ({ rev, settings, bookmarks } = data);
      render();
    }
  } catch {}
});

window.addEventListener('beforeunload', e => { if (pending || dirty) e.preventDefault(); });

// ---------- Groups ----------

const childrenOf = id => bookmarks.filter(b => b.parent === id);
const groupById = id => bookmarks.find(b => b.group && b.id === id);

/** The open group is part of the URL, so the back button works. */
function currentGroup() {
  return groupById(/^#g-([a-z0-9]+)$/.exec(location.hash)?.[1]);
}

/** ID of the current page: a group, or empty for the home page. */
const currentId = () => currentGroup()?.id ?? '';
const visible = () => childrenOf(currentId());

/** All groups with their full path, in tree order. Leaves out "skip" and everything in it. */
function groupPaths(skip, parent = '', prefix = '') {
  return childrenOf(parent).filter(b => b.group && b.id !== skip).flatMap(g => {
    const path = prefix + g.title;
    return [[path, g.id], ...groupPaths(skip, g.id, `${path} › `)];
  });
}

/** Applies the new order of the visible items; all others keep their place. */
function reorder(ids) {
  const shown = new Set(ids);
  const next = ids.map(id => bookmarks.find(b => b.id === id));
  bookmarks = bookmarks.map(b => shown.has(b.id) ? next.shift() : b);
}

const scrolls = {}; // scroll position per page
let lastId = currentId();

window.addEventListener('hashchange', () => {
  const group = currentGroup();
  const id = currentId();
  if (!history.state) history.replaceState({ from: lastId }, '');
  if (editor.open) editor.close();
  render();
  const down = group?.parent === lastId;
  scrollTo(0, down ? 0 : scrolls[id] ?? 0);
  grid.querySelector(down ? '.up button' : `li[data-id="${lastId}"] a`)?.focus({ preventScroll: true });
  lastId = id;
});

function openGroup(id) {
  scrolls[currentId()] = scrollY;
  location.hash = `g-${id}`;
}

/** Goes up one level without adding to the browser history. */
function goUp() {
  const { parent } = currentGroup();
  if (history.state?.from === parent) history.back();
  else location.replace(parent ? `#g-${parent}` : '#');
}

// ---------- Tiles ----------

function hue(text) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

const tones = new Map(); // image name => 'dark', 'light' or ''

/** Tells whether an icon is almost entirely dark or light, and so hard to see on a tile like that. */
function toneOf(name, img) {
  if (tones.has(name)) return tones.get(name);
  let tone = '';
  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(img, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    const linear = value => (value / 255) ** 2.2;
    let seen = 0, dark = 0, light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue; // transparent
      const brightness = 0.2126 * linear(data[i]) + 0.7152 * linear(data[i + 1]) + 0.0722 * linear(data[i + 2]);
      seen++;
      if (brightness < 0.07) dark++;
      if (brightness > 0.6) light++;
    }
    if (seen && dark / seen > 0.9) tone = 'dark';
    if (seen && light / seen > 0.9) tone = 'light';
  } catch {} // cannot be read: show it as it is
  tones.set(name, tone);
  return tone;
}

/** Fills a thumbnail: the image, or else the first letter. */
function paintThumb(el, { image, title, url }) {
  const letter = () => {
    const span = document.createElement('span');
    span.className = 'letter';
    span.textContent = [...(title || hostOf(url) || '?')][0].toUpperCase();
    span.style.setProperty('--hue', hue(hostOf(url) || title || ''));
    el.replaceChildren(span);
  };
  if (!image) return letter();
  const src = `api.php?img=${image}`;
  const img = new Image();
  const glow = new Image();
  img.alt = glow.alt = '';
  img.draggable = glow.draggable = false;
  glow.className = 'glow';
  img.onload = () => {
    // Do not blow tiny favicons up to full size.
    if (!image.endsWith('.svg') && img.naturalWidth < 48) img.classList.add('small');
    img.dataset.tone = toneOf(image, img);
  };
  img.onerror = letter;
  img.src = glow.src = src;
  el.replaceChildren(glow, img);
}

const ICONS = {
  add: 'M12 5v14M5 12h14',
  up: 'M12 19V5M6 11l6-6 6 6',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  newGroup: 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM12 10.5v5M9.5 13h5',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/** Group without a custom image: its first four items in small, or a folder icon if empty. */
function paintItem(el, b) {
  if (!b.group || b.image) return paintThumb(el, b);
  const box = document.createElement('span');
  box.className = 'folder';
  const items = b.id ? childrenOf(b.id).slice(0, 4) : [];
  if (items.length) {
    box.append(...items.map(child => {
      const mini = document.createElement('span');
      if (child.group && !child.image) mini.innerHTML = icon('folder');
      else paintThumb(mini, child);
      return mini;
    }));
  } else {
    box.classList.add('blank');
    box.innerHTML = icon('folder');
  }
  el.replaceChildren(box);
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function tile(b) {
  const li = document.createElement('li');
  li.dataset.id = b.id;
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = b.group ? `#g-${b.id}` : b.url;
  if (b.group) a.setAttribute('aria-label', t('Group {name}', { name: b.title }));
  a.draggable = false;
  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  paintItem(thumb, b);
  const text = document.createElement('span');
  text.className = 'label';
  text.textContent = b.title;
  a.append(thumb, text);
  li.append(a);
  return li;
}

/** Fixed tile with an icon that cannot be moved. */
function fixedTile(name, label, run) {
  const li = document.createElement('li');
  li.className = `fixed ${name === 'up' ? 'up' : ''}`;
  li.innerHTML = `<button class="tile ${name === 'up' ? '' : 'add'}"><span class="thumb">${icon(name)}</span><span class="label"></span></button>`;
  li.querySelector('.label').textContent = label;
  li.firstChild.onclick = run;
  return li;
}

function render() {
  applySettings();
  const group = currentGroup();
  const items = visible();
  const nodes = items.map(tile);
  if (group) {
    const target = groupById(group.parent)?.title ?? t('Home');
    const up = fixedTile('up', target, goUp);
    up.firstChild.setAttribute('aria-label', t('Up to {name}', { name: target }));
    nodes.unshift(up);
  }
  if (editing) {
    nodes.push(
      fixedTile('add', t('Add bookmark'), () => openEditor(null)),
      fixedTile('newGroup', t('New group'), () => openEditor(null, true)),
    );
  }
  grid.replaceChildren(...nodes);
  document.title = group?.title ?? t('Start page');
  $('empty').hidden = editing || items.length > 0;
  $('empty-text').textContent = group ? t('This group is empty.') : t('No bookmarks yet.');
  $('hint').hidden = !editing || items.length === 0;
}

// ---------- Editing & sorting ----------

const sortable = Sortable.create(grid, {
  disabled: true,
  draggable: 'li:not(.fixed)',
  filter: '.fixed',
  preventOnFilter: false,
  animation: 180,
  delay: 160,
  delayOnTouchOnly: true, // hold briefly to drag, so scrolling still works on phones
  touchStartThreshold: 6,
  forceFallback: true,    // same behavior on all devices
  fallbackTolerance: 5,
  onMove: e => !e.related.classList.contains('fixed'),
  onEnd: () => {
    const order = [...grid.querySelectorAll('li[data-id]')].map(li => li.dataset.id);
    if (order.join() === visible().map(b => b.id).join()) return;
    reorder(order);
    save();
  },
});

function setEditing(on) {
  editing = on;
  document.body.classList.toggle('editing', on);
  $('gear').setAttribute('aria-pressed', on);
  $('gear').setAttribute('aria-label', on ? t('Stop editing') : t('Edit'));
  $('bar').hidden = $('settings').hidden = !on;
  sortable.option('disabled', !on);
  render();
}

$('gear').onclick = () => setEditing(!editing);
$('done').onclick = () => setEditing(false);
$('first').onclick = () => { setEditing(true); openEditor(null); };

grid.addEventListener('click', e => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  if (!editing) {
    scrolls[currentId()] = scrollY;
    return;
  }
  e.preventDefault();
  openEditor(bookmarks.find(b => b.id === li.dataset.id));
});

// Sort with the keyboard
grid.addEventListener('keydown', e => {
  const li = editing && e.target.closest('li[data-id]');
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (!li || !step) return;
  e.preventDefault();
  const ids = visible().map(b => b.id);
  const from = ids.indexOf(li.dataset.id);
  const to = from + step;
  if (to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  reorder(ids);
  render();
  grid.querySelector(`li[data-id="${ids[to]}"] a`).focus();
  save();
});

function labelTheme() {
  const label = document.documentElement.dataset.theme === 'light' ? t('Dark') : t('Light');
  $('theme').setAttribute('aria-label', label);
  $('theme').title = label;
}
$('theme').onclick = () => {
  setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  labelTheme();
};

// ---------- Settings, date & time ----------

function applySettings() {
  for (const key of ['date', 'time']) {
    $(key).dataset.show = settings[key];
    $('settings').querySelector(`[name=${key}][value=${settings[key]}]`).checked = true;
  }
}

$('settings').onchange = e => {
  if (e.target.type !== 'radio') return;
  settings = { ...settings, [e.target.name]: e.target.value };
  applySettings();
  save();
};

// Format and language of date and time follow the browser, even without a translation.
const locales = navigator.languages;
const formats = {
  weekday: new Intl.DateTimeFormat(locales, { weekday: 'long' }),
  date: new Intl.DateTimeFormat(locales, { day: '2-digit', month: '2-digit', year: 'numeric' }),
  time: new Intl.DateTimeFormat(locales, { timeStyle: 'short' }),
};
$('clock').lang = formats.date.resolvedOptions().locale;

let clockTimer;
function tick() {
  const now = new Date();
  $('date').textContent = `${formats.weekday.format(now)} ${formats.date.format(now)}`;
  $('time').textContent = formats.time.format(now);
  clearTimeout(clockTimer);
  clockTimer = setTimeout(tick, 60000 - now % 60000 + 20); // at the next full minute
}
// Phones pause timers in the background, so update right away when returning.
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('pageshow', tick);

// ---------- Editor ----------

let draft = null; // { id, group, parent, image, custom, imageUrl } of the open editor
const lookups = new Map();

function lookup(url) {
  if (!lookups.has(url)) {
    const p = api('lookup', { url }).catch(() => ({ title: '', image: '' }));
    lookups.set(url, p);
    p.then(r => { if (!r.image) lookups.delete(url); }); // a failed lookup may be retried
  }
  return lookups.get(url);
}

function readUrl() {
  let value = $('f-url').value.trim();
  if (value && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) && u.hostname ? u.href : null;
  } catch { return null; }
}

function paintDraft() {
  paintItem($('preview'), { id: draft.id, group: draft.group, image: draft.image, title: $('f-title').value.trim(), url: readUrl() || '' });
  $('clear-image').hidden = !draft.group || !draft.image;
}

function openEditor(b, group = b?.group ?? false) {
  const parent = b ? b.parent : currentId();
  draft = { id: b?.id ?? null, group, parent, image: b?.image ?? '', custom: b?.custom ?? false, imageUrl: b?.url ?? null };
  $('editor-title').textContent = group
    ? (b ? t('Edit group') : t('New group'))
    : (b ? t('Edit bookmark') : t('New bookmark'));
  // A group cannot be placed inside itself or one of its own subgroups.
  const places = groupPaths(group ? b?.id : undefined);
  $('f-parent').replaceChildren(new Option(t('Home'), ''), ...places.map(([path, id]) => new Option(path, id)));
  $('f-parent').value = parent;
  $('parent-row').hidden = !places.length;
  $('url-row').hidden = $('use-favicon').hidden = group;
  $('open-group').hidden = !group || !b;
  $('f-url').value = b?.url ?? '';
  $('f-title').value = b?.title ?? '';
  $('url-error').hidden = true;
  $('image-status').textContent = '';
  $('delete').hidden = !b;
  paintDraft();
  editor.showModal();
  if (!b) $(group ? 'f-title' : 'f-url').focus();
}

async function loadFavicon() {
  const url = readUrl();
  if (!url) return;
  const d = draft;
  d.custom = false;
  d.imageUrl = url;
  $('image-status').textContent = t('Fetching favicon …');
  const found = await lookup(url);
  if (draft !== d || d.imageUrl !== url) return; // editor closed or address changed again
  if (!$('f-title').value.trim()) $('f-title').value = found.title.slice(0, 80);
  if (d.custom) return; // custom image chosen in the meantime
  d.image = found.image;
  $('image-status').textContent = found.image ? '' : t('No favicon found.');
  paintDraft();
}

$('f-url').addEventListener('change', () => {
  const url = readUrl();
  $('url-error').hidden = !!url;
  if (url && !draft.custom && url !== draft.imageUrl) loadFavicon();
});
$('f-title').addEventListener('input', () => { if (!draft.image) paintDraft(); });
$('use-favicon').onclick = () => {
  const url = readUrl();
  $('url-error').hidden = !!url;
  if (url) loadFavicon();
};
$('pick').onclick = () => $('file').click();
$('clear-image').onclick = () => {
  draft.image = '';
  draft.custom = false;
  paintDraft();
};
$('open-group').onclick = () => {
  const { id } = draft;
  editor.close();
  openGroup(id);
};

$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  const d = draft;
  d.custom = true;
  $('image-status').textContent = t('Uploading image …');
  try {
    const { image } = await api('upload', await shrink(file));
    if (draft !== d || !d.custom) return;
    d.image = image;
    $('image-status').textContent = '';
    paintDraft();
  } catch (err) {
    if (draft !== d) return;
    d.custom = false;
    $('image-status').textContent = err.status ? err.message : t('Could not load the image.');
  }
};

/** Shrinks to 256 px, so phone photos stay small and every format arrives as PNG or WebP. */
async function shrink(file) {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth || 256, h = img.naturalHeight || 256;
    const scale = file.type === 'image/svg+xml' ? 256 / Math.max(w, h) : Math.min(1, 256 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, fail) =>
      canvas.toBlob(b => b ? ok(b) : fail(new Error('image')), 'image/webp', 0.9));
  } finally {
    URL.revokeObjectURL(src);
  }
}

editor.querySelector('form').addEventListener('submit', e => {
  e.preventDefault();
  const { group } = draft;
  const url = group ? '' : readUrl();
  $('url-error').hidden = group || !!url;
  if (!group && !url) return $('f-url').focus();

  const known = group || draft.custom || draft.imageUrl === url;
  const b = {
    id: draft.id ?? Array.from(crypto.getRandomValues(new Uint8Array(6)), x => x.toString(16).padStart(2, '0')).join(''),
    title: $('f-title').value.trim() || (group ? t('Group') : hostOf(url)),
    url,
    image: known ? draft.image : '',
    custom: draft.custom && !!draft.image,
    group,
    parent: $('f-parent').value,
  };
  const autoTitle = !$('f-title').value.trim();
  const i = bookmarks.findIndex(x => x.id === b.id);
  if (i < 0) bookmarks.push(b); else bookmarks[i] = b;
  editor.close();
  render();
  save();
  if (!group && !b.image) completeLater(b, autoTitle);
});

/** The favicon was not there yet when saving: add it as soon as it arrives. */
async function completeLater({ id, url, title }, autoTitle) {
  const found = await lookup(url);
  await queue;
  const b = bookmarks.find(x => x.id === id);
  if (!b || b.url !== url || b.image) return;
  const newTitle = autoTitle && b.title === title && found.title ? found.title.slice(0, 80) : b.title;
  if (!found.image && newTitle === b.title) return;
  b.image = found.image;
  b.title = newTitle;
  // The page shows either the tile itself or its group, whose preview contains the icon.
  const shown = visible().find(x => x.id === id || x.id === b.parent);
  const li = shown && grid.querySelector(`li[data-id="${shown.id}"]`);
  if (li && !Sortable.dragged) li.replaceWith(tile(shown));
  save();
}

$('delete').onclick = () => {
  const i = bookmarks.findIndex(b => b.id === draft.id);
  editor.close();
  if (i < 0) return;
  const [gone] = bookmarks.splice(i, 1);
  // The contents of a deleted group move up one level.
  const freed = gone.group ? childrenOf(gone.id).map(b => b.id) : [];
  for (const b of bookmarks) if (freed.includes(b.id)) b.parent = gone.parent;
  render();
  save();
  toast(t('“{name}” deleted.', { name: gone.title }) + (freed.length ? ` ${t('Its contents moved up one level.')}` : ''), t('Undo'), () => {
    if (bookmarks.some(b => b.id === gone.id)) return;
    bookmarks.splice(i, 0, gone);
    for (const b of bookmarks) if (freed.includes(b.id) && b.parent === gone.parent) b.parent = gone.id;
    if (!groupById(gone.parent)) gone.parent = ''; // the group above was deleted in the meantime
    render();
    save();
  });
};
$('cancel').onclick = () => editor.close();
editor.addEventListener('close', () => { draft = null; });

// ---------- Backup ----------

/** Runs a task for each item, a few at a time. */
async function inBatches(items, run, size = 6) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run));
}

const toBase64 = blob => new Promise((ok, fail) => {
  const reader = new FileReader();
  reader.onload = () => ok(reader.result.split(',')[1] ?? '');
  reader.onerror = () => fail(reader.error);
  reader.readAsDataURL(blob);
});

/** Saves everything, images included, in a single JSON file. */
$('export').onclick = async () => {
  $('export').disabled = true;
  try {
    const content = { exported: new Date().toISOString(), settings, bookmarks, images: {} };
    const names = [...new Set(bookmarks.map(b => b.image).filter(Boolean))];
    await inBatches(names, async name => {
      const res = await fetch(`api.php?img=${name}`);
      if (res.status === 404) return; // already missing on the server
      if (!res.ok) throw new Error('image');
      content.images[name] = await toBase64(await res.blob());
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' }));
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    link.download = `homepage-backup-${day}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch {
    toast(t('Export failed.'));
  } finally {
    $('export').disabled = false;
  }
};

/** Reads a backup, or returns null if the file is not one. Also accepts data/bookmarks.json. */
async function readBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    const valid = Array.isArray(data.bookmarks) && data.bookmarks.length > 0
      && data.bookmarks.every(b => b?.group === true || /^https?:\/\//i.test(b?.url));
    if (!valid) return null;
    const images = Object.entries(data.images ?? {})
      .map(([name, content]) => [name, new Blob([Uint8Array.from(atob(content), c => c.charCodeAt(0))])]);
    return { settings: data.settings ?? settings, bookmarks: data.bookmarks, images };
  } catch { return null; }
}

$('import').onclick = () => $('backup-file').click();

$('backup-file').onchange = async () => {
  const file = $('backup-file').files[0];
  $('backup-file').value = '';
  if (!file) return;
  const backup = await readBackup(file);
  if (!backup) return toast(t('This file is not a valid backup.'));
  if (bookmarks.length && !confirm(t('This replaces all current bookmarks and groups. Continue?'))) return;

  $('import').disabled = true;
  pending++;
  toast(t('Importing backup …'));
  try {
    await inBatches(backup.images, async ([, blob]) => {
      // The server names images after their content, so the names in the backup stay valid.
      try { await api('upload', blob); } catch (err) { if (err.status !== 415) throw err; }
    });
    await queue;
    const before = { settings, bookmarks };
    ({ rev, settings, bookmarks } = await api('save', { rev, settings: backup.settings, bookmarks: backup.bookmarks }));
    dirty = false;
    render();
    toast(t('Backup imported.'), t('Undo'), () => {
      ({ settings, bookmarks } = before);
      render();
      save();
    });
  } catch (err) {
    if (err.status === 409) {
      ({ rev, settings, bookmarks } = err.data);
      render();
    }
    toast(err.status === 409
      ? t('Changed on another device. The latest version is loaded, please repeat your last change.')
      : t('Not saved: {reason}', { reason: err.status ? err.message : t('no connection.') }));
  } finally {
    pending--;
    $('import').disabled = false;
  }
};

// ---------- Password ----------

const passwordDialog = $('password-dialog');
const passwordForm = passwordDialog.querySelector('form');

$('change-password').onclick = () => passwordDialog.showModal();
$('password-cancel').onclick = () => passwordDialog.close();
passwordDialog.addEventListener('close', () => {
  passwordForm.reset();
  $('password-error').hidden = true;
});

passwordForm.addEventListener('submit', async e => {
  e.preventDefault();
  const body = { current: $('p-current').value, new: $('p-new').value, repeat: $('p-repeat').value };
  $('password-error').hidden = true;
  $('password-save').disabled = true;
  pending++;
  // Wait for running saves, because the old login cookie stops working.
  const request = queue.then(() => api('password', body));
  queue = request.catch(() => {});
  try {
    await request;
    passwordDialog.close();
    toast(t('Password changed. All other devices are signed out.'));
  } catch (err) {
    $('password-error').textContent = err.status ? err.message : t('Not saved: {reason}', { reason: t('no connection.') });
    $('password-error').hidden = false;
  } finally {
    pending--;
    $('password-save').disabled = false;
  }
});

// ---------- Messages ----------

let toastTimer;
function toast(message, action, run) {
  const el = $('toast');
  const [text, button] = el.children;
  text.textContent = message;
  button.hidden = !action;
  button.textContent = action || '';
  button.onclick = () => { el.hidden = true; run(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  if (run !== save) toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
}

// ---------- Start ----------

tick();
labelTheme();
render();
