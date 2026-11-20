(() => {
  'use strict';
  document.body.insertAdjacentHTML('afterbegin', STUDIO_VIEWS.workspace + STUDIO_VIEWS.settings + STUDIO_VIEWS.dialogs + STUDIO_VIEWS.home);
  document.querySelectorAll('[data-close]').forEach(button => button.onclick = () => document.getElementById(button.dataset.close).close());
})();
