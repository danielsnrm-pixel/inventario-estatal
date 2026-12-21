import * as api from './api.js';
import { $, esc, intentar, avisar, ESTADOS, NIVELES, hoy } from './ui.js';
import { montarResumen } from './resumen.js';

// Tablero: totales por región y por estado, y el equipo crítico (criticidad 1) que no funciona.
// La base limita el alcance: la unidad ve lo suyo, la oficina regional su región, Coordinación todo el estado.
const num = (n) => Number(n || 0).toLocaleString('es-MX');
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const ORDEN_ESTADOS = ['funcional', 'no_funcional', 'espera_baja', 'por_verificar'];

function sumar(filas, filtro = () => true) {
  return filas.filter(filtro).reduce((s, f) => s + f.equipos, 0);
}

function tablaPorGrupo(filas, clave, etiqueta, grupos, extra) {
  const cab = `<thead><tr><th>${esc(etiqueta)}</th>${extra ? `<th>${esc(extra.titulo)}</th>` : ''}` +
    ORDEN_ESTADOS.map(e => `<th class="num">${esc(ESTADOS[e])}</th>`).join('') +
    '<th class="num">Total</th><th class="num">% funcionando</th></tr></thead>';
  const renglon = (titulo, sub, extraHtml, fuerte) => {
    const t = sumar(sub), ok = sumar(sub, f => f.estado === 'funcional');
    const td = (v) => `<td class="num">${fuerte ? `<strong>${v}</strong>` : v}</td>`;
    return `<tr><td>${fuerte ? `<strong>${esc(titulo)}</strong>` : esc(titulo)}</td>${extra ? `<td>${extraHtml ?? ''}</td>` : ''}` +
      ORDEN_ESTADOS.map(e => td(num(sumar(sub, f => f.estado === e)))).join('') + td(num(t)) + td(pct(ok, t)) + '</tr>';
  };
  const cuerpo = grupos.map(g => renglon(g.nombre, filas.filter(f => f[clave] === g.id), extra?.valor(g))).join('');
  const total = grupos.length > 1 ? renglon('Total', filas, extra?.total, true) : '';
  return cab + `<tbody>${cuerpo}${total}</tbody>`;
}

export async function montarTablero(raiz, ctx) {
  const { perfil, central } = ctx;
  const alcance = central ? 'estatal' : perfil.nivel === 'oficina_regional' ? 'de mi región' : 'de mi unidad';
  raiz.innerHTML = `<h2>Tablero ${alcance}</h2>
    <p class="sutil">Equipo médico activo. Los números se calculan al abrir esta pestaña.</p>
    <div id="cifras" class="cifras"></div>
    <h2>Resumen de la semana</h2><div id="resumen-semanal"></div>
    <h2>Por región</h2><div class="desplazable"><table id="t-region"></table></div>
    <h2>Por nivel tecnológico</h2><div class="desplazable"><table id="t-nivel"></table></div>
    <h2>Equipo crítico que no funciona</h2>
    <p class="sutil">Criticidad 1 (soporte de vida) no funcional, en espera de baja o por verificar.</p>
    <div class="filtros"><button id="desc-criticos" class="secundario">Descargar Excel</button></div>
    <div class="desplazable"><table id="t-criticos"></table></div>`;

  const [filas, criticos] = await Promise.all([intentar(() => api.tableroTotales()), intentar(() => api.tableroCriticos())]);
  montarResumen($('#resumen-semanal', raiz), ctx);
  const total = sumar(filas);
  const cifra = (titulo, valor, nota, alerta) =>
    `<div class="cifra${alerta ? ' alerta' : ''}"><span class="sutil">${esc(titulo)}</span><strong>${esc(valor)}</strong>${nota ? `<span class="sutil">${esc(nota)}</span>` : ''}</div>`;
  const funcionando = sumar(filas, f => f.estado === 'funcional');
  $('#cifras', raiz).innerHTML =
    cifra('Equipos activos', num(total)) +
    cifra('Funcionando', num(funcionando), pct(funcionando, total)) +
    cifra('No funcionales', num(sumar(filas, f => f.estado === 'no_funcional'))) +
    cifra('En espera de baja', num(sumar(filas, f => f.estado === 'espera_baja'))) +
    cifra('Por verificar', num(sumar(filas, f => f.estado === 'por_verificar')), 'sin estado en el archivo de carga') +
    cifra('Críticos sin funcionar', num(criticos.length), 'criticidad 1', criticos.length > 0) +
    cifra('Sin clave CNIS', num(sumar(filas, f => f.sin_cnis)), 'pendientes de asignar') +
    cifra('Sin criticidad', num(sumar(filas, f => !f.sin_cnis && f.criticidad == null)), 'clave sin clasificar');

  // Regiones visibles: las del catálogo que tienen unidades a la vista (o equipos).
  const conEquipos = new Set(filas.map(f => f.oficina_id));
  const regiones = ctx.oficinas.filter(o => central || conEquipos.has(o.id) || ctx.unidades.some(u => u.oficina_id === o.id))
    .map(o => ({ id: o.id, nombre: o.nombre, o }));
  const registradas = (id) => ctx.unidades.filter(u => u.oficina_id === id).length;
  const esperadas = (o) => (o.centros_salud_esperados ?? null) === null && (o.hospitales_esperados ?? null) === null ? null
    : (o.centros_salud_esperados || 0) + (o.hospitales_esperados || 0);
  const extra = perfil.nivel === 'unidad' ? null : {
    titulo: 'Unidades registradas',
    valor: (g) => { const e = esperadas(g.o); return `${num(registradas(g.id))}${e === null ? '' : ` de ${num(e)}`}`; },
    total: `<strong>${num(ctx.unidades.length)}</strong>`,
  };
  $('#t-region', raiz).innerHTML = regiones.length ? tablaPorGrupo(filas, 'oficina_id', 'Región', regiones, extra)
    : '<tr><td class="sutil">Aún no hay regiones registradas.</td></tr>';

  const niveles = [...Object.entries(NIVELES).map(([id, nombre]) => ({ id, nombre })), { id: null, nombre: 'Sin clasificar' }]
    .filter(n => filas.some(f => f.nivel_tecnologico === n.id));
  $('#t-nivel', raiz).innerHTML = niveles.length ? tablaPorGrupo(filas, 'nivel_tecnologico', 'Nivel tecnológico', niveles)
    : '<tr><td class="sutil">Sin equipos.</td></tr>';

  $('#t-criticos', raiz).innerHTML = !criticos.length ? '<tr><td class="sutil">No hay equipo crítico fuera de servicio.</td></tr>' :
    '<thead><tr><th>Folio</th><th>Región</th><th>Unidad</th><th>Área</th><th>Equipo</th><th>Marca</th><th>Modelo</th><th>Serie</th><th>Estado</th></tr></thead><tbody>' +
    criticos.map(c => `<tr><td>${esc(c.folio)}</td><td>${esc(c.oficina)}</td><td>${esc(c.unidad)}</td><td>${esc(c.area)}</td>
      <td class="equipo">${esc(c.nombre_cnis || c.nombre_original)}</td><td>${esc(c.marca)}</td><td>${esc(c.modelo)}</td>
      <td>${esc(c.serie)}</td><td>${esc(ESTADOS[c.estado])}</td></tr>`).join('') + '</tbody>';

  $('#desc-criticos', raiz).onclick = () => {
    if (!criticos.length) { avisar('No hay equipos en la lista'); return; }
    api.descargarExcel(criticos.map(c => ({
      Folio: c.folio, Región: c.oficina, CLUES: c.clues, Unidad: c.unidad, Área: c.area, 'Clave CNIS': c.cnis_clave,
      'Nombre CNIS': c.nombre_cnis, 'Nombre en la unidad': c.nombre_original, Marca: c.marca, Modelo: c.modelo,
      Serie: c.serie, Inventario: c.num_inventario, Estado: ESTADOS[c.estado],
    })), `criticos_no_funcionales_${hoy()}.xlsx`);
  };
}
