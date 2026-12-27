import * as api from './api.js';
import { $, esc, opciones, intentar, NIVELES, hoy } from './ui.js';

// Buscador del Compendio Nacional de Insumos para la Salud (CNIS 2025), por categoría. Lo usan todos los niveles.
// - Equipo médico junta dos fuentes: el catálogo del inventario (cat_cnis: nivel, criticidad y, solo para Coordinación
//   y administrador, costo) y el compendio. Las claves que solo están en el compendio se marcan: no se pueden asignar
//   a un equipo hasta que el administrador las cargue en Catálogos.
// - Las demás categorías son solo de consulta: archivos de datos/cnis (los genera scripts/carga/cnis_completo.py) que
//   se descargan al abrir cada categoría. Nada de esto toca la base ni el inventario.
const CRITICIDAD = { 1: '1 · Soporte de vida', 2: '2 · Diagnóstico o tratamiento', 3: '3 · Apoyo' };
const ORIGEN = { inventario: 'En el catálogo del inventario', compendio: 'Solo en el compendio' };
const MAX_FILAS = 300;
const CLAVE = 'Clave CNIS';
const CATEGORIAS = {
  equipo_medico: { nombre: 'Equipo médico', filtros: ['Especialidad'] },
  medicamentos: { nombre: 'I. Medicamentos', titulo: 'Sustancia', texto: 'Descripción', grupo: 'Grupo terapéutico', buscar: ['Indicaciones'], filtros: ['Grupo terapéutico'] },
  material_curacion: { nombre: 'II. Material de curación', titulo: 'Grupo', texto: 'Descripción', grupo: 'Sección', buscar: ['Función'], filtros: ['Sección', 'Especialidad/Servicio'] },
  auxiliares_diagnostico: { nombre: 'III. Auxiliares de diagnóstico', titulo: 'Descripción', grupo: 'Sección', filtros: ['Sección'] },
  osteosintesis: { nombre: 'V. Osteosíntesis y endoprótesis', titulo: 'Descripción', grupo: 'Grupo', filtros: ['Grupo'] },
  nutriologia: { nombre: 'VI. Nutriología', titulo: 'Sustancia', texto: 'Descripción', buscar: ['Indicaciones'], filtros: [] },
  homeopaticos: { nombre: 'VII. Homeopáticos', titulo: 'Sustancia', texto: 'Forma Farmacéutica', grupo: 'Grupo', buscar: ['Familia y/o Sinónimo', 'Acciones'], filtros: ['Grupo'] },
  herbolarios: { nombre: 'VIII. Medicamentos herbolarios', titulo: 'Nombre', texto: 'Presentación', buscar: ['Indicaciones'], filtros: ['Riesgo en el Embarazo'] },
  insumos_salud_publica: { nombre: 'X. Insumos para la salud pública', titulo: 'Denominación Genérica', texto: 'Función', grupo: 'Grupo', filtros: ['Grupo'] },
};
// Sin acentos ni mayúsculas, para que "bascula" encuentre "Báscula".
const normal = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// La clave se encuentra con o sin puntos.
const indexar = (clave, ...textos) => normal([clave, String(clave ?? '').replaceAll('.', ''), ...textos].join(' '));
const precio = (v) => v == null ? '' : Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const num = (n) => n.toLocaleString('es-MX');

const descargados = {};
async function leerDatos(nombre) {
  if (descargados[nombre]) return descargados[nombre];
  const r = await fetch(`datos/cnis/${nombre}.json`).catch(() => null);
  if (!r?.ok) throw new Error('No se pudo descargar esta parte del compendio. Revise su conexión e intente de nuevo.');
  return (descargados[nombre] = await r.json());
}
async function leerCategoria(id) {
  const { campos, filas } = await leerDatos(id);
  return filas.map(f => Object.fromEntries(campos.map((c, i) => [c, f[i]])));
}

// Equipo médico: una fila por clave, con lo del inventario y lo del compendio.
async function equipoMedico(ctx) {
  const [catalogo, costos, compendio] = await Promise.all([
    intentar(() => api.listarCnis()),
    ctx.central ? intentar(() => api.costosCnis()) : Promise.resolve({}),
    leerCategoria('equipo_medico').catch(() => null),
  ]);
  const porClave = new Map((compendio ?? []).map(c => [c[CLAVE], c]));
  const fila = (clave, inv, com) => {
    const nombre = inv?.nombre ?? com.Nombre;
    const otro = inv && com && normal(inv.nombre) !== normal(com.Nombre) ? com.Nombre : '';
    const ficha = { [CLAVE]: clave, Nombre: nombre, 'Nombre en el compendio': otro, Especialidad: com?.Especialidad ?? '', Servicio: com?.Servicio ?? '',
      'Tipo de bien': inv?.tipo_bien ?? '', 'Nivel tecnológico': NIVELES[inv?.nivel_tecnologico] ?? '', Criticidad: inv?.criticidad ?? '',
      ...(ctx.central ? { 'Costo de referencia': costos[clave] ?? '' } : {}), Catálogo: inv ? ORIGEN.inventario : ORIGEN.compendio };
    return { ficha, clave, inv, texto: indexar(clave, nombre, otro, ficha.Especialidad, ficha.Servicio, ficha['Tipo de bien']) };
  };
  const filas = catalogo.map(c => { const com = porClave.get(c.clave); porClave.delete(c.clave); return fila(c.clave, c, com); });
  for (const [clave, com] of porClave) filas.push(fila(clave, null, com));
  return { filas: filas.sort((a, b) => a.clave.localeCompare(b.clave)), incompleto: !compendio };
}
async function insumos(id) {
  const c = CATEGORIAS[id];
  const campos = [c.titulo, c.texto, c.grupo, ...(c.buscar ?? [])].filter(Boolean);
  return { filas: (await leerCategoria(id)).map(ficha => ({ ficha, clave: ficha[CLAVE] ?? '', texto: indexar(ficha[CLAVE], ...campos.map(k => ficha[k])) })) };
}

export async function montarBuscadorCnis(raiz, ctx) {
  const total = await leerDatos('indice').catch(() => ({}));
  // El total de equipo médico no se pone aquí: sus claves salen de dos fuentes y se cuentan al abrirlo.
  const nombres = Object.fromEntries(Object.entries(CATEGORIAS).map(([id, c]) =>
    [id, id !== 'equipo_medico' && total[id] ? `${c.nombre} (${num(total[id])})` : c.nombre]));
  raiz.innerHTML = `
    <h2>Buscador de claves CNIS</h2>
    <p class="sutil">Compendio Nacional de Insumos para la Salud 2025 (DOF, 26 de abril de 2025), por categoría.</p>
    <div class="filtros">
      <label>Categoría <select id="c-categoria">${opciones(nombres, 'equipo_medico')}</select></label>
      <label>Buscar <input id="c-texto" type="search" placeholder="Clave, nombre o descripción" autofocus></label>
      <span id="c-filtros" class="filtros"></span>
      <button type="button" id="c-excel" class="secundario">Descargar Excel</button>
    </div>
    <p id="c-nota" class="sutil"></p>
    <p id="c-conteo" class="sutil" role="status"></p>
    <div class="desplazable"><table id="tabla-cnis"></table></div>`;

  let id, filas = [], turno = 0, espera;
  const esEquipo = () => id === 'equipo_medico';
  const visibles = () => {
    const palabras = normal($('#c-texto', raiz).value).split(/\s+/).filter(Boolean);
    const activos = [...raiz.querySelectorAll('#c-filtros select')].filter(s => s.value).map(s => [s.dataset.campo, s.value]);
    const valor = (f, campo) => campo === '_nivel' ? f.inv?.nivel_tecnologico : campo === '_criticidad' ? f.inv?.criticidad
      : campo === '_origen' ? (f.inv ? 'inventario' : 'compendio') : f.ficha[campo];
    return filas.filter(f => palabras.every(p => f.texto.includes(p)) && activos.every(([c, v]) => String(valor(f, c) ?? '') === v));
  };
  const renglonEquipo = (f, i) => `<tr><td>${esc(f.clave)}</td>
    <td class="equipo"><button type="button" class="enlace" data-ficha="${i}" aria-expanded="false">${esc(f.ficha.Nombre)}</button>${f.inv ? '' : ` <span class="etiqueta">${ORIGEN.compendio}</span>`}</td>
    <td class="equipo">${esc(f.ficha.Especialidad)}</td><td>${esc(f.ficha['Tipo de bien'])}</td><td>${esc(f.ficha['Nivel tecnológico'])}</td><td>${esc(CRITICIDAD[f.inv?.criticidad])}</td>
    ${ctx.central ? `<td>${esc(precio(f.ficha['Costo de referencia'] === '' ? null : f.ficha['Costo de referencia']))}</td>` : ''}</tr>`;
  const renglonInsumo = (f, i) => {
    const c = CATEGORIAS[id], titulo = f.ficha[c.titulo] || f.ficha[c.grupo] || 'Sin descripción', texto = c.texto ? f.ficha[c.texto] : '';
    return `<tr>${CLAVE in f.ficha ? `<td class="c-clave">${esc(f.clave)}</td>` : ''}
      <td><button type="button" class="enlace" data-ficha="${i}" aria-expanded="false"><span class="dos-renglones">${esc(titulo)}</span></button>
        ${texto ? `<div class="sutil dos-renglones">${esc(texto)}</div>` : ''}</td>
      ${c.grupo ? `<td class="c-grupo"><span class="dos-renglones">${esc(f.ficha[c.grupo])}</span></td>` : ''}</tr>`;
  };
  let mostradas = [];
  const pintar = () => {
    clearTimeout(espera); // si no, una búsqueda pendiente repintaría después y cerraría la ficha recién abierta
    if (!filas.length) return; // todavía se está descargando la categoría: abrir() pinta al terminar
    const v = visibles(), c = CATEGORIAS[id], uno = esEquipo() || CLAVE in (filas[0]?.ficha ?? {}) ? ['clave', 'claves'] : ['insumo', 'insumos'];
    mostradas = v.slice(0, MAX_FILAS);
    $('#c-conteo', raiz).textContent = v.length > MAX_FILAS
      ? `${num(v.length)} ${uno[1]}; se muestran las primeras ${MAX_FILAS}. Afine la búsqueda o descargue el Excel.`
      : `${num(v.length)} ${uno[v.length === 1 ? 0 : 1]}`;
    const encabezados = esEquipo() ? ['Clave', 'Nombre', 'Especialidad', 'Tipo de bien', 'Nivel tecnológico', 'Criticidad', ...(ctx.central ? ['Costo de referencia'] : [])]
      : [...(CLAVE in (filas[0]?.ficha ?? {}) ? ['Clave'] : []), 'Insumo', ...(c.grupo ? [c.grupo] : [])];
    const tabla = $('#tabla-cnis', raiz);
    tabla.classList.toggle('insumos', !esEquipo());
    tabla.innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin resultados.</td></tr>' :
      `<thead><tr>${encabezados.map(t => `<th class="${t === 'Clave' ? 'c-clave' : t === c.grupo ? 'c-grupo' : ''}">${esc(t)}</th>`).join('')}</tr></thead><tbody>${mostradas.map(esEquipo() ? renglonEquipo : renglonInsumo).join('')}</tbody>`;
  };
  // La ficha completa se abre debajo del renglón, como en el buscador original.
  $('#tabla-cnis', raiz).onclick = (e) => {
    const b = e.target.closest('[data-ficha]');
    if (!b) return;
    const tr = b.closest('tr'), abierta = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!abierta));
    if (abierta) { tr.nextElementSibling.remove(); return; }
    const datos = Object.entries(mostradas[b.dataset.ficha].ficha).filter(([, v]) => v !== '' && v != null);
    tr.insertAdjacentHTML('afterend', `<tr class="ficha-cnis"><td colspan="${tr.cells.length}"><dl class="datos">${datos.map(([k, v]) =>
      `<dt>${esc(k)}</dt><dd>${esc(k === 'Costo de referencia' ? precio(v) : k === 'Criticidad' ? CRITICIDAD[v] : v)}</dd>`).join('')}</dl></td></tr>`);
  };

  const filtro = (campo, etiqueta, mapa) => `<label>${esc(etiqueta)} <select data-campo="${esc(campo)}">${opciones(mapa, '', 'Todos')}</select></label>`;
  const abrir = async (nueva) => {
    id = nueva; filas = []; mostradas = [];
    const mio = ++turno;
    $('#c-filtros', raiz).innerHTML = ''; $('#tabla-cnis', raiz).innerHTML = ''; $('#c-nota', raiz).textContent = '';
    $('#c-conteo', raiz).textContent = 'Cargando…';
    $('#c-excel', raiz).disabled = true;
    let r;
    try { r = esEquipo() ? await equipoMedico(ctx) : await insumos(id); }
    catch (e) { if (mio === turno) $('#c-conteo', raiz).textContent = e.message; return; }
    if (mio !== turno) return; // ya se eligió otra categoría
    filas = r.filas;
    $('#c-nota', raiz).textContent = r.incompleto ? 'No se pudo descargar el compendio: solo se muestran las claves del catálogo del inventario.'
      : esEquipo() ? 'Las claves marcadas "Solo en el compendio" todavía no están en el catálogo del inventario y no se pueden asignar a un equipo.'
        : 'Solo consulta. El texto se extrajo automáticamente de la publicación: puede venir incompleto o juntar varias claves. Confírmelo en el DOF; no lo use para indicar tratamientos.';
    const valores = (campo) => Object.fromEntries([...new Set(filas.map(f => f.ficha[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map(v => [v, v]));
    $('#c-filtros', raiz).innerHTML = (esEquipo() ? filtro('_nivel', 'Nivel tecnológico', NIVELES) + filtro('_criticidad', 'Criticidad', CRITICIDAD) + filtro('_origen', 'Catálogo', ORIGEN) : '')
      + CATEGORIAS[id].filtros.map(c => filtro(c, c, valores(c))).join('');
    $('#c-excel', raiz).disabled = false;
    pintar();
  };
  $('#c-texto', raiz).oninput = () => { clearTimeout(espera); espera = setTimeout(pintar, 120); };
  $('#c-filtros', raiz).onchange = pintar;
  $('#c-categoria', raiz).onchange = (e) => abrir(e.target.value);
  $('#c-excel', raiz).onclick = () => api.descargarExcel(visibles().map(f => f.ficha), `cnis_${id}_${hoy()}.xlsx`, 'CNIS');
  await abrir('equipo_medico');
}
