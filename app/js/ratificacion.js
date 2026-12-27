import * as api from './api.js';
import { solicitarCambio } from './inventario.js';
import { firmas, imprimirHoja } from './impresion.js';
import { $, esc, ESTADOS, ESTADOS_ASIGNABLES, opciones, pedir, intentar, avisar, hoy } from './ui.js';

// Ratificación de inventarios. La Coordinación la abre con fecha límite; la unidad revisa área por área, corrige solo lo
// que no coincide y ratifica; al terminar se emite la constancia con una copia fija. La región consulta el avance.
// Todo se escribe por funciones de la base, que vuelve a revisar cada permiso.
const SITUACIONES = { sin_abrir: 'Sin abrir', sin_empezar: 'Sin empezar', en_proceso: 'En proceso', vencida: 'Vencida', ratificada: 'Ratificada' };
const RESOLUCIONES = { eliminado: 'Eliminado del inventario', localizado: 'Sí se localizó' };
const SIN_AREA = 'Sin área asignada';
const num = (n) => Number(n || 0).toLocaleString('es-MX');
const pct = (a, b) => (b ? Math.floor((a / b) * 100) : 0);
const fechaDia = (v) => v ? new Date(v + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fechaHora = (v) => v ? new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const corto = (t, n = 110) => { const v = String(t ?? '').trim(); return v.length > n ? v.slice(0, n - 1) + '…' : v; };
const etiqueta = (clase, texto) => `<span class="etiqueta rat-${clase}">${esc(texto)}</span>`;
const cifras = (lista) => `<div class="cifras">${lista.map(([t, v, alerta]) =>
  `<div class="cifra${alerta ? ' alerta' : ''}"><span class="sutil">${esc(t)}</span><strong>${esc(v)}</strong></div>`).join('')}</div>`;
const sumar = (filas, k) => filas.reduce((s, f) => s + (f[k] || 0), 0);
const marcaModelo = (e) => [e.marca, e.modelo].filter(Boolean).join(' · ');

export function situacion(r) {
  if (!r.id) return 'sin_abrir';
  if (r.estado === 'ratificada') return 'ratificada';
  if (r.fecha_limite < hoy()) return 'vencida';
  return r.ultimo_movimiento ? 'en_proceso' : 'sin_empezar';
}

// ---------- Constancia ----------
// Se arma con la copia guardada al ratificar, nunca con el inventario actual.
async function datosConstancia(id) {
  const [r, filas, todosFaltantes] = await intentar(() => Promise.all([api.ratificacion(id), api.equiposRatificacion(id), api.faltantesRatificacion(id)]));
  const equipos = filas.filter(f => f.copia).map(f => ({ ...f.copia, resultado: f.resultado, nota: f.nota }))
    .sort((a, b) => (a.area ?? '￿').localeCompare(b.area ?? '￿', 'es') || a.folio.localeCompare(b.folio));
  const enCopia = new Set(equipos.map(e => e.folio));
  // Solo lo que faltaba el día de la constancia: ni lo ya dado de alta entonces ni lo descartado antes.
  const faltantes = todosFaltantes.filter(f => !(f.folio_alta && enCopia.has(f.folio_alta)) && !(f.descartado_en && f.descartado_en <= r.ratificada_en));
  return { r, equipos, faltantes };
}

async function imprimirConstancia(ctx, id) {
  const { r, equipos, faltantes } = await datosConstancia(id);
  const areas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  const unidad = ctx.unidades.find(u => u.clues === r.clues)?.nombre ?? r.clues;
  const porArea = new Map();
  for (const e of equipos) {
    const a = porArea.get(e.area ?? SIN_AREA) ?? { equipos: 0, no_localizados: 0 };
    a.equipos++; if (e.resultado === 'no_localizado') a.no_localizados++;
    porArea.set(e.area ?? SIN_AREA, a);
  }
  const noLocalizados = equipos.filter(e => e.resultado === 'no_localizado');
  const fila = (e, extra) => `<tr><td>${esc(e.folio)}</td><td>${esc(corto(e.nombre))}<br><span class="sutil">${esc(corto(marcaModelo(e), 70))}</span></td>
    <td>${esc(corto(e.serie, 40)) || '—'}</td><td>${esc(corto(e.num_inventario, 40)) || '—'}</td><td>${extra}</td></tr>`;
  const cuerpo = `
    ${r.estado === 'sustituida' ? '<p><strong>Constancia sustituida.</strong> La Coordinación reabrió esta ratificación; consulte la más reciente.</p>' : ''}
    <dl class="datos"><dt>Folio</dt><dd>${esc(r.folio)}</dd><dt>Unidad</dt><dd>${esc(unidad)} (${esc(r.clues)})</dd><dt>Periodo</dt><dd>${esc(r.periodo)}</dd>
      <dt>Ratificó</dt><dd>${esc(r.ratificada_por_nombre)}, ${esc(fechaHora(r.ratificada_en))}</dd></dl>
    <p>La unidad revisó su inventario de equipo médico y ratifica los ${num(r.total_equipos)} equipos registrados: ${num(r.total_confirmados)} confirmados
      y ${num(r.total_no_localizados)} no localizado(s). Además reporta ${num(r.total_faltantes)} equipo(s) que no estaban en la lista.</p>
    <h3>Por área</h3><table class="historial"><thead><tr><th>Área</th><th class="num">Equipos</th><th class="num">Confirmados</th><th class="num">No localizados</th></tr></thead>
      <tbody>${[...porArea].map(([a, v]) => `<tr><td>${esc(a)}</td><td class="num">${num(v.equipos)}</td><td class="num">${num(v.equipos - v.no_localizados)}</td><td class="num">${num(v.no_localizados)}</td></tr>`).join('')}</tbody></table>
    ${noLocalizados.length ? `<h3>Equipos no localizados</h3><table class="historial"><thead><tr><th>Folio</th><th>Equipo</th><th>Serie</th><th>Inventario</th><th>Área y nota</th></tr></thead>
      <tbody>${noLocalizados.map(e => fila(e, `${esc(e.area ?? SIN_AREA)}${e.nota ? `<br>${esc(e.nota)}` : ''}`)).join('')}</tbody></table>` : ''}
    ${faltantes.length ? `<h3>Equipos que no estaban en la lista</h3><table class="historial"><thead><tr><th>Equipo</th><th>Serie</th><th>Área</th><th>Estado</th></tr></thead>
      <tbody>${faltantes.map(f => `<tr><td>${esc(f.nombre)}<br><span class="sutil">${esc(marcaModelo(f))}</span></td><td>${esc(f.serie) || '—'}</td><td>${esc(areas[f.area_id] ?? SIN_AREA)}</td><td>${esc(ESTADOS[f.estado])}</td></tr>`).join('')}</tbody></table>` : ''}
    ${firmas([[r.ratificada_por_nombre, 'Ratificó por la unidad'], [r.director, 'Director o responsable de la unidad'], ['', 'Recibió, Coordinación Estatal']])}
    <h3 class="anexo">Anexo: inventario ratificado</h3><table class="historial"><thead><tr><th>Folio</th><th>Equipo</th><th>Serie</th><th>Inventario</th><th>Área y estado</th></tr></thead>
      <tbody>${equipos.map(e => fila(e, `${esc(e.area ?? SIN_AREA)}<br>${esc(e.resultado === 'no_localizado' ? 'No localizado' : ESTADOS[e.estado])}${e.prestado_a ? `<br>Prestado a ${esc(e.prestado_a)}` : ''}`)).join('')}</tbody></table>`;
  imprimirHoja('Constancia de ratificación de inventario', `constancia_${r.folio}_${r.clues}`, cuerpo, [`${unidad} · ${r.folio}`]);
}

async function excelConstancia(ctx, id) {
  const { r, equipos, faltantes } = await datosConstancia(id);
  const areas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  api.descargarLibro([
    { nombre: 'Inventario ratificado', filas: equipos.map(e => ({ Folio: e.folio, Equipo: e.nombre, 'Clave CNIS': e.cnis_clave, Marca: e.marca, Modelo: e.modelo, Serie: e.serie,
      Inventario: e.num_inventario, Área: e.area ?? SIN_AREA, Estado: ESTADOS[e.estado], Resultado: e.resultado === 'no_localizado' ? 'No localizado' : 'Confirmado',
      'Prestado a': e.prestado_a ?? '', Nota: e.nota ?? '' })) },
    { nombre: 'Faltaban en la lista', filas: faltantes.map(f => ({ Equipo: f.nombre, Marca: f.marca, Modelo: f.modelo, Serie: f.serie, Inventario: f.num_inventario,
      Área: areas[f.area_id] ?? SIN_AREA, Estado: ESTADOS[f.estado], Nota: f.nota ?? '' })) },
  ], `ratificacion_${r.folio}_${r.clues}.xlsx`);
}

const botonesConstancia = (id) => `<button type="button" data-accion="constancia" data-id="${id}">Imprimir constancia</button>
  <button type="button" data-accion="excel-constancia" data-id="${id}" class="secundario">Excel de la constancia</button>`;
function accionConstancia(ctx, boton) {
  const id = Number(boton.dataset.id);
  if (boton.dataset.accion === 'constancia') { imprimirConstancia(ctx, id).catch(() => {}); return true; }
  if (boton.dataset.accion === 'excel-constancia') { excelConstancia(ctx, id).catch(() => {}); return true; }
  return false;
}
async function anteriores(clues, actual) {
  const lista = (await intentar(() => api.constancias(clues))).filter(c => c.id !== actual);
  return !lista.length ? '' : `<h3>Constancias anteriores</h3><div class="a-lo-ancho"><table><thead><tr><th>Folio</th><th>Periodo</th><th>Ratificada</th><th class="num">Equipos</th><th></th></tr></thead><tbody>${
    lista.map(c => `<tr><td>${esc(c.folio)}</td><td>${esc(c.periodo)}</td><td>${esc(fechaHora(c.ratificada_en))}</td><td class="num">${num(c.total_equipos)}</td>
      <td><div class="acciones">${c.estado === 'sustituida' ? etiqueta('sin_empezar', 'Sustituida') : ''}<button type="button" class="secundario" data-accion="constancia" data-id="${c.id}">Imprimir</button></div></td></tr>`).join('')}</tbody></table></div>`;
}

export async function montarRatificacion(raiz, ctx) {
  return ctx.perfil.nivel === 'unidad' ? vistaUnidad(raiz, ctx) : vistaGeneral(raiz, ctx);
}

// ---------- Unidad ----------
async function vistaUnidad(raiz, ctx) {
  const mapaAreas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  const [r] = await intentar(() => api.resumenRatificaciones());
  if (!r?.id) {
    raiz.innerHTML = `<h2>Ratificación del inventario</h2><p class="sutil">No hay una ratificación abierta para su unidad. Cuando la Coordinación la abra, aquí aparecerán sus áreas.</p>${r ? await anteriores(r.clues) : ''}`;
    raiz.onclick = (ev) => { if (ev.target.dataset.accion) accionConstancia(ctx, ev.target); };
    return;
  }
  if (r.estado === 'ratificada') {
    raiz.innerHTML = `<h2>Ratificación del inventario ${esc(r.periodo)}</h2>
      <p>${etiqueta('ratificada', 'Ratificada')} Folio <strong>${esc(r.folio)}</strong>. Ratificó ${esc(r.ratificada_por_nombre)} el ${esc(fechaHora(r.ratificada_en))}.</p>
      <p class="sutil">Imprima la constancia para que la firme el director. Si algo quedó mal, pida a la Coordinación que la reabra.</p>
      <div class="acciones">${botonesConstancia(r.id)}</div>${await anteriores(r.clues, r.id)}`;
    raiz.onclick = (ev) => { if (ev.target.dataset.accion) accionConstancia(ctx, ev.target); };
    return;
  }

  async function pintarAreas() {
    const [areas, faltantes] = await intentar(() => Promise.all([api.avanceRatificacion(r.id), api.faltantesRatificacion(r.id)]));
    const listas = areas.filter(a => a.ratificada), vigentes = faltantes.filter(f => !f.descartado_en);
    const completo = areas.length > 0 && listas.length === areas.length;
    const equipos = sumar(areas, 'equipos');
    raiz.innerHTML = `
      <div class="linea-titulo"><h2>Ratificación del inventario ${esc(r.periodo)}</h2>${etiqueta(r.fecha_limite < hoy() ? 'vencida' : 'en_proceso',
        `${r.fecha_limite < hoy() ? 'Venció el' : 'Fecha límite:'} ${fechaDia(r.fecha_limite)}`)}</div>
      ${cifras([['Áreas ratificadas', `${listas.length} de ${areas.length}`], ['Equipos revisados', `${num(equipos - sumar(areas, 'pendientes'))} de ${num(equipos)}`],
        ['Por verificar', num(sumar(areas, 'por_verificar'))], ['No localizados', num(sumar(areas, 'no_localizados'))], ['Faltaban en la lista', num(vigentes.length)]])}
      <div class="a-lo-ancho"><table id="tabla-areas"><thead><tr><th>Área</th><th class="num">Equipos</th><th class="num">Por verificar</th><th>Situación</th><th>Ratificó</th><th></th></tr></thead><tbody>${
        areas.map(a => {
          const nuevos = a.ratificada_en && !a.ratificada;
          const sit = a.ratificada ? ['ratificada', 'Ratificada'] : nuevos ? ['en_proceso', `${a.pendientes} equipo(s) por revisar`] : a.no_localizados ? ['en_proceso', 'En revisión'] : ['sin_empezar', 'Por revisar'];
          return `<tr data-area="${a.area_id}"><td>${esc(a.area ?? SIN_AREA)}</td><td class="num">${num(a.equipos)}</td><td class="num">${a.por_verificar || ''}</td>
            <td>${etiqueta(...sit)}</td><td>${a.ratificada ? `${esc(a.ratificada_por_nombre)}, ${esc(fechaHora(a.ratificada_en))}` : ''}</td>
            <td><div class="acciones"><button type="button" data-accion="area" class="${a.ratificada ? 'secundario' : ''}">${a.ratificada ? 'Ver' : 'Revisar'}</button></div></td></tr>`;
        }).join('')}</tbody></table></div>
      ${vigentes.length ? `<h3>Equipos que faltaban en la lista</h3><div class="a-lo-ancho"><table id="tabla-faltantes"><thead><tr><th>Equipo</th><th>Serie</th><th>Área</th><th>Situación</th><th></th></tr></thead><tbody>${
        vigentes.map(f => `<tr><td class="equipo">${esc(f.nombre)}<br><span class="sutil">${esc(marcaModelo(f))}</span></td><td>${esc(f.serie) || '—'}</td><td>${esc(mapaAreas[f.area_id] ?? SIN_AREA)}</td>
          <td>${f.folio_alta ? etiqueta('ratificada', `Alta ${f.folio_alta}`) : etiqueta('en_proceso', 'Lo dará de alta la Coordinación')}</td>
          <td>${f.folio_alta ? '' : `<button type="button" class="secundario" data-accion="retirar" data-id="${f.id}">Retirar</button>`}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="pie-ratificar"><button type="button" data-accion="ratificar-todo"${completo ? '' : ' disabled'}>Ratificar inventario completo</button>
        <span class="sutil">${completo ? 'Todas las áreas están listas. Se emitirá la constancia con folio.' : `Se activa cuando las ${areas.length} áreas estén ratificadas. Emite la constancia con folio para firma del director.`}</span></div>
      ${await anteriores(r.clues, r.id)}`;
    raiz.onchange = null; raiz.oninput = null;
    raiz.onclick = async (ev) => {
      const b = ev.target, accion = b.dataset.accion;
      if (!accion || accionConstancia(ctx, b)) return;
      if (accion === 'area') { const id = Number(b.closest('tr').dataset.area); return pintarArea(areas.find(a => a.area_id === id)); }
      if (accion === 'retirar') { await intentar(() => api.retirarFaltante(Number(b.dataset.id)), 'Reporte retirado'); return pintarAreas(); }
      if (accion === 'ratificar-todo') {
        const d = await pedir('Ratificar inventario completo', `
          <p>Se ratifican ${num(equipos)} equipos de ${areas.length} área(s); ${num(sumar(areas, 'no_localizados'))} no localizado(s). Después ya no podrá modificarla.</p>
          <label>Director o responsable de la unidad <input name="director" required placeholder="Nombre completo, para la firma"></label>
          <label class="opcion"><input type="checkbox" name="confirmo" required> La unidad revisó su inventario y la información es correcta</label>`, 'Ratificar inventario');
        if (!d) return;
        const folio = await intentar(() => api.ratificarInventario(r.id, d.director));
        avisar(`Inventario ratificado. Constancia ${folio}`);
        await vistaUnidad(raiz, ctx);
      }
    };
  }

  async function pintarArea(area) {
    const nombre = area.area ?? SIN_AREA;
    let equipos, marcas, cambios, prestados, info = area;
    async function cargar() {
      const [avance, eqs, filas, solicitudes, prestamos] = await intentar(() => Promise.all([
        api.avanceRatificacion(r.id), api.todosLosEquipos({ clues: r.clues, ...(area.area_id ? { area_id: area.area_id } : { sin_area: true }) }),
        api.equiposRatificacion(r.id), api.listarSolicitudes(), api.listarPrestamos()]));
      info = avance.find(a => a.area_id === area.area_id);
      equipos = eqs;
      marcas = Object.fromEntries(filas.map(f => [f.equipo_id, f]));
      cambios = new Set(solicitudes.map(s => s.equipo_id));
      const nombres = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
      prestados = Object.fromEntries(prestamos.filter(p => p.clues_origen === r.clues).map(p => [p.equipo_id, nombres[p.clues_destino] ?? p.clues_destino]));
    }
    await cargar();
    if (!info) return pintarAreas();
    let q = '', soloPorVerificar = false;
    const noEsta = (e) => marcas[e.id]?.resultado === 'no_localizado';
    const porVerificar = () => equipos.filter(e => e.estado === 'por_verificar' && !noEsta(e)).length;

    raiz.innerHTML = `
      <div class="linea-titulo"><button type="button" data-accion="volver" class="secundario">← Áreas</button><h2>${esc(nombre)}</h2><span id="r-conteo" class="sutil"></span>
        <span class="a-la-derecha"><button type="button" data-accion="imprimir" class="secundario">Imprimir lista para el recorrido</button>
        ${info.ratificada ? '' : '<button type="button" data-accion="falta" class="secundario">Falta un equipo en la lista</button>'}</span></div>
      <p class="sutil">${info.ratificada ? `Área ratificada por ${esc(info.ratificada_por_nombre)} el ${esc(fechaHora(info.ratificada_en))}. Para cambiar algo, reábrala.`
        : 'Corrija solo lo que no coincide; los cambios se guardan al momento y puede continuar otro día. Al ratificar, los demás equipos quedan confirmados tal como aparecen.'}</p>
      <div class="filtros"><label>Buscar <input id="r-buscar" type="search" placeholder="Folio, equipo, marca, serie…"></label>
        ${porVerificar() ? '<label class="opcion"><input id="r-pv" type="checkbox"> Solo por verificar</label>' : ''}</div>
      <div class="desplazable"><table id="tabla-rat" class="compacta"></table></div>
      <div class="pie-ratificar" id="r-pie"></div>`;

    const pintarPie = () => {
      const n = porVerificar(), nl = equipos.filter(noEsta).length;
      $('#r-conteo', raiz).textContent = `${num(equipos.length)} equipo(s)${n ? ` · ${n} por verificar` : ''}${nl ? ` · ${nl} no localizado(s)` : ''}`;
      $('#r-pie', raiz).innerHTML = info.ratificada ? '<button type="button" data-accion="reabrir" class="secundario">Reabrir área</button>' :
        `<button type="button" data-accion="ratificar"${n ? ' disabled' : ''}>Ratificar área</button>
         ${info.ratificada_en ? '<button type="button" data-accion="reabrir" class="secundario">Reabrir área</button>' : ''}
         <span class="sutil">${n ? `Falta el estado de ${n} equipo(s) «Por verificar»: elíjalo, o marque «No está».` : 'Revise la lista completa antes de ratificar.'}</span>`;
    };
    const pintarTabla = () => {
      const t = q.toLowerCase();
      const vista = equipos.filter(e => (!soloPorVerificar || (e.estado === 'por_verificar' && !noEsta(e)))
        && (!t || [e.folio, e.nombre_original, e.cat_cnis?.nombre, e.marca, e.modelo, e.serie, e.num_inventario].some(v => String(v ?? '').toLowerCase().includes(t))));
      $('#tabla-rat', raiz).innerHTML = !vista.length ? '<tbody><tr><td class="sutil">No hay equipos con ese filtro.</td></tr></tbody>' :
        `<thead><tr>${[['folio', 'Folio'], ['equipo', 'Equipo'], ['serie', 'Serie / Inventario'], ['area', 'Área'], ['estado', 'Estado'], ['botones', '']].map(([c, h]) => `<th class="c-${c}">${h}</th>`).join('')}</tr></thead><tbody>` +
        vista.map(e => {
          const nom = e.cat_cnis?.nombre || e.nombre_original, mm = marcaModelo(e), falta = noEsta(e), editable = !info.ratificada && !falta;
          return `<tr data-id="${e.id}" class="${falta ? 'no-localizado' : ''}"><td class="c-folio">${esc(e.folio)}</td>
            <td class="c-equipo"><div class="dos-renglones" title="${esc(nom)}">${esc(nom)}</div><div class="segundo"><span class="recorte" title="${esc(mm)}">${esc(mm)}</span></div>
              ${prestados[e.id] ? `<div class="recorte"><span class="etiqueta">Prestado a ${esc(prestados[e.id])}</span></div>` : ''}
              ${cambios.has(e.id) ? `<div>${etiqueta('en_proceso', 'Cambio solicitado')}</div>` : ''}</td>
            <td class="c-serie">${e.serie ? `<div class="recorte" title="Serie: ${esc(e.serie)}">${esc(e.serie)}</div>` : '<div class="sutil">Sin serie</div>'}
              ${e.num_inventario ? `<div class="recorte segundo" title="Inventario: ${esc(e.num_inventario)}">Inv. ${esc(e.num_inventario)}</div>` : ''}</td>
            <td class="c-area">${editable ? `<select data-campo="area_id" aria-label="Área">${opciones(mapaAreas, e.area_id, SIN_AREA)}</select>` : esc(nombre)}</td>
            <td class="c-estado">${editable ? `<select data-campo="estado" aria-label="Estado"${e.estado === 'por_verificar' ? ' class="por-verificar"' : ''}>${e.estado === 'por_verificar' ? opciones(ESTADOS_ASIGNABLES, '', 'Por verificar') : opciones(ESTADOS_ASIGNABLES, e.estado)}</select>` : esc(ESTADOS[e.estado])}</td>
            <td class="c-botones"><div class="acciones">${falta ? etiqueta('vencida', 'No localizado') + (info.ratificada ? '' : '<button type="button" data-accion="deshacer" class="secundario">Deshacer</button>')
              : info.ratificada ? '' : '<button type="button" data-accion="no-esta" class="secundario">No está</button><button type="button" data-accion="cambio" class="secundario">Solicitar cambio</button>'}</div></td></tr>`;
        }).join('') + '</tbody>';
    };
    const pintar = () => { pintarPie(); pintarTabla(); };
    pintar();

    raiz.oninput = (ev) => { if (ev.target.id === 'r-buscar') { q = ev.target.value.trim(); pintarTabla(); } };
    raiz.onchange = async (ev) => {
      if (ev.target.id === 'r-pv') { soloPorVerificar = ev.target.checked; return pintarTabla(); }
      const campo = ev.target.dataset.campo; if (!campo || (campo === 'estado' && !ev.target.value)) return;
      const eq = equipos.find(e => e.id === Number(ev.target.closest('tr').dataset.id));
      const valor = campo === 'area_id' ? (ev.target.value ? Number(ev.target.value) : null) : ev.target.value;
      try { await intentar(() => api.actualizarEquipo(eq.id, { [campo]: valor })); } catch { return pintarTabla(); }
      if (campo === 'area_id') {
        equipos = equipos.filter(e => e !== eq);
        avisar(`${eq.folio} pasó a ${mapaAreas[valor] ?? SIN_AREA}; revíselo ahí`);
        if (!equipos.length) return pintarAreas();
      } else { eq.estado = valor; avisar('Cambio guardado'); }
      pintar();
    };
    raiz.onclick = async (ev) => {
      const b = ev.target, accion = b.dataset.accion; if (!accion) return;
      const eq = b.closest('tr') && equipos.find(e => e.id === Number(b.closest('tr').dataset.id));
      if (accion === 'volver') return pintarAreas();
      if (accion === 'imprimir') return imprimirLista(ctx, r, nombre, equipos);
      if (accion === 'cambio') { if (await solicitarCambio(eq)) { cambios.add(eq.id); pintarTabla(); } return; }
      if (accion === 'no-esta') {
        const d = await pedir(`No está · ${eq.folio}`, `<p class="sutil">El equipo no se elimina: queda como no localizado hasta que la Coordinación lo resuelva. Si está en otra área, mejor cambie el área.</p>
          <label>Nota <textarea name="nota" placeholder="Qué se sabe del equipo (opcional)"></textarea></label>`, 'Marcar como no localizado');
        if (!d) return;
        await intentar(() => api.marcarNoLocalizado(r.id, eq.id, true, d.nota), 'Marcado como no localizado');
        marcas[eq.id] = { equipo_id: eq.id, resultado: 'no_localizado', nota: d.nota };
        return pintar();
      }
      if (accion === 'deshacer') {
        await intentar(() => api.marcarNoLocalizado(r.id, eq.id, false, null), 'Listo');
        delete marcas[eq.id];
        return pintar();
      }
      if (accion === 'falta') {
        const altas = ctx.unidadPropia?.puede_dar_altas;
        const d = await pedir('Falta un equipo en la lista', `
          <p class="sutil">${altas ? 'Se dará de alta en el inventario de su unidad.' : 'La Coordinación lo revisará y lo dará de alta.'}</p>
          <label>Nombre del equipo <input name="nombre" required></label>
          <label>Marca <input name="marca"></label><label>Modelo <input name="modelo"></label>
          <label>Número de serie <input name="serie"></label><label>Número de inventario <input name="num_inventario"></label>
          <label>Área <select name="area_id">${opciones(mapaAreas, area.area_id || '', SIN_AREA)}</select></label>
          <label>Estado <select name="estado">${opciones(ESTADOS_ASIGNABLES, 'funcional')}</select></label>
          <label>Nota <textarea name="nota"></textarea></label>`, altas ? 'Dar de alta' : 'Reportar');
        if (!d) return;
        const folio = await intentar(() => api.reportarFaltante(r.id, d));
        avisar(folio ? `Equipo dado de alta con folio ${folio}` : 'Reportado; lo verá la Coordinación');
        if (folio) { await cargar(); pintar(); }
        return;
      }
      if (accion === 'ratificar') {
        const nl = equipos.filter(noEsta).length;
        const d = await pedir(`Ratificar ${nombre}`, `<p>Se confirman ${num(equipos.length - nl)} equipo(s) tal como aparecen${nl ? ` y ${nl} queda(n) como no localizado(s)` : ''}.</p>
          <label class="opcion"><input type="checkbox" name="confirmo" required> Revisé la lista completa de esta área</label>`, 'Ratificar área');
        if (!d) return;
        try { await intentar(() => api.ratificarArea(r.id, area.area_id, equipos.map(e => e.id)), `${nombre}: área ratificada`); }
        catch { await cargar(); return info ? pintar() : pintarAreas(); }
        return pintarAreas();
      }
      if (accion === 'reabrir') { await intentar(() => api.reabrirArea(r.id, area.area_id), 'Área reabierta'); return pintarArea(area); }
    };
  }
  await pintarAreas();
}

// Hoja para recorrer el área con papel y pluma.
function imprimirLista(ctx, r, nombre, equipos) {
  imprimirHoja('Lista para el recorrido', `recorrido_${r.folio}_${nombre}`, `
    <h2>${esc(nombre)}</h2><p>${num(equipos.length)} equipo(s). Marque si está y anote lo que no coincide.</p>
    <table class="historial"><thead><tr><th>Está</th><th>No está</th><th>Folio</th><th>Equipo</th><th>Serie</th><th>Inventario</th><th>Estado</th><th>Correcciones</th></tr></thead><tbody>${
      equipos.map(e => `<tr><td>☐</td><td>☐</td><td>${esc(e.folio)}</td><td>${esc(corto(e.cat_cnis?.nombre || e.nombre_original, 80))}<br><span class="sutil">${esc(corto(marcaModelo(e), 60))}</span></td>
        <td>${esc(corto(e.serie, 30)) || '—'}</td><td>${esc(corto(e.num_inventario, 30)) || '—'}</td><td>${esc(ESTADOS[e.estado])}</td><td class="para-escribir"></td></tr>`).join('')}</tbody></table>
    <h3>Equipos que no están en la lista</h3><table class="historial"><thead><tr><th>Equipo</th><th>Marca y modelo</th><th>Serie</th><th>Inventario</th><th>Estado</th></tr></thead><tbody>${'<tr class="renglon-vacio"><td></td><td></td><td></td><td></td><td></td></tr>'.repeat(5)}</tbody></table>`,
  [`${ctx.unidadPropia?.nombre ?? r.unidad} · Ratificación ${r.periodo}`]);
}

// ---------- Región y Coordinación ----------
async function vistaGeneral(raiz, ctx) {
  let filas = [];
  const oficinas = Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre]));
  raiz.innerHTML = `
    <div class="linea-titulo"><h2>Ratificación de inventarios</h2><span class="a-la-derecha">${ctx.central ? '<button type="button" data-accion="abrir">Abrir ratificación</button>' : ''}
      <button type="button" data-accion="excel" class="secundario">Descargar Excel</button></span></div>
    <div id="r-cifras"></div>
    <div class="filtros">${ctx.central ? `<label>Región <select id="r-oficina">${opciones(oficinas, '', 'Todas')}</select></label>` : ''}
      <label>Situación <select id="r-situacion">${opciones(SITUACIONES, '', 'Todas')}</select></label>
      <label>Buscar <input id="r-texto" type="search" placeholder="Unidad o CLUES"></label></div>
    <div class="a-lo-ancho"><table id="tabla-ratificaciones"></table></div>`;
  const visibles = () => {
    const o = $('#r-oficina', raiz)?.value, s = $('#r-situacion', raiz).value, t = $('#r-texto', raiz).value.trim().toLowerCase();
    return filas.filter(f => (!o || String(f.oficina_id) === o) && (!s || situacion(f) === s) && (!t || `${f.unidad} ${f.clues}`.toLowerCase().includes(t)));
  };
  const pintar = () => {
    const v = visibles(), abiertas = v.filter(f => f.id);
    $('#r-cifras', raiz).innerHTML = cifras([['Unidades ratificadas', `${v.filter(f => f.estado === 'ratificada').length} de ${v.length}`],
      ['Equipos revisados', `${num(sumar(abiertas, 'revisados'))} de ${num(sumar(v, 'equipos'))}`],
      ['No localizados por resolver', num(sumar(v, 'no_localizados'))], ['Faltantes por dar de alta', num(sumar(v, 'faltantes'))],
      ['Unidades sin usuario', num(v.filter(f => !f.usuarios).length), v.some(f => !f.usuarios)]]);
    $('#tabla-ratificaciones', raiz).innerHTML = !v.length ? '<tbody><tr><td class="sutil">No hay unidades con ese filtro.</td></tr></tbody>' :
      '<thead><tr><th>Unidad</th><th>Región</th><th class="num">Equipos</th><th>Avance</th><th class="num">No localizados</th><th class="num">Faltantes</th><th>Situación</th><th>Fecha límite</th><th></th></tr></thead><tbody>' +
      v.map(f => {
        const s = situacion(f), p = f.id ? pct(f.revisados, f.equipos) : 0;
        return `<tr data-clues="${esc(f.clues)}"><td class="equipo">${esc(f.unidad)}${f.usuarios ? '' : `<br>${etiqueta('vencida', 'Sin usuario')}`}</td><td>${esc(f.oficina)}</td><td class="num">${num(f.equipos)}</td>
          <td>${f.id ? `<span class="avance-barra"><progress max="100" value="${p}" aria-label="Avance de ${esc(f.unidad)}"></progress> ${p}%</span>` : ''}</td>
          <td class="num">${f.no_localizados || ''}</td><td class="num">${f.faltantes || ''}</td><td>${etiqueta(s, SITUACIONES[s])}</td><td>${esc(fechaDia(f.fecha_limite))}</td>
          <td>${f.id ? '<button type="button" data-accion="ver" class="secundario">Ver</button>' : ''}</td></tr>`;
      }).join('') + '</tbody>';
  };
  raiz.oninput = (ev) => { if (ev.target.closest('.filtros')) pintar(); };
  raiz.onchange = null;
  raiz.onclick = async (ev) => {
    const accion = ev.target.dataset.accion;
    if (accion === 'ver') return vistaDetalle(raiz, ctx, filas.find(f => f.clues === ev.target.closest('tr').dataset.clues));
    if (accion === 'abrir' && await abrir(filas)) { filas = await intentar(() => api.resumenRatificaciones()); pintar(); }
    if (accion === 'excel') api.descargarExcel(visibles().map(f => ({ CLUES: f.clues, Unidad: f.unidad, Región: f.oficina, Equipos: f.equipos,
      Revisados: f.id ? f.revisados : 0, 'Avance %': f.id ? pct(f.revisados, f.equipos) : 0, 'No localizados por resolver': f.no_localizados, 'Faltantes por dar de alta': f.faltantes,
      Situación: SITUACIONES[situacion(f)], Periodo: f.periodo ?? '', 'Fecha límite': f.fecha_limite ?? '', Constancia: f.estado === 'ratificada' ? f.folio : '',
      Ratificó: f.ratificada_por_nombre ?? '', 'Ratificada el': fechaHora(f.ratificada_en), 'Usuarios activos': f.usuarios })), `ratificacion_${hoy()}.xlsx`, 'Ratificación');
  };
  filas = await intentar(() => api.resumenRatificaciones());
  pintar();
}

async function abrir(filas) {
  const libres = filas.filter(f => f.estado !== 'abierta');
  if (!libres.length) { avisar('Todas las unidades ya tienen la ratificación abierta'); return false; }
  const nota = (f) => [!f.usuarios && 'sin usuario', f.estado === 'ratificada' && `ya ratificó ${f.periodo}`].filter(Boolean).join(', ');
  const d = await pedir('Abrir ratificación', `
    <label>Periodo <input name="periodo" required value="${hoy().slice(0, 4)}"></label>
    <label>Fecha límite <input name="fecha" type="date" required min="${hoy()}"></label>
    <fieldset><legend>Unidades</legend>
      <label class="opcion"><input type="checkbox" id="r-todas"> Todas las que aún no ratifican</label>
      <div class="lista-unidades">${libres.map(f => `<label class="opcion"><input type="checkbox" name="u_${esc(f.clues)}"${f.estado === 'ratificada' ? '' : ' data-pendiente'}>
        <span>${esc(f.unidad)}${nota(f) ? ` <span class="sutil">(${esc(nota(f))})</span>` : ''}</span></label>`).join('')}</div></fieldset>
    <p class="sutil">Las unidades sin usuario pueden abrirse, pero nadie podrá ratificarlas hasta que se invite a alguien en Administración.</p>`, 'Abrir', (dlg) => {
    $('#r-todas', dlg).onchange = (ev) => dlg.querySelectorAll('[data-pendiente]').forEach(c => { c.checked = ev.target.checked; });
  });
  if (!d) return false;
  const clues = Object.keys(d).filter(k => k.startsWith('u_')).map(k => k.slice(2));
  if (!clues.length) { avisar('Elija al menos una unidad'); return false; }
  const x = await intentar(() => api.abrirRatificacion(clues, d.periodo, d.fecha));
  avisar(`Ratificación abierta en ${x.abiertas} unidad(es)${x.omitidas ? `; ${x.omitidas} omitida(s)` : ''}`);
  return true;
}

async function vistaDetalle(raiz, ctx, f) {
  const mapaAreas = Object.fromEntries(ctx.areas.map(a => [a.id, a.nombre]));
  const terminada = f.estado === 'ratificada';
  const [areas, marcas, faltantes] = await intentar(() => Promise.all([terminada ? [] : api.avanceRatificacion(f.id), api.equiposRatificacion(f.id, 'no_localizado'), api.faltantesRatificacion(f.id)]));
  // En la constancia el equipo se lee de la copia; en una ratificación abierta, del inventario.
  const nl = marcas.map(m => ({ ...m, e: m.copia ?? { folio: m.equipos?.folio, nombre: m.equipos?.nombre_original, marca: m.equipos?.marca, modelo: m.equipos?.modelo, serie: m.equipos?.serie, area: mapaAreas[m.equipos?.area_id] } }));
  const vigentes = faltantes.filter(x => x.resolucion_nota !== 'Retirado por la unidad');
  const s = situacion(f);
  raiz.innerHTML = `
    <div class="linea-titulo"><button type="button" data-accion="volver" class="secundario">← Unidades</button><h2>${esc(f.unidad)}</h2>${etiqueta(s, SITUACIONES[s])}
      <span class="sutil">${esc(f.folio)} · ${esc(f.periodo)} · Fecha límite: ${esc(fechaDia(f.fecha_limite))}</span></div>
    <div class="acciones">${terminada ? botonesConstancia(f.id) : ''}${!ctx.central ? '' : terminada ? '<button type="button" data-accion="reabrir" class="secundario">Reabrir</button>'
      : '<button type="button" data-accion="fecha" class="secundario">Cambiar fecha límite</button><button type="button" data-accion="cancelar" class="peligro">Cancelar ratificación</button>'}</div>
    ${terminada ? `<p>Ratificó ${esc(f.ratificada_por_nombre)} el ${esc(fechaHora(f.ratificada_en))}: ${num(f.equipos)} equipos.</p>` : `
    <h3>Avance por área</h3><div class="a-lo-ancho"><table id="detalle-areas"><thead><tr><th>Área</th><th class="num">Equipos</th><th class="num">Por verificar</th><th class="num">No localizados</th><th>Situación</th></tr></thead><tbody>${
      areas.map(a => `<tr><td>${esc(a.area ?? SIN_AREA)}</td><td class="num">${num(a.equipos)}</td><td class="num">${a.por_verificar || ''}</td><td class="num">${a.no_localizados || ''}</td>
        <td>${a.ratificada ? `${etiqueta('ratificada', 'Ratificada')} <span class="sutil">${esc(a.ratificada_por_nombre)}, ${esc(fechaHora(a.ratificada_en))}</span>` : etiqueta('sin_empezar', 'Pendiente')}</td></tr>`).join('')}</tbody></table></div>`}
    <h3>Equipos no localizados</h3>${!nl.length ? '<p class="sutil">Ninguno.</p>' : `${terminada ? '' : '<p class="sutil">Se resuelven cuando la unidad termina de ratificar.</p>'}
    <div class="a-lo-ancho"><table id="detalle-nl"><thead><tr><th>Equipo</th><th>Serie</th><th>Área</th><th>Nota de la unidad</th><th>Resolución</th></tr></thead><tbody>${
      nl.map(m => `<tr data-id="${m.equipo_id}"><td class="equipo">${esc(m.e.folio)} · ${esc(corto(m.e.nombre))}<br><span class="sutil">${esc(corto(marcaModelo(m.e), 70))}</span></td><td>${esc(corto(m.e.serie, 40)) || '—'}</td>
        <td>${esc(m.e.area ?? SIN_AREA)}</td><td class="motivo">${esc(m.nota) || '—'}</td>
        <td class="motivo">${m.resolucion ? `${etiqueta('ratificada', RESOLUCIONES[m.resolucion])}<br><span class="sutil">${esc(m.resolucion_nota)}</span>` : terminada && ctx.central ? '<button type="button" data-accion="resolver" class="secundario">Resolver</button>' : 'Pendiente'}</td></tr>`).join('')}</tbody></table></div>`}
    <h3>Equipos que faltaban en la lista</h3>${!vigentes.length ? '<p class="sutil">Ninguno.</p>' : `
    <div class="a-lo-ancho"><table id="detalle-faltantes"><thead><tr><th>Equipo</th><th>Serie</th><th>Área</th><th>Estado</th><th>Nota de la unidad</th><th>Resolución</th></tr></thead><tbody>${
      vigentes.map(x => `<tr data-faltante="${x.id}"><td class="equipo">${esc(x.nombre)}<br><span class="sutil">${esc(marcaModelo(x))}</span></td><td>${esc(x.serie) || '—'}</td><td>${esc(mapaAreas[x.area_id] ?? SIN_AREA)}</td>
        <td>${esc(ESTADOS[x.estado])}</td><td class="motivo">${esc(x.nota) || '—'}</td>
        <td class="motivo">${x.folio_alta ? etiqueta('ratificada', `Alta ${x.folio_alta}`) : x.descartado_en ? `${etiqueta('sin_empezar', 'Descartado')}<br><span class="sutil">${esc(x.resolucion_nota)}</span>`
          : ctx.central ? '<div class="acciones"><button type="button" data-accion="alta">Dar de alta</button><button type="button" data-accion="descartar" class="secundario">Descartar</button></div>' : 'Pendiente'}</td></tr>`).join('')}</tbody></table></div>`}
    ${await anteriores(f.clues, f.id)}`;
  raiz.oninput = null; raiz.onchange = null;
  const refrescar = async () => {
    const x = (await intentar(() => api.resumenRatificaciones())).find(y => y.clues === f.clues);
    return x?.id ? vistaDetalle(raiz, ctx, x) : vistaGeneral(raiz, ctx);
  };
  raiz.onclick = async (ev) => {
    const b = ev.target, accion = b.dataset.accion;
    if (!accion || accionConstancia(ctx, b)) return;
    if (accion === 'volver') return vistaGeneral(raiz, ctx);
    let d;
    if (accion === 'fecha') {
      d = await pedir('Cambiar fecha límite', `<label>Fecha límite <input name="fecha" type="date" required value="${esc(f.fecha_limite)}"></label>`);
      if (d) await intentar(() => api.cambiarLimiteRatificacion(f.id, d.fecha), 'Fecha límite actualizada');
    } else if (accion === 'cancelar') {
      d = await pedir('Cancelar ratificación', '<p class="sutil">La unidad pierde el avance de esta ratificación. Los cambios que hizo al inventario se conservan.</p><label>Motivo <textarea name="motivo" required></textarea></label>', 'Cancelar ratificación');
      if (d) await intentar(() => api.cancelarRatificacion(f.id, d.motivo), 'Ratificación cancelada');
    } else if (accion === 'reabrir') {
      d = await pedir('Reabrir ratificación', `<p class="sutil">La constancia ${esc(f.folio)} queda como sustituida y se conserva. La unidad retoma con lo que ya había revisado y al terminar se emite otra.</p>
        <label>Fecha límite <input name="fecha" type="date" required min="${hoy()}"></label><label>Motivo <textarea name="motivo" required></textarea></label>`, 'Reabrir');
      if (d) await intentar(() => api.reabrirRatificacion(f.id, d.motivo, d.fecha), 'Ratificación reabierta');
    } else if (accion === 'resolver') {
      const m = nl.find(x => x.equipo_id === Number(b.closest('tr').dataset.id));
      d = await pedir(`Resolver · ${m.e.folio}`, `<label>Resolución <select name="resolucion">${opciones({ localizado: 'Sí se localizó: sigue en el inventario', eliminado: 'Eliminar del inventario (se puede restaurar)' }, 'localizado')}</select></label>
        <label>Motivo <textarea name="nota" required placeholder="Dónde se encontró, acta, oficio…"></textarea></label>`, 'Guardar');
      if (d) await intentar(() => api.resolverNoLocalizado(f.id, m.equipo_id, d.resolucion, d.nota), 'Resuelto');
    } else if (accion === 'alta' || accion === 'descartar') {
      const x = vigentes.find(y => y.id === Number(b.closest('tr').dataset.faltante));
      d = accion === 'alta' ? await pedir('Dar de alta', `<p>${esc(x.nombre)}${x.serie ? `, serie ${esc(x.serie)}` : ''} entrará al inventario de ${esc(f.unidad)}, pendiente de clave CNIS.</p>
          <p class="sutil">Antes revise que no esté ya registrado con otro nombre.</p>`, 'Dar de alta')
        : await pedir('Descartar', '<label>Motivo <textarea name="nota" required placeholder="Ya estaba registrado, no es equipo médico…"></textarea></label>', 'Descartar');
      if (d) { const folio = await intentar(() => api.resolverFaltante(x.id, accion === 'alta', d.nota)); avisar(folio ? `Dado de alta con folio ${folio}` : 'Descartado'); }
    }
    if (d) await refrescar();
  };
}
