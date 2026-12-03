import { h, toast, formatDateTime, avatar, confirmDialog, debounce } from '../dom.js';
import { Api } from '../api.js';
import { store } from '../store.js';

export function mountAdmin(root) {
  const state = { page: 1, pages: 1, q: '' };
  const stats = h('div', { class: 'stats' });
  const tbody = h('tbody');
  const pager = h('div', { class: 'pager' });
  const search = h('input', {
    type: 'search',
    placeholder: 'Поиск по имени',
    'aria-label': 'Поиск пользователей',
    onInput: debounce(() => {
      state.q = search.value.trim();
      state.page = 1;
      loadUsers();
    }),
  });

  async function loadStats() {
    try {
      const s = await Api.adminStats();
      const card = (label, value) => h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, value), h('div', { class: 'stat-label' }, label));
      stats.replaceChildren(card('Пользователей', s.users), card('Комнат', s.rooms), card('Сообщений', s.messages), card('Сейчас онлайн', s.online));
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function patchUser(user, data, okText) {
    try {
      await Api.adminUpdateUser(user.id, data);
      toast(okText, 'success');
      loadUsers();
      loadStats();
    } catch (err) {
      toast(err.message, 'error');
      loadUsers();
    }
  }

  function row(u) {
    const self = u.id === store.user.id;
    const role = h(
      'select',
      { 'aria-label': `Роль ${u.username}`, disabled: self, onChange: () => patchUser(u, { role: role.value }, 'Роль изменена') },
      h('option', { value: 'user', selected: u.role === 'user' }, 'Пользователь'),
      h('option', { value: 'admin', selected: u.role === 'admin' }, 'Администратор'),
    );
    const ban = h(
      'button',
      {
        class: `btn small ${u.isBanned ? '' : 'danger'}`,
        type: 'button',
        disabled: self,
        onClick: async () => {
          if (!u.isBanned && !(await confirmDialog(`Заблокировать пользователя «${u.username}»? Он будет отключён от чата.`, 'Заблокировать'))) return;
          patchUser(u, { isBanned: !u.isBanned }, u.isBanned ? 'Пользователь разблокирован' : 'Пользователь заблокирован');
        },
      },
      u.isBanned ? 'Разблокировать' : 'Заблокировать',
    );
    return h(
      'tr',
      {},
      h('td', {}, u.id),
      h('td', {}, h('span', { class: 'user-cell' }, avatar(u.username, 'sm'), u.username, self ? h('span', { class: 'badge' }, 'это вы') : null)),
      h('td', {}, role),
      h('td', {}, h('span', { class: `badge ${u.isBanned ? 'badge-danger' : 'badge-ok'}` }, u.isBanned ? 'Заблокирован' : 'Активен')),
      h('td', {}, formatDateTime(u.createdAt)),
      h('td', {}, formatDateTime(u.lastLoginAt)),
      h('td', {}, ban),
    );
  }

  async function loadUsers() {
    try {
      const res = await Api.adminUsers({ q: state.q, page: state.page, limit: 10 });
      state.pages = res.pages;
      tbody.replaceChildren(...res.items.map(row));
      if (!res.items.length) tbody.append(h('tr', {}, h('td', { colspan: 7, class: 'muted center' }, 'Ничего не найдено')));
      pager.replaceChildren(
        h('button', { class: 'btn small', type: 'button', disabled: state.page <= 1, onClick: () => (state.page -= 1, loadUsers()) }, '← Назад'),
        h('span', { class: 'muted' }, `Страница ${res.page} из ${res.pages} · всего ${res.total}`),
        h('button', { class: 'btn small', type: 'button', disabled: state.page >= res.pages, onClick: () => (state.page += 1, loadUsers()) }, 'Вперёд →'),
      );
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  root.replaceChildren(
    h(
      'div',
      { class: 'admin-page' },
      h('header', { class: 'admin-head' }, h('a', { class: 'btn', href: '#/chat' }, '← К чату'), h('h1', {}, 'Панель администратора')),
      stats,
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', {}, 'Пользователи'), search),
        h(
          'div',
          { class: 'table-wrap' },
          h('table', { class: 'table' },
            h('thead', {}, h('tr', {}, ['ID', 'Пользователь', 'Роль', 'Статус', 'Регистрация', 'Последний вход', 'Действия'].map((t) => h('th', { scope: 'col' }, t)))),
            tbody),
        ),
        pager,
      ),
    ),
  );
  loadStats();
  loadUsers();
  return { destroy() {}, update() {} };
}
