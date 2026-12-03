// Klien: HTML5 Canvas + Socket.IO
const $ = (id) => document.getElementById(id);
const socket = io();
const cv = $('cv'), ov = $('ov'), ctx = cv.getContext('2d', { willReadFrequently: true }), octx = ov.getContext('2d');

const PALETTE = ['#1d1d1b', '#e03131', '#f08c00', '#fcc419', '#2f9e44', '#1971c2', '#7048e8', '#d6336c', '#8d6e63', '#868e96', '#ffffff'];
// Gaya alat gambar bebas: bentuk ujung, pengali ketebalan, tingkat blur
const STYLE = {
  pensil:    { cap: 'round',  k: 0.5, blur: 0 },
  kuas:      { cap: 'round',  k: 1.6, blur: 0.7 },
  spidol:    { cap: 'square', k: 2.2, blur: 0 },
  penghapus: { cap: 'round',  k: 3,   blur: 0 },
};
const FONT_FAM = { sans: 'system-ui,"Segoe UI",sans-serif', serif: 'Georgia,serif', mono: 'ui-monospace,Consolas,monospace', tulis: '"Comic Sans MS","Segoe Print",cursive' };
// Ikon + nama tiap bentuk (path 24x24). Untuk menambah bentuk: tambah di sini, di POLY (atau drawShape), dan SHAPES di server.js
const SHAPE_ICON = {
  kotak: ['Persegi', 'M4 5h16v14H4z'],
  kotakbulat: ['Persegi membulat', 'M8 5h8a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z'],
  elips: ['Elips', 'M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z'],
  segitiga: ['Segitiga', 'M12 4l9 16H3z'],
  belahketupat: ['Belah ketupat', 'M12 3l9 9-9 9-9-9z'],
  pentagon: ['Segi lima', 'M12 3l9 7-3.5 10h-11L3 10z'],
  segienam: ['Segi enam', 'M7 4h10l5 8-5 8H7l-5-8z'],
  bintang: ['Bintang', 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z'],
  hati: ['Hati', 'M12 20s-8-5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15 12 20 12 20z'],
};
const LINE_ICON = {
  lurus: ['Garis lurus', 'M4 10h60', ''],
  panah: ['Panah', 'M4 10h58M54 3l9 7-9 7', ''],
  dua: ['Panah dua arah', 'M8 10h52M16 3l-9 7 9 7M52 3l9 7-9 7', ''],
  putus: ['Garis putus-putus', 'M4 10h60', 'stroke-dasharray="9 7"'],
  titik: ['Garis titik-titik', 'M5 10h58', 'stroke-dasharray="0 7"'],
};
const POLY = { // titik poligon dalam kotak 0..1
  segitiga: [[.5, 0], [1, 1], [0, 1]],
  belahketupat: [[.5, 0], [1, .5], [.5, 1], [0, .5]],
  pentagon: [[.5, 0], [1, .38], [.81, 1], [.19, 1], [0, .38]],
  segienam: [[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]],
  bintang: Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.2 : 0.5; return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }),
};

let me = null, code = '', ops = [], players = [];
let cat = null, tool = 'pensil', shapeKind = 'kotak', lineKind = 'lurus', font = 'sans', bold = false, fillShape = false;
let color = PALETTE[0], size = 6;
let cur = null, buf = [], flushT = null, lastCursor = 0, pendingProbe = null, drag = null, ed = null;

/* ================= Penggambar ================= */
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

function drawShape(c, o) {
  const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2), w = Math.abs(o.x2 - o.x1), h = Math.abs(o.y2 - o.y1);
  c.save(); c.lineJoin = 'round'; c.lineWidth = Math.max(1, o.size); c.strokeStyle = c.fillStyle = o.color;
  c.beginPath();
  if (o.kind === 'kotak') c.rect(x, y, w, h);
  else if (o.kind === 'kotakbulat') {
    const r = Math.min(w, h) * 0.2;
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  } else if (o.kind === 'elips') c.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7);
  else if (o.kind === 'hati') {
    c.moveTo(x + w * .5, y + h * .95);
    c.bezierCurveTo(x - w * .1, y + h * .55, x + w * .1, y - h * .1, x + w * .5, y + h * .28);
    c.bezierCurveTo(x + w * .9, y - h * .1, x + w * 1.1, y + h * .55, x + w * .5, y + h * .95);
  } else { (POLY[o.kind] || POLY.segitiga).forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](x + q[0] * w, y + q[1] * h)); c.closePath(); }
  if (o.fill) c.fill();
  c.stroke(); c.restore();
}

function drawLine(c, o) {
  const w = Math.max(1, o.size), a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1);
  c.save(); c.strokeStyle = c.fillStyle = o.color; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round';
  if (o.kind === 'putus') c.setLineDash([w * 3, w * 2.5]);
  if (o.kind === 'titik') c.setLineDash([0, w * 2.2]);
  c.beginPath(); c.moveTo(o.x1, o.y1); c.lineTo(o.x2, o.y2); c.stroke(); c.setLineDash([]);
  const head = (x, y, g) => {
    const hs = Math.max(14, w * 4);
    c.beginPath(); c.moveTo(x, y);
    c.lineTo(x - hs * Math.cos(g - 0.45), y - hs * Math.sin(g - 0.45));
    c.lineTo(x - hs * Math.cos(g + 0.45), y - hs * Math.sin(g + 0.45));
    c.closePath(); c.fill();
  };
  if (o.kind === 'panah' || o.kind === 'dua') head(o.x2, o.y2, a);
  if (o.kind === 'dua') head(o.x1, o.y1, a + Math.PI);
  c.restore();
}

function drawText(c, o) {
  c.save(); c.fillStyle = o.color; c.textBaseline = 'top';
  c.font = (o.bold ? '700 ' : '400 ') + o.size + 'px ' + (FONT_FAM[o.font] || FONT_FAM.sans);
  c.fillText(o.text, o.x, o.y); c.restore();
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

function applyOp(o) {
  if (o.type === 'fill') floodFill(o.x, o.y, o.color);
  else if (o.type === 'shape') drawShape(ctx, o);
  else if (o.type === 'line') drawLine(ctx, o);
  else if (o.type === 'text') drawText(ctx, o);
  else drawStroke(o);
}
function redraw() { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ops.forEach(applyOp); }
const findOp = (id) => { for (let i = ops.length - 1; i >= 0; i--) if (ops[i].id === id) return ops[i]; };
const newId = () => me.id + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1e3).toString(36);

/* ================= Input pointer (mouse, sentuh, pen) ================= */
const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * cv.width), Math.round((e.clientY - r.top) / r.height * cv.height)]; };

function dragOp() {
  const g = { id: drag.id, pid: me.id, color, size, x1: drag.x1, y1: drag.y1, x2: drag.x2, y2: drag.y2 };
  return cat === 'shape' ? { type: 'shape', kind: shapeKind, fill: fillShape, ...g } : { type: 'line', kind: lineKind, ...g };
}
function flush() {
  flushT = null;
  if (cur && buf.length) socket.emit('draw_move', { id: cur.id, pts: buf });
  buf = [];
}
cv.addEventListener('pointerdown', (e) => {
  if (!me || e.button > 0) return;
  e.preventDefault();
  const [x, y] = pos(e);
  if (cat === 'text') { startText(x, y); return; }
  commitText();
  cv.setPointerCapture(e.pointerId);
  const id = newId();
  if (cat === 'shape' || cat === 'line') { drag = { id, x1: x, y1: y, x2: x, y2: y }; return; }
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
  let [x, y] = pos(e); const now = performance.now();
  if (now - lastCursor > 50) { lastCursor = now; socket.emit('cursor', { x, y }); }
  if (drag) {
    if (e.shiftKey) { // Shift: bentuk proporsional / garis kelipatan 45 derajat
      const dx = x - drag.x1, dy = y - drag.y1;
      if (cat === 'shape') { const m = Math.max(Math.abs(dx), Math.abs(dy)); x = drag.x1 + (dx < 0 ? -m : m); y = drag.y1 + (dy < 0 ? -m : m); }
      else { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); x = Math.round(drag.x1 + l * Math.cos(a)); y = Math.round(drag.y1 + l * Math.sin(a)); }
    }
    drag.x2 = x; drag.y2 = y;
    octx.clearRect(0, 0, ov.width, ov.height);
    const op = dragOp(); (op.type === 'shape' ? drawShape : drawLine)(octx, op);
    return;
  }
  if (!cur) return;
  const n = cur.pts.length, evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
  (evs.length ? evs : [e]).forEach((ev) => { const q = pos(ev); cur.pts.push(q); buf.push(q); });
  drawStroke(cur, n);
  if (!flushT) flushT = setTimeout(flush, 40);
});
const endStroke = () => {
  if (drag) {
    const op = dragOp(); drag = null; octx.clearRect(0, 0, ov.width, ov.height);
    if (Math.hypot(op.x2 - op.x1, op.y2 - op.y1) >= 4) { ops.push(op); applyOp(op); socket.emit('add_op', op); }
    return;
  }
  if (!cur) return;
  clearTimeout(flushT); flush();
  socket.emit('draw_end', { id: cur.id }); cur = null;
};
cv.addEventListener('pointerup', endStroke);
cv.addEventListener('pointercancel', endStroke);

/* ================= Teks ================= */
const txt = $('txtIn');
const textPx = () => 10 + size * 3;       // ukuran huruf (piksel kanvas) mengikuti pengaturan ukuran
function startText(x, y) {
  commitText();
  const s = cv.getBoundingClientRect().width / cv.width;
  ed = { x, y };
  Object.assign(txt.style, { display: 'block', left: x * s + 'px', top: y * s + 'px', fontSize: textPx() * s + 'px', color, fontFamily: FONT_FAM[font], fontWeight: bold ? 700 : 400 });
  txt.value = ''; setTimeout(() => txt.focus(), 0);
}
function cancelText() { ed = null; txt.style.display = 'none'; txt.value = ''; }
function commitText() {
  if (!ed) return;
  const t = txt.value.trim().slice(0, 120), p = ed; cancelText();
  if (!t || !me) return;
  const op = { type: 'text', id: newId(), pid: me.id, x: p.x, y: p.y, text: t, size: textPx(), color, font, bold };
  ops.push(op); applyOp(op); socket.emit('add_op', op);
}
txt.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') commitText(); else if (e.key === 'Escape') cancelText(); });
txt.addEventListener('blur', commitText);

/* ================= Bilah kategori & panel ================= */
const side = $('side'), fly = $('fly');
const catLabel = () => (cat === 'draw' ? tool : { shape: 'bentuk', line: 'garis', text: 'teks' }[cat]);
function setCat(c) {
  commitText();
  const again = c === cat && !fly.hidden;           // klik kategori yang sama = tutup panel
  cat = c;
  side.querySelectorAll('.si').forEach((b) => { const on = b.dataset.cat === c; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('.fpanel').forEach((p) => (p.hidden = p.dataset.panel !== c));
  fly.hidden = again; closePops();
  const btn = side.querySelector('.si.on');
  fly.style.top = Math.max(0, side.offsetTop + btn.offsetTop - 8) + 'px';
  cv.style.cursor = c === 'text' ? 'text' : 'crosshair';
  socket.emit('change_tool', { tool: catLabel() });
  updatePreview();
}
side.querySelectorAll('.si').forEach((b) => (b.onclick = () => setCat(b.dataset.cat)));

const mark = (box, sel, test) => box.querySelectorAll(sel).forEach((b) => b.classList.toggle('on', test(b)));

// alat gambar bebas
function setTool(t) {
  tool = t;
  document.querySelectorAll('#toolBtns .tool').forEach((b) => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  socket.emit('change_tool', { tool: catLabel() });
  updatePreview();
}
document.querySelectorAll('#toolBtns .tool').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));

// bentuk
Object.entries(SHAPE_ICON).forEach(([k, [nama, d]]) => {
  const b = document.createElement('button');
  b.className = 'ib' + (k === shapeKind ? ' on' : ''); b.dataset.kind = k; b.title = nama; b.setAttribute('aria-label', nama);
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>';
  $('shapeGrid').appendChild(b);
});
$('shapeGrid').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; shapeKind = b.dataset.kind; mark($('shapeGrid'), 'button', (x) => x === b); };
$('fillRow').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; fillShape = b.dataset.fill === '1'; mark($('fillRow'), 'button', (x) => x === b); };

// garis
Object.entries(LINE_ICON).forEach(([k, [nama, d, extra]]) => {
  const b = document.createElement('button');
  b.className = k === lineKind ? 'on' : ''; b.dataset.kind = k; b.title = nama; b.setAttribute('aria-label', nama);
  b.innerHTML = '<svg viewBox="0 0 68 20"><path d="' + d + '" ' + extra + '/></svg>';
  $('lineList').appendChild(b);
});
$('lineList').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; lineKind = b.dataset.kind; mark($('lineList'), 'button', (x) => x === b); };

// teks
$('fontGrid').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; font = b.dataset.font; mark($('fontGrid'), 'button', (x) => x === b); updatePreview(); };
$('btnBold').onclick = function () { bold = !bold; this.setAttribute('aria-pressed', bold); $('fontGrid').classList.toggle('bold', bold); updatePreview(); };

// warna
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

// kotak pilihan warna / ukuran
const pops = { color: [$('btnColor'), $('popColor')], size: [$('btnSize'), $('popSize')] };
function togglePop(name) {
  Object.keys(pops).forEach((k) => { const [b, p] = pops[k], open = k === name && p.hidden; p.hidden = !open; b.setAttribute('aria-expanded', open); });
  updatePreview();
}
const closePops = () => togglePop(null);
$('btnColor').onclick = () => togglePop('color');
$('btnSize').onclick = () => togglePop('size');
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop, #btnColor, #btnSize')) closePops(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePops(); });

// Pratinjau: lingkaran = tebal garis asli di layar; untuk teks berupa contoh "Aa"
function updatePreview() {
  if ($('popSize').hidden) return;
  const scale = cv.getBoundingClientRect().width / cv.width || 1, dot = $('pvDot'), t = $('pvTxt'), isText = cat === 'text';
  dot.hidden = isText; t.hidden = !isText;
  if (isText) {
    Object.assign(t.style, { fontSize: Math.min(80, textPx() * scale) + 'px', color, fontFamily: FONT_FAM[font], fontWeight: bold ? 700 : 400 });
    return;
  }
  const k = cat === 'draw' ? (tool === 'isi' ? 1 : STYLE[tool].k) : 1;
  const d = Math.min(96, Math.max(2, size * k * scale));
  dot.style.width = dot.style.height = d + 'px';
  dot.style.background = cat === 'draw' && tool === 'penghapus' ? '#ffffff' : color;
}
$('size').oninput = (e) => { size = +e.target.value; $('sizeNum').textContent = size; updatePreview(); };

// tombol header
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
  cv.width = ov.width = res.w; cv.height = ov.height = res.h;
  $('roomCode').textContent = code;
  $('home').hidden = true; $('room').hidden = false; $('err').textContent = '';
  redraw(); renderPlayers();
  cat = null; fly.hidden = false; setCat('draw');
}
$('btnNew').onclick = () => socket.emit('create_room', { name: $('name').value }, enter);
$('btnJoin').onclick = () => socket.emit('join_room', { code: $('code').value, name: $('name').value }, enter);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
$('btnLeave').onclick = () => {
  socket.emit('leave_room'); closePops(); cancelText();
  me = null; ops = []; players = []; cur = null; drag = null;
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
socket.on('add_op', (op) => { ops.push(op); applyOp(op); });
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
