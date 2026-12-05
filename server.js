// Server Node.js + Express + Socket.IO
// Jalankan: npm install && npm start  (default http://localhost:3000)
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = parseInt(process.env.MAX_PLAYERS, 10) || 2; // <-- batas pemain per ruang (ubah di sini)
const CANVAS_W = 1200, CANVAS_H = 750;
const MAX_OPS = 3000;                                            // batas riwayat goresan per ruang
const PALETTE = ['#e03131', '#1971c2', '#2f9e44', '#f08c00', '#7048e8', '#d6336c', '#0c8599', '#8d6e63'];
const TOOLS = ['pensil', 'kuas', 'spidol', 'penghapus', 'isi'];
const SHAPES = ['kotak', 'kotakbulat', 'elips', 'segitiga', 'belahketupat', 'pentagon', 'segienam', 'bintang', 'hati'];
const LINES = ['lurus', 'panah', 'dua', 'putus', 'titik'];
const FONTS = ['sans', 'serif', 'mono', 'tulis'];
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public'), { etag: false, lastModified: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') })); // tanpa cache agar perubahan file langsung terlihat

// rooms: kode -> { code, maxPlayers, players: Map(id -> {id,name,color,tool}), ops: [] }
const rooms = new Map();

const num = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(+n) ? +n : a));
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000');
const pt = (p) => [num(p && p[0], 0, CANVAS_W), num(p && p[1], 0, CANVAS_H)];
const list = (r) => [...r.players.values()];
const findOp = (r, id) => { for (let i = r.ops.length - 1; i >= 0; i--) if (r.ops[i].id === id) return r.ops[i]; };
function newCode() {
  let c;
  do { c = ''; for (let i = 0; i < 5; i++) c += ALPHA[Math.floor(Math.random() * ALPHA.length)]; } while (rooms.has(c));
  return c;
}
function pushOp(r, op) { if (r.ops.length >= MAX_OPS) r.ops.shift(); r.ops.push(op); }

function joinRoom(socket, room, name, cb) {
  if (socket.data.room) return cb({ ok: false, error: 'Kamu sudah berada di sebuah ruang' });
  if (room.players.size >= room.maxPlayers) return cb({ ok: false, error: 'Ruang penuh (maksimal ' + room.maxPlayers + ' pemain)' });
  const used = new Set(list(room).map((p) => p.color));
  const player = {
    id: socket.id,
    name: String(name || '').trim().slice(0, 16) || 'Tamu',
    color: PALETTE.find((c) => !used.has(c)) || PALETTE[0], // warna kursor
    tool: 'siap',
  };
  room.players.set(socket.id, player);
  socket.join(room.code);
  socket.data.room = room.code;
  cb({ ok: true, code: room.code, you: player, players: list(room), ops: room.ops, maxPlayers: room.maxPlayers, w: CANVAS_W, h: CANVAS_H });
  io.to(room.code).emit('players', list(room));
}

function leave(socket) {
  const r = rooms.get(socket.data.room);
  if (!r) return;
  const p = r.players.get(socket.id);
  r.players.delete(socket.id);
  socket.leave(r.code);
  socket.data.room = null;
  if (r.players.size === 0) { rooms.delete(r.code); return; }
  io.to(r.code).emit('player_left', { id: socket.id, name: p && p.name });
  io.to(r.code).emit('players', list(r));
}

io.on('connection', (socket) => {
  const R = () => rooms.get(socket.data.room);

  socket.on('create_room', (d, cb) => {
    if (typeof cb !== 'function') return;
    const room = { code: newCode(), maxPlayers: MAX_PLAYERS, players: new Map(), ops: [] };
    rooms.set(room.code, room);
    joinRoom(socket, room, d && d.name, cb);
  });

  socket.on('join_room', (d, cb) => {
    if (typeof cb !== 'function') return;
    const room = rooms.get(String((d && d.code) || '').toUpperCase().trim());
    if (!room) return cb({ ok: false, error: 'Kode ruang tidak ditemukan' });
    joinRoom(socket, room, d.name, cb);
  });

  socket.on('leave_room', () => leave(socket));
  socket.on('disconnect', () => leave(socket));

  socket.on('draw_start', (d) => {
    const r = R(); if (!r || !d) return;
    const op = { type: 'stroke', id: String(d.id).slice(0, 40), pid: socket.id,
      tool: TOOLS.includes(d.tool) ? d.tool : 'pensil', color: hex(d.color), size: num(d.size, 1, 60), pts: [pt([d.x, d.y])] };
    pushOp(r, op);
    socket.to(r.code).emit('draw_start', op);
  });

  socket.on('draw_move', (d) => {
    const r = R(); if (!r || !d || !Array.isArray(d.pts)) return;
    const op = findOp(r, d.id); if (!op || op.pid !== socket.id) return;
    const pts = d.pts.slice(0, 300).map(pt);
    op.pts.push(...pts);
    socket.to(r.code).emit('draw_move', { id: op.id, pts });
  });

  socket.on('draw_end', (d) => { const r = R(); if (r && d) socket.to(r.code).emit('draw_end', { id: d.id }); });

  socket.on('fill', (d) => {
    const r = R(); if (!r || !d) return;
    const op = { type: 'fill', id: String(d.id).slice(0, 40), pid: socket.id, x: num(d.x, 0, CANVAS_W - 1), y: num(d.y, 0, CANVAS_H - 1), color: hex(d.color) };
    pushOp(r, op);
    socket.to(r.code).emit('fill', op);
  });

  socket.on('change_tool', (d) => {    // hanya untuk label alat di daftar pemain
    const r = R(); if (!r || !d) return;
    r.players.get(socket.id).tool = String(d.tool || '').slice(0, 16);
    io.to(r.code).emit('players', list(r));
  });

  // bentuk, garis, dan teks dikirim utuh saat selesai dibuat
  socket.on('add_op', (d) => {
    const r = R(); if (!r || !d) return;
    const base = { id: String(d.id).slice(0, 40), pid: socket.id, color: hex(d.color), size: num(d.size, 1, 200) };
    let op;
    if (d.type === 'shape') {
      op = { ...base, type: 'shape', kind: SHAPES.includes(d.kind) ? d.kind : 'kotak', fill: !!d.fill,
        x1: num(d.x1, 0, CANVAS_W), y1: num(d.y1, 0, CANVAS_H), x2: num(d.x2, 0, CANVAS_W), y2: num(d.y2, 0, CANVAS_H) };
    } else if (d.type === 'line') {
      op = { ...base, type: 'line', kind: LINES.includes(d.kind) ? d.kind : 'lurus',
        x1: num(d.x1, 0, CANVAS_W), y1: num(d.y1, 0, CANVAS_H), x2: num(d.x2, 0, CANVAS_W), y2: num(d.y2, 0, CANVAS_H) };
    } else if (d.type === 'text') {
      const text = String(d.text || '').slice(0, 120); if (!text) return;
      op = { ...base, type: 'text', text, x: num(d.x, 0, CANVAS_W), y: num(d.y, 0, CANVAS_H),
        font: FONTS.includes(d.font) ? d.font : 'sans', bold: !!d.bold };
    } else return;
    pushOp(r, op);
    socket.to(r.code).emit('add_op', op);
  });

  // mengubah teks yang sudah ada: geser, ubah ukuran, atau ubah isi (isi kosong = hapus teks)
  socket.on('update_op', (d) => {
    const r = R(); if (!r || !d) return;
    const op = findOp(r, d.id); if (!op || op.type !== 'text') return;
    if (typeof d.text === 'string') {
      const t = d.text.slice(0, 120);
      if (!t.trim()) { r.ops.splice(r.ops.indexOf(op), 1); io.to(r.code).emit('undo', { id: op.id }); return; }
      op.text = t;
    }
    if (d.x !== undefined) op.x = num(d.x, 0, CANVAS_W);
    if (d.y !== undefined) op.y = num(d.y, 0, CANVAS_H);
    if (d.size !== undefined) op.size = num(d.size, 6, 300);
    socket.to(r.code).emit('update_op', { id: op.id, text: op.text, x: op.x, y: op.y, size: op.size });
  });

  // pemilik teks boleh menggeser, mengubah ukuran, mengedit, dan menghapus teksnya
  socket.on('update_op', (d) => {
    const r = R(); if (!r || !d) return;
    const o = findOp(r, String(d.id)); if (!o || o.pid !== socket.id || o.type !== 'text') return;
    const t = String(d.text || '').slice(0, 120); if (t) o.text = t;
    o.x = num(d.x, 0, CANVAS_W); o.y = num(d.y, 0, CANVAS_H); o.size = num(d.size, 1, 200);
    o.color = hex(d.color); o.bold = !!d.bold; if (FONTS.includes(d.font)) o.font = d.font;
    socket.to(r.code).emit('update_op', { id: o.id, x: o.x, y: o.y, size: o.size, color: o.color, bold: o.bold, font: o.font, text: o.text });
  });
  socket.on('remove_op', (d) => {
    const r = R(); if (!r || !d) return;
    const i = r.ops.findIndex((o) => o.id === String(d.id) && o.pid === socket.id); if (i < 0) return;
    r.ops.splice(i, 1); socket.to(r.code).emit('remove_op', { id: String(d.id) });
  });

  socket.on('undo', () => {            // membatalkan goresan terakhir milik pemain ini
    const r = R(); if (!r) return;
    for (let i = r.ops.length - 1; i >= 0; i--) {
      if (r.ops[i].pid === socket.id) { const id = r.ops[i].id; r.ops.splice(i, 1); io.to(r.code).emit('undo', { id }); return; }
    }
  });

  socket.on('clear_canvas', () => { const r = R(); if (!r) return; r.ops = []; io.to(r.code).emit('clear_canvas'); });

  socket.on('cursor', (d) => {
    const r = R(); if (!r || !d) return;
    socket.to(r.code).volatile.emit('cursor', { id: socket.id, x: num(d.x, 0, CANVAS_W), y: num(d.y, 0, CANVAS_H) });
  });

  // --- alat uji performa ---
  socket.on('probe', (d) => { const r = R(); if (r && d) socket.to(r.code).emit('probe', { from: socket.id, t: d.t }); });
  socket.on('probe_reply', (d) => { if (d) io.to(d.to).emit('probe_reply', { t: d.t }); });
  socket.on('canvas_hash', (d) => {
    const r = R(); if (!r || !d) return;
    const p = r.players.get(socket.id);
    socket.to(r.code).emit('canvas_hash', { name: p && p.name, hash: String(d.hash).slice(0, 16) });
  });
});

server.listen(PORT, () => console.log('Server berjalan di http://localhost:' + PORT + '  (maks pemain/ruang: ' + MAX_PLAYERS + ')'));
