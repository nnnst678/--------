

export class ChatSocket {
  constructor() {
    this.handlers = new Map();
    this.ws = null;
    this.token = null;
    this.wantOpen = false;
    this.retry = 0;
    this.roomId = null;
    this.status = 'offline';
    this.timer = null;
    this.onlineUsers = [];
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }

  emit(type, data) {
    this.handlers.get(type)?.forEach((fn) => fn(data));
  }

  setStatus(status) {
    this.status = status;
    this.emit('status', { status });
  }

  connect(token) {
    this.token = token;
    this.wantOpen = true;
    if (!this.ws) this.open();
  }

  open() {
    clearTimeout(this.timer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.setStatus('connecting');
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: this.token }));
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.type === 'ready' || msg.type === 'presence') this.onlineUsers = msg.online;
      if (msg.type === 'ready') {
        this.retry = 0;
        this.setStatus('online');
        if (this.roomId) this.send({ type: 'join', roomId: this.roomId });
      }
      this.emit(msg.type, msg);
    };
    ws.onclose = (event) => {
      if (this.ws === ws) this.ws = null;
      this.setStatus('offline');
      if (event.code === 4001 || event.code === 4003) {
        this.wantOpen = false;
        this.emit('fatal', { code: event.code });
      } else if (this.wantOpen) {
        const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
        this.timer = setTimeout(() => this.wantOpen && !this.ws && this.open(), delay);
      }
    };
  }

  send(obj) {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }

  join(roomId) {
    this.roomId = roomId;
    if (this.status === 'online') this.send({ type: 'join', roomId });
  }

  get online() {
    return this.status === 'online';
  }

  disconnect() {
    this.wantOpen = false;
    clearTimeout(this.timer);
    this.roomId = null;
    this.ws?.close(1000);
    this.ws = null;
    this.onlineUsers = [];
    this.setStatus('offline');
  }
}

export const socket = new ChatSocket();
