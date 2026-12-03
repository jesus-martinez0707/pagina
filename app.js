/* Moda Trend · tienda (frontend) */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const navSections = $$('#nav a[href^="#"]').map(link => ({
    link,
    section: link.getAttribute('href') === '#' ? null : $(link.getAttribute('href'))
  })).filter(item => item.section);
  const cop = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CATS = { camisas: 'Camisas y buzos', pantalones: 'Pantalones', zapatos: 'Calzado' };
  const WA = '573107278198';
  const estadoStock = stock => stock < 1 ? 'Agotado' : stock <= 5 ? 'Pocas unidades' : 'Disponibles';

  const state = { productos: [], promo: null, cat: 'todos', q: '', sort: 'destacados', cart: [] };
  try { state.cart = JSON.parse(localStorage.getItem('mt-cart') || '[]'); } catch { state.cart = []; }
  const saveCart = () => { try { localStorage.setItem('mt-cart', JSON.stringify(state.cart)); } catch { /* sin storage */ } };

  async function api(url, opt = {}) {
    const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opt });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Ocurrió un error, intenta de nuevo');
    return d;
  }

  function toast(msg, err) {
    const t = document.createElement('div');
    t.className = 'toast' + (err ? ' err' : '');
    t.textContent = msg;
    $('#toasts').append(t);
    setTimeout(() => t.remove(), 3200);
  }

  /* ---------- Carga inicial ---------- */
  async function init() {
    $('#year').textContent = new Date().getFullYear();
    try {
      const [p, promo] = await Promise.all([api('/api/productos'), api('/api/promo')]);
      state.productos = p; state.promo = promo;
    } catch (e) {
      // Sin servidor (p. ej. abriendo el HTML con doble clic): catálogo de muestra, sin compras
      const r = window.CATALOGO_RESPALDO;
      if (!r) { $('#grid').innerHTML = '<p class="empty">No pudimos cargar el catálogo. Enciende el servidor con run.bat o run.sh.</p>'; return; }
      const codigosRespaldo = {
        1: 'CAM-583', 2: 'CAM-046', 3: 'CAM-721', 4: 'CAM-309', 5: 'CAM-864',
        6: 'PAN-132', 7: 'PAN-957', 8: 'PAN-274', 9: 'PAN-618',
        10: 'ZAP-405', 11: 'ZAP-790', 12: 'ZAP-023', 13: 'ZAP-536', 14: 'ZAP-881'
      };
      state.productos = r.filter(x => x.activo).map(x => {
        return { ...x, codigo: codigosRespaldo[x.id], descuentoHoy: 0, precioHoy: x.precio };
      });
      state.promo = { texto: '', semana: [{ dia: 'Lunes', texto: '10% en camisas' }, { dia: 'Miércoles', texto: '15% en pantalones' }, { dia: 'Viernes', texto: '20% en zapatos' }, { dia: 'Domingo', texto: '25% en toda la tienda' }], envioGratisDesde: 200000, costoEnvio: 9900 };
      $('#offline').hidden = false;
    }
    // Limpia del carrito productos que ya no existen
    state.cart = state.cart.filter(l => state.productos.some(p => p.id === l.id)); saveCart();
    $('#statProd').textContent = state.productos.length;
    renderPromo(); renderGrid(); renderCart();
  }

  function renderPromo() {
    const pr = state.promo; if (!pr) return;
    $('#freeShip').textContent = cop(pr.envioGratisDesde);
    $('#shipCost').textContent = cop(pr.costoEnvio);
    if (pr.texto) {
      $('#promoText').textContent = '🔥 ' + pr.texto;
      $('#promoBar').hidden = false;
      updatePromoVisibility();
    }
    const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Bogota' })).getDay();
    $('#offerGrid').innerHTML = pr.semana.map(s => {
      const [pct, ...rest] = s.texto.split(' ');
      const today = s.dia === dias[hoy];
      return `<div class="offer ${today ? 'today' : ''}"><small>${esc(s.dia)}</small><b>${esc(pct)}</b><p>${esc(rest.join(' '))}</p>${today ? '<span class="hoy">¡HOY!</span>' : ''}</div>`;
    }).join('');
  }

  function updatePromoVisibility() {
    $('#promoBar').classList.toggle('is-hidden', window.scrollY > 0);
  }

  function updateActiveNav() {
    const marker = $('#top').getBoundingClientRect().height + 24;
    let activeSection = navSections[0];
    for (const item of navSections) {
      if (item.section.getBoundingClientRect().top <= marker) activeSection = item;
    }
    for (const item of navSections) {
      const active = item === activeSection;
      item.link.classList.toggle('active', active);
      if (active) item.link.setAttribute('aria-current', 'location');
      else item.link.removeAttribute('aria-current');
    }
  }

  window.addEventListener('scroll', () => {
    updatePromoVisibility();
    updateActiveNav();
  }, { passive: true });

  /* ---------- Catálogo ---------- */
  function filtrados() {
    const q = state.q.trim().toLowerCase();
    let l = state.productos.filter(p => (state.cat === 'todos' || p.categoria === state.cat) &&
      (!q || (p.nombre + ' ' + p.descripcion + ' ' + p.codigo + ' ' + CATS[p.categoria]).toLowerCase().includes(q)));
    const by = {
      'precio-asc': (a, b) => a.precioHoy - b.precioHoy,
      'precio-desc': (a, b) => b.precioHoy - a.precioHoy,
      'nombre': (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
      'destacados': (a, b) => (b.destacado - a.destacado) || (a.id - b.id)
    };
    return l.sort(by[state.sort]);
  }

  function renderGrid() {
    const l = filtrados();
    $('#resultCount').textContent = l.length + (l.length === 1 ? ' producto' : ' productos');
    $('#empty').hidden = l.length > 0;
    $('#grid').innerHTML = l.map((p, i) => {
      const agotado = p.stock < 1, dto = p.descuentoHoy > 0;
      const antes = dto ? p.precio : (p.precioAntes > p.precio ? p.precioAntes : 0);
      const tag = agotado ? '<span class="tag out">Agotado</span>' : dto ? `<span class="tag">−${p.descuentoHoy}% HOY</span>` : p.destacado ? '<span class="tag dark">Destacado</span>' : '';
      return `<article class="card" style="animation-delay:${Math.min(i, 8) * 40}ms">
        <button class="card-img" data-open="${p.id}" aria-label="Ver ${esc(p.nombre)}"><img src="${esc(p.imagen)}" alt="${esc(p.nombre)}" loading="lazy">${tag}
          ${agotado ? '' : `<span class="quick" role="presentation">Ver detalles</span>`}</button>
        <div class="card-body"><span class="card-cat">${CATS[p.categoria] || ''}</span><h3>${esc(p.nombre)}</h3>
          <div class="price"><b class="${dto ? 'sale' : ''}">${cop(p.precioHoy)}</b>${antes ? `<s>${cop(antes)}</s>` : ''}</div></div></article>`;
    }).join('');
  }

  function setCat(c) {
    state.cat = c;
    $$('.chip').forEach(b => b.classList.toggle('active', b.dataset.cat === c));
    renderGrid();
  }

  /* ---------- Modal ---------- */
  function openModal(html, small) {
    $('#modalBox').className = 'modal-box' + (small ? ' sm' : '');
    $('#modalBox').innerHTML = `<button class="x" data-close-modal aria-label="Cerrar">✕</button>` + html;
    const m = $('#modal'); m.hidden = false; m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    const m = $('#modal'); m.hidden = true; m.setAttribute('aria-hidden', 'true');
    if ($('#drawer').classList.contains('open') === false) document.body.style.overflow = '';
  }

  function openProduct(id) {
    const p = state.productos.find(x => x.id === id); if (!p) return;
    const dto = p.descuentoHoy > 0, agotado = p.stock < 1;
    const antes = dto ? p.precio : (p.precioAntes > p.precio ? p.precioAntes : 0);
    const opts = (arr, name) => arr.length ? `<div><div class="opt-label">${name}</div><div class="opts" data-group="${name}">${arr.map((v, i) => `<button type="button" class="opt ${arr.length === 1 || (name === 'Color' && i === 0) ? 'sel' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div></div>` : '';
    openModal(`<div class="prod"><div class="prod-img"><img src="${esc(p.imagen)}" alt="${esc(p.nombre)}"></div>
      <div class="prod-info"><span class="card-cat">${CATS[p.categoria]}</span><h2>${esc(p.nombre)}</h2><span class="code">Código: ${esc(p.codigo)}</span>
        <div class="price"><b class="${dto ? 'sale' : ''}" style="font-size:1.5rem">${cop(p.precioHoy)}</b>${antes ? `<s>${cop(antes)}</s>` : ''}${dto ? `<span class="tag" style="position:static">−${p.descuentoHoy}% HOY</span>` : ''}</div>
        <p>${esc(p.descripcion)}</p>
        ${opts(p.tallas, 'Talla')}${opts(p.colores, 'Color')}
        <ul class="feat">${p.caracteristicas.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
        <span class="stock ${agotado ? 'no' : p.stock <= 5 ? 'low' : 'ok'}">${estadoStock(p.stock)}</span>
        <div class="buy-row"><button class="btn btn-primary" id="addBtn" ${agotado ? 'disabled' : ''}>Agregar al carrito</button>
          <a class="btn btn-outline" target="_blank" rel="noopener" href="https://wa.me/${WA}?text=${encodeURIComponent('Hola, me interesa: ' + p.nombre + ' (' + p.codigo + ')')}">Preguntar por WhatsApp</a></div></div></div>`);
    $$('.opts').forEach(g => g.addEventListener('click', e => {
      const b = e.target.closest('.opt'); if (!b) return;
      $$('.opt', g).forEach(x => x.classList.remove('sel')); b.classList.add('sel');
    }));
    $('#addBtn')?.addEventListener('click', () => {
      const talla = p.tallas.length ? ($('.opts[data-group="Talla"] .sel')?.dataset.v) : '';
      const color = p.colores.length ? ($('.opts[data-group="Color"] .sel')?.dataset.v) : '';
      if (p.tallas.length && !talla) return toast('Selecciona una talla', true);
      addToCart(p, talla || '', color || '');
      closeModal(); openCart();
    });
  }

  /* ---------- Carrito ---------- */
  function addToCart(p, talla, color) {
    const ex = state.cart.find(l => l.id === p.id && l.talla === talla && l.color === color);
    const enCarrito = state.cart.filter(l => l.id === p.id).reduce((s, l) => s + l.cantidad, 0);
    if (enCarrito >= p.stock) return toast('Ya tienes todas las unidades disponibles en tu carrito', true);
    if (ex) ex.cantidad++; else state.cart.push({ id: p.id, talla, color, cantidad: 1 });
    saveCart(); renderCart(); toast('Agregado al carrito');
  }

  function totales() {
    let sub = 0, desc = 0;
    const lines = state.cart.map(l => {
      const p = state.productos.find(x => x.id === l.id);
      const bruto = p.precio * l.cantidad, d = Math.floor(bruto * p.descuentoHoy / 100);
      sub += bruto; desc += d;
      return { ...l, p, bruto, d };
    });
    const neto = sub - desc, pr = state.promo || { envioGratisDesde: 200000, costoEnvio: 9900 };
    const envio = lines.length === 0 ? 0 : neto >= pr.envioGratisDesde ? 0 : pr.costoEnvio;
    return { lines, sub, desc, neto, envio, total: neto + envio, falta: Math.max(0, pr.envioGratisDesde - neto), meta: pr.envioGratisDesde };
  }

  function renderCart() {
    const t = totales();
    const n = state.cart.reduce((s, l) => s + l.cantidad, 0);
    const b = $('#cartCount'); b.textContent = n; b.classList.toggle('on', n > 0);
    if (!t.lines.length) {
      $('#cartBody').innerHTML = `<div class="cart-empty"><svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 1.9-1.4L22 8H6"/><path d="M8 11h11M9 14h9"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></svg><p>Tu carrito está vacío</p><button class="btn btn-dark" data-close>Seguir comprando</button></div>`;
      $('#cartFoot').innerHTML = ''; return;
    }
    $('#cartBody').innerHTML = t.lines.map((l, i) => `<div class="line"><img src="${esc(l.p.imagen)}" alt="">
      <div><h4>${esc(l.p.nombre)}</h4><small>${[l.talla && 'Talla ' + esc(l.talla), esc(l.color)].filter(Boolean).join(' · ')}</small>
        <div class="qty"><button data-dec="${i}" aria-label="Menos">−</button><span>${l.cantidad}</span><button data-inc="${i}" aria-label="Más">+</button></div></div>
      <div class="line-right"><b>${cop(l.bruto - l.d)}</b><button class="link-btn" data-del="${i}">Quitar</button></div></div>`).join('');
    const pct = Math.min(100, Math.round(t.neto / t.meta * 100));
    $('#cartFoot').innerHTML = `<div class="ship-bar"><i style="width:${pct}%"></i></div>
      <p class="ship-txt">${t.falta > 0 ? `Te faltan <b>${cop(t.falta)}</b> para envío gratis` : '🎉 ¡Tienes envío gratis!'}</p>
      <div class="sum"><span>Subtotal</span><span>${cop(t.sub)}</span></div>
      ${t.desc ? `<div class="sum"><span>Descuento del día</span><span class="save">−${cop(t.desc)}</span></div>` : ''}
      <div class="sum"><span>Envío</span><span>${t.envio ? cop(t.envio) : 'Gratis'}</span></div>
      <div class="sum total"><span>Total</span><span>${cop(t.total)}</span></div>
      <button class="btn btn-primary btn-block" id="checkoutBtn">Finalizar compra</button>`;
  }

  function changeQty(i, delta) {
    const l = state.cart[i]; if (!l) return;
    const p = state.productos.find(x => x.id === l.id);
    const total = state.cart.filter(x => x.id === l.id).reduce((s, x) => s + x.cantidad, 0);
    if (delta > 0 && total >= p.stock) return toast('No hay más unidades disponibles', true);
    l.cantidad += delta;
    if (l.cantidad < 1) state.cart.splice(i, 1);
    saveCart(); renderCart();
  }

  function openCart() { $('#drawer').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false'); $('#overlay').hidden = false; document.body.style.overflow = 'hidden'; }
  function closeCart() { $('#drawer').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); $('#overlay').hidden = true; document.body.style.overflow = ''; }

  /* ---------- Checkout ---------- */
  function openCheckout() {
    const t = totales(); if (!t.lines.length) return;
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('mt-cliente') || '{}'); } catch { /* */ }
    closeCart();
    openModal(`<form class="pad" id="checkoutForm" novalidate><h2>Finalizar compra</h2><p>Completa tus datos para enviarte el pedido.</p>
      <div class="form-grid">
        <div class="two"><label>Nombre completo<input name="nombre" required maxlength="80" autocomplete="name" value="${esc(saved.nombre)}"></label>
        <label>Teléfono / WhatsApp<input name="telefono" type="tel" required maxlength="20" autocomplete="tel" value="${esc(saved.telefono)}"></label></div>
        <label>Correo (opcional)<input name="email" type="email" maxlength="100" autocomplete="email" value="${esc(saved.email)}"></label>
        <div class="two"><label>Ciudad<input name="ciudad" required maxlength="60" autocomplete="address-level2" value="${esc(saved.ciudad)}"></label>
        <label>Dirección de entrega<input name="direccion" required maxlength="160" autocomplete="street-address" value="${esc(saved.direccion)}"></label></div>
        <div><div class="opt-label">Método de pago</div><div class="pay">
          ${['Contraentrega', 'Transferencia', 'Nequi / Daviplata'].map((m, i) => `<label><input type="radio" name="pago" value="${m}" ${i === 0 ? 'checked' : ''}>${m}</label>`).join('')}</div></div>
        <label>Notas (opcional)<textarea name="notas" rows="2" maxlength="300" placeholder="Ej: dejar con el portero"></textarea></label>
        <div class="summary">${t.lines.map(l => `<div class="sum"><span>${l.cantidad}× ${esc(l.p.nombre)} ${l.talla ? '(' + esc(l.talla) + ')' : ''}</span><span>${cop(l.bruto - l.d)}</span></div>`).join('')}
          <div class="sum"><span>Envío</span><span>${t.envio ? cop(t.envio) : 'Gratis'}</span></div>
          <div class="sum total"><span>Total</span><span>${cop(t.total)}</span></div></div>
        <button class="btn btn-primary btn-block" type="submit" id="payBtn">Confirmar pedido · ${cop(t.total)}</button>
        <p class="form-msg err" id="coMsg" role="alert"></p></div></form>`);
    $('#checkoutForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(e.target), btn = $('#payBtn'), msg = $('#coMsg');
      const cliente = { nombre: f.get('nombre'), telefono: f.get('telefono'), email: f.get('email'), ciudad: f.get('ciudad'), direccion: f.get('direccion') };
      btn.disabled = true; btn.textContent = 'Enviando…'; msg.textContent = '';
      try {
        const ped = await api('/api/pedidos', { method: 'POST', body: JSON.stringify({ cliente, metodoPago: f.get('pago'), notas: f.get('notas'),
          items: state.cart.map(l => ({ id: l.id, talla: l.talla, color: l.color, cantidad: l.cantidad })) }) });
        try { localStorage.setItem('mt-cliente', JSON.stringify(cliente)); } catch { /* */ }
        state.cart = []; saveCart(); renderCart();
        api('/api/productos').then(p => { state.productos = p; renderGrid(); }).catch(() => {});
        showSuccess(ped);
      } catch (err) {
        msg.textContent = err.message; btn.disabled = false; btn.textContent = `Confirmar pedido · ${cop(t.total)}`;
      }
    });
  }

  function showSuccess(p) {
    const resumen = p.items.map(i => `• ${i.cantidad}x ${i.nombre}${i.talla ? ' (' + i.talla + ')' : ''}${i.color ? ' ' + i.color : ''}`).join('\n');
    const txt = `Hola Moda Trend, acabo de hacer el pedido ${p.id}:\n${resumen}\nTotal: ${cop(p.total)}\nPago: ${p.metodoPago}\nNombre: ${p.cliente.nombre}\nDirección: ${p.cliente.direccion}, ${p.cliente.ciudad}`;
    openModal(`<div class="pad center"><div class="ok-ic">✓</div><h2>¡Pedido recibido!</h2><p>Gracias, ${esc(p.cliente.nombre.split(' ')[0])}. Guarda tu número de pedido:</p>
      <div class="order-id">${esc(p.id)}</div><p>Total a pagar: <b>${cop(p.total)}</b> · ${esc(p.metodoPago)}</p>
      <p>Te contactaremos al <b>${esc(p.cliente.telefono)}</b> para confirmar el envío.</p>
      <div style="display:grid;gap:10px;margin-top:18px"><a class="btn btn-primary" target="_blank" rel="noopener" href="https://wa.me/${WA}?text=${encodeURIComponent(txt)}">Confirmar por WhatsApp</a>
      <button class="btn btn-outline" data-close-modal>Seguir comprando</button></div></div>`, true);
  }

  /* ---------- Seguimiento ---------- */
  const ESTADOS = ['Pendiente', 'Confirmado', 'Enviado', 'Entregado'];
  function openTrack() {
    openModal(`<form class="pad" id="trackForm"><h2>Consulta tu pedido</h2><p>Ingresa tu número de pedido y el teléfono con el que compraste.</p>
      <div class="form-grid"><label>Número de pedido<input name="id" placeholder="MT-1001" required></label>
      <label>Teléfono<input name="tel" type="tel" required></label>
      <button class="btn btn-dark btn-block" type="submit">Consultar</button><div id="trackRes"></div></div></form>`, true);
    $('#trackForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(e.target), out = $('#trackRes');
      try {
        const p = await api(`/api/pedidos/${encodeURIComponent(f.get('id').trim())}?tel=${encodeURIComponent(f.get('tel'))}`);
        const idx = ESTADOS.indexOf(p.estado);
        out.innerHTML = `<div class="summary"><div class="sum"><b>${esc(p.id)}</b><span>${esc(p.fecha.replace('T', ' ').slice(0, 16))}</span></div>
          ${p.estado === 'Cancelado' ? '<p style="color:var(--danger);font-weight:700;margin:6px 0">Este pedido fue cancelado.</p>' :
            `<div class="steps">${ESTADOS.map((s, i) => `<div class="step ${i <= idx ? 'done' : ''}"><i>${i <= idx ? '✓' : i + 1}</i>${s}</div>`).join('')}</div>`}
          ${p.items.map(i => `<div class="sum"><span>${i.cantidad}× ${esc(i.nombre)}</span><span>${cop(i.precio * i.cantidad - (i.descuento || 0))}</span></div>`).join('')}
          <div class="sum total"><span>Total</span><span>${cop(p.total)}</span></div></div>`;
      } catch (err) { out.innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`; }
    });
  }

  /* ---------- Contacto ---------- */
  $('#contactForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target), msg = $('#contactMsg'), btn = e.target.querySelector('button');
    btn.disabled = true; msg.className = 'form-msg'; msg.textContent = 'Enviando…';
    try {
      await api('/api/mensajes', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) });
      msg.className = 'form-msg ok'; msg.textContent = '¡Mensaje enviado! Te responderemos pronto.'; e.target.reset();
    } catch (err) { msg.className = 'form-msg err'; msg.textContent = err.message; }
    btn.disabled = false;
  });

  /* ---------- Eventos globales ---------- */
  document.addEventListener('click', e => {
    const t = e.target;
    const open = t.closest('[data-open]'); if (open) return openProduct(+open.dataset.open);
    const cat = t.closest('[data-cat]'); if (cat) { setCat(cat.dataset.cat); if (cat.classList.contains('cat')) {/* sigue el ancla */} return; }
    if (t.closest('[data-close-modal]')) return closeModal();
    if (t.closest('[data-close]')) return closeCart();
    if (t.closest('#cartBtn')) return openCart();
    if (t.closest('#overlay')) return closeCart();
    if (t.closest('#checkoutBtn')) return openCheckout();
    if (t.closest('#clearFilters')) { state.q = ''; $('#search').value = ''; state.sort = 'destacados'; $('#sort').value = 'destacados'; return setCat('todos'); }
    const inc = t.closest('[data-inc]'); if (inc) return changeQty(+inc.dataset.inc, 1);
    const dec = t.closest('[data-dec]'); if (dec) return changeQty(+dec.dataset.dec, -1);
    const del = t.closest('[data-del]'); if (del) { state.cart.splice(+del.dataset.del, 1); saveCart(); return renderCart(); }
    if (t.closest('#navTrack, #footTrack')) { e.preventDefault(); $('#nav').classList.remove('open'); return openTrack(); }
    if (t.closest('.nav a')) { $('#nav').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); }
  });
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); closeCart(); } });
  $('#menuBtn').addEventListener('click', () => { const o = $('#nav').classList.toggle('open'); $('#menuBtn').setAttribute('aria-expanded', o); });
  $('#search').addEventListener('input', e => { state.q = e.target.value; renderGrid(); });
  $('#sort').addEventListener('change', e => { state.sort = e.target.value; renderGrid(); });
  $('#chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) setCat(b.dataset.cat); });

  updateActiveNav();
  init();
})();
