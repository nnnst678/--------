import { badRequest } from './errors.js';

const USERNAME_RE = /^[A-Za-z0-9_\-.А-Яа-яЁё]{3,24}$/u;

const isString = (v) => typeof v === 'string';

export function validateUsername(value) {
  if (!isString(value) || !USERNAME_RE.test(value)) {
    throw badRequest('Имя пользователя: 3–24 символа (буквы, цифры, _ - .)', { field: 'username' });
  }
  return value;
}

export function validatePassword(value) {
  if (!isString(value) || value.length < 8 || value.length > 72 || !/[A-Za-zА-Яа-яЁё]/u.test(value) || !/\d/.test(value)) {
    throw badRequest('Пароль: 8–72 символа, минимум одна буква и одна цифра', { field: 'password' });
  }
  return value;
}

export function validateRoomName(value) {
  const v = isString(value) ? value.trim().replace(/\s+/g, ' ') : '';
  if (v.length < 2 || v.length > 40) {
    throw badRequest('Название комнаты: 2–40 символов', { field: 'name' });
  }
  return v;
}

export function validateDescription(value = '') {
  const v = isString(value) ? value.trim() : null;
  if (v === null || v.length > 200) {
    throw badRequest('Описание: не более 200 символов', { field: 'description' });
  }
  return v;
}

export function validateMessageBody(value) {
  const v = isString(value) ? value.replace(/\r\n/g, '\n').trim() : '';
  if (v.length < 1 || v.length > 2000) {
    throw badRequest('Сообщение: от 1 до 2000 символов', { field: 'body' });
  }
  return v;
}

export function parseId(value, field = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > Number.MAX_SAFE_INTEGER) {
    throw badRequest(`Некорректный параметр ${field}`, { field });
  }
  return n;
}

export function parseIntInRange(value, { min, max, def, field }) {
  if (value === undefined || value === '') return def;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw badRequest(`Параметр ${field} должен быть целым от ${min} до ${max}`, { field });
  }
  return n;
}

export function parseSearch(value) {
  if (value === undefined) return '';
  if (!isString(value) || value.length > 100) throw badRequest('Слишком длинный поисковый запрос', { field: 'q' });
  return value.trim();
}

export function requireObject(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Тело запроса должно быть JSON-объектом');
  }
  return body;
}
