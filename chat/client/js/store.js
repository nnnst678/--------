
const KEY = 'chat.token';

function readToken() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const store = {
  token: readToken(),
  user: null,
  setSession(token, user) {
    this.token = token;
    this.user = user;
    try {
      localStorage.setItem(KEY, token);
    } catch {

    }
  },
  clear() {
    this.token = null;
    this.user = null;
    try {
      localStorage.removeItem(KEY);
    } catch {

    }
  },
  get isAdmin() {
    return this.user?.role === 'admin';
  },
};
