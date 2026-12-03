(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const cop = n => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CATS = { camisas: 'Camisas y buzos', pantalones: 'Pantalones', zapatos: 'Calzado' };
  const TALLAS_SUGERIDAS = {
    camisas: ['S', 'M', 'L', 'XL'],
    pantalones: ['28', '30', '32', '34', '36'],
    zapatos: ['37', '38', '39', '40', '41', '42', '43']
  };
  const ESTADOS = ['Pendiente', 'Confirmado', 'Enviado', 'Entregado', 'Cancelado'];
  const PERIODOS_PEDIDOS = [
    { id: '24h', label: '24 horas', ms: 24 * 60 * 60 * 1000 },
    { id: '7d', label: '1 semana', ms: 7 * 24 * 60 * 60 * 1000 },
    { id: '15d', label: '15 días', ms: 15 * 24 * 60 * 60 * 1000 },
    { id: '1m', label: '1 mes', months: 1 },
    { id: '6m', label: '6 meses', months: 6 },
    { id: '1a', label: '1 año', months: 12 }
  ];
  const estadoStock = stock => stock < 1 ? 'Agotado' : stock <= 5 ? 'Pocas unidades' : 'Disponibles';
  let token = ''; try { token = sessionStorage.getItem('mt-adm') || ''; } catch { /* */ }
  let tab = 'panel', pedFiltro = 'Todos', pedPeriodo = 'todos';

  async function api(url, opt = {}) {
    const r = await fetch(url, { ...opt, headers: { 'Content-Type': 'application/json', 'X-Auth': token, ...(opt.headers || {}) } });
    if (r.status === 401 && !url.includes('login')) { logout(); throw new Error('Sesión expirada'); }
    if (opt.raw && r.ok) return r;
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Error');
    return d;
  }
  function toast(msg, err) { const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; $('#toasts').append(t); setTimeout(() => t.remove(), 3000); }
  const fecha = f => esc(String(f).replace('T', ' ').slice(0, 16));
  const timestampPedido = value => {
    const raw = String(value ?? '');
    const bogotaLocal = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(raw) ? raw + '-05:00' : raw;
    const timestamp = Date.parse(bogotaLocal);
    return Number.isFinite(timestamp) ? timestamp : null;
  };
  function inicioPeriodoPedido(periodo, ahora) {
    if (!periodo.months) return ahora.getTime() - periodo.ms;
    const inicio = new Date(ahora);
    const dia = inicio.getUTCDate();
    inicio.setUTCDate(1);
    inicio.setUTCMonth(inicio.getUTCMonth() - periodo.months);
    const ultimoDia = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 0)).getUTCDate();
    inicio.setUTCDate(Math.min(dia, ultimoDia));
    return inicio.getTime();
  }

  /* --- sesión --- */
  function logout() { token = ''; try { sessionStorage.removeItem('mt-adm'); } catch { /* */ } $('#app').hidden = true; $('#login').hidden = false; }
  $('#logout').onclick = logout;
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const d = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: new FormData(e.target).get('password') }) });
      token = d.token; try { sessionStorage.setItem('mt-adm', token); } catch { /* */ }
      e.target.reset(); $('#loginMsg').textContent = ''; start();
    } catch (err) { $('#loginMsg').textContent = err.message; }
  });
  function start() { $('#login').hidden = true; $('#app').hidden = false; show(tab); }

  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.tab); });
  async function show(t) {
    tab = t; $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $('#main').innerHTML = '<p class="muted">Cargando…</p>';
    try { await ({ panel: vPanel, productos: vProductos, pedidos: vPedidos, mensajes: vMensajes })[t](); refreshDots(); }
    catch (err) { if (!$('#app').hidden) $('#main').innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`; }
  }
  async function refreshDots() {
    try { const r = await api('/api/admin/resumen'); $('#dotPed').classList.toggle('on', r.pendientes > 0); $('#dotMsg').classList.toggle('on', r.mensajesNuevos > 0); } catch { /* */ }
  }

  /* --- resumen --- */
  async function vPanel() {
    const r = await api('/api/admin/resumen');
    const max = Math.max(1, ...Object.values(r.ventasPorCategoria));
    $('#main').innerHTML = `<h1>Resumen</h1>
      <div class="kpis"><div class="kpi"><span>Ventas</span><b>${cop(r.ventas)}</b></div><div class="kpi"><span>Pedidos</span><b>${r.pedidos}</b></div>
        <div class="kpi"><span>Pendientes</span><b>${r.pendientes}</b></div><div class="kpi"><span>Productos activos</span><b>${r.productosActivos}</b></div></div>
      <div class="panels"><div class="panel"><h3>Ventas por categoría</h3>${Object.entries(r.ventasPorCategoria).map(([k, v]) =>
        `<div class="bar-row"><span>${CATS[k]}</span><div class="bar"><i style="width:${v / max * 100}%"></i></div><b>${cop(v)}</b></div>`).join('')}
        <h3 style="margin-top:26px">Más vendidos</h3>${r.masVendidos.length ? `<ul class="list">${r.masVendidos.map(m => `<li><span>${esc(m.nombre)}</span><b>${m.unidades} uds</b></li>`).join('')}</ul>` : '<p class="muted">Aún no hay ventas.</p>'}</div>
        <div class="panel"><h3>Pocas unidades</h3>${r.stockBajo.length ? `<ul class="list">${r.stockBajo.map(s => `<li><span>${esc(s.nombre)}</span><b style="color:var(--accent)">Pocas unidades</b></li>`).join('')}</ul>` : '<p class="muted">Todo el inventario está en buen nivel.</p>'}
        <h3 style="margin-top:26px">Mensajes nuevos</h3><p>${r.mensajesNuevos} sin leer</p></div></div>`;
  }

  /* --- productos --- */
  let prods = [];
  const prefijosCodigo = { camisas: 'CAM', pantalones: 'PAN', zapatos: 'ZAP' };
  function siguienteCodigo(categoria, excluirId) {
    const prefijo = prefijosCodigo[categoria];
    const usados = new Set(prods.filter(p => p.id !== excluirId).map(p => {
      const match = /-(\d+)$/.exec(String(p.codigo || ''));
      return match ? Number(match[1]) : null;
    }).filter(numero => numero !== null));
    const disponibles = Array.from({ length: 999 }, (_, indice) => indice + 1).filter(numero => !usados.has(numero));
    if (!disponibles.length) throw new Error('No hay números disponibles entre 001 y 999');
    const numero = disponibles[Math.floor(Math.random() * disponibles.length)];
    return `${prefijo}-${String(numero).padStart(3, '0')}`;
  }
  function filasProductos(consulta = '') {
    const termino = consulta.trim().toLocaleLowerCase('es');
    const encontrados = prods.filter(p =>
      [p.nombre, p.codigo].some(valor => String(valor ?? '').toLocaleLowerCase('es').includes(termino))
    );
    if (!encontrados.length) {
      return `<tr><td colspan="7" class="empty-row">${termino ? 'No se encontraron productos' : 'No hay productos registrados'}</td></tr>`;
    }
    return encontrados.map(p => `<tr><td><img class="thumb" src="${esc(p.imagen)}" alt=""></td><td><b>${esc(p.nombre)}</b><br><span class="muted">${esc(p.codigo)}</span></td><td>${CATS[p.categoria]}</td>
        <td>${cop(p.precio)}</td><td><b class="${p.stock < 1 ? 'danger-text' : p.stock <= 5 ? 'accent-text' : ''}">${estadoStock(p.stock)}</b></td><td><span class="pill ${p.activo ? 'on' : 'off'}">${p.activo ? 'Visible' : 'Oculto'}</span></td>
        <td class="acts"><button class="sm" data-edit="${p.id}">Editar</button><button class="sm danger" data-delp="${p.id}">Eliminar</button></td></tr>`).join('');
  }
  async function vProductos() {
    prods = await api('/api/admin/productos');
    $('#main').innerHTML = `<div class="head-row"><h1>Productos</h1><button class="btn btn-dark" id="newProd">+ Nuevo producto</button></div>
      <div class="product-search"><label for="productSearch">Buscar productos por nombre o código</label><input id="productSearch" type="search" placeholder="Escribe un nombre o código" aria-label="Buscar productos por nombre o código"></div>
      <div class="tbl-wrap"><table><thead><tr><th></th><th>Producto</th><th>Categoría</th><th>Precio</th><th>Disponibilidad</th><th>Estado</th><th></th></tr></thead><tbody>${filasProductos()}</tbody></table></div>`;
    $('#newProd').onclick = () => formProducto();
    $('#productSearch').addEventListener('input', e => {
      $('.tbl-wrap tbody').innerHTML = filasProductos(e.target.value);
    });
  }

  function formProducto(p) {
    const n = p || { nombre: '', codigo: siguienteCodigo('camisas'), categoria: 'camisas', descripcion: '', precio: '', precioAntes: 0, stock: 10, imagen: '', tallas: [], colores: [], caracteristicas: [], activo: true, destacado: false };
    $('#modalBox').innerHTML = `<form class="form-modal" id="pf"><h2>${p ? 'Editar' : 'Nuevo'} producto</h2><div class="form-grid">
      <div class="two"><label>Nombre<input name="nombre" required maxlength="80" value="${esc(n.nombre)}"></label><label>Código<input name="codigo" maxlength="20" value="${esc(n.codigo)}" readonly><small class="muted">Se asigna automáticamente por categoría.</small></label></div>
      <div class="two"><label>Categoría<select class="field" name="categoria">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${n.categoria === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Disponibles (cantidad)<input name="stock" type="number" min="0" required value="${n.stock}"></label></div>
      <div class="two"><label>Precio (COP)<input name="precio" type="number" min="0" step="1" required value="${n.precio}"></label><label>Precio anterior (opcional)<input name="precioAntes" type="number" min="0" value="${n.precioAntes || ''}"></label></div>
      <label>Descripción<textarea name="descripcion" rows="3" maxlength="400">${esc(n.descripcion)}</textarea></label>
      <div class="two"><label>Tallas (separadas por coma)<input name="tallas" value="${esc(n.tallas.join(', '))}" placeholder="Escribe las tallas"><span class="size-suggestion"><small class="muted" id="sizeHint"></small><button type="button" class="sm" id="useSuggestedSizes">Usar sugeridas</button></span></label><label>Colores (separados por coma)<input name="colores" value="${esc(n.colores.join(', '))}"></label></div>
      <label>Características (una por línea)<textarea name="caracteristicas" rows="3">${esc(n.caracteristicas.join('\n'))}</textarea></label>
      <label>Imagen<div class="img-row"><img id="prev" src="${esc(n.imagen)}" alt=""><div style="flex:1;display:grid;gap:6px"><input name="imagen" id="imgUrl" value="${esc(n.imagen)}" placeholder="img/archivo.jpg o subir una imagen"><input type="file" id="imgFile" accept="image/jpeg,image/png,image/webp,image/gif"></div></div></label>
      <div class="checks"><label><input type="checkbox" name="activo" ${n.activo ? 'checked' : ''}>Visible en la tienda</label><label><input type="checkbox" name="destacado" ${n.destacado ? 'checked' : ''}>Destacado</label></div>
      <div class="acts" style="justify-content:flex-end"><button type="button" class="sm" id="cancelP">Cancelar</button><button class="btn btn-dark" type="submit">Guardar</button></div></div></form>`;
    $('#modal').hidden = false;
    $('#cancelP').onclick = closeM;
    const categoryField = $('#pf [name="categoria"]');
    const codeField = $('#pf [name="codigo"]');
    const sizeField = $('#pf [name="tallas"]');
    const updateSizeSuggestion = () => {
      const suggestions = TALLAS_SUGERIDAS[categoryField.value];
      $('#sizeHint').textContent = `Sugeridas para ${CATS[categoryField.value]}: ${suggestions.join(', ')}`;
    };
    let customSizeInput = false;
    sizeField.addEventListener('input', () => { customSizeInput = true; });
    categoryField.addEventListener('change', () => {
      try {
        codeField.value = p && categoryField.value === p.categoria
          ? p.codigo
          : siguienteCodigo(categoryField.value, p && p.id);
      } catch (err) {
        toast(err.message, true);
        categoryField.value = p ? p.categoria : 'camisas';
      }
      if (!customSizeInput) sizeField.value = TALLAS_SUGERIDAS[categoryField.value].join(', ');
      updateSizeSuggestion();
    });
    $('#useSuggestedSizes').onclick = () => {
      sizeField.value = TALLAS_SUGERIDAS[categoryField.value].join(', ');
      customSizeInput = false;
    };
    updateSizeSuggestion();
    $('#imgFile').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const r = await fetch('/api/admin/upload?nombre=' + encodeURIComponent(f.name), { method: 'POST', headers: { 'X-Auth': token }, body: f });
        const d = await r.json(); if (!r.ok) throw new Error(d.error);
        $('#imgUrl').value = d.url; $('#prev').src = d.url; toast('Imagen subida');
      } catch (err) { toast(err.message, true); }
    };
    $('#pf').onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target), list = s => String(s).split(/[,\n]/).map(x => x.trim()).filter(Boolean);
      const body = { nombre: f.get('nombre'), codigo: f.get('codigo'), categoria: f.get('categoria'), descripcion: f.get('descripcion'), precio: +f.get('precio'), precioAntes: +f.get('precioAntes') || 0,
        stock: +f.get('stock'), imagen: f.get('imagen'), tallas: list(f.get('tallas')), colores: list(f.get('colores')), caracteristicas: String(f.get('caracteristicas')).split('\n').map(x => x.trim()).filter(Boolean),
        activo: f.has('activo'), destacado: f.has('destacado') };
      try {
        await api(p ? '/api/admin/productos/' + p.id : '/api/admin/productos', { method: p ? 'PUT' : 'POST', body: JSON.stringify(body) });
        closeM(); toast('Producto guardado'); show('productos');
      } catch (err) { toast(err.message, true); }
    };
  }
  const closeM = () => {
    $('#modal').hidden = true;
    $('#modalBox').classList.remove('sm');
  };
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeM(); });

  function confirmarEliminacion(mensaje, accion) {
    $('#modalBox').classList.add('sm');
    $('#modalBox').innerHTML = `<div class="form-modal confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="deleteTitle">
      <div class="confirm-icon" aria-hidden="true">!</div>
      <h2 id="deleteTitle">¿Estás seguro?</h2>
      <p>${esc(mensaje)}</p>
      <div class="confirm-actions"><button type="button" class="sm" id="cancelDelete">Cancelar</button><button type="button" class="sm danger" id="confirmDelete">Sí, eliminar</button></div>
    </div>`;
    $('#modal').hidden = false;
    $('#cancelDelete').onclick = closeM;
    $('#confirmDelete').onclick = async e => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        await accion();
        closeM();
      } catch (err) {
        button.disabled = false;
        toast(err.message, true);
      }
    };
  }

  /* --- pedidos --- */
  function abrirFiltroPeriodo() {
    $('#modalBox').classList.add('sm');
    $('#modalBox').innerHTML = `<div class="form-modal" role="dialog" aria-modal="true" aria-labelledby="periodTitle">
      <h2 id="periodTitle">Filtrar pedidos por fecha</h2>
      <div class="period-options">
        <button class="chip ${pedPeriodo === 'todos' ? 'active' : ''}" data-time="todos">Todo el historial</button>
        ${PERIODOS_PEDIDOS.map(p => `<button class="chip ${p.id === pedPeriodo ? 'active' : ''}" data-time="${p.id}">${p.label}</button>`).join('')}
      </div>
      <div class="acts" style="justify-content:flex-end;margin-top:18px"><button class="sm" id="cancelPeriod">Cancelar</button></div>
    </div>`;
    $('#modal').hidden = false;
    $('#cancelPeriod').onclick = closeM;
  }

  async function vPedidos() {
    const all = await api('/api/admin/pedidos');
    const periodo = PERIODOS_PEDIDOS.find(p => p.id === pedPeriodo);
    const ahora = new Date();
    const desde = pedPeriodo === 'todos' ? null : inicioPeriodoPedido(periodo, ahora);
    const list = all.filter(o => {
      if (pedFiltro !== 'Todos' && o.estado !== pedFiltro) return false;
      if (pedPeriodo === 'todos') return true;
      const creado = timestampPedido(o.fecha);
      return creado !== null && creado <= ahora.getTime() && creado >= desde;
    });
    const periodoActual = pedPeriodo === 'todos'
      ? 'Todo el historial'
      : PERIODOS_PEDIDOS.find(p => p.id === pedPeriodo).label;
    $('#main').innerHTML = `<div class="head-row"><h1>Pedidos</h1><button class="btn btn-outline" id="excel">Exportar a Excel (.xlsx)</button></div>
      <div class="filters"><span class="filter-label">Estado:</span>${['Todos', ...ESTADOS].map(s => `<button class="chip ${s === pedFiltro ? 'active' : ''}" data-f="${s}">${s}</button>`).join('')}</div>
      <div class="filters"><span class="filter-label">Fecha:</span><button class="chip" id="periodFilterBtn"> ${esc(periodoActual)} ▾</button></div>
      <div class="tbl-wrap"><table><thead><tr><th>Pedido</th><th>Fecha</th><th>Cliente</th><th>Total</th><th>Pago</th><th>Estado</th><th></th></tr></thead><tbody>
      ${list.length ? list.map(o => `<tr><td><b>${esc(o.id)}</b></td><td>${fecha(o.fecha)}</td><td>${esc(o.cliente.nombre)}<br><span class="muted">${esc(o.cliente.telefono)}</span></td><td><b>${cop(o.total)}</b></td><td>${esc(o.metodoPago)}</td>
        <td><select class="field" data-est="${esc(o.id)}" style="padding:6px 8px">${ESTADOS.map(s => `<option ${s === o.estado ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
        <td class="acts"><button class="sm" data-ver="${esc(o.id)}">Ver</button><button class="sm danger" data-delo="${esc(o.id)}">Eliminar</button></td></tr>`).join('') : '<tr><td colspan="7" class="empty-row">No hay pedidos</td></tr>'}
      </tbody></table></div>`;
    $('#main')._orders = all;
    $('#periodFilterBtn').onclick = abrirFiltroPeriodo;
    $('#excel').onclick = async () => {
      try { const r = await api('/api/admin/pedidos.xlsx', { raw: true }); const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'pedidos-modatrend.xlsx'; a.click(); URL.revokeObjectURL(a.href); }
      catch (err) { toast(err.message, true); }
    };
  }
  function verPedido(o) {
    $('#modalBox').innerHTML = `<div class="form-modal"><h2>Pedido ${esc(o.id)}</h2><div class="summary">
      <div class="sum"><span>Fecha</span><span>${fecha(o.fecha)}</span></div><div class="sum"><span>Estado</span><span class="pill ${esc(o.estado)}">${esc(o.estado)}</span></div>
      <div class="sum"><span>Cliente</span><span>${esc(o.cliente.nombre)}</span></div><div class="sum"><span>Teléfono</span><a href="https://wa.me/${esc(o.cliente.telefono.replace(/\D/g, ''))}" target="_blank" rel="noopener">${esc(o.cliente.telefono)}</a></div>
      ${o.cliente.email ? `<div class="sum"><span>Correo</span><span>${esc(o.cliente.email)}</span></div>` : ''}
      <div class="sum"><span>Dirección</span><span style="text-align:right">${esc(o.cliente.direccion)}, ${esc(o.cliente.ciudad)}</span></div>
      <div class="sum"><span>Pago</span><span>${esc(o.metodoPago)}</span></div>${o.notas ? `<div class="sum"><span>Notas</span><span style="text-align:right">${esc(o.notas)}</span></div>` : ''}</div>
      <div class="summary">${o.items.map(i => `<div class="sum"><span>${i.cantidad}× ${esc(i.nombre)} <span class="muted">(${esc(i.talla)} ${esc(i.color)})</span></span><span>${cop(i.precio * i.cantidad - (i.descuento || 0))}</span></div>`).join('')}
        ${o.descuento ? `<div class="sum"><span>Descuento</span><span>−${cop(o.descuento)}</span></div>` : ''}<div class="sum"><span>Envío</span><span>${o.envio ? cop(o.envio) : 'Gratis'}</span></div>
        <div class="sum total"><span>Total</span><span>${cop(o.total)}</span></div></div>
      <div class="acts" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-dark" id="okv">Cerrar</button></div></div>`;
    $('#modal').hidden = false; $('#okv').onclick = closeM;
  }

  /* --- mensajes --- */
  async function vMensajes() {
    const l = await api('/api/admin/mensajes');
    $('#main').innerHTML = `<h1>Mensajes</h1>` + (l.length ? l.map(m => `<div class="msg ${m.leido ? '' : 'new'}"><header><b>${esc(m.nombre)} · ${esc(m.contacto)}</b><span class="muted">${fecha(m.fecha)}</span></header>
      <p>${esc(m.mensaje)}</p><div class="acts"><button class="sm" data-read="${m.id}" data-v="${!m.leido}">${m.leido ? 'Marcar como no leído' : 'Marcar como leído'}</button><button class="sm danger" data-delm="${m.id}">Eliminar</button></div></div>`).join('') : '<p class="muted">No hay mensajes.</p>');
  }

  /* --- acciones --- */
  document.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    try {
      if (t.dataset.edit) return formProducto(prods.find(p => p.id == t.dataset.edit));
      if (t.dataset.delp) {
        const producto = prods.find(p => p.id == t.dataset.delp);
        const mensaje = producto ? `Vas a eliminar "${producto.nombre}". Esta acción no se puede deshacer.` : 'Esta acción no se puede deshacer.';
        return confirmarEliminacion(mensaje, async () => {
          await api('/api/admin/productos/' + t.dataset.delp, { method: 'DELETE' });
          toast('Producto eliminado');
          await show('productos');
        });
      }
      if (t.dataset.f) { pedFiltro = t.dataset.f; return show('pedidos'); }
      if (t.dataset.time) { pedPeriodo = t.dataset.time; closeM(); return show('pedidos'); }
      if (t.dataset.ver) return verPedido($('#main')._orders.find(o => o.id === t.dataset.ver));
      if (t.dataset.delo) {
        return confirmarEliminacion(`Vas a eliminar el pedido ${t.dataset.delo}. No devuelve las unidades disponibles.`, async () => {
          await api('/api/admin/pedidos/' + t.dataset.delo, { method: 'DELETE' });
          toast('Pedido eliminado');
          await show('pedidos');
        });
      }
      if (t.dataset.read) { await api('/api/admin/mensajes/' + t.dataset.read, { method: 'PUT', body: JSON.stringify({ leido: t.dataset.v === 'true' }) }); return show('mensajes'); }
      if (t.dataset.delm) {
        return confirmarEliminacion('Vas a eliminar este mensaje. Esta acción no se puede deshacer.', async () => {
          await api('/api/admin/mensajes/' + t.dataset.delm, { method: 'DELETE' });
          await show('mensajes');
        });
      }
    } catch (err) { toast(err.message, true); }
  });
  document.addEventListener('change', async e => {
    const s = e.target.closest('[data-est]'); if (!s) return;
    try { await api('/api/admin/pedidos/' + s.dataset.est, { method: 'PUT', body: JSON.stringify({ estado: s.value }) }); toast('Estado actualizado'); refreshDots(); }
    catch (err) { toast(err.message, true); show('pedidos'); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeM(); });

  if (token) start();
})();
