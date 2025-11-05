// server.js (ESM: rooms + DM + file persistence)
import path from 'path';
import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { promises as fs } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// ---------- Persistencia sencilla en archivo ----------
const DATA_FILE = path.join(__dirname, 'messages.json');
// Estructura: { rooms: { [room]: [{from,text,ts,type}] }, dms: [{fromId,toId,from,to,text,ts}] }
let store = { rooms: {}, dms: [] };

async function loadStore() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    store = JSON.parse(raw);
  } catch {
    store = { rooms: {}, dms: [] };
    await fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2));
  }
}
async function saveStore() {
  // límite de historial por sala para no crecer infinito
  for (const r of Object.keys(store.rooms)) {
    if (store.rooms[r].length > 200) store.rooms[r] = store.rooms[r].slice(-200);
  }
  if (store.dms.length > 300) store.dms = store.dms.slice(-300);
  await fs.writeFile(DATA_FILE, JSON.stringify(store, null, 2));
}
await loadStore();

// ---------- Estado en memoria ----------
/** socket.id -> { name, room } */
const users = new Map();

// Helpers
function getRoomUsers(room) {
  const arr = [];
  for (const [id, u] of users) if (u.room === room) arr.push({ id, name: u.name });
  return arr;
}
function ensureRoom(room) {
  if (!store.rooms[room]) store.rooms[room] = [];
}
function sys(room, text) {
  io.to(room).emit('chat:system', text);
 //ensureRoom(room);
  //store.rooms[room].push({ from: 'Sistema', text, ts: Date.now(), type: 'system' });
}

// ---------- Socket.IO ----------
io.on('connection', (socket) => {
  // Unirse con nombre
  socket.on('join', (name) => {
    const safe = (name || 'Invitado').trim() || 'Invitado';
    users.set(socket.id, { name: safe, room: null });
    socket.emit('presence:self', { id: socket.id, name: safe });
  });

  // Unirse a sala
  socket.on('room:join', async (roomName) => {
    const u = users.get(socket.id);
    if (!u) return;
    const room = (roomName || 'general').trim() || 'general';

    // abandonar sala anterior
    if (u.room) socket.leave(u.room);

    // unirse a nueva
    u.room = room;
    socket.join(room);

    ensureRoom(room);
    // enviar historial reciente
    socket.emit('chat:history', store.rooms[room].slice(-50));
    // anunciar
    sys(room, `${u.name} se unió a #${room}`);
    // presencia
    io.to(room).emit('room:presence', getRoomUsers(room));
  });

  // Salir de sala actual (opcional)
  socket.on('room:leave', () => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    const prev = u.room;
    socket.leave(prev);
    sys(prev, `${u.name} salió de #${prev}`);
    u.room = null;
    io.to(prev).emit('room:presence', getRoomUsers(prev));
  });

  // Mensaje público a la sala
  socket.on('chat:message', async (text) => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    const payload = { from: u.name, text: String(text || '').trim(), ts: Date.now(), type: 'room' };
    if (!payload.text) return;
    ensureRoom(u.room);
    store.rooms[u.room].push(payload);
    io.to(u.room).emit('chat:message', payload);
    await saveStore();
  });

  // Indicador escribiendo (por sala)
  socket.on('chat:typing', (isTyping) => {
    const u = users.get(socket.id);
    if (!u || !u.room) return;
    socket.to(u.room).emit('chat:typing', { from: u.name, isTyping: !!isTyping });
  });

  // Mensaje privado (DM) por socketId destino
  socket.on('private:message', async ({ toId, text }) => {
    const fromU = users.get(socket.id);
    const toU = users.get(toId);
    const msg = String(text || '').trim();
    if (!fromU || !toU || !msg) return;
    const payload = {
      fromId: socket.id,
      toId,
      from: fromU.name,
      to: toU.name,
      text: msg,
      ts: Date.now(),
      type: 'dm'
    };
    // Emite a ambos (remitente y receptor)
    io.to(toId).emit('private:message', payload);
    io.to(socket.id).emit('private:message', payload);
    store.dms.push(payload);
    await saveStore();
  });

  // Al desconectar
  socket.on('disconnect', () => {
    const u = users.get(socket.id);
    if (u) {
      if (u.room) {
        sys(u.room, `${u.name} se desconectó`);
        io.to(u.room).emit('room:presence', getRoomUsers(u.room));
      }
      users.delete(socket.id);
    }
  });
});

// ---------- Arrancar ----------
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`✅ Servidor con rooms/DM en http://localhost:${PORT}`);
});
