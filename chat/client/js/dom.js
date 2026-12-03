

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function toast(message, type = 'info') {
  const box = document.getElementById('toasts');
  const el = h('div', { class: `toast toast-${type}`, role: 'status' }, message);
  box.append(el);
  setTimeout(() => el.remove(), 4500);
}

export const formatTime = (iso) =>
  new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

export const formatDateTime = (iso) => (iso ? `${formatDate(iso)}, ${formatTime(iso)}` : '—');

export const dayKey = (iso) => new Date(iso).toDateString();

export function avatarColor(name) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)) % 360;
  return `hsl(${hash} 55% 45%)`;
}

export function avatar(name, size = '') {
  const el = h('span', { class: `avatar ${size}`, 'aria-hidden': 'true' }, [...name][0]?.toUpperCase() ?? '?');
  el.style.background = avatarColor(name);
  return el;
}

export function openModal({ title, content, onClose }) {
  const previous = document.activeElement;
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    previous?.focus?.();
    onClose?.();
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const overlay = h(
    'div',
    { class: 'modal-overlay', onClick: (e) => e.target === overlay && close() },
    h(
      'div',
      { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h3', {}, title), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Закрыть', onClick: close }, '✕')),
      content,
    ),
  );
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  overlay.querySelector('input, textarea, button.primary')?.focus();
  return { close };
}

export function confirmDialog(text, okLabel = 'Удалить') {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (value) => {
      answered = true;
      modal.close();
      resolve(value);
    };
    const modal = openModal({
      title: 'Подтверждение',
      onClose: () => !answered && resolve(false),
      content: h(
        'div',
        { class: 'modal-body' },
        h('p', {}, text),
        h(
          'div',
          { class: 'modal-actions' },
          h('button', { class: 'btn', type: 'button', onClick: () => answer(false) }, 'Отмена'),
          h('button', { class: 'btn danger', type: 'button', onClick: () => answer(true) }, okLabel),
        ),
      ),
    });
  });
}

export const debounce = (fn, ms = 300) => {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
};
