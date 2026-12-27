import * as api from './api.js';
import { $, esc, opciones, intentar, avisar, hoy } from './ui.js';
import { agregarTextos } from './ayuda.js';

// Consulta de la bitácora. Solo se carga para el administrador (app.js) y la base solo le responde a él.
const TABLAS = {
  equipos: 'Equipos', equipo_costos: 'Costo de equipos', unidades: 'Unidades', perfiles: 'Usuarios',
  cat_cnis: 'Catálogo CNIS', cnis_costos: 'Costos de referencia CNIS', cat_clues: 'Catálogo CLUES', areas: 'Áreas',
  oficinas_regionales: 'Oficinas regionales', departamentos: 'Departamentos', directorio_personal: 'Directorio de personal', proveedores: 'Proveedores',
  reportes_falla: 'Reportes de falla', reportes_falla_notas: 'Seguimiento de fallas', visitas_validacion: 'Visitas de validación',
  visita_equipos: 'Equipos revisados en visitas', visita_sobrantes: 'Equipos sobrantes', prestamos: 'Préstamos',
  solicitudes_cambio: 'Solicitudes de cambio', solicitudes_baja: 'Solicitudes de baja', solicitudes_baja_pasos: 'Pasos de solicitudes de baja',
  proyectos_sustitucion: 'Proyectos de sustitución', proyecto_equipos: 'Equipos en proyectos de sustitución',
  necesidades_equipo: 'Necesidades de equipo', necesidades_equipo_pasos: 'Pasos de necesidades de equipo',
  ratificaciones: 'Ratificaciones de inventario', ratificacion_areas: 'Áreas ratificadas', ratificacion_equipos: 'Equipos no localizados al ratificar', ratificacion_faltantes: 'Equipos que faltaban al ratificar',
};
const ACCIONES = {
  alta: 'Alta', modificacion: 'Modificación', baja: 'Eliminación del inventario', reversion_baja: 'Restauración al inventario', importacion: 'Importación',
  cambio_autorizado: 'Cambio autorizado', solicitud: 'Solicitud', prestamo: 'Préstamo', devolucion: 'Devolución',
  reasignacion: 'Reasignación', permiso_altas: 'Permiso de altas', validacion: 'Validación', solicitud_baja: 'Solicitud de baja',
};
const NIVELES = { unidad: 'Unidad', oficina_regional: 'Oficina regional', coordinacion: 'Coordinación', admin: 'Administrador' };
const POR_PAGINA = 100;
const MAX_EXCEL = 5000;

const fecha = (t) => new Date(t).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const valor = (v) => v === null || v === undefined ? '(vacío)' : typeof v === 'object' ? JSON.stringify(v) : String(v);
function cambio(r) {
  if (r.dato) return `${r.dato}: ${valor(r.antes?.[r.dato])} → ${valor(r.despues?.[r.dato])}`;
  if (r.despues) return Object.entries(r.despues).filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k}: ${valor(v)}`).join(' · ');
  return '';
}

export async function montarBitacora(raiz, ctx) {
  if (!ctx.admin) { raiz.innerHTML = ''; return; }
  agregarTextos('bitacora', {
    'Qué se cambió': 'Muestra solo los cambios de ese tipo de dato.', 'Acción': 'Alta, modificación, eliminación, cambio autorizado y demás.', Usuario: 'Quién hizo el cambio, con su nombre real.',
    Unidad: 'Muestra solo los cambios de esa unidad.', Buscar: 'Escriba un folio, una serie o un dato, o dé clic en el botón para aplicar los filtros.', 'Descargar Excel': 'Baja lo filtrado, hasta 5,000 cambios.',
  });
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, `${u.nombre} (${u.clues})`]));
  const usuarios = await intentar(() => api.usuariosEnBitacora());
  raiz.innerHTML = `
    <h2>Bitácora de cambios</h2>
    <p class="sutil">Registro de todo lo que se crea o cambia en la plataforma. Nadie lo puede editar ni borrar.</p>
    <div class="filtros">
      <label>Desde <input id="b-desde" type="date"></label>
      <label>Hasta <input id="b-hasta" type="date"></label>
      <label>Qué se cambió <select id="b-tabla">${opciones(TABLAS, '', 'Todo')}</select></label>
      <label>Acción <select id="b-accion">${opciones(ACCIONES, '', 'Todas')}</select></label>
      <label>Usuario <select id="b-usuario">${opciones(Object.fromEntries(usuarios.map(u => [u.user_id, u.nombre])), '', 'Todos')}</select></label>
      <label>Unidad <select id="b-clues">${opciones(unidades, '', 'Todas')}</select></label>
      <label>Buscar <input id="b-texto" type="search" placeholder="Folio, serie, dato…"></label>
      <button type="button" id="b-buscar">Buscar</button>
      <button type="button" id="b-excel" class="secundario">Descargar Excel</button>
    </div>
    <p id="b-resumen" class="sutil"></p>
    <div class="desplazable"><table id="tabla-bitacora"></table></div>
    <div class="filtros" style="margin-top:8px">
      <button type="button" id="b-anterior" class="secundario">Anterior</button>
      <button type="button" id="b-siguiente" class="secundario">Siguiente</button>
    </div>`;

  let pagina = 0;
  const filtros = () => ({
    desde: $('#b-desde', raiz).value, hasta: $('#b-hasta', raiz).value, tabla: $('#b-tabla', raiz).value,
    accion: $('#b-accion', raiz).value, usuario: $('#b-usuario', raiz).value, clues: $('#b-clues', raiz).value,
    texto: $('#b-texto', raiz).value.trim(),
  });
  const nombreUnidad = (c) => c ? (ctx.unidades.find(u => u.clues === c)?.nombre || c) : '';

  const cargar = async () => {
    const filas = await intentar(() => api.consultarBitacora(filtros(), POR_PAGINA, pagina * POR_PAGINA));
    const total = filas[0]?.total ?? 0;
    $('#b-resumen', raiz).textContent = total === 0 ? 'Sin movimientos con esos filtros.' :
      `Movimientos ${pagina * POR_PAGINA + 1}–${pagina * POR_PAGINA + filas.length} de ${total}`;
    $('#b-anterior', raiz).disabled = pagina === 0;
    $('#b-siguiente', raiz).disabled = (pagina + 1) * POR_PAGINA >= total;
    $('#tabla-bitacora', raiz).innerHTML = filas.length === 0 ? '' :
      '<thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Qué</th><th>Registro</th><th>Unidad</th><th>Cambio</th></tr></thead><tbody>' +
      filas.map(r => `<tr><td>${esc(fecha(r.en))}</td>
        <td>${esc(r.usuario || 'Sistema')}${r.nivel ? `<br><span class="sutil">${esc(NIVELES[r.nivel] || r.nivel)}</span>` : ''}</td>
        <td>${esc(ACCIONES[r.accion] || r.accion)}</td><td>${esc(TABLAS[r.tabla] || r.tabla)}</td>
        <td>${esc(r.referencia || r.registro_id)}</td><td>${esc(nombreUnidad(r.clues))}</td>
        <td class="motivo">${esc(cambio(r))}</td></tr>`).join('') + '</tbody>';
  };

  $('#b-buscar', raiz).onclick = () => { pagina = 0; cargar(); };
  $('#b-texto', raiz).onkeydown = (e) => { if (e.key === 'Enter') { pagina = 0; cargar(); } };
  $('#b-anterior', raiz).onclick = () => { pagina = Math.max(0, pagina - 1); cargar(); };
  $('#b-siguiente', raiz).onclick = () => { pagina += 1; cargar(); };
  $('#b-excel', raiz).onclick = async () => {
    const filas = await intentar(() => api.consultarBitacora(filtros(), MAX_EXCEL, 0));
    if (!filas.length) return avisar('No hay movimientos para descargar');
    if (filas[0].total > MAX_EXCEL) avisar(`Se descargan los ${MAX_EXCEL} más recientes; acote las fechas para ver el resto`);
    api.descargarExcel(filas.map(r => ({
      Fecha: fecha(r.en), Usuario: r.usuario || 'Sistema', Correo: r.correo || '', Nivel: NIVELES[r.nivel] || r.nivel || '',
      Acción: ACCIONES[r.accion] || r.accion, Qué: TABLAS[r.tabla] || r.tabla, Registro: r.referencia || r.registro_id,
      CLUES: r.clues || '', Unidad: nombreUnidad(r.clues), Dato: r.dato || '', Antes: r.dato ? valor(r.antes?.[r.dato]) : '',
      Después: r.dato ? valor(r.despues?.[r.dato]) : cambio(r), Solicitud: r.solicitud_id || '',
    })), `bitacora_${hoy()}.xlsx`, 'Bitácora');
  };
  await cargar();
}
