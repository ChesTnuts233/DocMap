(() => {
  'use strict';
  const role = document.body.dataset.tool;
  document.body.insertAdjacentHTML('afterbegin', role === 'canvas' ? STUDIO_VIEWS.home + STUDIO_VIEWS.dialogs : STUDIO_VIEWS.workspace + STUDIO_VIEWS.settings + STUDIO_VIEWS.dialogs + (role === 'editor' ? '' : STUDIO_VIEWS.home));
  document.querySelectorAll('[data-close]').forEach(button => button.onclick = () => document.getElementById(button.dataset.close).close());
})();
