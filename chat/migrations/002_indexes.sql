

CREATE INDEX idx_messages_room_id_id ON messages (room_id, id DESC);

CREATE INDEX idx_messages_user_id ON messages (user_id);

CREATE INDEX idx_rooms_owner_id ON rooms (owner_id);

CREATE INDEX idx_users_role ON users (role);
