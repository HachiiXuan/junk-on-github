import { Game } from './game.js';
import { initLanguage, t } from './ui/i18n.js';

function boot() {
  initLanguage();
  const canvas = document.getElementById('scene');
  try {
    const game = new Game(canvas);
    window.__game = game;
    let last = performance.now();

    function frame(now) {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      game.update(dt);
      game.render();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    const loader = document.getElementById('loader');
    if (loader) {
      loader.innerHTML = `<div style="max-width:560px;padding:22px;color:#ff8f7a;font:12px monospace;line-height:1.7">
        <b>${t('error.boot')}</b><br>${String(err?.stack || err).replace(/\n/g, '<br>')}</div>`;
      loader.classList.remove('gone');
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
