// Klien: HTML5 Canvas + Socket.IO
const $ = (id) => document.getElementById(id);
const socket = io();
const cv = $('cv'), ov = $('ov'), ctx = cv.getContext('2d', { willReadFrequently: true }), octx = ov.getContext('2d');
const paper = $('paper'), zoomer = $('zoomer');

const PALETTE = ['#1d1d1b', '#e03131', '#f08c00', '#fcc419', '#2f9e44', '#1971c2', '#7048e8', '#d6336c', '#8d6e63', '#868e96', '#ffffff'];
const STYLE = { // gaya alat gambar bebas: bentuk ujung, pengali ketebalan, blur
  pensil:    { cap: 'round',  k: 0.5, blur: 0 },
  kuas:      { cap: 'round',  k: 1.6, blur: 0.7 },
  spidol:    { cap: 'square', k: 2.2, blur: 0 },
  penghapus: { cap: 'round',  k: 3,   blur: 0 },
};
const FONT_FAM = { sans: 'system-ui,"Segoe UI",sans-serif', serif: 'Georgia,serif', mono: 'ui-monospace,Consolas,monospace', tulis: '"Comic Sans MS","Segoe Print",cursive' };
const SHAPE_ICON = { // [nama, path ikon 24x24]. Bentuk baru: tambah di sini, di POLY/drawShape, dan SHAPES di server.js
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
const POLY = {
  segitiga: [[.5, 0], [1, 1], [0, 1]],
  belahketupat: [[.5, 0], [1, .5], [.5, 1], [0, .5]],
  pentagon: [[.5, 0], [1, .38], [.81, 1], [.19, 1], [0, .38]],
  segienam: [[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]],
  bintang: Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.2 : 0.5; return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }),
};

let me = null, code = '', ops = [], players = [];
let cat = null, tool = 'pensil', shapeKind = 'kotak', lineKind = 'lurus', font = 'sans', bold = false, fillShape = false;
let color = PALETTE[0], size = 6, zoom = 1;
let cur = null, buf = [], flushT = null, lastCursor = 0, pendingProbe = null;
let drag = null, tap = null, fillAt = null, ed = null, sel = null, tdrag = null, hideId = null, lastTap = { id: null, t: 0 }, upT = null;

const scale = () => cv.getBoundingClientRect().width / cv.width || 1;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let toastT;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); }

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
const fontStr = (o) => (o.bold ? '700 ' : '400 ') + o.size + 'px ' + (FONT_FAM[o.font] || FONT_FAM.sans);
function drawText(c, o) { c.save(); c.fillStyle = o.color; c.textBaseline = 'top'; c.font = fontStr(o); c.fillText(o.text, o.x, o.y); c.restore(); }
function bbox(o) { ctx.save(); ctx.font = fontStr(o); const w = Math.max(ctx.measureText(o.text).width, o.size * 0.6); ctx.restore(); return { x: o.x, y: o.y, w, h: o.size * 1.2 }; }

function floodFill(sx, sy, hexColor) { // deterministik agar hasilnya sama di semua klien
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
function redraw() { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ops.forEach((o) => { if (o.id !== hideId) applyOp(o); }); }
const findOp = (id) => { for (let i = ops.length - 1; i >= 0; i--) if (ops[i].id === id) return ops[i]; };
const newId = () => me.id + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1e3).toString(36);

/* ================= Zoom: Ctrl+scroll, tombol +/-, cubit 2 jari ================= */
function setZoom(z, cx, cy) {
  commitText();
  z = clamp(z, 0.5, 4);
  const r = paper.getBoundingClientRect();
  if (cx == null) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
  const px = cx - r.left + paper.scrollLeft, py = cy - r.top + paper.scrollTop, k = z / zoom;
  zoom = z; zoomer.style.width = z * 100 + '%'; paper.classList.toggle('zoomed', z > 1.001);
  paper.scrollLeft = px * k - (cx - r.left); paper.scrollTop = py * k - (cy - r.top);
  $('zoomPct').textContent = Math.round(z * 100) + '%';
  updatePreview(); drawSel();
}
$('zIn').onclick = () => setZoom(zoom * 1.25);
$('zOut').onclick = () => setZoom(zoom / 1.25);
$('zoomPct').onclick = () => setZoom(1);
paper.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY); }, { passive: false });
const tps = new Map(); let pinch = null, lock = false;
const tpair = () => { const [a, b] = [...tps.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 }; };
function startPinch() { const p = tpair(); pinch = { d0: p.d, z0: zoom, mx: p.mx, my: p.my }; }
function movePinch() {
  const p = tpair();
  paper.scrollLeft -= p.mx - pinch.mx; paper.scrollTop -= p.my - pinch.my;   // geser kanvas dengan 2 jari
  pinch.mx = p.mx; pinch.my = p.my;
  setZoom(pinch.z0 * p.d / pinch.d0, p.mx, p.my);
}

/* ================= Input pointer ================= */
const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * cv.width), Math.round((e.clientY - r.top) / r.height * cv.height)]; };
function dragOp() {
  const g = { id: drag.id, pid: me.id, color, size, x1: drag.x1, y1: drag.y1, x2: drag.x2, y2: drag.y2 };
  return cat === 'shape' ? { type: 'shape', kind: shapeKind, fill: fillShape, ...g } : { type: 'line', kind: lineKind, ...g };
}
function flush() { flushT = null; if (cur && buf.length) socket.emit('draw_move', { id: cur.id, pts: buf }); buf = []; }
function abortAction() { // dipanggil saat jari kedua menyentuh (mulai cubit zoom)
  if (cur) { clearTimeout(flushT); flush(); socket.emit('draw_end', { id: cur.id }); socket.emit('undo'); cur = null; }
  drag = null; tap = null; fillAt = null;
  if (tdrag) { const t = tdrag; tdrag = null; if (t.moved) { Object.assign(t.op, { x: t.ox, y: t.oy, size: t.osize }); hideId = null; redraw(); } }
  drawSel();
}

cv.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') {
    tps.set(e.pointerId, [e.clientX, e.clientY]);
    if (tps.size === 2) { abortAction(); startPinch(); lock = true; return; }
    if (tps.size > 2) return;
  }
  if (lock || !me || !cat || e.button > 0) return;   // belum ada kategori dipilih = belum bisa menggambar
  e.preventDefault(); cv.setPointerCapture(e.pointerId);
  const [x, y] = pos(e);
  if (cat === 'text') return textDown(x, y);
  commitText();
  const id = newId();
  if (cat === 'shape' || cat === 'line') { drag = { id, x1: x, y1: y, x2: x, y2: y }; return; }
  if (tool === 'isi') { fillAt = { id, x, y }; return; }   // isi warna dijalankan saat jari/klik dilepas
  const c = tool === 'penghapus' ? '#ffffff' : color;
  cur = { type: 'stroke', id, pid: me.id, tool, color: c, size, pts: [[x, y]] };
  ops.push(cur); drawStroke(cur); buf = [];
  socket.emit('draw_start', { id, tool, color: c, size, x, y });
});
cv.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && tps.has(e.pointerId)) {
    tps.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && tps.size === 2) { movePinch(); return; }
  }
  if (lock || !me) return;
  let [x, y] = pos(e); const now = performance.now();
  if (now - lastCursor > 50) { lastCursor = now; socket.emit('cursor', { x, y }); }
  if (tdrag) return textMove(x, y);
  if (tap && Math.hypot(x - tap.x, y - tap.y) > 6 / scale()) tap = null;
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
function pointerEnd(e, cancelled) {
  let wasLocked = lock;
  if (e.pointerType === 'touch') { tps.delete(e.pointerId); if (tps.size < 2) pinch = null; if (tps.size === 0) lock = false; }
  if (wasLocked || !me) return;
  if (cancelled) { abortAction(); return; }
  if (fillAt) { const f = fillAt; fillAt = null; const op = { type: 'fill', id: f.id, pid: me.id, x: f.x, y: f.y, color }; ops.push(op); applyOp(op); socket.emit('fill', op); return; }
  if (tap) { const t = tap; tap = null; startText(t.x, t.y); return; }
  if (tdrag) return textUp();
  if (drag) {
    const op = dragOp(); drag = null; octx.clearRect(0, 0, ov.width, ov.height);
    if (Math.hypot(op.x2 - op.x1, op.y2 - op.y1) >= 4) { ops.push(op); applyOp(op); socket.emit('add_op', op); }
    return;
  }
  if (!cur) return;
  clearTimeout(flushT); flush(); socket.emit('draw_end', { id: cur.id }); cur = null;
}
cv.addEventListener('pointerup', (e) => pointerEnd(e, false));
cv.addEventListener('pointercancel', (e) => pointerEnd(e, true));

/* ================= Teks: tambah, pilih/geser/ubah ukuran, edit ================= */
const txt = $('txtIn');
const textPx = () => 10 + size * 3;                // ukuran huruf (piksel kanvas) mengikuti pengaturan ukuran
function openInput(o, x, y) {
  const s = scale(), w = o && o.text ? bbox(o).w * s + 40 : 140;
  Object.assign(txt.style, { display: 'block', left: x * s + 'px', top: y * s + 'px', width: Math.max(120, w) + 'px',
    fontSize: (o ? o.size : textPx()) * s + 'px', fontFamily: FONT_FAM[o ? o.font : font], fontWeight: (o ? o.bold : bold) ? 700 : 400, color: o ? o.color : color });
  txt.value = o ? o.text : ''; setTimeout(() => { txt.focus(); txt.select(); }, 0);
}
function startText(x, y) { commitText(); ed = { x, y, id: null }; openInput(null, x, y); }
function editText(o) {                              // klik 2x pada teks = edit
  commitText(); sel = o.id; hideId = o.id; redraw(); octx.clearRect(0, 0, ov.width, ov.height);
  ed = { x: o.x, y: o.y, id: o.id }; openInput(o, o.x, o.y);
}
function cancelText() { const p = ed; ed = null; txt.style.display = 'none'; txt.value = ''; if (p && p.id) { hideId = null; redraw(); drawSel(); } }
function commitText() {
  if (!ed) return;
  const t = txt.value.trim().slice(0, 120), p = ed; ed = null; txt.style.display = 'none'; txt.value = '';
  if (p.id) {
    const o = findOp(p.id); hideId = null;
    if (o) { if (!t) removeOp(o); else { o.text = t; sendUpdate(o); } }
    redraw(); drawSel(); return;
  }
  if (!t || !me) return;
  const op = { type: 'text', id: newId(), pid: me.id, x: p.x, y: p.y, text: t, size: textPx(), color, font, bold };
  ops.push(op); applyOp(op); socket.emit('add_op', op);
}
txt.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') commitText(); else if (e.key === 'Escape') cancelText(); });
txt.addEventListener('blur', commitText);

function sendUpdate(o) { socket.emit('update_op', { id: o.id, x: o.x, y: o.y, size: o.size, color: o.color, font: o.font, bold: o.bold, text: o.text }); }
function removeOp(o) { ops = ops.filter((x) => x.id !== o.id); if (sel === o.id) sel = null; socket.emit('remove_op', { id: o.id }); }
function hitText(x, y) {                            // hanya teks milik sendiri yang bisa dipilih
  const s = scale(), so = sel && findOp(sel);
  if (so && so.type === 'text' && so.pid === me.id) {
    const b = bbox(so);
    if (Math.hypot(x - (b.x + b.w + 4 / s), y - (b.y + b.h + 4 / s)) < 14 / s) return { op: so, handle: true };
  }
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i]; if (o.type !== 'text' || o.pid !== me.id) continue;
    const b = bbox(o), p = 6 / s;
    if (x >= b.x - p && x <= b.x + b.w + p && y >= b.y - p && y <= b.y + b.h + p) return { op: o, handle: false };
  }
  return null;
}
function textDown(x, y) {
  commitText();
  const hit = hitText(x, y), now = performance.now();
  if (hit) {
    const o = hit.op;
    if (!hit.handle && lastTap.id === o.id && now - lastTap.t < 350) { lastTap = { id: null, t: 0 }; editText(o); return; }
    lastTap = { id: o.id, t: now };
    if (sel !== o.id) { sel = o.id; syncFromOp(o); }
    const b = bbox(o);
    tdrag = { mode: hit.handle ? 'resize' : 'move', op: o, ox: o.x, oy: o.y, osize: o.size, px: x, py: y, w0: b.w, h0: b.h, moved: false };
    drawSel(); return;
  }
  sel = null; drawSel(); tap = { x, y };
}
function textMove(x, y) {
  const t = tdrag, o = t.op;
  if (!t.moved) { if (Math.hypot(x - t.px, y - t.py) < 4 / scale()) return; t.moved = true; hideId = o.id; redraw(); }
  if (t.mode === 'move') { o.x = Math.round(t.ox + x - t.px); o.y = Math.round(t.oy + y - t.py); }
  else o.size = Math.round(clamp(t.osize * Math.hypot(x - t.ox, y - t.oy) / Math.hypot(t.w0, t.h0), 8, 200));
  drawSel();
}
function textUp() {
  const t = tdrag; tdrag = null;
  if (!t.moved) return;
  hideId = null; redraw(); drawSel(); sendUpdate(t.op);
  if (t.mode === 'resize') syncFromOp(t.op);
}
function drawSel() {                                // kotak seleksi + gagang ubah ukuran di lapisan overlay
  octx.clearRect(0, 0, ov.width, ov.height);
  const o = sel && findOp(sel);
  if (!o) { sel = null; return; }
  if (ed && ed.id === o.id) return;
  if (tdrag && tdrag.moved && tdrag.op === o) drawText(octx, o);
  const b = bbox(o), s = scale(), pd = 4 / s, hs = 7 / s;
  octx.save(); octx.strokeStyle = '#3a37d4'; octx.lineWidth = 1.5 / s; octx.setLineDash([6 / s, 4 / s]);
  octx.strokeRect(b.x - pd, b.y - pd, b.w + 2 * pd, b.h + 2 * pd); octx.setLineDash([]);
  octx.fillStyle = '#fff'; octx.lineWidth = 2 / s; octx.beginPath(); octx.rect(b.x + b.w + pd - hs, b.y + b.h + pd - hs, 2 * hs, 2 * hs); octx.fill(); octx.stroke();
  octx.restore();
}
function applyToSel(patch) {                        // ubah warna/font/ukuran teks yang sedang dipilih
  const o = sel && findOp(sel); if (!o || o.type !== 'text' || o.pid !== me.id) return;
  Object.assign(o, patch);
  clearTimeout(upT); upT = setTimeout(() => { redraw(); drawSel(); sendUpdate(o); }, 80);
}
function syncFromOp(o) {                            // samakan panel pengaturan dengan teks yang dipilih
  color = o.color; document.documentElement.style.setProperty('--cur', color); $('custom').value = color;
  document.querySelectorAll('#palette button').forEach((x) => x.classList.toggle('on', x.dataset.c === color));
  size = clamp(Math.round((o.size - 10) / 3), 1, 30); $('size').value = size; $('sizeNum').textContent = size;
  font = o.font; bold = !!o.bold;
  mark($('fontGrid'), 'button', (x) => x.dataset.font === font);
  $('btnBold').setAttribute('aria-pressed', bold); $('fontGrid').classList.toggle('bold', bold);
  updatePreview();
}

/* ================= Bilah kategori & panel ================= */
const side = $('side'), fly = $('fly');
const catLabel = () => (cat === 'draw' ? tool : { shape: 'bentuk', line: 'garis', text: 'teks' }[cat]);
function resetCat() { // masuk ruang: belum ada kategori aktif dan panel tertutup
  cat = null; sel = null; fly.hidden = true; closePops();
  side.querySelectorAll('.si').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', false); });
  document.querySelectorAll('.fpanel').forEach((p) => (p.hidden = true));
  cv.style.cursor = 'default'; octx.clearRect(0, 0, ov.width, ov.height);
}
function setCat(c) {
  commitText();
  const again = c === cat && !fly.hidden;           // tekan kategori yang sama = tutup panel (alat tetap aktif)
  if (c !== cat) { sel = null; octx.clearRect(0, 0, ov.width, ov.height); }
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
const mark = (box, sel2, test) => box.querySelectorAll(sel2).forEach((b) => b.classList.toggle('on', test(b)));

function setTool(t) {
  tool = t;
  document.querySelectorAll('#toolBtns .tool').forEach((b) => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  socket.emit('change_tool', { tool: catLabel() }); updatePreview();
}
document.querySelectorAll('#toolBtns .tool').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));

Object.entries(SHAPE_ICON).forEach(([k, [nama, d]]) => {
  const b = document.createElement('button');
  b.className = 'ib' + (k === shapeKind ? ' on' : ''); b.dataset.kind = k; b.title = nama; b.setAttribute('aria-label', nama);
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'; $('shapeGrid').appendChild(b);
});
$('shapeGrid').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; shapeKind = b.dataset.kind; mark($('shapeGrid'), 'button', (x) => x === b); };
$('fillRow').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; fillShape = b.dataset.fill === '1'; mark($('fillRow'), 'button', (x) => x === b); };
Object.entries(LINE_ICON).forEach(([k, [nama, d, extra]]) => {
  const b = document.createElement('button');
  b.className = k === lineKind ? 'on' : ''; b.dataset.kind = k; b.title = nama; b.setAttribute('aria-label', nama);
  b.innerHTML = '<svg viewBox="0 0 68 20"><path d="' + d + '" ' + extra + '/></svg>'; $('lineList').appendChild(b);
});
$('lineList').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; lineKind = b.dataset.kind; mark($('lineList'), 'button', (x) => x === b); };
$('fontGrid').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; font = b.dataset.font; mark($('fontGrid'), 'button', (x) => x === b); applyToSel({ font }); updatePreview(); };
$('btnBold').onclick = function () { bold = !bold; this.setAttribute('aria-pressed', bold); $('fontGrid').classList.toggle('bold', bold); applyToSel({ bold }); updatePreview(); };

function setColor(c, btn) {
  color = c; document.documentElement.style.setProperty('--cur', c);
  document.querySelectorAll('#palette button').forEach((x) => x.classList.toggle('on', x === btn));
  if (tool === 'penghapus') setTool('pensil');
  applyToSel({ color: c }); updatePreview();
}
PALETTE.forEach((c, i) => {
  const b = document.createElement('button');
  b.style.background = c; b.dataset.c = c; b.setAttribute('aria-label', 'Warna ' + c);
  if (i === 0) b.className = 'on';
  b.onclick = () => setColor(c, b); $('palette').appendChild(b);
});
$('custom').oninput = (e) => setColor(e.target.value, null);

const pops = { color: [$('btnColor'), $('popColor')], size: [$('btnSize'), $('popSize')] };
function togglePop(name) {
  Object.keys(pops).forEach((k) => { const [b, p] = pops[k], open = k === name && p.hidden; p.hidden = !open; b.setAttribute('aria-expanded', open); });
  updatePreview();
}
const closePops = () => togglePop(null);
$('btnColor').onclick = () => togglePop('color');
$('btnSize').onclick = () => togglePop('size');
const closeFly = () => { fly.hidden = true; closePops(); };   // alat tetap aktif, hanya panelnya yang tertutup
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.fly, .side')) closeFly();                 // klik ruang kosong atau mulai menggambar
  else if (!e.target.closest('.pop, #btnColor, #btnSize')) closePops();
});

function updatePreview() { // lingkaran = tebal garis asli di layar (ikut zoom); untuk teks berupa contoh "Aa"
  if ($('popSize').hidden) return;
  const s = scale(), dot = $('pvDot'), t = $('pvTxt'), isText = cat === 'text';
  dot.hidden = isText; t.hidden = !isText;
  if (isText) { Object.assign(t.style, { fontSize: Math.min(80, textPx() * s) + 'px', color, fontFamily: FONT_FAM[font], fontWeight: bold ? 700 : 400 }); return; }
  const k = cat === 'draw' ? (tool === 'isi' ? 1 : STYLE[tool].k) : 1, d = Math.min(96, Math.max(2, size * k * s));
  dot.style.width = dot.style.height = d + 'px';
  dot.style.background = cat === 'draw' && tool === 'penghapus' ? '#ffffff' : color;
}
$('size').oninput = (e) => { size = +e.target.value; $('sizeNum').textContent = size; applyToSel({ size: textPx() }); updatePreview(); };

/* ================= Tombol header, pengaturan, konfirmasi keluar ================= */
$('btnUndo').onclick = () => socket.emit('undo');
let armed = false;
$('btnClear').onclick = function () {
  if (!armed) {
    armed = true; this.classList.add('warn'); $('clearLbl').textContent = 'Yakin?';
    setTimeout(() => { armed = false; this.classList.remove('warn'); $('clearLbl').textContent = ''; }, 2500); return;
  }
  armed = false; this.classList.remove('warn'); $('clearLbl').textContent = ''; socket.emit('clear_canvas');
};
$('btnSave').onclick = () => cv.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'gambar-' + code + '.png'; a.click(); });

const dlgSet = $('dlgSet'), dlgLeave = $('dlgLeave');
[dlgSet, dlgLeave].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); })); // klik latar = tutup
$('btnSettings').onclick = () => dlgSet.showModal();
$('setClose').onclick = () => dlgSet.close();
function applyTheme(dark) { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; $('optDark').checked = dark; }
applyTheme(document.documentElement.dataset.theme === 'dark');
$('optDark').onchange = (e) => { applyTheme(e.target.checked); try { localStorage.setItem('cc_theme', e.target.checked ? 'dark' : 'light'); } catch (x) {} };
$('btnLeave').onclick = () => {
  $('leaveMsg').textContent = players.length <= 1
    ? 'Kamu pemain terakhir di ruang ini, jadi gambar akan hilang jika kamu keluar.'
    : 'Kamu akan meninggalkan ruang ' + code + '. Gambar tetap ada selama masih ada pemain lain.';
  dlgLeave.showModal();
};
$('leaveNo').onclick = () => dlgLeave.close();
$('leaveYes').onclick = () => { dlgLeave.close(); leaveRoom(); };
function leaveRoom() {
  socket.emit('leave_room'); closePops(); cancelText();
  me = null; ops = []; players = []; cur = null; drag = null; tdrag = null; tap = null; fillAt = null; sel = null;
  $('cursors').innerHTML = ''; $('room').hidden = true; $('home').hidden = false;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFly();
  if (!me || e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input,textarea,dialog'))) return;
  if (e.key === '+' || e.key === '=') setZoom(zoom * 1.25);
  else if (e.key === '-' || e.key === '_') setZoom(zoom / 1.25);
  else if (e.key === '0') setZoom(1);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { const o = findOp(sel); if (o && o.pid === me.id) { removeOp(o); redraw(); drawSel(); e.preventDefault(); } }
});

/* ================= Ruang & pemain ================= */
function enter(res) {
  if (!res.ok) { $('err').textContent = res.error; return; }
  me = res.you; code = res.code; ops = res.ops; players = res.players;
  cv.width = ov.width = res.w; cv.height = ov.height = res.h;
  $('roomCode').textContent = code;
  $('home').hidden = true; $('room').hidden = false; $('err').textContent = '';
  zoom = 1; zoomer.style.width = '100%'; paper.classList.remove('zoomed'); $('zoomPct').textContent = '100%';
  redraw(); renderPlayers(); resetCat();
}
$('btnNew').onclick = () => socket.emit('create_room', { name: $('name').value }, enter);
$('btnJoin').onclick = () => socket.emit('join_room', { code: $('code').value, name: $('name').value }, enter);
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
$('chip').onclick = () => {
  const url = location.origin + location.pathname + '?room=' + code;
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Tautan ruang disalin'), () => toast('Kode ruang: ' + code));
  else toast('Kode ruang: ' + code);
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
socket.on('player_left', (d) => toast((d.name || 'Pemain') + ' keluar dari ruang'));
socket.on('draw_start', (op) => { ops.push(op); drawStroke(op); });
socket.on('draw_move', ({ id, pts }) => { const o = findOp(id); if (!o) return; const n = o.pts.length; o.pts.push(...pts); drawStroke(o, n); });
socket.on('fill', (op) => { ops.push(op); applyOp(op); });
socket.on('add_op', (op) => { ops.push(op); applyOp(op); });
socket.on('update_op', (u) => { const o = findOp(u.id); if (!o) return; Object.assign(o, u); redraw(); drawSel(); });
socket.on('remove_op', ({ id }) => { ops = ops.filter((o) => o.id !== id); redraw(); drawSel(); });
socket.on('undo', ({ id }) => { ops = ops.filter((o) => o.id !== id); redraw(); drawSel(); });
socket.on('clear_canvas', () => { ops = []; sel = null; redraw(); drawSel(); });
socket.on('cursor', ({ id, x, y }) => {
  const p = players.find((a) => a.id === id); if (!p) return;
  let el = document.querySelector('.cur[data-id="' + id + '"]');
  if (!el) { el = document.createElement('div'); el.className = 'cur'; el.dataset.id = id; el.style.background = p.color; $('cursors').appendChild(el); }
  el.style.left = (x / cv.width * 100) + '%'; el.style.top = (y / cv.height * 100) + '%';
});

/* ================= Pengujian (di dalam Pengaturan; sesuai proposal bab 3.4) ================= */
socket.on('probe', ({ from, t }) => socket.emit('probe_reply', { to: from, t }));
socket.on('probe_reply', ({ t }) => { if (pendingProbe) { pendingProbe(performance.now() - t); pendingProbe = null; } });
$('btnLat').onclick = async function () { // latensi satu arah ≈ RTT/2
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
