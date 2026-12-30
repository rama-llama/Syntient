// Dark, light, or the same as the computer. Loaded in <head> before anything is drawn, so the page never flashes.
// The colors themselves are in assets/css/theme.css. Pages hear about a change through the "themechange" event.
(() => {
  const KEY = 'neurobridge.theme', CHOICES = [['auto', 'Match my computer'], ['dark', 'Dark'], ['light', 'Light']];
  const root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { let v; try { v = localStorage.getItem(KEY); } catch { /* storage blocked */ } return CHOICES.some(([k]) => k === v) ? v : 'auto'; };
  let pick = read();
  function apply() {
    const now = pick === 'auto' ? (dark.matches ? 'dark' : 'light') : pick;
    document.querySelectorAll('.theme-menu input').forEach((i) => { i.checked = i.value === pick; });
    if (root.dataset.theme === now) return;
    root.dataset.theme = now; dispatchEvent(new CustomEvent('themechange'));
  }
  apply();
  dark.addEventListener('change', apply);
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { pick = read(); apply(); } });   // changed in another tab

  document.addEventListener('DOMContentLoaded', () => {
    for (const menu of document.querySelectorAll('.theme-menu')) {
      const box = Object.assign(document.createElement('fieldset'), { className: 'menu-body' });
      box.append(Object.assign(document.createElement('legend'), { className: 'visually-hidden', textContent: 'Theme' }));
      for (const [value, name] of CHOICES) {
        const label = Object.assign(document.createElement('label'), { className: 'tick' }), input = Object.assign(document.createElement('input'), { type: 'radio', name: 'theme', value });
        input.addEventListener('change', () => { pick = value; try { localStorage.setItem(KEY, value); } catch { /* it still works, just isn't remembered */ } apply(); });
        label.append(input, ` ${name}`); box.append(label);
      }
      menu.append(box);
      document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; });
      menu.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { e.stopPropagation(); menu.open = false; menu.querySelector('summary').focus(); } });
    }
    apply();
  });
})();
