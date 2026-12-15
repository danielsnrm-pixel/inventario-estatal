import * as api from './api.js';
import { $, esc, opciones, pedir, intentar, avisar } from './ui.js';
import { imprimirHoja, firmas } from './impresion.js';

// Vales de equipo (v1.8.0): salida a reparación, préstamo o resguardo, con quién entrega y quién recibe, y su regreso.
// Los hacen la unidad dueña, su oficina regional o Coordinación; se imprimen para firmar.
export const TIPOS_VALE = { salida_reparacion: 'Salida a reparación', prestamo: 'Préstamo', resguardo: 'Resguardo' };
const fecha = (v) => v ? new Date(v + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const hoy = () => new Date().toLocaleDateString('en-CA');
const equipoTxt = (e) => e ? `${e.folio} · ${e.nombre_original}${[e.marca, e.modelo].some(Boolean) ? ' · ' + [e.marca, e.modelo].filter(Boolean).join(' ') : ''}${e.serie ? ' · S/N ' + e.serie : ''}` : '';

export function imprimirVale(v, unidad) {
  const fila = (t, x) => x ? `<dt>${esc(t)}</dt><dd>${esc(x)}</dd>` : '';
  imprimirHoja(`Vale de equipo · ${v.folio}`, `vale_${v.folio}`, `
    <dl class="datos">${fila('Tipo', TIPOS_VALE[v.tipo])}${fila('Equipo', equipoTxt(v.equipos))}${fila('Número de inventario', v.equipos?.num_inventario)}
      ${fila('Unidad', unidad)}${fila('Accesorios que acompañan', v.accesorios)}${fila('Destino', v.destino)}${fila('Motivo', v.motivo)}
      ${fila('Fecha de salida', fecha(v.salida_en))}${fila('Regreso estimado', fecha(v.regreso_estimado))}
      ${fila('Regresó', v.regreso_en ? fecha(v.regreso_en) + (v.regreso_nota ? ' · ' + v.regreso_nota : '') : '')}</dl>
    ${firmas([[v.entrega, 'Entrega'], [v.recibe, 'Recibe'], ['', 'Vo. Bo. Dirección o Conservación']])}`, [`Registró ${v.registrado_por_nombre}`]);
}

export async function montarVales(raiz, ctx) {
  const nombre = Object.fromEntries(ctx.directorio.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `<h2>Vales de equipo</h2>
    <div class="filtros">
      <label>Mostrar <select id="v-estado">${opciones({ abiertos: 'Sin regreso', todos: 'Todos' }, 'abiertos')}</select></label>
      <button type="button" id="v-nuevo">Nuevo vale</button>
    </div>
    <div class="desplazable"><table id="tabla-vales"></table></div>`;
  let vales = [];
  const pintar = () => {
    const todos = $('#v-estado', raiz).value === 'todos';
    const v = vales.filter(x => todos || (!x.regreso_en && x.tipo !== 'resguardo'));
    $('#tabla-vales', raiz).innerHTML = v.length === 0 ? '<tr><td class="sutil">Sin vales.</td></tr>' :
      '<thead><tr><th>Folio</th><th></th><th>Tipo</th><th>Equipo</th><th>Unidad</th><th>Entrega</th><th>Recibe</th><th>Destino</th><th>Salida</th><th>Regreso estimado</th><th>Regresó</th></tr></thead><tbody>' +
      v.map(x => `<tr data-id="${x.id}"><td>${esc(x.folio)}</td>
        <td class="acciones"><button data-accion="imprimir" class="secundario">PDF</button>${!x.regreso_en && x.tipo !== 'resguardo' ? '<button data-accion="regreso" class="secundario">Registrar regreso</button>' : ''}</td>
        <td>${esc(TIPOS_VALE[x.tipo])}</td><td class="equipo">${esc(equipoTxt(x.equipos))}</td><td>${esc(nombre[x.clues])}</td>
        <td>${esc(x.entrega)}</td><td>${esc(x.recibe)}</td><td>${esc(x.destino)}</td><td>${esc(fecha(x.salida_en))}</td>
        <td>${esc(fecha(x.regreso_estimado))}${!x.regreso_en && x.regreso_estimado && x.regreso_estimado < hoy() ? ' <span class="etiqueta alerta">Atrasado</span>' : ''}</td>
        <td>${esc(fecha(x.regreso_en))}</td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { vales = await intentar(() => api.listarVales()); pintar(); };
  $('#v-estado', raiz).oninput = pintar;
  $('#v-nuevo', raiz).onclick = async () => {
    const d = await pedir('Nuevo vale de equipo', `
      <label>Folio del equipo <input name="folio" required placeholder="EM-000123"></label>
      <label>Tipo <select name="tipo">${opciones(TIPOS_VALE, 'salida_reparacion')}</select></label>
      <label>Entrega (nombre y cargo) <input name="entrega" required></label>
      <label>Recibe (nombre, cargo o empresa) <input name="recibe" required></label>
      <label>Destino <input name="destino" placeholder="Taller del proveedor, otra unidad, almacén…"></label>
      <label>Motivo <textarea name="motivo" required></textarea></label>
      <label>Accesorios que acompañan <input name="accesorios" placeholder="Cable, sensores, batería…"></label>
      <label>Fecha de salida <input name="salida_en" type="date" value="${hoy()}"></label>
      <label>Regreso estimado <input name="regreso_estimado" type="date"></label>`, 'Registrar vale');
    if (!d) return;
    const [e] = await intentar(() => api.equiposPorFolio([d.folio.trim().toUpperCase()]));
    if (!e) return avisar('No se encontró ese folio entre sus equipos');
    const folio = await intentar(() => api.registrarVale(e.id, d));
    avisar(`Vale ${folio} registrado`);
    await cargar();
    const v = vales.find(x => x.folio === folio);
    if (v) imprimirVale(v, nombre[v.clues]);
  };
  $('#tabla-vales', raiz).onclick = async (ev) => {
    const a = ev.target.dataset.accion; if (!a) return;
    const v = vales.find(x => x.id === Number(ev.target.closest('tr').dataset.id));
    if (a === 'imprimir') return imprimirVale(v, nombre[v.clues]);
    const d = await pedir(`Regreso del equipo · ${v.folio}`, `
      <label>Fecha de regreso <input name="fecha" type="date" value="${hoy()}" required></label>
      <label>Nota <textarea name="nota" placeholder="Cómo regresó el equipo"></textarea></label>`, 'Registrar regreso');
    if (!d) return;
    await intentar(() => api.cerrarVale(v.id, d.fecha, d.nota), 'Regreso registrado');
    await cargar();
  };
  await cargar();
}
