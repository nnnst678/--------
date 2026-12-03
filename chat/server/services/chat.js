import { forbidden, notFound, tooMany, badRequest } from '../lib/errors.js';
import {
  validateDescription,
  validateMessageBody,
  validateRoomName,
} from '../lib/validate.js';

const isAdmin = (u) => u.role === 'admin';

export function createChatService({ repos, bus, limiters }) {
  const getRoom = (id) => repos.rooms.findById(id) ?? (() => { throw notFound('Комната не найдена'); })();
  const getMessage = (id) => repos.messages.findById(id) ?? (() => { throw notFound('Сообщение не найдено'); })();

  return {
    getRoom,

    createRoom(user, { name, description }) {
      const room = repos.rooms.create({
        name: validateRoomName(name),
        description: validateDescription(description ?? ''),
        ownerId: user.id,
      });
      bus.emit('room:created', room);
      return room;
    },

    updateRoom(user, id, patch) {
      const room = getRoom(id);
      if (room.ownerId !== user.id && !isAdmin(user)) throw forbidden('Изменять комнату может владелец или администратор');
      if (patch.name === undefined && patch.description === undefined) {
        throw badRequest('Передайте name и/или description');
      }
      const updated = repos.rooms.update(id, {
        name: patch.name === undefined ? room.name : validateRoomName(patch.name),
        description: patch.description === undefined ? room.description : validateDescription(patch.description),
      });
      bus.emit('room:updated', updated);
      return updated;
    },

    deleteRoom(user, id) {
      const room = getRoom(id);
      if (room.ownerId !== user.id && !isAdmin(user)) throw forbidden('Удалять комнату может владелец или администратор');
      repos.rooms.remove(id);
      bus.emit('room:deleted', { roomId: id });
    },

    postMessage(user, roomId, body) {
      if (!limiters.message.take(user.id)) throw tooMany('Вы отправляете сообщения слишком часто');
      getRoom(roomId);
      const message = repos.messages.create({ roomId, userId: user.id, body: validateMessageBody(body) });
      bus.emit('message:new', message);
      return message;
    },

    editMessage(user, id, body) {
      const message = getMessage(id);
      if (message.userId !== user.id) throw forbidden('Редактировать можно только свои сообщения');
      const updated = repos.messages.update(id, validateMessageBody(body));
      bus.emit('message:updated', updated);
      return updated;
    },

    deleteMessage(user, id) {
      const message = getMessage(id);
      if (message.userId !== user.id && !isAdmin(user)) throw forbidden('Удалять можно только свои сообщения');
      repos.messages.remove(id);
      bus.emit('message:deleted', { roomId: message.roomId, id });
    },
  };
}
