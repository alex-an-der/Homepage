'use strict';

const $ = id => document.getElementById(id);
const grid = $('grid');
const editor = $('editor');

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
  if (!res.ok) throw Object.assign(new Error(data.error || 'Serverfehler.'), { status: res.status, data });
  return data;
}

let queue = Promise.resolve();
let pending = 0;   // Speichervorgänge in der Warteschlange
let dirty = false; // letzter Versuch fehlgeschlagen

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
        toast('Auf einem anderen Gerät geändert. Der neue Stand ist geladen, bitte die letzte Änderung wiederholen.');
      } else {
        dirty = true;
        toast(`Nicht gespeichert: ${err.status ? err.message : 'keine Verbindung.'}`, 'Erneut versuchen', save);
      }
    } finally {
      pending--;
    }
  });
  return queue;
}

// Beim Zurückkehren (z. B. App am Handy) den Stand anderer Geräte übernehmen.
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

// ---------- Kacheln ----------

function hue(text) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

/** Füllt ein Thumbnail: Bild, sonst Anfangsbuchstabe. */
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
    // Winzige Favicons nicht auf volle Größe aufblasen.
    if (!image.endsWith('.svg') && img.naturalWidth < 48) img.classList.add('small');
  };
  img.onerror = letter;
  img.src = glow.src = src;
  el.replaceChildren(glow, img);
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function tile(b) {
  const li = document.createElement('li');
  li.dataset.id = b.id;
  const a = document.createElement('a');
  a.className = 'tile';
  a.href = b.url;
  a.draggable = false;
  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  paintThumb(thumb, b);
  const text = document.createElement('span');
  text.className = 'label';
  text.textContent = b.title;
  a.append(thumb, text);
  li.append(a);
  return li;
}

function render() {
  applySettings();
  const nodes = bookmarks.map(tile);
  if (editing) {
    const li = document.createElement('li');
    li.className = 'fixed';
    li.innerHTML = '<button class="tile add"><span class="thumb"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span><span class="label">Hinzufügen</span></button>';
    li.firstChild.onclick = () => openEditor(null);
    nodes.push(li);
  }
  grid.replaceChildren(...nodes);
  $('empty').hidden = editing || bookmarks.length > 0;
  $('hint').hidden = !editing || bookmarks.length === 0;
}

// ---------- Bearbeiten & Sortieren ----------

const sortable = Sortable.create(grid, {
  disabled: true,
  draggable: 'li:not(.fixed)',
  filter: '.fixed',
  preventOnFilter: false,
  animation: 180,
  delay: 160,
  delayOnTouchOnly: true, // kurz halten zum Ziehen, damit Scrollen am Handy geht
  touchStartThreshold: 6,
  forceFallback: true,    // gleiches Verhalten auf allen Geräten
  fallbackTolerance: 5,
  onEnd: () => {
    const order = [...grid.querySelectorAll('li[data-id]')].map(li => li.dataset.id);
    if (order.join() === bookmarks.map(b => b.id).join()) return;
    bookmarks.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    save();
  },
});

function setEditing(on) {
  editing = on;
  document.body.classList.toggle('editing', on);
  $('gear').setAttribute('aria-pressed', on);
  $('gear').setAttribute('aria-label', on ? 'Bearbeiten beenden' : 'Bearbeiten');
  $('bar').hidden = $('settings').hidden = !on;
  sortable.option('disabled', !on);
  render();
}

$('gear').onclick = () => setEditing(!editing);
$('done').onclick = () => setEditing(false);
$('first').onclick = () => { setEditing(true); openEditor(null); };

grid.addEventListener('click', e => {
  const li = editing && e.target.closest('li[data-id]');
  if (!li) return;
  e.preventDefault();
  openEditor(bookmarks.find(b => b.id === li.dataset.id));
});

// Sortieren per Tastatur
grid.addEventListener('keydown', e => {
  const li = editing && e.target.closest('li[data-id]');
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (!li || !step) return;
  e.preventDefault();
  const from = bookmarks.findIndex(b => b.id === li.dataset.id);
  const to = from + step;
  if (to < 0 || to >= bookmarks.length) return;
  bookmarks.splice(to, 0, ...bookmarks.splice(from, 1));
  render();
  grid.children[to].firstChild.focus();
  save();
});

function labelTheme() {
  $('theme').textContent = document.documentElement.dataset.theme === 'light' ? 'Dunkel' : 'Hell';
}
$('theme').onclick = () => {
  setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  labelTheme();
};

// ---------- Datum & Uhrzeit ----------

function applySettings() {
  for (const key of ['date', 'time']) {
    $(key).dataset.show = settings[key];
    $('settings').querySelector(`[name=${key}][value=${settings[key]}]`).checked = true;
  }
}

$('settings').onchange = e => {
  settings = { ...settings, [e.target.name]: e.target.value };
  applySettings();
  save();
};

let clockTimer;
function tick() {
  const now = new Date();
  const day = now.toLocaleDateString('de-DE', { weekday: 'long' });
  const date = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  $('date').textContent = `${day} ${date}`;
  $('time').textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  clearTimeout(clockTimer);
  clockTimer = setTimeout(tick, 60000 - now % 60000 + 20); // zur nächsten vollen Minute
}
// Am Handy ruhen Timer im Hintergrund, deshalb beim Zurückkehren sofort nachstellen.
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('pageshow', tick);

// ---------- Editor ----------

let draft = null; // { id, image, custom, imageUrl } des offenen Editors
const lookups = new Map();

function lookup(url) {
  if (!lookups.has(url)) {
    const p = api('lookup', { url }).catch(() => ({ title: '', image: '' }));
    lookups.set(url, p);
    p.then(r => { if (!r.image) lookups.delete(url); }); // Fehlschlag darf wiederholt werden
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
  paintThumb($('preview'), { image: draft.image, title: $('f-title').value.trim(), url: readUrl() || '' });
}

function openEditor(b) {
  draft = { id: b?.id ?? null, image: b?.image ?? '', custom: b?.custom ?? false, imageUrl: b?.url ?? null };
  $('editor-title').textContent = b ? 'Lesezeichen bearbeiten' : 'Neues Lesezeichen';
  $('f-url').value = b?.url ?? '';
  $('f-title').value = b?.title ?? '';
  $('url-error').hidden = true;
  $('image-status').textContent = '';
  $('delete').hidden = !b;
  paintDraft();
  editor.showModal();
  if (!b) $('f-url').focus();
}

async function loadFavicon() {
  const url = readUrl();
  if (!url) return;
  const d = draft;
  d.custom = false;
  d.imageUrl = url;
  $('image-status').textContent = 'Favicon wird geholt …';
  const found = await lookup(url);
  if (draft !== d || d.imageUrl !== url) return; // Editor zu oder Adresse schon wieder geändert
  if (!$('f-title').value.trim()) $('f-title').value = found.title.slice(0, 80);
  if (d.custom) return; // inzwischen eigenes Bild gewählt
  d.image = found.image;
  $('image-status').textContent = found.image ? '' : 'Kein Favicon gefunden.';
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

$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  const d = draft;
  d.custom = true;
  $('image-status').textContent = 'Bild wird geladen …';
  try {
    const { image } = await api('upload', await shrink(file));
    if (draft !== d || !d.custom) return;
    d.image = image;
    $('image-status').textContent = '';
    paintDraft();
  } catch (err) {
    if (draft !== d) return;
    d.custom = false;
    $('image-status').textContent = err.status ? err.message : 'Bild konnte nicht geladen werden.';
  }
};

/** Verkleinert auf 256 px, damit Handyfotos klein bleiben und jedes Format als PNG/WebP ankommt. */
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
      canvas.toBlob(b => b ? ok(b) : fail(new Error('Bild')), 'image/webp', 0.9));
  } finally {
    URL.revokeObjectURL(src);
  }
}

editor.querySelector('form').addEventListener('submit', e => {
  e.preventDefault();
  const url = readUrl();
  $('url-error').hidden = !!url;
  if (!url) return $('f-url').focus();

  const known = draft.custom || draft.imageUrl === url;
  const b = {
    id: draft.id ?? Array.from(crypto.getRandomValues(new Uint8Array(6)), x => x.toString(16).padStart(2, '0')).join(''),
    title: $('f-title').value.trim() || hostOf(url),
    url,
    image: known ? draft.image : '',
    custom: draft.custom && !!draft.image,
  };
  const autoTitle = !$('f-title').value.trim();
  const i = bookmarks.findIndex(x => x.id === b.id);
  if (i < 0) bookmarks.push(b); else bookmarks[i] = b;
  editor.close();
  render();
  save();
  if (!b.image) completeLater(b, autoTitle);
});

/** Favicon war beim Speichern noch nicht da: nachtragen, sobald es kommt. */
async function completeLater({ id, url, title }, autoTitle) {
  const found = await lookup(url);
  await queue;
  const b = bookmarks.find(x => x.id === id);
  if (!b || b.url !== url || b.image) return;
  const newTitle = autoTitle && b.title === title && found.title ? found.title.slice(0, 80) : b.title;
  if (!found.image && newTitle === b.title) return;
  b.image = found.image;
  b.title = newTitle;
  const li = grid.querySelector(`li[data-id="${id}"]`);
  if (li && !Sortable.dragged) li.replaceWith(tile(b));
  save();
}

$('delete').onclick = () => {
  const i = bookmarks.findIndex(b => b.id === draft.id);
  editor.close();
  if (i < 0) return;
  const [gone] = bookmarks.splice(i, 1);
  render();
  save();
  toast(`„${gone.title}“ gelöscht.`, 'Rückgängig', () => {
    if (bookmarks.some(b => b.id === gone.id)) return;
    bookmarks.splice(i, 0, gone);
    render();
    save();
  });
};
$('cancel').onclick = () => editor.close();
editor.addEventListener('close', () => { draft = null; });

// ---------- Hinweise ----------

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
