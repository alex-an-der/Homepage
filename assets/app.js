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

// ---------- Gruppen ----------

const groupsOn = () => settings.groups === 'on';
const childrenOf = id => bookmarks.filter(b => b.parent === id);

/** Die geöffnete Gruppe steht in der Adresse, damit die Zurück-Taste funktioniert. */
function currentGroup() {
  const id = /^#g-([a-z0-9]+)$/.exec(location.hash)?.[1];
  return id && groupsOn() ? bookmarks.find(b => b.group && b.id === id) : undefined;
}

/** Einträge der aktuellen Seite. Sind Gruppen aus, liegen alle Lesezeichen flach auf der Startseite. */
function visible() {
  if (!groupsOn()) return bookmarks.filter(b => !b.group);
  return childrenOf(currentGroup()?.id ?? '');
}

/** Übernimmt die neue Reihenfolge der sichtbaren Einträge; alle anderen behalten ihren Platz. */
function reorder(ids) {
  const shown = new Set(ids);
  const next = ids.map(id => bookmarks.find(b => b.id === id));
  bookmarks = bookmarks.map(b => shown.has(b.id) ? next.shift() : b);
}

let homeScroll = 0;
let lastGroup = currentGroup()?.id;
let cameFromHome = false;

window.addEventListener('hashchange', () => {
  const id = currentGroup()?.id;
  if (editor.open) editor.close();
  render();
  if (id) {
    cameFromHome = !lastGroup;
    scrollTo(0, 0);
    $('back').focus({ preventScroll: true });
  } else if (lastGroup) {
    scrollTo(0, homeScroll);
    grid.querySelector(`li[data-id="${lastGroup}"] a`)?.focus({ preventScroll: true });
  }
  lastGroup = id;
});

function openGroup(id) {
  homeScroll = scrollY;
  location.hash = `g-${id}`;
}

$('back').onclick = () => { cameFromHome ? history.back() : location.replace('#'); };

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

/** Gruppe ohne eigenes Bild: Vorschau der ersten vier Lesezeichen. */
function paintItem(el, b) {
  if (!b.group || b.image) return paintThumb(el, b);
  const folder = document.createElement('span');
  folder.className = 'folder';
  folder.append(...(b.id ? childrenOf(b.id) : []).slice(0, 4).map(child => {
    const mini = document.createElement('span');
    paintThumb(mini, child);
    return mini;
  }));
  el.replaceChildren(folder);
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
  if (b.group) a.setAttribute('aria-label', `Gruppe ${b.title}`);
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

function addTile(label, path, run) {
  const li = document.createElement('li');
  li.className = 'fixed';
  li.innerHTML = `<button class="tile add"><span class="thumb"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></span><span class="label">${label}</span></button>`;
  li.firstChild.onclick = run;
  return li;
}

function render() {
  applySettings();
  const group = currentGroup();
  const items = visible();
  const nodes = items.map(tile);
  if (editing) {
    nodes.push(addTile('Hinzufügen', 'M12 5v14M5 12h14', () => openEditor(null)));
    if (groupsOn() && !group) {
      nodes.push(addTile('Neue Gruppe', 'M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM12 10.5v5M9.5 13h5', () => openEditor(null, true)));
    }
  }
  grid.replaceChildren(...nodes);
  $('crumb').hidden = !group;
  $('group-name').textContent = group?.title ?? '';
  $('empty').hidden = editing || items.length > 0;
  $('empty-text').textContent = group ? 'Diese Gruppe ist noch leer.' : 'Noch keine Lesezeichen.';
  $('hint').hidden = !editing || items.length === 0;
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
    if (order.join() === visible().map(b => b.id).join()) return;
    reorder(order);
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
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  if (!editing) {
    if (!currentGroup()) homeScroll = scrollY;
    return;
  }
  e.preventDefault();
  openEditor(bookmarks.find(b => b.id === li.dataset.id));
});

// Sortieren per Tastatur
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

// ---------- Einstellungen, Datum & Uhrzeit ----------

function applySettings() {
  $('date').dataset.show = settings.date;
  $('time').dataset.show = settings.time;
  for (const key of ['date', 'time', 'groups']) {
    $('settings').querySelector(`[name=${key}][value=${settings[key]}]`).checked = true;
  }
}

$('settings').onchange = e => {
  settings = { ...settings, [e.target.name]: e.target.value };
  render();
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

let draft = null; // { id, group, parent, image, custom, imageUrl } des offenen Editors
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
  paintItem($('preview'), { id: draft.id, group: draft.group, image: draft.image, title: $('f-title').value.trim(), url: readUrl() || '' });
  $('clear-image').hidden = !draft.group || !draft.image;
}

function openEditor(b, group = b?.group ?? false) {
  const parent = b ? b.parent : currentGroup()?.id ?? '';
  draft = { id: b?.id ?? null, group, parent, image: b?.image ?? '', custom: b?.custom ?? false, imageUrl: b?.url ?? null };
  $('editor-title').textContent = group
    ? (b ? 'Gruppe bearbeiten' : 'Neue Gruppe')
    : (b ? 'Lesezeichen bearbeiten' : 'Neues Lesezeichen');
  const groups = bookmarks.filter(x => x.group);
  $('f-parent').replaceChildren(new Option('Keine', ''), ...groups.map(g => new Option(g.title, g.id)));
  $('f-parent').value = parent;
  $('parent-row').hidden = group || !groupsOn() || !groups.length;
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
  const { group } = draft;
  const url = group ? '' : readUrl();
  $('url-error').hidden = group || !!url;
  if (!group && !url) return $('f-url').focus();

  const known = group || draft.custom || draft.imageUrl === url;
  const b = {
    id: draft.id ?? Array.from(crypto.getRandomValues(new Uint8Array(6)), x => x.toString(16).padStart(2, '0')).join(''),
    title: $('f-title').value.trim() || (group ? 'Gruppe' : hostOf(url)),
    url,
    image: known ? draft.image : '',
    custom: draft.custom && !!draft.image,
    group,
    parent: group ? '' : $('f-parent').value,
  };
  const autoTitle = !$('f-title').value.trim();
  const i = bookmarks.findIndex(x => x.id === b.id);
  if (i < 0) bookmarks.push(b); else bookmarks[i] = b;
  editor.close();
  render();
  save();
  if (!group && !b.image) completeLater(b, autoTitle);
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
  // Auf der Seite liegt die Kachel selbst oder ihre Gruppe, deren Vorschau das Icon zeigt.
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
  // Lesezeichen einer gelöschten Gruppe kommen zurück auf die Startseite.
  const freed = gone.group ? childrenOf(gone.id).map(b => b.id) : [];
  for (const b of bookmarks) if (freed.includes(b.id)) b.parent = '';
  render();
  save();
  toast(`„${gone.title}“ gelöscht.${freed.length ? ' Die Lesezeichen liegen wieder auf der Startseite.' : ''}`, 'Rückgängig', () => {
    if (bookmarks.some(b => b.id === gone.id)) return;
    bookmarks.splice(i, 0, gone);
    for (const b of bookmarks) if (freed.includes(b.id) && !b.parent) b.parent = gone.id;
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
