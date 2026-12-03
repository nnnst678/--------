import { h, toast, avatar, formatTime, formatDate, formatDateTime, dayKey, openModal, confirmDialog, debounce } from '../dom.js';
import { Api } from '../api.js';
import { store } from '../store.js';
import { socket } from '../socket.js';

const STATUS_TEXT = { online: 'Подключено', connecting: 'Подключение…', offline: 'Нет соединения' };

export function mountChat(root, { roomId: initialRoomId, navigate, logout }) {
  const state = {
    rooms: [], roomsPage: 1, roomsPages: 1, roomSearch: '',
    room: null, messages: [], hasMore: false, nextBefore: null,
    search: '', online: socket.onlineUsers, typing: new Map(),
    editingId: null, editDraft: '', lastSent: '',
  };
  const offs = [];
  let lastTypingSent = 0;

  const el = {
    userbox: h('div', { class: 'userbox' }),
    status: h('span', { class: 'status-dot', role: 'img' }),
    roomSearch: h('input', { type: 'search', placeholder: 'Поиск комнат', 'aria-label': 'Поиск комнат', onInput: debounce(() => { state.roomSearch = el.roomSearch.value.trim(); loadRooms(); }) }),
    roomList: h('ul', { class: 'rooms' }),
    roomMore: h('button', { class: 'btn small block', type: 'button', hidden: true, onClick: () => loadRooms({ append: true }) }, 'Показать ещё'),
    onlineTitle: h('h3', {}, 'Онлайн'),
    online: h('ul', { class: 'online' }),
    roomTitle: h('h2', {}, ''),
    roomDesc: h('p', { class: 'muted' }, ''),
    roomActions: h('div', { class: 'room-actions' }),
    searchBar: h('div', { class: 'searchbar', hidden: true }),
    searchInput: h('input', { type: 'search', placeholder: 'Поиск по сообщениям комнаты', 'aria-label': 'Поиск по сообщениям', onInput: debounce(() => { state.search = el.searchInput.value.trim(); reloadMessages(); }) }),
    messages: h('div', { class: 'messages', 'aria-live': 'polite' }),
    typing: h('div', { class: 'typing', 'aria-live': 'polite' }),
    composer: h('div', { class: 'composer-wrap' }),
    empty: h('div', { class: 'empty-state' },
      h('p', { class: 'empty-title' }, 'Начните с комнаты'),
      h('p', {}, 'Выберите её слева или создайте новую.')),
  };
  el.searchBar.append(el.searchInput);
  el.input = h('textarea', {
    rows: 1, maxlength: 2000, placeholder: 'Напишите сообщение…', 'aria-label': 'Текст сообщения',
    onInput: () => { autosize(); notifyTyping(); },
    onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); } },
  });
  el.sendBtn = h('button', { class: 'btn primary', type: 'button', onClick: sendMessage }, 'Отправить');

  el.main = h('main', { class: 'main' },
    h('header', { class: 'main-head' },
      h('button', { class: 'icon-btn burger', type: 'button', 'aria-label': 'Список комнат', onClick: () => root.classList.toggle('sidebar-open') }, '☰'),
      h('div', { class: 'main-title' }, el.roomTitle, el.roomDesc),
      el.roomActions),
    el.searchBar, el.messages, el.typing, el.composer);

  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'sidebar-head' }, h('div', { class: 'brand small' }, h('span', { class: 'brand-logo' }, 'Ч'), h('strong', {}, 'Чат')), el.status),
    el.userbox,
    h('div', { class: 'sidebar-section' },
      h('div', { class: 'section-head' }, h('h3', {}, 'Комнаты'),
        h('button', { class: 'icon-btn', type: 'button', id: 'new-room', title: 'Создать комнату', 'aria-label': 'Создать комнату', hidden: !store.user, onClick: () => openRoomForm() }, '＋')),
      el.roomSearch, el.roomList, el.roomMore),
    h('div', { class: 'sidebar-section grow' }, el.onlineTitle, el.online));

  root.replaceChildren(h('div', { class: 'chat' }, sidebar, el.main, h('div', { class: 'sidebar-backdrop', onClick: () => root.classList.remove('sidebar-open') })));

  function autosize() {
    el.input.style.height = 'auto';
    el.input.style.height = `${Math.min(el.input.scrollHeight, 140)}px`;
  }

  function renderUserbox() {
    const u = store.user;
    if (!u) {
      el.userbox.replaceChildren(
        h('p', { class: 'muted small-text' }, 'Вы вошли как гость'),
        h('div', { class: 'btn-row' }, h('a', { class: 'btn primary small', href: '#/login' }, 'Войти'), h('a', { class: 'btn small', href: '#/register' }, 'Регистрация')));
      return;
    }
    el.userbox.replaceChildren(
      h('div', { class: 'userline' }, avatar(u.username), h('div', { class: 'userinfo' }, h('strong', {}, u.username), h('span', { class: 'badge' }, u.role === 'admin' ? 'Администратор' : 'Пользователь'))),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', type: 'button', onClick: openProfile }, 'Профиль'),
        store.isAdmin ? h('a', { class: 'btn small', href: '#/admin' }, 'Админка') : null,
        h('button', { class: 'btn small', type: 'button', onClick: logout }, 'Выйти')));
  }

  function renderStatus() {
    el.status.className = `status-dot ${socket.status}`;
    el.status.title = store.user ? STATUS_TEXT[socket.status] : 'Гость: обновления в реальном времени недоступны';
    el.status.setAttribute('aria-label', el.status.title);
  }

  function renderRooms() {
    el.roomList.replaceChildren(...state.rooms.map((r) =>
      h('li', {}, h('a', { class: `room-item ${state.room?.id === r.id ? 'active' : ''}`, href: `#/chat/${r.id}`, onClick: () => root.classList.remove('sidebar-open') },
        h('span', { class: 'room-name' }, `# ${r.name}`), h('span', { class: 'count' }, r.messageCount)))));
    if (!state.rooms.length) el.roomList.append(h('li', { class: 'muted small-text pad' }, 'Комнаты не найдены'));
    el.roomMore.hidden = state.roomsPage >= state.roomsPages;
  }

  function renderOnline() {
    el.onlineTitle.textContent = `Онлайн (${state.online.length})`;
    el.online.replaceChildren(...state.online.map((u) => h('li', {}, avatar(u.username, 'xs'), u.username, u.id === store.user?.id ? h('span', { class: 'muted' }, '\u00a0(вы)') : null)));
    if (!store.user) el.online.replaceChildren(h('li', { class: 'muted small-text' }, 'Войдите, чтобы видеть, кто онлайн'));
  }

  function canManageRoom() {
    return state.room && store.user && (store.isAdmin || state.room.ownerId === store.user.id);
  }

  function renderRoomHeader() {
    const r = state.room;
    el.roomTitle.textContent = r ? `# ${r.name}` : 'Чат';
    el.roomDesc.textContent = r ? (r.description || `Создатель: ${r.ownerName}`) : '';
    el.roomActions.replaceChildren();
    if (!r) return;
    el.roomActions.append(h('button', { class: 'btn small', type: 'button', onClick: () => { el.searchBar.hidden = !el.searchBar.hidden; if (el.searchBar.hidden) { el.searchInput.value = ''; if (state.search) { state.search = ''; reloadMessages(); } } else el.searchInput.focus(); } }, 'Поиск'));
    if (canManageRoom()) {
      el.roomActions.append(
        h('button', { class: 'btn small', type: 'button', onClick: () => openRoomForm(r) }, 'Изменить'),
        h('button', { class: 'btn small danger', type: 'button', onClick: deleteRoom }, 'Удалить'));
    }
  }

  function renderComposer() {
    if (!state.room) { el.composer.replaceChildren(); return; }
    if (!store.user) {
      el.composer.replaceChildren(h('div', { class: 'guest-note' }, 'Чтобы писать сообщения, ', h('a', { href: '#/login' }, 'войдите'), ' или ', h('a', { href: '#/register' }, 'зарегистрируйтесь'), '.'));
      return;
    }
    el.composer.replaceChildren(h('div', { class: 'composer' }, el.input, el.sendBtn));
  }

  function messageEl(m) {
    const own = store.user?.id === m.userId;
    const editing = state.editingId === m.id;
    let content;
    if (editing) {
      const ta = h('textarea', { class: 'edit-area', rows: 2, maxlength: 2000, 'aria-label': 'Редактирование сообщения',
        onInput: () => { state.editDraft = ta.value; },
        onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(m); } if (e.key === 'Escape') cancelEdit(); } });
      ta.value = state.editDraft;
      content = h('div', { class: 'edit-box' }, ta, h('div', { class: 'btn-row' },
        h('button', { class: 'btn small primary', type: 'button', onClick: () => saveEdit(m) }, 'Сохранить'),
        h('button', { class: 'btn small', type: 'button', onClick: cancelEdit }, 'Отмена')));
      queueMicrotask(() => ta.focus());
    } else {
      content = h('div', { class: 'body' }, m.body);
    }
    const actions = store.user && !editing && (own || store.isAdmin) ? h('div', { class: 'msg-actions' },
      own ? h('button', { class: 'icon-btn', type: 'button', title: 'Редактировать', 'aria-label': 'Редактировать сообщение', onClick: () => startEdit(m) }, 'Изменить') : null,
      h('button', { class: 'icon-btn', type: 'button', title: 'Удалить', 'aria-label': 'Удалить сообщение', onClick: () => removeMessage(m) }, 'Удалить')) : null;
    return h('div', { class: `msg ${own ? 'own' : ''}`, 'data-id': m.id },
      avatar(m.username),
      h('div', { class: 'bubble' },
        h('div', { class: 'meta' }, h('strong', {}, m.username), h('time', { datetime: m.createdAt, title: formatDateTime(m.createdAt) }, formatTime(m.createdAt)), m.editedAt ? h('span', { class: 'edited', title: formatDateTime(m.editedAt) }, 'изменено') : null),
        content),
      actions);
  }

  function renderMessages(scroll = 'auto') {
    const box = el.messages;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 100;
    const prevHeight = box.scrollHeight;
    const prevTop = box.scrollTop;
    const nodes = [];
    if (state.hasMore) nodes.push(h('button', { class: 'btn small load-more', type: 'button', onClick: loadOlder }, 'Загрузить более ранние'));
    let lastDay = null;
    for (const m of state.messages) {
      const day = dayKey(m.createdAt);
      if (day !== lastDay) { nodes.push(h('div', { class: 'day-sep' }, h('span', {}, formatDate(m.createdAt)))); lastDay = day; }
      nodes.push(messageEl(m));
    }
    if (!state.messages.length && state.room) nodes.push(h('div', { class: 'empty-state' }, h('p', {}, state.search ? 'По вашему запросу ничего не найдено' : 'Сообщений пока нет. Напишите первым!')));
    box.replaceChildren(...nodes);
    if (scroll === 'bottom' || (scroll === 'auto' && nearBottom)) box.scrollTop = box.scrollHeight;
    else if (scroll === 'keep') box.scrollTop = box.scrollHeight - prevHeight + prevTop;
    else box.scrollTop = prevTop;
  }

  function renderTyping() {
    const names = [...state.typing.values()].map((t) => t.username);
    el.typing.textContent = names.length ? `${names.join(', ')} ${names.length > 1 ? 'печатают' : 'печатает'}…` : '';
  }

  function showRoomView(on) {
    el.messages.hidden = !on;
    el.typing.hidden = !on;
    el.composer.hidden = !on;
    el.main.classList.toggle('no-room', !on);
    if (!on) { el.messages.replaceChildren(el.empty); el.messages.hidden = false; }
  }

  async function loadRooms({ append = false } = {}) {
    try {
      const page = append ? state.roomsPage + 1 : 1;
      const res = await Api.rooms({ q: state.roomSearch, page, limit: 30 });
      state.rooms = append ? [...state.rooms, ...res.items] : res.items;
      state.roomsPage = res.page;
      state.roomsPages = res.pages;
      renderRooms();
      return res;
    } catch (err) {
      toast(err.message, 'error');
      return null;
    }
  }

  async function reloadMessages() {
    if (!state.room) return;
    try {
      const roomId = state.room.id;
      const res = await Api.messages(roomId, { limit: 50, q: state.search });
      if (state.room?.id !== roomId) return;

      const maxId = res.items.length ? res.items[res.items.length - 1].id : 0;
      const live = state.search ? [] : state.messages.filter((m) => m.roomId === roomId && m.id > maxId);
      state.messages = [...res.items, ...live];
      state.hasMore = res.hasMore;
      state.nextBefore = res.nextBefore;
      renderMessages('bottom');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function syncLatest() {
    if (!state.room || state.search) return;
    try {
      const res = await Api.messages(state.room.id, { limit: 50 });
      const known = new Set(state.messages.map((m) => m.id));
      const fresh = res.items.filter((m) => !known.has(m.id));
      if (!fresh.length) return;
      state.messages = [...state.messages, ...fresh].sort((x, y) => x.id - y.id);
      renderMessages('auto');
    } catch {

    }
  }

  async function loadOlder() {
    try {
      const res = await Api.messages(state.room.id, { limit: 50, before: state.nextBefore, q: state.search });
      state.messages = [...res.items, ...state.messages];
      state.hasMore = res.hasMore;
      state.nextBefore = res.nextBefore;
      renderMessages('keep');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function setRoom(id) {
    if (!id) { state.room = null; showRoomView(false); renderRoomHeader(); renderRooms(); renderComposer(); return; }
    if (state.room?.id === id) return;
    try {
      state.room = await Api.room(id);
    } catch (err) {
      toast(err.status === 404 ? 'Комната не найдена' : err.message, 'error');
      navigate('#/chat');
      return;
    }
    state.messages = [];
    state.search = '';
    state.typing.clear();
    state.editingId = null;
    el.searchInput.value = '';
    el.searchBar.hidden = true;
    showRoomView(true);
    renderRoomHeader(); renderRooms(); renderComposer(); renderTyping();
    socket.join(id);
    await reloadMessages();
    if (store.user) el.input.focus();
  }

  async function sendMessage() {
    const body = el.input.value.trim();
    if (!body || !state.room) return;
    state.lastSent = body;
    el.input.value = '';
    autosize();
    if (socket.online) { socket.send({ type: 'message', roomId: state.room.id, body }); return; }
    try {
      const m = await Api.postMessage(state.room.id, body);
      if (!state.messages.some((x) => x.id === m.id)) state.messages.push(m);
      renderMessages('bottom');
    } catch (err) {
      toast(err.message, 'error');
      el.input.value = body;
    }
  }

  function notifyTyping() {
    const now = Date.now();
    if (state.room && socket.online && now - lastTypingSent > 2000) {
      lastTypingSent = now;
      socket.send({ type: 'typing', roomId: state.room.id });
    }
  }

  function startEdit(m) { state.editingId = m.id; state.editDraft = m.body; renderMessages('auto'); }
  function cancelEdit() { state.editingId = null; renderMessages('auto'); }

  async function saveEdit(m) {
    const body = state.editDraft.trim();
    if (!body || body === m.body) return cancelEdit();
    try {
      const updated = await Api.editMessage(m.id, body);
      state.messages = state.messages.map((x) => (x.id === updated.id ? updated : x));
      state.editingId = null;
      renderMessages('auto');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function removeMessage(m) {
    if (!(await confirmDialog('Удалить сообщение без возможности восстановления?'))) return;
    try {
      await Api.deleteMessage(m.id);
      state.messages = state.messages.filter((x) => x.id !== m.id);
      renderMessages('auto');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function deleteRoom() {
    const r = state.room;
    if (!(await confirmDialog(`Удалить комнату «${r.name}» вместе со всеми сообщениями?`))) return;
    try {
      await Api.deleteRoom(r.id);
      toast('Комната удалена', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function openRoomForm(room = null) {
    const err = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const name = h('input', { id: 'room-name', type: 'text', maxlength: 40, required: true, placeholder: 'Например, Python' });
    const desc = h('textarea', { id: 'room-desc', rows: 3, maxlength: 200, placeholder: 'О чём эта комната (необязательно)' });
    name.value = room?.name ?? '';
    desc.value = room?.description ?? '';
    const form = h('form', { class: 'modal-body', novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      try {
        const data = { name: name.value, description: desc.value };
        const saved = room ? await Api.updateRoom(room.id, data) : await Api.createRoom(data);
        modal.close();
        if (!room) navigate(`#/chat/${saved.id}`);
        toast(room ? 'Комната обновлена' : 'Комната создана', 'success');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    } },
      h('label', { for: 'room-name' }, 'Название'), name,
      h('label', { for: 'room-desc' }, 'Описание'), desc, err,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', type: 'button', onClick: () => modal.close() }, 'Отмена'), h('button', { class: 'btn primary', type: 'submit' }, room ? 'Сохранить' : 'Создать')));
    const modal = openModal({ title: room ? 'Изменить комнату' : 'Новая комната', content: form });
  }

  function openProfile() {
    const u = store.user;
    const err = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const oldPw = h('input', { id: 'old-pw', type: 'password', autocomplete: 'current-password', required: true });
    const newPw = h('input', { id: 'new-pw', type: 'password', autocomplete: 'new-password', required: true, placeholder: 'Минимум 8 символов, буква и цифра' });
    const form = h('form', { novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      try {
        await Api.changePassword(oldPw.value, newPw.value);
        modal.close();
        toast('Пароль изменён', 'success');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      }
    } },
      h('h4', {}, 'Смена пароля'),
      h('label', { for: 'old-pw' }, 'Текущий пароль'), oldPw,
      h('label', { for: 'new-pw' }, 'Новый пароль'), newPw, err,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', type: 'submit' }, 'Изменить пароль')));
    const modal = openModal({ title: 'Профиль', content: h('div', { class: 'modal-body' },
      h('div', { class: 'userline' }, avatar(u.username), h('div', { class: 'userinfo' }, h('strong', {}, u.username), h('span', { class: 'muted small-text' }, `Роль: ${u.role === 'admin' ? 'администратор' : 'пользователь'}`))),
      h('p', { class: 'muted small-text' }, `Регистрация: ${formatDateTime(u.createdAt)}`), form) });
  }

  const inCurrent = (roomId) => state.room && roomId === state.room.id;
  offs.push(
    socket.on('status', renderStatus),
    socket.on('ready', (e) => { state.online = e.online; renderOnline(); }),
    socket.on('presence', (e) => { state.online = e.online; renderOnline(); }),
    socket.on('joined', ({ roomId }) => { if (inCurrent(roomId)) syncLatest(); }),
    socket.on('message:new', ({ message }) => {
      if (inCurrent(message.roomId) && !state.search && !state.messages.some((m) => m.id === message.id)) {
        state.messages.push(message);
        state.typing.delete(message.userId);
        renderTyping();
        renderMessages(message.userId === store.user?.id ? 'bottom' : 'auto');
      }
      const r = state.rooms.find((x) => x.id === message.roomId);
      if (r) { r.messageCount += 1; renderRooms(); }
    }),
    socket.on('message:updated', ({ message }) => {
      if (!inCurrent(message.roomId)) return;
      state.messages = state.messages.map((m) => (m.id === message.id ? message : m));
      if (state.editingId !== message.id) renderMessages('auto');
    }),
    socket.on('message:deleted', ({ roomId, id }) => {
      if (!inCurrent(roomId)) return;
      state.messages = state.messages.filter((m) => m.id !== id);
      renderMessages('auto');
    }),
    socket.on('room:created', () => loadRooms()),
    socket.on('room:updated', ({ room }) => {
      state.rooms = state.rooms.map((r) => (r.id === room.id ? room : r));
      if (inCurrent(room.id)) { state.room = room; renderRoomHeader(); }
      renderRooms();
    }),
    socket.on('room:deleted', ({ roomId }) => {
      state.rooms = state.rooms.filter((r) => r.id !== roomId);
      renderRooms();
      if (inCurrent(roomId)) { toast('Эта комната была удалена', 'info'); state.room = null; navigate('#/chat'); }
    }),
    socket.on('typing', ({ roomId, user }) => {
      if (!inCurrent(roomId)) return;
      clearTimeout(state.typing.get(user.id)?.timer);
      state.typing.set(user.id, { username: user.username, timer: setTimeout(() => { state.typing.delete(user.id); renderTyping(); }, 3000) });
      renderTyping();
    }),
    socket.on('error', (e) => {
      toast(e.message, 'error');
      if (e.code && !el.input.value && state.lastSent) el.input.value = state.lastSent;
    }),
  );

  renderUserbox(); renderStatus(); renderOnline(); renderComposer(); showRoomView(false);
  (async () => {
    const res = await loadRooms();
    const first = initialRoomId ?? (res?.items[0]?.id ?? null);
    if (first && !initialRoomId) history.replaceState(null, '', `#/chat/${first}`);
    await setRoom(first);
  })();

  return {
    update: ({ roomId }) => setRoom(roomId ?? null),
    destroy() {
      offs.forEach((off) => off());
      state.typing.forEach((t) => clearTimeout(t.timer));
    },
  };
}
