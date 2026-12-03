import { store } from './store.js';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler = () => {};
export const onUnauthorized = (fn) => (unauthorizedHandler = fn);

export async function api(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (store.token) headers.Authorization = `Bearer ${store.token}`;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Нет связи с сервером');
  }
  if (res.status === 204) return null;
  let data = null;
  try {
    data = await res.json();
  } catch {

  }
  if (!res.ok) {
    const err = data?.error ?? {};
    if (res.status === 401 && store.token && path !== '/api/auth/login') unauthorizedHandler();
    throw new ApiError(res.status, err.code ?? 'ERROR', err.message ?? `Ошибка ${res.status}`, err.details);
  }
  return data;
}

const qs = (params) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') sp.set(k, v);
  const s = sp.toString();
  return s ? `?${s}` : '';
};

export const Api = {
  register: (username, password) => api('POST', '/api/auth/register', { username, password }),
  login: (username, password) => api('POST', '/api/auth/login', { username, password }),
  me: () => api('GET', '/api/auth/me'),
  changePassword: (oldPassword, newPassword) => api('POST', '/api/auth/password', { oldPassword, newPassword }),

  rooms: (params) => api('GET', `/api/rooms${qs(params)}`),
  room: (id) => api('GET', `/api/rooms/${id}`),
  createRoom: (data) => api('POST', '/api/rooms', data),
  updateRoom: (id, data) => api('PATCH', `/api/rooms/${id}`, data),
  deleteRoom: (id) => api('DELETE', `/api/rooms/${id}`),

  messages: (roomId, params) => api('GET', `/api/rooms/${roomId}/messages${qs(params)}`),
  postMessage: (roomId, body) => api('POST', `/api/rooms/${roomId}/messages`, { body }),
  editMessage: (id, body) => api('PATCH', `/api/messages/${id}`, { body }),
  deleteMessage: (id) => api('DELETE', `/api/messages/${id}`),

  adminUsers: (params) => api('GET', `/api/admin/users${qs(params)}`),
  adminUpdateUser: (id, data) => api('PATCH', `/api/admin/users/${id}`, data),
  adminStats: () => api('GET', '/api/admin/stats'),
};
