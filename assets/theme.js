// Läuft vor dem ersten Rendern, damit nichts aufblitzt. Standard ist dunkel.
(() => {
  const apply = theme => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]').content = theme === 'light' ? '#edf0f2' : '#101418';
  };
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch {}
  apply(saved === 'light' ? 'light' : 'dark');
  window.setTheme = theme => {
    apply(theme);
    try { localStorage.setItem('theme', theme); } catch {}
  };
})();
