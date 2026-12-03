// Klien: HTML5 Canvas + Socket.IO
const $ = (id) => document.getElementById(id);
const socket = io();
const cv = $('cv'), ctx = cv.getContext('2d', { willReadFrequently: true });

const PALETTE = ['#e8222d', '#1d1d1b', '#f08c00', '#fcc419', '#2f9e44', '#1971c2', '#7048e8', '#d6336c', '#8d6e63', '#868e96', '#ffffff'];
// Gaya tiap alat: bentuk ujung, pengali ketebalan, tingkat blur
const STYLE = {
  pensil:    { cap: 'round',  k: 0.5, blur: 0 },
  kuas:      { cap: 'round',  k: 1.6, blur: 0.7 },
  spidol:    { cap: 'square', k: 2.2, blur: 0 },
  penghapus: { cap: 'round',  k: 3,   blur: 0 },
};
let me = null, code = '', ops = [], players = [];
let tool = 'pensil', color = PALETTE[0], size = 6;
let cur = null, buf = [], flushT = null, lastCursor = 0, pendingProbe = null;

/* ================= Menggambar ================= */
function drawStroke(op, from = 0) {
  const s = STYLE[op.tool] || STYLE.pensil, p = op.pts, w = Math.max(1, op.size * s.k);
  ctx.save();
  ctx.lineCap = s.cap; ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = op.color; ctx.lineWidth = w;
  if (s.blur) { ctx.shadowColor = op.color; ctx.shadowBlur = w * s.blur; }
  if (p.length === 1) { ctx.beginPath(); ctx.arc(p[0][0], p[0][1], w / 2, 0, 7); ctx.fill(); }
  else {
    const a = Math.max(0, from - 1);
    ctx.beginPath(); ctx.moveTo(p[a][0], p[a][1]);
    for (let i = a + 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
    ctx.stroke();
  }
  ctx.restore();
}

// Isi warna (flood fill), deterministik agar hasilnya sama di semua klien
function floodFill(sx, sy, hexColor) {
  const W = cv.width, H = cv.height;
  sx = Math.floor(sx); sy = Math.floor(sy);
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  const fr = parseInt(hexColor.substr(1, 2), 16), fg = parseInt(hexColor.substr(3, 2), 16), fb = parseInt(hexColor.substr(5, 2), 16);
  const i0 = (sy * W + sx) * 4, tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2];
  if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 8) return;
  const TOL = 60, seen = new Uint8Array(W * H), stack = [sy * W + sx];
  seen[stack[0]] = 1;
  const push = (q) => {
    if (seen[q]) return;
    const i = q * 4;
    if (Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) <= TOL) { seen[q] = 1; stack.push(q); }
  };
  while (stack.length) {
    const p = stack.pop(), x = p % W, i = p * 4;
    d[i] = fr; d[i + 1] = fg; d[i + 2] = fb; d[i + 3] = 255;
    if (x > 0) push(p - 1);
    if (x < W - 1) push(p + 1);
    if (p >= W) push(p - W);
    if (p < W * (H - 1)) push(p + W);
  }
  ctx.putImageData(img, 0, 0);
}

const applyOp = (o) => (o.type === 'fill' ? floodFill(o.x, o.y, o.color) : drawStroke(o));
function redraw() { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ops.forEach(applyOp); }
const findOp = (id) => { for (let i = ops.length - 1; i >= 0; i--) if (ops[i].id === id) return ops[i]; };

/* ================= Input pointer (mouse, sentuh, pen) ================= */
const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * cv.width), Math.round((e.clientY - r.top) / r.height * cv.height)]; };

function flush() {
  flushT = null;
  if (cur && buf.length) socket.emit('draw_move', { id: cur.id, pts: buf });
  buf = [];
}
cv.addEventListener('pointerdown', (e) => {
  if (!me || e.button > 0) return;
  e.preventDefault(); cv.setPointerCapture(e.pointerId);
  const [x, y] = pos(e), id = me.id + '-' + Date.now().toString(36);
  if (tool === 'isi') {
    const op = { type: 'fill', id, pid: me.id, x, y, color };
    ops.push(op); applyOp(op); socket.emit('fill', op); return;
  }
  const c = tool === 'penghapus' ? '#ffffff' : color;
  cur = { type: 'stroke', id, pid: me.id, tool, color: c, size, pts: [[x, y]] };
  ops.push(cur); drawStroke(cur); buf = [];
  socket.emit('draw_start', { id, tool, color: c, size, x, y });
});
cv.addEventListener('pointermove', (e) => {
  if (!me) return;
  const [x, y] = pos(e), now = performance.now();
  if (now - lastCursor > 50) { lastCursor = now; socket.emit('cursor', { x, y }); }
  if (!cur) return;
  const n = cur.pts.length, evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
  (evs.length ? evs : [e]).forEach((ev) => { const q = pos(ev); cur.pts.push(q); buf.push(q); });
  drawStroke(cur, n);
  if (!flushT) flushT = setTimeout(flush, 40);
});
const endStroke = () => {
  if (!cur) return;
  clearTimeout(flushT); flush();
  socket.emit('draw_end', { id: cur.id }); cur = null;
};
cv.addEventListener('pointerup', endStroke);
cv.addEventListener('pointercancel', endStroke);

/* ================= Toolbar ================= */
function setTool(t) {
  tool = t;
  document.querySelectorAll('#toolBtns .tool').forEach((b) => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  socket.emit('change_tool', { tool: t });
  updatePreview();
}
document.querySelectorAll('#toolBtns .tool').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));

function setColor(c, btn) {
  color = c;
  document.documentElement.style.setProperty('--cur', c); // ujung alat + lingkaran warna ikut berubah
  document.querySelectorAll('#palette button').forEach((x) => x.classList.toggle('on', x === btn));
  if (tool === 'penghapus') setTool('pensil');
  updatePreview();
}
PALETTE.forEach((c, i) => {
  const b = document.createElement('button');
  b.style.background = c; b.setAttribute('aria-label', 'Warna ' + c);
  if (i === 0) b.className = 'on';
  b.onclick = () => setColor(c, b);
  $('palette').appendChild(b);
});
$('custom').oninput = (e) => setColor(e.target.value, null);

// Panel pop-up (warna / ketebalan)
const pops = { color: [$('btnColor'), $('popColor')], size: [$('btnSize'), $('popSize')] };
function togglePop(name) {
  Object.keys(pops).forEach((k) => { const [b, p] = pops[k], open = k === name && p.hidden; p.hidden = !open; b.setAttribute('aria-expanded', open); });
  updatePreview();
}
$('btnColor').onclick = () => togglePop('color');
$('btnSize').onclick = () => togglePop('size');
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop, #btnColor, #btnSize')) togglePop(null); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') togglePop(null); });

// Pratinjau lingkaran: diameter = tebal garis sebenarnya (sesuai alat aktif) dalam piksel layar
function updatePreview() {
  if ($('popSize').hidden) return;
  const k = tool === 'isi' ? 1 : STYLE[tool].k, scale = cv.getBoundingClientRect().width / cv.width || 1;
  const d = Math.min(96, Math.max(2, size * k * scale)), dot = $('pvDot');
  dot.style.width = dot.style.height = d + 'px';
  dot.style.background = tool === 'penghapus' ? '#ffffff' : color;
}
$('size').oninput = (e) => { size = +e.target.value; $('sizeNum').textContent = size; updatePreview(); };
$('btnUndo').onclick = () => socket.emit('undo');
let armed = false;
$('btnClear').onclick = function () {
  if (!armed) {
    armed = true; this.classList.add('warn'); $('clearLbl').textContent = 'Yakin?';
    setTimeout(() => { armed = false; this.classList.remove('warn'); $('clearLbl').textContent = ''; }, 2500);
    return;
  }
  armed = false; this.classList.remove('warn'); $('clearLbl').textContent = ''; socket.emit('clear_canvas');
};
$('btnSave').onclick = () => cv.toBlob((b) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'gambar-' + code + '.png'; a.click();
});

/* ================= Ruang & pemain ================= */
function enter(res) {
  if (!res.ok) { $('err').textContent = res.error; return; }
  me = res.you; code = res.code; ops = res.ops; players = res.players;
  cv.width = res.w; cv.height = res.h;
  $('roomCode').textContent = code;
  $('home').hidden = true; $('room').hidden = false; $('err').textContent = '';
  redraw(); renderPlayers();
}
$('btnNew').onclick = () => socket.emit('create_room', { name: $('name').value }, enter);
$('btnJoin').onclick = () => socket.emit('join_room', { code: $('code').value, name: $('name').value }, enter);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
$('btnLeave').onclick = () => {
  socket.emit('leave_room');
  me = null; ops = []; players = []; cur = null;
  $('cursors').innerHTML = ''; $('room').hidden = true; $('home').hidden = false;
};
$('chip').onclick = () => {
  const url = location.origin + location.pathname + '?room=' + code;
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => log('Tautan ruang disalin: ' + url), () => log('Kode ruang: ' + code));
};
const q = new URLSearchParams(location.search).get('room');
if (q) $('code').value = q.toUpperCase().slice(0, 5);

function renderPlayers() {
  const box = $('players'); box.innerHTML = '';
  players.forEach((p) => {
    const el = document.createElement('span'); el.className = 'pl';
    const dot = document.createElement('i'); dot.style.background = p.color;
    const nm = document.createTextNode(p.name + (p.id === me.id ? ' (kamu)' : ' '));
    const sm = document.createElement('small'); sm.textContent = p.tool;
    el.append(dot, nm, sm); box.appendChild(el);
  });
  const ids = new Set(players.map((p) => p.id));
  document.querySelectorAll('.cur').forEach((c) => { if (!ids.has(c.dataset.id)) c.remove(); });
}
const log = (t) => ($('log').textContent = t);

/* ================= Event dari server ================= */
socket.on('players', (l) => { players = l; if (me) renderPlayers(); });
socket.on('player_left', (d) => log((d.name || 'Pemain') + ' keluar dari ruang'));
socket.on('draw_start', (op) => { ops.push(op); drawStroke(op); });
socket.on('draw_move', ({ id, pts }) => { const o = findOp(id); if (!o) return; const n = o.pts.length; o.pts.push(...pts); drawStroke(o, n); });
socket.on('fill', (op) => { ops.push(op); applyOp(op); });
socket.on('undo', ({ id }) => { ops = ops.filter((o) => o.id !== id); redraw(); });
socket.on('clear_canvas', () => { ops = []; redraw(); });
socket.on('cursor', ({ id, x, y }) => {
  const p = players.find((a) => a.id === id); if (!p) return;
  let el = document.querySelector('.cur[data-id="' + id + '"]');
  if (!el) { el = document.createElement('div'); el.className = 'cur'; el.dataset.id = id; el.style.background = p.color; $('cursors').appendChild(el); }
  el.style.left = (x / cv.width * 100) + '%'; el.style.top = (y / cv.height * 100) + '%';
});

/* ================= Pengujian (sesuai proposal bab 3.4) ================= */
// Latensi satu arah ≈ RTT/2 antara pemain A -> server -> pemain B -> server -> A
socket.on('probe', ({ from, t }) => socket.emit('probe_reply', { to: from, t }));
socket.on('probe_reply', ({ t }) => { if (pendingProbe) { pendingProbe(performance.now() - t); pendingProbe = null; } });
$('btnLat').onclick = async function () {
  if (players.length < 2) return log('Butuh pemain lain di ruang ini untuk uji latensi.');
  this.disabled = true; const N = 30, v = [];
  for (let i = 0; i < N; i++) {
    log('Mengukur ' + (i + 1) + '/' + N + '...');
    const r = await new Promise((res) => { pendingProbe = res; socket.emit('probe', { t: performance.now() }); setTimeout(() => res(null), 2000); });
    if (r != null) v.push(r / 2);
    await new Promise((r2) => setTimeout(r2, 100));
  }
  this.disabled = false;
  if (!v.length) return log('Tidak ada balasan dari pemain lain.');
  const f = (n) => n.toFixed(1) + ' ms';
  log('Sampel: ' + v.length + '/' + N + '\nMin: ' + f(Math.min(...v)) + '\nRata-rata: ' + f(v.reduce((a, b) => a + b) / v.length) + '\nMaks: ' + f(Math.max(...v)) + '\n(Data mentah di console browser)');
  console.table(v.map((x, i) => ({ ke: i + 1, latensi_ms: +x.toFixed(2) })));
};
// Konsistensi: bandingkan checksum piksel kanvas semua pemain
function canvasHash() {
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let h = 2166136261;
  for (let i = 0; i < d.length; i += 4) { h ^= d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
$('btnHash').onclick = () => { const h = canvasHash(); log('Checksum kanvasmu: ' + h + '\nMenunggu pemain lain...'); socket.emit('canvas_hash', { hash: h }); };
socket.on('canvas_hash', ({ name, hash }) => {
  const mine = canvasHash();
  log((name || 'Pemain') + ': ' + hash + '\nKamu: ' + mine + '\nHasil: ' + (hash === mine ? 'IDENTIK' : 'BERBEDA'));
});
