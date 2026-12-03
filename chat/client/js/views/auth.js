import { h } from '../dom.js';
import { Api } from '../api.js';

export function mountAuth(root, { mode, onSuccess }) {
  const isRegister = mode === 'register';
  const error = h('div', { class: 'form-error', role: 'alert', hidden: true });
  const username = h('input', { id: 'username', name: 'username', type: 'text', required: true, minlength: 3, maxlength: 24, autocomplete: 'username', placeholder: 'Например, alice' });
  const password = h('input', { id: 'password', name: 'password', type: 'password', required: true, minlength: isRegister ? 8 : 1, maxlength: 72, autocomplete: isRegister ? 'new-password' : 'current-password', placeholder: isRegister ? 'Минимум 8 символов, буква и цифра' : '••••••••' });
  const confirm = h('input', { id: 'confirm', name: 'confirm', type: 'password', required: true, autocomplete: 'new-password', placeholder: 'Повторите пароль' });
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, isRegister ? 'Создать аккаунт' : 'Войти');

  const showError = (msg) => {
    error.textContent = msg;
    error.hidden = !msg;
  };

  const form = h(
    'form',
    {
      class: 'auth-form',
      novalidate: true,
      onSubmit: async (e) => {
        e.preventDefault();
        showError('');
        if (!username.value.trim() || !password.value) return showError('Заполните все поля');
        if (isRegister && password.value !== confirm.value) return showError('Пароли не совпадают');
        submit.disabled = true;
        try {
          const res = isRegister
            ? await Api.register(username.value.trim(), password.value)
            : await Api.login(username.value.trim(), password.value);
          onSuccess(res);
        } catch (err) {
          showError(err.message);
          submit.disabled = false;
        }
      },
    },
    h('label', { for: 'username' }, 'Имя пользователя'),
    username,
    h('label', { for: 'password' }, 'Пароль'),
    password,
    isRegister ? [h('label', { for: 'confirm' }, 'Повторите пароль'), confirm] : null,
    error,
    submit,
  );

  root.replaceChildren(
    h(
      'div',
      { class: 'auth-page' },
      h(
        'div',
        { class: 'auth-card' },
        h('div', { class: 'brand' }, h('span', { class: 'brand-logo' }, 'Ч'), h('h1', {}, 'Онлайн-чат')),
        h('p', { class: 'muted' }, 'Общайтесь с другими пользователями в режиме реального времени'),
        h(
          'div',
          { class: 'tabs', role: 'tablist' },
          h('a', { class: `tab ${isRegister ? '' : 'active'}`, href: '#/login', role: 'tab' }, 'Вход'),
          h('a', { class: `tab ${isRegister ? 'active' : ''}`, href: '#/register', role: 'tab' }, 'Регистрация'),
        ),
        form,
        h('p', { class: 'muted center' }, h('a', { href: '#/chat' }, 'Продолжить как гость (только чтение)')),
      ),
    ),
  );
  username.focus();
  return { destroy() {}, update() {} };
}
