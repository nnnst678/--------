import { store } from './store.js';
import { Api, onUnauthorized } from './api.js';
import { socket } from './socket.js';
import { toast } from './dom.js';
import { mountAuth } from './views/auth.js';
import { mountChat } from './views/chat.js';
import { mountAdmin } from './views/admin.js';

const app = document.getElementById('app');
let current = null;

const navigate = (hash) => {
  if (location.hash === hash) render();
  else location.hash = hash;
};

function logout(message) {
  store.clear();
  socket.disconnect();
  if (typeof message === 'string') toast(message, 'info');
  navigate('#/login');
}

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const name = parts[0] ?? 'chat';
  const id = Number(parts[1]);
  return { name, roomId: Number.isInteger(id) && id > 0 ? id : null };
}

function render() {
  const route = parseRoute();
  if ((route.name === 'login' || route.name === 'register') && store.user) return navigate('#/chat');
  if (route.name === 'admin' && !store.isAdmin) return navigate(store.user ? '#/chat' : '#/login');
  if (!['login', 'register', 'chat', 'admin'].includes(route.name)) return navigate('#/chat');

  if (current?.name === route.name && route.name === 'chat') {
    current.view.update(route);
    return undefined;
  }
  current?.view.destroy();
  app.className = `page-${route.name}`;
  if (route.name === 'chat') {
    current = { name: 'chat', view: mountChat(app, { roomId: route.roomId, navigate, logout }) };
  } else if (route.name === 'admin') {
    current = { name: 'admin', view: mountAdmin(app) };
  } else {
    current = {
      name: route.name,
      view: mountAuth(app, {
        mode: route.name,
        onSuccess: ({ token, user }) => {
          store.setSession(token, user);
          socket.connect(token);
          navigate('#/chat');
        },
      }),
    };
  }
  return undefined;
}

onUnauthorized(() => logout('Сессия истекла, войдите снова'));
socket.on('fatal', ({ code }) => logout(code === 4003 ? 'Ваша учётная запись заблокирована' : 'Сессия истекла, войдите снова'));

async function init() {
  if (store.token) {
    try {
      store.user = (await Api.me()).user;
      socket.connect(store.token);
    } catch {
      store.clear();
    }
  }
  window.addEventListener('hashchange', render);
  if (!location.hash) location.hash = store.user ? '#/chat' : '#/login';
  else render();
}

init();
