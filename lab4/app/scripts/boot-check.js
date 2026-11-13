// ES modules are blocked on file://, so show a clear hint before app.js fails.
// This file is a classic script on purpose: it runs even when modules cannot.
if (window.location.protocol === 'file:') {
  document.addEventListener('DOMContentLoaded', () => {
    const warning = document.createElement('div');
    warning.className = 'runtime-warning';
    warning.textContent = 'This page must be served over HTTP. In the app folder run: python3 -m http.server 8000 and open http://localhost:8000';
    document.body.prepend(warning);
  });
}
