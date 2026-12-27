// Única capa que habla con Supabase. Los permisos los aplica la base de datos.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const configurada = /^https:\/\//.test(SUPABASE_URL) || /^http:\/\/mock\./.test(SUPABASE_URL);
const sb = window.supabase.createClient(configurada ? SUPABASE_URL : 'https://sin-configurar.invalid', SUPABASE_ANON_KEY);
const PAGINA = 1000;
const COLUMNAS = 'id,folio,clues,area_id,area_original,nombre_original,cnis_clave,marca,modelo,serie,num_inventario,' +
  'anio_adquisicion,estado,nivel_tecnologico,criticidad,tipo_mantenimiento,contrato,propiedad,garantia_fin,estado_registro,' +
  'unidades(nombre),cat_cnis(nombre),areas(nombre)';

// Los mensajes de la base no nombran al administrador ante los demás niveles.
const sinAdmin = (m) => String(m ?? '').replace(/Coordinación o administrador/g, 'Coordinación')
  .replace(/^Solo el administrador .*/, 'No tiene permiso para esta acción')
  // "Baja" es el proceso con dictamen; quitar un equipo del inventario se llama "eliminar" (Daniel, v1.5.1).
  .replace(/no está dado de baja/g, 'no está eliminado').replace(/(ya )?está dado de baja/g, (_, ya) => `${ya ? 'ya ' : ''}fue eliminado del inventario`);

function ok({ data, error }) {
  if (error) throw new Error(sinAdmin(error.message));
  return data;
}

export async function login(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Correo o contraseña incorrectos');
}
// Sin internet el cierre en el servidor falla: igual se borra la sesión de este navegador.
export async function logout() {
  const { error } = await sb.auth.signOut().catch(e => ({ error: e }));
  if (error) await sb.auth.signOut({ scope: 'local' }).catch(() => {});
}
export async function sesionActiva() { return (await sb.auth.getSession()).data.session; }

export async function miPerfil() {
  const { data: { user } } = await sb.auth.getUser();
  const perfil = ok(await sb.from('perfiles').select('user_id,nombre,nivel,clues,oficina_id,departamento_id,activo').eq('user_id', user.id).maybeSingle());
  if (!perfil || !perfil.activo) throw new Error('Su usuario no está activo. Contacte a la Coordinación.');
  return perfil;
}

export const catalogos = async () => ({
  areas: ok(await sb.from('areas').select('id,nombre,critica').order('nombre')),
  // La base solo devuelve las unidades que el usuario puede ver (su región, o todas si es central).
  unidades: ok(await sb.from('unidades').select('clues,nombre,tipo,es_hospital,nivel_atencion,municipio,oficina_id,puede_dar_altas').order('nombre')),
  oficinas: ok(await sb.from('oficinas_regionales').select('id,nombre,centros_salud_esperados,hospitales_esperados').order('nombre')),
  departamentos: ok(await sb.from('departamentos').select('id,nombre,funcion,activo').order('nombre')),
  // Nombre de todas las unidades, solo para préstamos.
  directorio: ok(await sb.rpc('directorio_unidades')),
});

export const resumenUnidades = async () => ok(await sb.from('resumen_unidades').select('*').order('nombre'));
export async function actualizarOficina(id, cambios) {
  const filas = ok(await sb.from('oficinas_regionales').update(cambios).eq('id', id).select('id'));
  if (!filas.length) throw new Error('No se pudo guardar la región');
}

function aplicarFiltros(q, f) {
  if (f.clues) q = q.eq('clues', f.clues);
  if (f.varias_clues?.length) q = q.in('clues', f.varias_clues);
  if (f.area_id) q = q.eq('area_id', f.area_id);
  if (f.sin_area) q = q.is('area_id', null);
  if (f.estado) q = q.eq('estado', f.estado);
  if (f.nivel_tecnologico) q = q.eq('nivel_tecnologico', f.nivel_tecnologico);
  if (f.criticidad) q = q.eq('criticidad', f.criticidad);
  q = q.eq('estado_registro', f.estado_registro || 'activo');
  if (f.texto) {
    const t = f.texto.replace(/[,()*%]/g, ' ').trim();
    if (t) q = q.or(['folio', 'nombre_original', 'marca', 'modelo', 'serie', 'num_inventario'].map(c => `${c}.ilike.*${t}*`).join(','));
  }
  return q;
}

export async function listarEquipos(filtros, { desde = 0, hasta = 499 } = {}) {
  const r = await aplicarFiltros(sb.from('equipos').select(COLUMNAS, { count: 'exact' }), filtros).order('folio').range(desde, hasta);
  return { data: ok(r), count: r.count ?? r.data.length };
}

export async function todosLosEquipos(filtros) {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await aplicarFiltros(sb.from('equipos').select(COLUMNAS), filtros).order('folio').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}

// En bloques de 200 para no rebasar el largo de URL ni el máximo de renglones por respuesta.
export async function costos(ids) {
  const res = {};
  for (let i = 0; i < ids.length; i += 200) {
    const filas = ok(await sb.from('equipo_costos').select('equipo_id,costo').in('equipo_id', ids.slice(i, i + 200)));
    for (const r of filas) res[r.equipo_id] = r.costo;
  }
  return res;
}

export async function actualizarEquipo(id, cambios) {
  const permitido = {};
  for (const k of ['area_id', 'estado']) if (k in cambios) permitido[k] = cambios[k];
  const filas = ok(await sb.from('equipos').update(permitido).eq('id', id).select('id'));
  if (!filas.length) throw new Error('No se pudo guardar: el equipo ya no está disponible para su usuario');
  return filas;
}

const rpc = async (fn, args) => ok(await sb.rpc(fn, args));
export const solicitarCambio = (equipoId, campo, valorNuevo, motivo) =>
  rpc('solicitar_cambio', { p_equipo_id: equipoId, p_campo: campo, p_valor_nuevo: valorNuevo, p_motivo: motivo });
export const resolverSolicitud = (id, autorizar, comentario) =>
  rpc('resolver_solicitud', { p_id: id, p_autorizar: autorizar, p_comentario: comentario });
export const listarSolicitudes = async (estado = 'pendiente') =>
  ok(await sb.from('solicitudes_cambio').select('id,equipo_id,clues,campo,valor_actual,valor_nuevo,motivo,solicitada_en,estado,resuelta_en,comentario, equipos(folio,nombre_original)').eq('estado', estado).order('solicitada_en'));
export const habilitarAltas = (clues, habilitar) => rpc('habilitar_altas', { p_clues: clues, p_habilitar: habilitar });
export const darAlta = (d) => rpc('dar_alta_equipo', {
  p_clues: d.clues, p_nombre_original: d.nombre_original, p_marca: d.marca || null, p_modelo: d.modelo || null,
  p_serie: d.serie || null, p_num_inventario: d.num_inventario || null, p_area_id: d.area_id || null,
  p_estado: d.estado, p_anio: d.anio_adquisicion || null });
export const darBaja = (id, motivo) => rpc('dar_baja', { p_equipo_id: id, p_motivo: motivo });
export const revertirBaja = (id, motivo) => rpc('revertir_baja', { p_equipo_id: id, p_motivo: motivo });
export const registrarPrestamo = (equipoId, destino, motivo) =>
  rpc('registrar_prestamo', { p_equipo_id: equipoId, p_clues_destino: destino, p_motivo: motivo });
export const registrarDevolucion = (id) => rpc('registrar_devolucion', { p_prestamo_id: id });
export const listarPrestamos = async () =>
  ok(await sb.from('prestamos').select('id,equipo_id,clues_origen,clues_destino,motivo,prestado_en,devuelto_en, equipos(folio,nombre_original)').is('devuelto_en', null).order('prestado_en'));
// Equipos sin clave CNIS (la vista solo responde a Coordinación y administrador): por página, y completos para el Excel.
const COLS_PENDIENTE = 'id,folio,clues,nombre_original,marca,modelo,serie,num_inventario';
export async function pendientesCnis(filtros = {}, { desde = 0, hasta = 99 } = {}) {
  const r = await aplicarFiltros(sb.from('equipos_pendientes_cnis').select(COLS_PENDIENTE, { count: 'exact' }), filtros).order('folio').range(desde, hasta);
  return { data: ok(r), count: r.count ?? r.data.length };
}
export async function todosLosPendientesCnis(filtros = {}) {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await aplicarFiltros(sb.from('equipos_pendientes_cnis').select(COLS_PENDIENTE), filtros).order('folio').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const importarEquipos = (archivo, filas) => rpc('importar_equipos', { p_archivo: archivo, p_filas: filas });
export const registrarUnidad = (unidad) => rpc('registrar_unidad', { p_unidad: unidad });
export const importarInventarioUnidad = (unidad, archivo, filas) =>
  rpc('importar_inventario_unidad', { p_unidad: unidad, p_archivo: archivo, p_filas: filas });

// Bitácora: la base solo responde al administrador con 2FA; a cualquier otro le niega el acceso.
export const consultarBitacora = (f = {}, limite = 100, desplazamiento = 0) => rpc('consultar_bitacora', {
  p_desde: f.desde || null, p_hasta: f.hasta || null, p_tabla: f.tabla || null, p_accion: f.accion || null,
  p_clues: f.clues || null, p_usuario: f.usuario || null, p_texto: f.texto || null,
  p_limite: limite, p_desplazamiento: desplazamiento });
export const usuariosEnBitacora = () => rpc('usuarios_en_bitacora', {});

export function descargarExcel(filas, nombreArchivo, nombreHoja = 'Inventario') {
  const hoja = window.XLSX.utils.json_to_sheet(filas);
  const libro = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(libro, hoja, nombreHoja);
  window.XLSX.writeFile(libro, nombreArchivo);
}
// Varias hojas en un mismo archivo: [{ nombre, filas }]. Una hoja sin filas lleva solo una nota.
export function descargarLibro(hojas, nombreArchivo) {
  const libro = window.XLSX.utils.book_new();
  for (const { nombre, filas } of hojas)
    window.XLSX.utils.book_append_sheet(libro, window.XLSX.utils.json_to_sheet(filas.length ? filas : [{ Nota: 'Ninguno' }]), nombre);
  window.XLSX.writeFile(libro, nombreArchivo);
}

// Buscador CNIS: todos leen el catálogo; el costo de referencia solo llega a Coordinación y administrador.
export async function listarCnis() {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await sb.from('cat_cnis').select('clave,nombre,tipo_bien,nivel_tecnologico,criticidad').order('clave').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const costosCnis = async () =>
  Object.fromEntries(ok(await sb.from('cnis_costos').select('clave,costo_referencia')).map(r => [r.clave, r.costo_referencia]));

// Columnas que se leen (quién hizo algo se lee por nombre, nunca por identificador: la base no lo entrega).
const COLS_FALLA = 'id,folio,equipo_id,clues,descripcion,fuera_servicio,riesgo,estado,proveedor,departamento_id,etapa,espera_refaccion,salida,falla_desde,quien_reporta,contacto,reportado_por_nombre,reportado_en,actualizado_en,resuelto_en';
const COLS_VISITA = 'id,folio,clues,fecha,porcentaje,estado,observaciones,creada_por_nombre,creada_en,cerrada_en,tipo_muestra,criterios';

// Reportes de falla de alta tecnología (la base filtra por unidad o región; se escribe solo por funciones).
export const listarFallas = async () =>
  ok(await sb.from('reportes_falla').select(`${COLS_FALLA}, equipos(folio,nombre_original,marca,modelo,serie)`).order('reportado_en', { ascending: false }));
export const notasFalla = async (id) =>
  ok(await sb.from('reportes_falla_notas').select('texto,autor_nombre,escrita_en').eq('reporte_id', id).order('escrita_en'));
export const reportarFalla = (equipoId, d) => rpc('reportar_falla', { p_equipo_id: equipoId, p_descripcion: d.descripcion,
  p_fuera_servicio: d.fuera_servicio === 'true', p_desde: d.desde || null, p_quien_reporta: d.quien || null, p_contacto: d.contacto || null });
export const revisarFalla = (id, accion, nota) => rpc('revisar_falla', { p_reporte_id: id, p_accion: accion, p_nota: nota || null });
export const resolverFalla = (id, datos) => rpc('resolver_falla', { p_reporte_id: id, p_datos: datos });
export const confirmarFalla = (id, funciona, nota) => rpc('confirmar_falla', { p_reporte_id: id, p_funciona: funciona, p_nota: nota || null });
export const fallaSinReparacion = (id, proyectoId, motivo) => rpc('falla_sin_reparacion', { p_reporte_id: id, p_proyecto_id: proyectoId, p_motivo: motivo });
export const fallasAtrasadas = async () => ok(await sb.from('fallas_atrasadas').select('id,folio,clues,riesgo,etapa,departamento_id,dias_sin_movimiento,me_toca'));
// Garantía y contrato vigentes de un equipo, en una frase, para quien reporta su falla.
export async function coberturaEquipo(id) {
  const [e, c] = await Promise.all([sb.from('equipos').select('garantia_fin').eq('id', id).maybeSingle(),
    sb.from('equipo_contratos').select('contrato_id,contratos(numero,proveedor)').eq('equipo_id', id).is('hasta', null)]);
  const fin = ok(e)?.garantia_fin, partes = ok(c).filter(x => x.contratos).map(x => `Contrato ${x.contratos.numero} con ${x.contratos.proveedor}`);
  if (fin && fin >= new Date().toLocaleDateString('en-CA')) partes.unshift(`En garantía hasta el ${fin.split('-').reverse().join('/')}`);
  return partes.join(' · ');
}
export const notaFalla = (id, texto) => rpc('nota_falla', { p_reporte_id: id, p_texto: texto });
export const seguimientoFalla = (id, estado, proveedor, nota, esperaRefaccion) =>
  rpc('seguimiento_falla', { p_reporte_id: id, p_estado: estado, p_proveedor: proveedor || null, p_nota: nota || null, p_espera_refaccion: esperaRefaccion ?? null });
export const turnarFalla = (id, departamentoId) => rpc('turnar_falla', { p_reporte_id: id, p_departamento_id: departamentoId || null });
export const ajustarRiesgoFalla = (id, riesgo, nota) => rpc('ajustar_riesgo_falla', { p_reporte_id: id, p_riesgo: riesgo, p_nota: nota });

// Avisos dentro de la plataforma (v1.7.0): fallas de riesgo alto, para la oficina regional y Coordinación.
export async function avisos() {
  const [lista, leidos] = await Promise.all([
    sb.from('avisos').select('id,tipo,clues,equipo_id,referencia,titulo,detalle,creado_en').order('creado_en', { ascending: false }).limit(50),
    sb.from('avisos_leidos').select('aviso_id')]);
  const vistos = new Set(ok(leidos).map(x => x.aviso_id));
  return ok(lista).map(a => ({ ...a, leido: vistos.has(a.id) }));
}
export const marcarAvisosLeidos = (ids) => rpc('marcar_avisos_leidos', { p_ids: ids });
export const marcarAreaCritica = (id, critica) => rpc('marcar_area_critica', { p_area_id: id, p_critica: critica });

// Calendario de mantenimiento preventivo (v1.7.0).
export async function calendarioPreventivo() {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await sb.from('calendario_preventivo').select('*').order('folio').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const frecuenciasCnis = async () => ok(await sb.from('cat_cnis').select('clave,nombre,criticidad,frecuencia_preventivo').order('clave'));
export const fijarFrecuenciaCnis = (clave, meses) => rpc('fijar_frecuencia_cnis', { p_clave: clave, p_meses: meses });
export const fijarFrecuenciaEquipo = (id, meses) => rpc('fijar_frecuencia_equipo', { p_equipo_id: id, p_meses: meses });

// Validación por muestreo. La base solo devuelve a la unidad y a la región las visitas cerradas.
export const listarVisitas = async () =>
  ok(await sb.from('visitas_validacion').select(`${COLS_VISITA}, visita_equipos(equipo_id,resultado)`).order('creada_en', { ascending: false }));
export async function detalleVisita(id) {
  const [visita, muestra, sobrantes] = await Promise.all([
    sb.from('visitas_validacion').select(COLS_VISITA).eq('id', id).then(ok).then(f => f[0]),
    sb.from('visita_equipos').select('*, equipos(folio,nombre_original,marca,modelo,serie)').eq('visita_id', id).order('equipo_id').then(ok),
    sb.from('visita_sobrantes').select('*').eq('visita_id', id).order('id').then(ok),
  ]);
  if (!visita) throw new Error('La visita no existe o aún no está disponible para su usuario');
  return { visita, muestra, sobrantes };
}
export const crearVisita = (clues, fecha, porcentaje, criterios = null) =>
  rpc('crear_visita', { p_clues: clues, p_fecha: fecha, p_porcentaje: porcentaje, p_criterios: criterios });
// Equipos activos de una unidad con los datos que sirven para definir la muestra (solo Coordinación y administrador).
export async function equiposParaMuestra(clues) {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await sb.from('equipos').select('id,area_id,cnis_clave,nivel_tecnologico,criticidad,nombre_original,cat_cnis(nombre,clasificacion)')
      .eq('clues', clues).eq('estado_registro', 'activo').order('id').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const nombresCnis = async (claves) => claves.length
  ? Object.fromEntries(ok(await sb.from('cat_cnis').select('clave,nombre').in('clave', claves)).map(r => [r.clave, r.nombre])) : {};
export const validarEquipo = (visita, equipo, resultado, estado, areaId, foto, nota) => rpc('validar_equipo', {
  p_visita_id: visita, p_equipo_id: equipo, p_resultado: resultado, p_estado: estado || null, p_area_id: areaId, p_foto: foto, p_nota: nota || null });
export const registrarSobrante = (visita, d) => rpc('registrar_sobrante', {
  p_visita_id: visita, p_nombre: d.nombre, p_marca: d.marca || null, p_modelo: d.modelo || null, p_serie: d.serie || null,
  p_area_id: d.area_id, p_estado: d.estado, p_foto: d.foto, p_nota: d.nota || null });
export const sobranteConFoto = async (visita, foto) =>
  ok(await sb.from('visita_sobrantes').select('id').eq('visita_id', visita).eq('foto', foto)).length > 0;
export const cerrarVisita = (id, observaciones) => rpc('cerrar_visita', { p_visita_id: id, p_observaciones: observaciones || null });
export const altaDeSobrante = (id) => rpc('alta_de_sobrante', { p_sobrante_id: id });
// yaSubida: al reenviar lo capturado sin conexión, si la foto ya había llegado no es error.
export async function subirFotoValidacion(ruta, blob, { yaSubida = false } = {}) {
  const { error } = await sb.storage.from('validacion').upload(ruta, blob, { contentType: 'image/jpeg' });
  if (error && yaSubida && /already exists|duplicate/i.test(error.message)) return ruta;
  if (error) throw new Error((/fetch|network/i.test(error.message) ? '' : 'No se pudo subir la foto: ') + error.message);
  return ruta;
}
export async function fotoValidacion(ruta) {
  const { data, error } = await sb.storage.from('validacion').download(ruta);
  if (error) throw new Error('No se pudo abrir la foto');
  return data;
}

// Directorios (oficina regional, Coordinación y administrador; la base filtra por región).
export const listarPersonal = async () =>
  ok(await sb.from('directorio_personal').select('id,clues,nombre,puesto,telefono,correo,activo').order('nombre'));
export const listarProveedores = async () =>
  ok(await sb.from('proveedores').select('id,nombre,contacto,telefono,correo,servicio,activo').order('nombre'));
export async function guardarEnDirectorio(tabla, datos, id) {
  const q = id ? sb.from(tabla).update(datos).eq('id', id) : sb.from(tabla).insert(datos);
  const filas = ok(await q.select('id'));
  if (!filas.length) throw new Error('No se pudo guardar: fuera de su alcance');
}

// ---- Seguridad de la cuenta ----
const URL_APP = () => location.origin + location.pathname;
export async function recuperarContrasena(email) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: URL_APP() });
  if (error) throw new Error('No se pudo enviar el correo: ' + error.message);
}
// Id de la sesión: viene en el token y no cambia al renovarla ni al verificar la 2FA.
async function idSesion() {
  const { access_token: token } = (await sb.auth.getSession()).data.session;
  return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id;
}
// Junto con la contraseña se anota en la cuenta en qué sesión se definió (ver faltaContrasena).
export async function definirContrasena(password) {
  const { error } = await sb.auth.updateUser({ password, data: { contrasena_sesion: await idSesion() } });
  if (error) throw new Error(error.message);
}
// true si la sesión se abrió con un enlace de correo (invitación o recuperación) y en ella aún no se define la
// contraseña. Sale de la propia sesión y de la cuenta, no de la dirección: así no se pierde al recargar o cerrar
// la página ni se confunde con otra cuenta que use el mismo navegador.
export async function faltaContrasena() {
  const metodos = ((await nivelSesion()).currentAuthenticationMethods || []).map(m => m.method ?? m);
  if (!metodos.length || metodos.includes('password')) return false;
  const { data: { user }, error } = await sb.auth.getUser();
  if (error) throw new Error(error.message);
  return user.user_metadata?.contrasena_sesion !== await idSesion();
}
// currentLevel = nivel de la sesión; nextLevel = 'aal2' si la cuenta ya tiene 2FA registrada.
export async function nivelSesion() {
  const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw new Error(error.message);
  return data;
}
export async function factorTotp() {
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) throw new Error(error.message);
  return data.totp[0] || null;
}
export async function registrarTotp() {
  // Quita registros a medias de intentos anteriores para poder empezar de nuevo.
  const { data: lista } = await sb.auth.mfa.listFactors();
  for (const f of (lista?.all || []).filter(f => f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Inventario Estatal' });
  if (error) throw new Error(error.message);
  return { id: data.id, qr: data.totp.qr_code, secreto: data.totp.secret };
}
export async function verificarCodigo(factorId, code) {
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error('Código incorrecto o vencido');
}

// ---- Usuarios (administrador y Coordinación; la regional solo consulta los de sus unidades) ----
export const listarUsuarios = async () =>
  ok(await sb.from('perfiles').select('user_id,nombre,nivel,clues,oficina_id,departamento_id,correo,activo,creado_en').order('nombre'));
// Departamentos de la Coordinación (0035): todos ven todos los reportes; cada quien recibe avisos de lo suyo.
export const fijarDepartamento = (userId, departamentoId) => rpc('fijar_departamento', { p_user: userId, p_departamento_id: departamentoId || null });
export const guardarDepartamento = (id, nombre, activo, funcion) => rpc('guardar_departamento', { p_id: id, p_nombre: nombre, p_activo: activo, p_funcion: funcion });
export async function gestionarUsuario(cuerpo) {
  const { data, error } = await sb.functions.invoke('gestionar-usuario', { body: cuerpo });
  if (error) {
    let msg = error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* respuesta sin JSON */ }
    throw new Error(msg);
  }
  return data;
}

// ---- Catálogos (carga solo el administrador) y tablero estatal ----
export const cargarCatalogo = (tipo, filas) => rpc(`cargar_catalogo_${tipo}`, { p_filas: filas });
export const catClues = async () =>
  ok(await sb.from('cat_clues').select('clues,nombre,tipo,categoria,nivel_atencion,municipio,oficina_id').order('nombre'));
export const totalCnis = async () => {
  const r = await sb.from('cat_cnis').select('clave', { count: 'exact', head: true });
  if (r.error) throw new Error(r.error.message);
  return r.count;
};
// Totales agrupados por región, estado, nivel y criticidad (la base filtra por el alcance del usuario).
export async function tableroTotales() {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await sb.from('tablero_totales').select('*').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const tableroCriticos = async () => ok(await sb.from('tablero_criticos').select('*').order('oficina').order('unidad').order('folio'));

// Solicitudes de baja (v1.4.0). El dictamen se guarda como objeto (formato B desde v1.6.0) o como archivo
// expedido por un proveedor, en la carpeta privada "bajas/<id de la solicitud>/…".
const COLS_BAJA = 'id,folio,equipo_id,clues,motivo,estado,estado_equipo_anterior,dictamen,solicitada_por_nombre,solicitada_en,actualizada_en,cerrada_en,' +
  'archivo_dictamen,archivo_nombre,cancelacion_pedida_en,cancelacion_motivo,cancelacion_pedida_por_nombre';
export const listarBajas = async () =>
  ok(await sb.from('solicitudes_baja').select(`${COLS_BAJA}, equipos(folio,nombre_original,marca,modelo,serie,num_inventario,anio_adquisicion,cnis_clave)`).order('solicitada_en', { ascending: false }));
export const pasosBaja = async (id) =>
  ok(await sb.from('solicitudes_baja_pasos').select('estado,nota,autor_nombre,nivel,hecho_en').eq('solicitud_id', id).order('hecho_en'));
export const solicitarBaja = (equipoId, motivo) => rpc('solicitar_baja', { p_equipo_id: equipoId, p_motivo: motivo });
export const guardarDictamen = (id, dictamen) => rpc('guardar_dictamen', { p_solicitud_id: id, p_dictamen: dictamen });
export const avanzarBaja = (id, estado, nota) => rpc('avanzar_baja', { p_solicitud_id: id, p_estado: estado, p_nota: nota || null });
export const adjuntarDictamen = (id, ruta, nombre) => rpc('adjuntar_dictamen', { p_solicitud_id: id, p_ruta: ruta, p_nombre: nombre });
export const pedirCancelacionBaja = (id, motivo) => rpc('pedir_cancelacion_baja', { p_solicitud_id: id, p_motivo: motivo });
// Nombre seguro para Storage: sin acentos, espacios ni símbolos.
const nombreSeguro = (n) => String(n || 'archivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
export async function subirArchivoBaja(solicitudId, carpeta, archivo) {
  const ruta = `${solicitudId}/${carpeta}/${Date.now()}-${nombreSeguro(archivo.name)}`;
  const { error } = await sb.storage.from('bajas').upload(ruta, archivo, { contentType: archivo.type || 'application/octet-stream' });
  if (error) throw new Error((/fetch|network/i.test(error.message) ? '' : 'No se pudo subir el archivo: ') + error.message);
  return ruta;
}
export async function archivoBaja(ruta) {
  const { data, error } = await sb.storage.from('bajas').download(ruta);
  if (error) throw new Error('No se pudo abrir el archivo');
  return data;
}

// Proyectos de sustitución (v1.4.0): los maneja Coordinación; la unidad y la región ven los que tienen equipo suyo.
const COLS_PROYECTO = 'id,folio,nombre,descripcion,ejercicio,fuente_financiamiento,estado,creado_en,actualizado_en';
export const listarProyectos = async () =>
  ok(await sb.from('proyectos_sustitucion').select(COLS_PROYECTO).order('creado_en', { ascending: false }));
export const equiposEnProyectos = async () =>
  ok(await sb.from('proyecto_equipos').select('equipo_id,proyecto_id,agregado_en, equipos(folio,clues,nombre_original,marca,modelo,serie,estado,estado_registro)'));
export const crearProyecto = (d) => rpc('crear_proyecto', {
  p_nombre: d.nombre, p_descripcion: d.descripcion || null, p_ejercicio: d.ejercicio ? Number(d.ejercicio) : null, p_fuente: d.fuente_financiamiento || null });
export const editarProyecto = (id, d) => rpc('editar_proyecto', {
  p_id: id, p_nombre: d.nombre, p_descripcion: d.descripcion || null, p_ejercicio: d.ejercicio ? Number(d.ejercicio) : null,
  p_fuente: d.fuente_financiamiento || null, p_estado: d.estado });
export const agregarEquipoProyecto = (proyectoId, equipoId) => rpc('agregar_equipo_proyecto', { p_proyecto_id: proyectoId, p_equipo_id: equipoId });
export const quitarEquipoProyecto = (proyectoId, equipoId) => rpc('quitar_equipo_proyecto', { p_proyecto_id: proyectoId, p_equipo_id: equipoId });
export const equiposPorFolio = async (folios) => folios.length
  ? ok(await sb.from('equipos').select('id,folio').in('folio', folios)) : [];

// Expediente por equipo (v1.5.0): contratos, propiedad, servicios y todo el historial de un equipo.
const COLS_CONTRATO = 'id,numero,tipo,proveedor,objeto,vigencia_inicio,vigencia_fin';
const COLS_SERVICIO = 'id,folio,equipo_id,clues,tipo,fecha,realizado_por,proveedor,contrato_id,orden_servicio,reporte_falla_id,' +
  'diagnostico,acciones,refacciones,estado_final,observaciones,tiempo_horas,registrado_por_nombre,registrado_en';
export const listarContratos = async () => ok(await sb.from('contratos').select(COLS_CONTRATO).order('numero'));
export const equiposDeContratos = async () =>
  ok(await sb.from('equipo_contratos').select('equipo_id,contrato_id,desde,hasta, equipos(folio,clues,nombre_original,marca,modelo,serie)').is('hasta', null));
export const crearContrato = (d) => rpc('crear_contrato', { p_numero: d.numero, p_tipo: d.tipo, p_proveedor: d.proveedor,
  p_objeto: d.objeto || null, p_inicio: d.vigencia_inicio || null, p_fin: d.vigencia_fin || null });
export const editarContrato = (id, d) => rpc('editar_contrato', { p_id: id, p_numero: d.numero, p_tipo: d.tipo, p_proveedor: d.proveedor,
  p_objeto: d.objeto || null, p_inicio: d.vigencia_inicio || null, p_fin: d.vigencia_fin || null });
export const asignarContrato = (equipoId, contratoId, desde) =>
  rpc('asignar_contrato', { p_equipo_id: equipoId, p_contrato_id: contratoId, p_desde: desde || null });
export const cerrarContratoEquipo = (equipoId, contratoId, hasta) =>
  rpc('cerrar_contrato_equipo', { p_equipo_id: equipoId, p_contrato_id: contratoId, p_hasta: hasta || null });
export const fijarGarantia = (equipoId, fin) => rpc('fijar_garantia', { p_equipo_id: equipoId, p_fin: fin || null });
export const fijarPropiedad = (equipoId, propiedad) => rpc('fijar_propiedad', { p_equipo_id: equipoId, p_propiedad: propiedad || null });
export const registrarServicio = (equipoId, datos) => rpc('registrar_servicio', { p_equipo_id: equipoId, p_datos: datos });

export async function expediente(equipoId) {
  const [equipo, contratos, servicios, fallas, prestamos, bajas, proyecto, vales, necesidades] = await Promise.all([
    sb.from('equipos').select(COLUMNAS).eq('id', equipoId).maybeSingle(),
    sb.from('equipo_contratos').select(`contrato_id,desde,hasta, contratos(${COLS_CONTRATO})`).eq('equipo_id', equipoId).order('desde', { ascending: false }),
    sb.from('servicios_equipo').select(COLS_SERVICIO).eq('equipo_id', equipoId).order('fecha', { ascending: false }),
    sb.from('reportes_falla').select(COLS_FALLA).eq('equipo_id', equipoId).order('reportado_en', { ascending: false }),
    sb.from('prestamos').select('id,clues_origen,clues_destino,motivo,prestado_en,devuelto_en').eq('equipo_id', equipoId).order('prestado_en', { ascending: false }),
    sb.from('solicitudes_baja').select(COLS_BAJA).eq('equipo_id', equipoId).order('solicitada_en', { ascending: false }),
    sb.from('proyecto_equipos').select('proyecto_id, proyectos_sustitucion(folio,nombre,estado)').eq('equipo_id', equipoId).maybeSingle(),
    sb.from('vales_equipo').select(COLS_VALE).eq('equipo_id', equipoId).order('salida_en', { ascending: false }),
    sb.from('necesidades_equipo').select(COLS_NECESIDAD).eq('equipo_id', equipoId).order('solicitada_en', { ascending: false }),
  ]);
  const e = ok(equipo);
  if (!e) throw new Error('El equipo no existe o no tiene acceso a él');
  const f = ok(fallas);
  const notas = f.length ? ok(await sb.from('reportes_falla_notas').select('reporte_id,texto,autor_nombre,escrita_en').in('reporte_id', f.map(x => x.id)).order('escrita_en')) : [];
  return { equipo: e, contratos: ok(contratos), servicios: ok(servicios), fallas: f.map(x => ({ ...x, notas: notas.filter(n => n.reporte_id === x.id) })),
    prestamos: ok(prestamos), bajas: ok(bajas), proyecto: ok(proyecto)?.proyectos_sustitucion ?? null, vales: ok(vales), necesidades: ok(necesidades) };
}

// v1.8.0: vales de equipo, insumos, vencimientos y alertas sanitarias.
const COLS_VALE = 'id,folio,equipo_id,clues,tipo,entrega,recibe,destino,motivo,accesorios,salida_en,regreso_estimado,regreso_en,regreso_nota,registrado_por_nombre,registrado_en';
export const listarVales = async () =>
  ok(await sb.from('vales_equipo').select(`${COLS_VALE}, equipos(folio,nombre_original,marca,modelo,serie,num_inventario)`).order('salida_en', { ascending: false }));
export const registrarVale = (equipoId, datos) => rpc('registrar_vale', { p_equipo_id: equipoId, p_datos: datos });
export const cerrarVale = (id, fecha, nota) => rpc('cerrar_vale', { p_vale_id: id, p_fecha: fecha || null, p_nota: nota || null });
export const listarInsumos = async () => ok(await sb.from('insumos').select('id,nombre,tipo,unidad_medida,cnis_clave,consumo_anual,activo').order('cnis_clave').order('nombre'));
export const guardarInsumo = (id, datos) => rpc('guardar_insumo', { p_id: id ?? null, p_datos: datos });
export const necesidadesInsumos = async () => ok(await sb.from('necesidades_insumos').select('*').order('unidad').order('insumo'));
export const vencimientos = async () => ok(await sb.from('vencimientos').select('*').order('vence'));
const COLS_ALERTA = 'id,folio,fuente,referencia,fecha,titulo,descripcion,marca,modelo,cnis_clave,accion,vigente,creada_en';
export const listarAlertasSanitarias = async () => ok(await sb.from('alertas_sanitarias').select(COLS_ALERTA).order('fecha', { ascending: false }));
export const alertasEquipos = async () => ok(await sb.from('alertas_equipos').select('*').order('unidad').order('folio'));
export const registrarAlertaSanitaria = (datos) => rpc('registrar_alerta_sanitaria', { p_datos: datos });
export const cerrarAlertaSanitaria = (id) => rpc('cerrar_alerta_sanitaria', { p_id: id });
export const atenderAlerta = (alertaId, equipoId, nota) => rpc('atender_alerta', { p_alerta_id: alertaId, p_equipo_id: equipoId, p_nota: nota });

// Necesidades de equipo (v1.14.0): la unidad pide sustitución, ampliación o nueva tecnología; la base decide quién puede cada paso.
const COLS_NECESIDAD = 'id,folio,tipo,clues,area_id,equipo_id,equipo_requerido,cnis_clave,cantidad,finalidad,justificacion,estado,proyecto_id,' +
  'solicitada_por_nombre,solicitada_en,actualizada_en';
export async function listarNecesidades() {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await sb.from('necesidades_equipo').select(`${COLS_NECESIDAD}, equipos(folio,nombre_original,marca,modelo,serie,num_inventario,estado_registro), areas(nombre)`)
      .order('solicitada_en', { ascending: false }).order('id').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const pasosNecesidad = async (id) =>
  ok(await sb.from('necesidades_equipo_pasos').select('estado,nota,autor_nombre,nivel,hecho_en').eq('necesidad_id', id).order('hecho_en').order('id'));
export const pedirEquipo = (datos) => rpc('pedir_equipo', { p_datos: datos });
export const corregirNecesidad = (id, datos) => rpc('corregir_necesidad', { p_id: id, p_datos: datos });
export const avanzarNecesidad = (id, estado, nota) => rpc('avanzar_necesidad', { p_id: id, p_estado: estado, p_nota: nota || null });
export const proyectoDeNecesidad = (id, proyectoId) => rpc('proyecto_de_necesidad', { p_id: id, p_proyecto_id: proyectoId || null });
// Un renglón por equipo a sustituir, con su petición, su dictamen y su proyecto.
export async function seguimientoSustitucion() {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    const pag = ok(await sb.from('seguimiento_sustitucion').select('*').order('folio').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}

// Ratificación de inventarios por las unidades. Se lee por tabla o resumen y se escribe solo por funciones.
const COLS_RATIFICACION = 'id,folio,clues,periodo,fecha_limite,estado,ratificada_por_nombre,ratificada_en,director,total_equipos,total_confirmados,total_no_localizados,total_faltantes';
export const resumenRatificaciones = () => rpc('resumen_ratificaciones', {});
export const avanceRatificacion = (id) => rpc('avance_ratificacion', { p_id: id });
export async function ratificacion(id) {
  const [r] = ok(await sb.from('ratificaciones').select(COLS_RATIFICACION).eq('id', id));
  if (!r) throw new Error('La ratificación no existe o no está disponible para su usuario');
  return r;
}
export const constancias = async (clues) =>
  ok(await sb.from('ratificaciones').select(COLS_RATIFICACION).eq('clues', clues).in('estado', ['ratificada', 'sustituida']).order('id', { ascending: false }));
export async function equiposRatificacion(id, resultado) {
  const filas = [];
  for (let i = 0; ; i += PAGINA) {
    let q = sb.from('ratificacion_equipos').select('equipo_id,resultado,nota,copia,resolucion,resolucion_nota,equipos(folio,nombre_original,marca,modelo,serie,area_id)').eq('ratificacion_id', id);
    if (resultado) q = q.eq('resultado', resultado);
    const pag = ok(await q.order('equipo_id').range(i, i + PAGINA - 1));
    filas.push(...pag);
    if (pag.length < PAGINA) return filas;
  }
}
export const faltantesRatificacion = async (id) => ok(await sb.from('ratificacion_faltantes').select('*').eq('ratificacion_id', id).order('id'));
export const abrirRatificacion = (clues, periodo, fecha) => rpc('abrir_ratificacion', { p_clues: clues, p_periodo: periodo, p_fecha_limite: fecha });
export const cambiarLimiteRatificacion = (id, fecha) => rpc('cambiar_limite_ratificacion', { p_id: id, p_fecha_limite: fecha });
export const cancelarRatificacion = (id, motivo) => rpc('cancelar_ratificacion', { p_id: id, p_motivo: motivo });
export const reabrirRatificacion = (id, motivo, fecha) => rpc('reabrir_ratificacion', { p_id: id, p_motivo: motivo, p_fecha_limite: fecha });
export const marcarNoLocalizado = (id, equipoId, noLocalizado, nota) =>
  rpc('marcar_no_localizado', { p_id: id, p_equipo_id: equipoId, p_no_localizado: noLocalizado, p_nota: nota || null });
export const ratificarArea = (id, areaId, equipos) => rpc('ratificar_area', { p_id: id, p_area_id: areaId, p_equipos: equipos });
export const reabrirArea = (id, areaId) => rpc('reabrir_area', { p_id: id, p_area_id: areaId });
export const reportarFaltante = (id, datos) => rpc('reportar_faltante', { p_id: id, p_datos: datos });
export const retirarFaltante = (id) => rpc('retirar_faltante', { p_faltante_id: id });
export const ratificarInventario = (id, director) => rpc('ratificar_inventario', { p_id: id, p_director: director });
export const resolverNoLocalizado = (id, equipoId, resolucion, nota) =>
  rpc('resolver_no_localizado', { p_id: id, p_equipo_id: equipoId, p_resolucion: resolucion, p_nota: nota });
export const resolverFaltante = (id, alta, nota) => rpc('resolver_faltante', { p_faltante_id: id, p_alta: alta, p_nota: nota || null });
