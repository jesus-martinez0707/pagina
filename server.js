'use strict';
/* Moda Trend · servidor Node.js (sin dependencias externas) */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.PORT || 8080;
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'admin123';
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const ZONA = 'America/Bogota';
const ENVIO_GRATIS = 200000, COSTO_ENVIO = 9900;
const ESTADOS = ['Pendiente', 'Confirmado', 'Enviado', 'Entregado', 'Cancelado'];
const PAGOS = ['Contraentrega', 'Transferencia', 'Nequi / Daviplata'];
const CATS = ['camisas', 'pantalones', 'zapatos'];
const MAX_UPLOAD = 5 * 1024 * 1024;

class ApiError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

/* ---------- Persistencia (JSON en data/) ---------- */
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(path.join(PUBLIC, 'uploads'), { recursive: true });
const cargar = f => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch { return []; } };
const db = { productos: cargar('productos.json'), pedidos: cargar('pedidos.json'), mensajes: cargar('mensajes.json') };
function guardar(nombre) {
  const tmp = path.join(DATA, nombre + '.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(db[nombre], null, 2));
  fs.renameSync(tmp, path.join(DATA, nombre + '.json'));
}
const clon = o => JSON.parse(JSON.stringify(o));

/* ---------- Fecha en Colombia ---------- */
function ahoraBogota() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  return { iso: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`,
    dia: new Intl.DateTimeFormat('en-US', { timeZone: ZONA, weekday: 'long' }).format(new Date()) };
}

/* ---------- Promociones ---------- */
function promo() {
  const dia = ahoraBogota().dia;
  const t = { Monday: ['camisas', 10, 'Lunes: 10% de descuento en camisas'], Wednesday: ['pantalones', 15, 'Miércoles: 15% de descuento en pantalones'],
    Friday: ['zapatos', 20, 'Viernes: 20% de descuento en zapatos'], Sunday: ['todas', 25, 'Domingo: 25% de descuento en toda la tienda'] }[dia]
    || ['', 0, 'Envío gratis en compras superiores a $' + ENVIO_GRATIS.toLocaleString('es-CO')];
  return { categoria: t[0], porcentaje: t[1], texto: t[2],
    semana: [{ dia: 'Lunes', texto: '10% en camisas' }, { dia: 'Miércoles', texto: '15% en pantalones' }, { dia: 'Viernes', texto: '20% en zapatos' }, { dia: 'Domingo', texto: '25% en toda la tienda' }],
    envioGratisDesde: ENVIO_GRATIS, costoEnvio: COSTO_ENVIO };
}
function pctPara(cat) { const p = promo(); return (p.categoria === 'todas' || p.categoria === cat) ? p.porcentaje : 0; }
function conPromo(p) { const pct = pctPara(p.categoria); p.descuentoHoy = pct; p.precioHoy = p.precio - Math.floor(p.precio * pct / 100); return p; }

/* ---------- Utilidades ---------- */
const str = (v, max = 1000) => (v == null ? '' : String(v)).trim().slice(0, max);
const num = (v, def) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : def; };
const digitos = s => String(s || '').replace(/\D/g, '');
const lista = v => (Array.isArray(v) ? v : []).map(x => str(x, 80)).filter(Boolean);

/* ---------- Productos ---------- */
function limpiarProducto(i, id) {
  const nombre = str(i.nombre, 80);
  if (!nombre) throw new ApiError(400, 'El nombre es obligatorio');
  if (!CATS.includes(i.categoria)) throw new ApiError(400, 'Categoría inválida');
  const precio = num(i.precio, -1); if (precio < 0) throw new ApiError(400, 'Precio inválido');
  const stock = num(i.stock, 0); if (stock < 0) throw new ApiError(400, 'Disponibilidad inválida');
  return { id, codigo: str(i.codigo, 20), nombre, categoria: i.categoria, descripcion: str(i.descripcion, 400), precio, precioAntes: Math.max(0, num(i.precioAntes, 0)),
    stock, destacado: i.destacado === true, activo: i.activo !== false, imagen: str(i.imagen, 200), tallas: lista(i.tallas), colores: lista(i.colores), caracteristicas: lista(i.caracteristicas) };
}
const prod = id => db.productos.find(p => p.id === id);

/* ---------- Pedidos ---------- */
function crearPedido(inp) {
  const c = inp.cliente || {};
  const nombre = str(c.nombre, 80), tel = str(c.telefono, 20), dir = str(c.direccion, 160), ciudad = str(c.ciudad, 60), email = str(c.email, 100);
  if (nombre.length < 3) throw new ApiError(400, 'Escribe tu nombre completo');
  if (digitos(tel).length < 7) throw new ApiError(400, 'Escribe un teléfono válido');
  if (dir.length < 5) throw new ApiError(400, 'Escribe tu dirección de entrega');
  if (!ciudad) throw new ApiError(400, 'Escribe tu ciudad');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError(400, 'Correo electrónico inválido');
  if (!PAGOS.includes(inp.metodoPago)) throw new ApiError(400, 'Elige un método de pago');
  const ent = Array.isArray(inp.items) ? inp.items : [];
  if (!ent.length || ent.length > 50) throw new ApiError(400, 'Tu carrito está vacío');

  const items = [], consumo = new Map(); let subtotal = 0, descuento = 0;
  for (const it of ent) {
    const p = prod(num(it.id, -1));
    if (!p || !p.activo) throw new ApiError(409, 'Un producto de tu carrito ya no está disponible');
    const cant = num(it.cantidad, 0); if (cant < 1 || cant > 20) throw new ApiError(400, 'Cantidad inválida');
    const talla = str(it.talla, 20), color = str(it.color, 40);
    if (p.tallas.length && !p.tallas.includes(talla)) throw new ApiError(400, 'Selecciona una talla válida para ' + p.nombre);
    if (p.colores.length && !p.colores.includes(color)) throw new ApiError(400, 'Selecciona un color válido para ' + p.nombre);
    const linea = p.precio * cant, desc = Math.floor(linea * pctPara(p.categoria) / 100);
    subtotal += linea; descuento += desc;
    consumo.set(p.id, (consumo.get(p.id) || 0) + cant);
    items.push({ id: p.id, codigo: p.codigo, nombre: p.nombre, talla, color, cantidad: cant, precio: p.precio, descuento: desc });
  }
  for (const [id, cant] of consumo) {
    const p = prod(id);
    if (p.stock < cant) throw new ApiError(409, `Disponibilidad insuficiente de «${p.nombre}» (quedan ${p.stock})`);
  }
  for (const [id, cant] of consumo) prod(id).stock -= cant;
  const envio = (subtotal - descuento) >= ENVIO_GRATIS ? 0 : COSTO_ENVIO;
  let n = 1000;
  for (const o of db.pedidos) n = Math.max(n, parseInt(String(o.id).slice(3), 10) || 0);
  const ped = { id: 'MT-' + (n + 1), fecha: ahoraBogota().iso, estado: 'Pendiente', cliente: { nombre, telefono: tel, email, direccion: dir, ciudad },
    items, subtotal, descuento, promo: descuento > 0 ? promo().texto : '', envio, total: subtotal - descuento + envio, metodoPago: inp.metodoPago, notas: str(inp.notas, 300) };
  db.pedidos.push(ped);
  guardar('productos'); guardar('pedidos');
  return clon(ped);
}
function ajustarStock(ped, signo) {
  for (const it of ped.items) { const p = prod(it.id); if (p) p.stock = Math.max(0, p.stock + signo * it.cantidad); }
}

/* ---------- Mensajes ---------- */
function crearMensaje(i) {
  const nombre = str(i.nombre, 80), contacto = str(i.contacto, 100), mensaje = str(i.mensaje, 1500);
  if (nombre.length < 2) throw new ApiError(400, 'Escribe tu nombre');
  if (contacto.length < 5) throw new ApiError(400, 'Escribe un teléfono o correo para responderte');
  if (mensaje.length < 5) throw new ApiError(400, 'Escribe tu mensaje');
  const id = db.mensajes.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  db.mensajes.push({ id, fecha: ahoraBogota().iso, nombre, contacto, mensaje, leido: false });
  guardar('mensajes');
  return { ok: true };
}

/* ---------- Admin ---------- */
const sesiones = new Map();
function login(pass) {
  const a = crypto.createHash('sha256').update(String(pass)).digest(), b = crypto.createHash('sha256').update(ADMIN_PASS).digest();
  if (!crypto.timingSafeEqual(a, b)) return new Promise((_, rej) => setTimeout(() => rej(new ApiError(401, 'Contraseña incorrecta')), 600));
  const t = crypto.randomBytes(24).toString('hex');
  for (const [k, v] of sesiones) if (v < Date.now()) sesiones.delete(k);
  sesiones.set(t, Date.now() + 8 * 3600e3);
  return { token: t };
}
function resumen() {
  const porCat = { camisas: 0, pantalones: 0, zapatos: 0 }, unidades = new Map();
  let ventas = 0, pendientes = 0;
  for (const o of db.pedidos) {
    if (o.estado === 'Pendiente') pendientes++;
    if (o.estado === 'Cancelado') continue;
    ventas += o.total;
    for (const it of o.items) {
      const p = prod(it.id), linea = it.precio * it.cantidad - (it.descuento || 0);
      if (p && p.categoria in porCat) porCat[p.categoria] += linea;
      unidades.set(it.id, (unidades.get(it.id) || 0) + it.cantidad);
    }
  }
  return { ventas, pedidos: db.pedidos.length, pendientes, productosActivos: db.productos.filter(p => p.activo).length,
    mensajesNuevos: db.mensajes.filter(m => !m.leido).length, ventasPorCategoria: porCat,
    stockBajo: db.productos.filter(p => p.stock <= 5).map(p => ({ id: p.id, nombre: p.nombre, stock: p.stock })),
    masVendidos: [...unidades].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, u]) => ({ nombre: prod(id)?.nombre || '—', unidades: u })) };
}
function csv() {
  const filas = ['﻿Pedido;Fecha;Estado;Cliente;Telefono;Ciudad;Direccion;Pago;Productos;Subtotal;Descuento;Envio;Total'];
  for (const o of [...db.pedidos].reverse()) {
    const prods = o.items.map(i => `${i.cantidad}x ${i.nombre} (${i.talla}, ${i.color})`).join(' | ');
    const f = [o.id, o.fecha.replace('T', ' '), o.estado, o.cliente.nombre, o.cliente.telefono, o.cliente.ciudad, o.cliente.direccion, o.metodoPago, prods, o.subtotal, o.descuento, o.envio, o.total];
    filas.push(f.map((v, k) => { v = String(v); if (k > 2 && k < 9 && /^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }).join(';'));
  }
  return { raw: true, type: 'text/csv; charset=utf-8', body: filas.join('\n') + '\n', filename: 'pedidos-modatrend.csv' };
}
function subirImagen(buf, q) {
  const nombre = (q.get('nombre') || 'imagen.jpg').toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  const ext = nombre.includes('.') ? nombre.split('.').pop() : '';
  if (!['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) throw new ApiError(400, 'Solo se permiten imágenes JPG, PNG, WEBP o GIF');
  if (buf.length > MAX_UPLOAD) throw new ApiError(413, 'La imagen supera 5 MB');
  if (buf.length < 12) throw new ApiError(400, 'Archivo vacío');
  const ok = (buf[0] === 0xFF && buf[1] === 0xD8) || (buf[0] === 0x89 && buf[1] === 0x50) || buf.toString('latin1', 0, 4) === 'RIFF' || buf.toString('latin1', 0, 3) === 'GIF';
  if (!ok) throw new ApiError(400, 'El archivo no es una imagen válida');
  const final = Date.now() + '-' + nombre;
  fs.writeFileSync(path.join(PUBLIC, 'uploads', final), buf);
  return { url: 'uploads/' + final };
}

/* ---------- Enrutador API ---------- */
async function api(req, url, body) {
  const m = req.method, seg = url.pathname.slice(5).split('/').filter(Boolean), q = url.searchParams;
  const json = () => { try { const o = JSON.parse(body.toString('utf8') || '{}'); if (!o || typeof o !== 'object' || Array.isArray(o)) throw 0; return o; } catch { throw new ApiError(400, 'Solicitud inválida'); } };
  const nf = () => new ApiError(404, 'Ruta no encontrada'), mn = () => new ApiError(405, 'Método no permitido');

  if (seg[0] === 'productos' && m === 'GET') {
    if (seg[1]) { const p = prod(num(seg[1], -1)); if (!p || !p.activo) throw new ApiError(404, 'Producto no encontrado'); return conPromo(clon(p)); }
    return db.productos.filter(p => p.activo).map(p => conPromo(clon(p)));
  }
  if (seg[0] === 'promo' && m === 'GET') return promo();
  if (seg[0] === 'pedidos' && m === 'POST' && seg.length === 1) return crearPedido(json());
  if (seg[0] === 'pedidos' && m === 'GET' && seg[1]) {
    const o = db.pedidos.find(x => x.id.toLowerCase() === seg[1].toLowerCase()), tel = digitos(q.get('tel'));
    if (!o || tel.length < 7 || !digitos(o.cliente.telefono).endsWith(tel.slice(-7))) throw new ApiError(404, 'No encontramos un pedido con esos datos');
    const { id, fecha, estado, items, subtotal, descuento, envio, total, metodoPago } = o;
    return { id, fecha, estado, items, subtotal, descuento, envio, total, metodoPago };
  }
  if (seg[0] === 'mensajes' && m === 'POST') return crearMensaje(json());

  if (seg[0] === 'admin') {
    if (seg[1] === 'login' && m === 'POST') return login(json().password);
    const exp = sesiones.get(req.headers['x-auth'] || '');
    if (!exp || exp < Date.now()) throw new ApiError(401, 'Sesión no válida');
    const id = seg[2];
    switch (seg[1]) {
      case 'resumen': return resumen();
      case 'productos':
        if (m === 'GET') return clon(db.productos);
        if (m === 'POST') { const p = limpiarProducto(json(), db.productos.reduce((a, x) => Math.max(a, x.id), 0) + 1); db.productos.push(p); guardar('productos'); return p; }
        if (m === 'PUT' && id) { const i = db.productos.findIndex(p => p.id === num(id, -1)); if (i < 0) throw new ApiError(404, 'Producto no encontrado'); db.productos[i] = limpiarProducto(json(), db.productos[i].id); guardar('productos'); return db.productos[i]; }
        if (m === 'DELETE' && id) { const i = db.productos.findIndex(p => p.id === num(id, -1)); if (i < 0) throw new ApiError(404, 'Producto no encontrado'); db.productos.splice(i, 1); guardar('productos'); return { ok: true }; }
        throw mn();
      case 'pedidos':
        if (m === 'GET') return clon([...db.pedidos].reverse());
        if (m === 'PUT' && id) {
          const est = json().estado; if (!ESTADOS.includes(est)) throw new ApiError(400, 'Estado inválido');
          const o = db.pedidos.find(x => x.id.toLowerCase() === id.toLowerCase()); if (!o) throw new ApiError(404, 'Pedido no encontrado');
          if (o.estado !== est) {
            if (est === 'Cancelado') ajustarStock(o, +1); else if (o.estado === 'Cancelado') ajustarStock(o, -1);
            o.estado = est; guardar('productos'); guardar('pedidos');
          }
          return clon(o);
        }
        if (m === 'DELETE' && id) { const i = db.pedidos.findIndex(x => x.id.toLowerCase() === id.toLowerCase()); if (i < 0) throw new ApiError(404, 'Pedido no encontrado'); db.pedidos.splice(i, 1); guardar('pedidos'); return { ok: true }; }
        throw mn();
      case 'pedidos.csv': return csv();
      case 'mensajes':
        if (m === 'GET') return clon([...db.mensajes].reverse());
        if (m === 'PUT' && id) { const x = db.mensajes.find(k => k.id === num(id, -1)); if (!x) throw new ApiError(404, 'Mensaje no encontrado'); x.leido = json().leido !== false; guardar('mensajes'); return { ok: true }; }
        if (m === 'DELETE' && id) { const i = db.mensajes.findIndex(k => k.id === num(id, -1)); if (i < 0) throw new ApiError(404, 'Mensaje no encontrado'); db.mensajes.splice(i, 1); guardar('mensajes'); return { ok: true }; }
        throw mn();
      case 'upload': if (m !== 'POST') throw mn(); return subirImagen(body, q);
      default: throw nf();
    }
  }
  throw nf();
}

/* ---------- Archivos estáticos ---------- */
const TIPOS = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8' };
function estatico(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let rel; try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/') rel = '/index.html';
  const f = path.normalize(path.join(PUBLIC, rel));
  if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 - Página no encontrada'); }
  const ext = path.extname(f).slice(1).toLowerCase(), len = fs.statSync(f).size;
  const h = { 'Content-Type': TIPOS[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes',
    'Cache-Control': ['html', 'js', 'css'].includes(ext) ? 'no-cache' : 'public, max-age=86400' };
  let ini = 0, fin = len - 1, code = 200;
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    if (r[1]) { ini = +r[1]; if (r[2]) fin = Math.min(+r[2], len - 1); } else { ini = Math.max(0, len - +r[2]); }
    if (ini <= fin && ini < len) { code = 206; h['Content-Range'] = `bytes ${ini}-${fin}/${len}`; } else { ini = 0; fin = len - 1; }
  }
  h['Content-Length'] = fin - ini + 1;
  res.writeHead(code, h);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f, { start: ini, end: fin }).on('error', () => res.destroy()).pipe(res);
}

/* ---------- Servidor ---------- */
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) return estatico(req, res, url.pathname);
  const chunks = []; let size = 0, abortado = false;
  req.on('data', c => { size += c.length; if (size > MAX_UPLOAD + 1024) { abortado = true; req.destroy(); } else chunks.push(c); });
  req.on('end', async () => {
    if (abortado) return;
    const enviar = (code, type, body, extra = {}) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }); res.end(body); };
    try {
      const body = Buffer.concat(chunks);
      if (!url.pathname.startsWith('/api/admin/upload') && body.length > 256 * 1024) throw new ApiError(413, 'Solicitud demasiado grande');
      const r = await api(req, url, body);
      if (r && r.raw) enviar(200, r.type, r.body, { 'Content-Disposition': `attachment; filename="${r.filename}"` });
      else enviar(200, 'application/json; charset=utf-8', JSON.stringify(r));
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      enviar(e instanceof ApiError ? e.code : 500, 'application/json; charset=utf-8', JSON.stringify({ error: e instanceof ApiError ? e.message : 'Error interno del servidor' }));
    }
  });
}).listen(PORT, () => {
  console.log('==============================================');
  console.log('  Moda Trend funcionando');
  console.log(`  Tienda : http://localhost:${PORT}/`);
  console.log(`  Admin  : http://localhost:${PORT}/admin.html`);
  if (ADMIN_PASS === 'admin123') console.log('  Clave admin por defecto: admin123 (cámbiala con ADMIN_PASSWORD)');
  console.log('==============================================');
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} está ocupado. Usa otro: set PORT=3000` : e.message); process.exit(1); });
