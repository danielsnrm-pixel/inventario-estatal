import * as api from './api.js';
import { $, esc, opciones, pedir, intentar } from './ui.js';

// Directorio de personal de las unidades y de proveedores.
// Lo usan oficina regional (solo sus unidades), Coordinación y administrador (todo).
export async function montarDirectorios(raiz, ctx) {
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  raiz.innerHTML = `
    <h2>Personal de las unidades</h2>
    <div class="filtros">
      <label>Unidad <select id="p-unidad">${opciones(unidades, '', 'Todas')}</select></label>
      <label>Buscar <input id="p-texto" type="search" placeholder="Nombre, puesto o correo"></label>
      <label>Mostrar <select id="p-activos">${opciones({ si: 'Activos', todos: 'Todos' }, 'si')}</select></label>
      <button type="button" id="p-nuevo">Agregar persona</button>
      <button type="button" id="p-excel" class="secundario">Descargar Excel</button>
    </div>
    <div style="overflow:auto"><table id="tabla-personal"></table></div>
    <h2>Proveedores</h2>
    <div class="filtros">
      <label>Buscar <input id="v-texto" type="search" placeholder="Nombre o servicio"></label>
      <button type="button" id="v-nuevo">Agregar proveedor</button>
      <button type="button" id="v-excel" class="secundario">Descargar Excel</button>
    </div>
    <div style="overflow:auto"><table id="tabla-prov"></table></div>`;

  let personal = [], proveedores = [];
  const contiene = (fila, campos, t) => !t || campos.some(c => String(fila[c] ?? '').toLowerCase().includes(t));
  const personalVisible = () => {
    const u = $('#p-unidad', raiz).value, t = $('#p-texto', raiz).value.toLowerCase(), act = $('#p-activos', raiz).value === 'si';
    return personal.filter(p => (!u || p.clues === u) && (!act || p.activo) && contiene(p, ['nombre', 'puesto', 'correo', 'telefono'], t));
  };
  const provVisibles = () => proveedores.filter(p => p.activo && contiene(p, ['nombre', 'servicio', 'contacto'], $('#v-texto', raiz).value.toLowerCase()));
  const enlace = (c) => c ? `<a href="mailto:${esc(c)}">${esc(c)}</a>` : '';

  const pintar = () => {
    const pv = personalVisible();
    $('#tabla-personal', raiz).innerHTML = pv.length === 0 ? '<tr><td class="sutil">Sin registros.</td></tr>' :
      '<thead><tr><th>Unidad</th><th>Nombre</th><th>Puesto</th><th>Teléfono</th><th>Correo</th><th></th></tr></thead><tbody>' +
      pv.map(p => `<tr data-id="${p.id}"><td>${esc(unidades[p.clues] || p.clues)}</td><td>${esc(p.nombre)}${p.activo ? '' : ' <span class="etiqueta">inactivo</span>'}</td>
        <td>${esc(p.puesto)}</td><td>${esc(p.telefono)}</td><td>${enlace(p.correo)}</td>
        <td class="acciones"><button data-accion="editar" class="secundario">Editar</button></td></tr>`).join('') + '</tbody>';
    const vv = provVisibles();
    $('#tabla-prov', raiz).innerHTML = vv.length === 0 ? '<tr><td class="sutil">Sin registros.</td></tr>' :
      '<thead><tr><th>Proveedor</th><th>Servicio</th><th>Contacto</th><th>Teléfono</th><th>Correo</th><th></th></tr></thead><tbody>' +
      vv.map(p => `<tr data-id="${p.id}"><td>${esc(p.nombre)}</td><td class="motivo">${esc(p.servicio)}</td><td>${esc(p.contacto)}</td>
        <td>${esc(p.telefono)}</td><td>${enlace(p.correo)}</td>
        <td class="acciones"><button data-accion="editar" class="secundario">Editar</button></td></tr>`).join('') + '</tbody>';
  };
  const cargar = async () => {
    [personal, proveedores] = await Promise.all([intentar(() => api.listarPersonal()), intentar(() => api.listarProveedores())]);
    pintar();
  };

  const campo = (etq, nombre, v, extra = '') => `<label>${etq} <input name="${nombre}" value="${esc(v ?? '')}" ${extra}></label>`;
  const activo = (v) => `<label>Estado <select name="activo">${opciones({ true: 'Activo', false: 'Inactivo (ya no está)' }, String(v ?? true))}</select></label>`;
  const limpiar = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k === 'activo' ? v === 'true' : (v.trim() || null)]));

  async function editarPersona(p = {}) {
    const d = await pedir(p.id ? 'Editar persona' : 'Agregar persona', `
      <label>Unidad <select name="clues" required>${opciones(unidades, p.clues || '', 'Elegir…')}</select></label>
      ${campo('Nombre', 'nombre', p.nombre, 'required')}${campo('Puesto', 'puesto', p.puesto)}
      ${campo('Teléfono', 'telefono', p.telefono, 'type="tel"')}${campo('Correo', 'correo', p.correo, 'type="email"')}
      ${p.id ? activo(p.activo) : ''}`);
    if (!d) return;
    await intentar(() => api.guardarEnDirectorio('directorio_personal', limpiar(d), p.id), 'Guardado');
    await cargar();
  }
  async function editarProveedor(p = {}) {
    const d = await pedir(p.id ? 'Editar proveedor' : 'Agregar proveedor', `
      ${campo('Nombre o razón social', 'nombre', p.nombre, 'required')}
      <label>Servicio que ofrece <textarea name="servicio" required>${esc(p.servicio ?? '')}</textarea></label>
      ${campo('Persona de contacto', 'contacto', p.contacto)}
      ${campo('Teléfono', 'telefono', p.telefono, 'type="tel"')}${campo('Correo', 'correo', p.correo, 'type="email"')}
      ${p.id ? activo(p.activo) : ''}`);
    if (!d) return;
    await intentar(() => api.guardarEnDirectorio('proveedores', limpiar(d), p.id), 'Guardado');
    await cargar();
  }

  $('#p-nuevo', raiz).onclick = () => editarPersona();
  $('#v-nuevo', raiz).onclick = () => editarProveedor();
  $('#tabla-personal', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'editar') editarPersona(personal.find(p => p.id === Number(ev.target.closest('tr').dataset.id)));
  };
  $('#tabla-prov', raiz).onclick = (ev) => {
    if (ev.target.dataset.accion === 'editar') editarProveedor(proveedores.find(p => p.id === Number(ev.target.closest('tr').dataset.id)));
  };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });
  const hoy = () => new Date().toISOString().slice(0, 10);
  $('#p-excel', raiz).onclick = () => api.descargarExcel(personalVisible().map(p => ({
    CLUES: p.clues, Unidad: unidades[p.clues], Nombre: p.nombre, Puesto: p.puesto, Teléfono: p.telefono, Correo: p.correo, Activo: p.activo ? 'Sí' : 'No' })),
    `directorio_personal_${hoy()}.xlsx`);
  $('#v-excel', raiz).onclick = () => api.descargarExcel(provVisibles().map(p => ({
    Proveedor: p.nombre, Servicio: p.servicio, Contacto: p.contacto, Teléfono: p.telefono, Correo: p.correo })),
    `directorio_proveedores_${hoy()}.xlsx`);
  await cargar();
}
