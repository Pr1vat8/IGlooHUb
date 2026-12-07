'use strict';
(() => {
  if (window.iglooUI) return;

  function ensureToastStack() {
    let stack = document.getElementById('igToastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'igToastStack';
      stack.className = 'ig-toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    return stack;
  }

  function toast(message, type = 'info', durationMs = 4000) {
    if (!document.body) return;
    const stack = ensureToastStack();
    while (stack.children.length >= 4) {
      stack.firstElementChild.remove();
    }
    const el = document.createElement('div');
    el.className = `ig-toast${type === 'ok' ? ' ig-toast-ok' : type === 'error' ? ' ig-toast-error' : ''}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const msg = document.createElement('span');
    msg.textContent = String(message || '');

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ig-toast-close';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = '×';
    const dismiss = () => { if (el.parentNode) el.remove(); };
    close.addEventListener('click', dismiss);

    el.append(msg, close);
    stack.appendChild(el);
    if (durationMs > 0) setTimeout(dismiss, durationMs);
  }

  function confirm({ title = 'Confirm action', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'ig-modal-backdrop';

      const dialog = document.createElement('div');
      dialog.className = 'ig-modal';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');

      const h3 = document.createElement('h3');
      h3.textContent = title;

      const p = document.createElement('p');
      p.textContent = message;

      const actions = document.createElement('div');
      actions.className = 'ig-modal-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ig-btn ig-btn-ghost';
      cancelBtn.textContent = cancelText;

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = `ig-btn ${danger ? 'ig-btn-danger' : 'ig-btn-primary'}`;
      okBtn.textContent = confirmText;

      const done = (val) => {
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(val);
      };

      const onKey = (e) => {
        if (e.key === 'Escape') done(false);
      };

      cancelBtn.addEventListener('click', () => done(false));
      okBtn.addEventListener('click', () => done(true));
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(false); });
      document.addEventListener('keydown', onKey);

      actions.append(cancelBtn, okBtn);
      dialog.append(h3, p, actions);
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);
      okBtn.focus();
    });
  }

  async function copy(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (_e) {}
      ta.remove();
    }
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = orig; }, 1200);
    }
    toast('Copied to clipboard.', 'ok', 2000);
  }

  function safeNextPath(next) {
    const s = String(next || '');
    if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\') || /[\r\n]/.test(s)) return '/';
    return s;
  }

  window.iglooUI = { toast, confirm, copy, safeNextPath };
})();
