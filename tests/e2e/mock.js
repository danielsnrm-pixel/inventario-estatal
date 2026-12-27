// Backend falso de Supabase (Auth + PostgREST) para probar la interfaz.
// Los permisos reales se prueban en la base (supabase/tests); aquí solo se imita
// lo que la base devolvería a cada usuario.
const { FUNCIONES_RATIFICACION, leerRatificacion, llamarRatificacion } = require('./mock-ratificacion');
const URL_MOCK = 'https://mock.supabase.co';

function estadoInicial() {
  return {
    usuarios: {
      'unidad.a@test': { id: 'u-a', nombre: 'Usuario Unidad A', nivel: 'unidad', clues: 'SLTEST000001', oficina_id: null, activo: true },
      'unidad.b@test': { id: 'u-b', nombre: 'Usuario Unidad B', nivel: 'unidad', clues: 'SLTEST000002', oficina_id: null, activo: true },
      'coord@test': { id: 'u-c', nombre: 'Coordinación', nivel: 'coordinacion', clues: null, oficina_id: null, activo: true, factor: 'verified' },
      'regional.centro@test': { id: 'u-r', nombre: 'Oficina Centro', nivel: 'oficina_regional', clues: null, oficina_id: 1, activo: true, factor: 'verified' },
      'admin@test': { id: 'u-adm', nombre: 'Administrador', nivel: 'admin', clues: null, oficina_id: null, activo: true, factor: 'verified' },
      'coord.nueva@test': { id: 'u-cn', nombre: 'Coordinación Nueva', nivel: 'coordinacion', clues: null, oficina_id: null, activo: true },
    },
    areas: [{ id: 1, nombre: 'Urgencias', critica: true }, { id: 2, nombre: 'Terapia intensiva', critica: true }],
    departamentos: ['Supervisión', 'Proyectos', 'Servicios Generales', 'Subdirección'].map((nombre, i) => ({ id: i + 1, nombre, activo: true, funcion: ['recibe', 'atiende', 'atiende', 'consulta'][i] })), // 0035
    oficinas: [{ id: 1, nombre: 'Centro', centros_salud_esperados: 10, hospitales_esperados: 2 }, { id: 2, nombre: 'Huasteca Norte', centros_salud_esperados: null, hospitales_esperados: null }],
    unidades: [
      { clues: 'SLTEST000001', nombre: 'Hospital de Prueba A', tipo: 'Hospital General', es_hospital: true, oficina_id: 1, puede_dar_altas: false },
      { clues: 'SLTEST000002', nombre: 'Centro de Salud Prueba B', tipo: 'Centro de Salud', es_hospital: false, oficina_id: 1, puede_dar_altas: false },
      { clues: 'SLTEST000003', nombre: 'Hospital de Prueba C', tipo: 'Hospital Comunitario', es_hospital: true, oficina_id: 2, puede_dar_altas: false },
    ],
    cnis: { '531.001': 'Ventilador volumétrico', '531.002': 'Monitor de signos vitales', '531.003': 'Desfibrilador' },
    clasificacion: { '531.001': 'QUIRÓFANO/UNIDAD DE CUIDADOS INTENSIVOS', '531.002': 'EQUIPO ELECTROMÉDICO', '531.003': 'EQUIPO ELECTROMÉDICO' },
    equipos: [
      { id: 1, folio: 'EM-000001', clues: 'SLTEST000001', area_id: 2, nombre_original: 'VENTILADOR', cnis_clave: '531.001', marca: 'Hamilton', modelo: 'C1', serie: 'A-VENT-1', num_inventario: 'INV-001', estado: 'funcional', nivel_tecnologico: 'alta', criticidad: 1, estado_registro: 'activo' },
      { id: 2, folio: 'EM-000002', clues: 'SLTEST000001', area_id: 1, nombre_original: 'MONITOR S.V.', cnis_clave: '531.002', marca: 'Mindray', modelo: 'uMEC10', serie: 'A-MON-1', estado: 'no_funcional', nivel_tecnologico: 'mediana', criticidad: 2, estado_registro: 'activo' },
      { id: 3, folio: 'EM-000003', clues: 'SLTEST000001', area_id: 1, nombre_original: 'DESFIBRILADOR', cnis_clave: '531.003', marca: 'Zoll', modelo: 'M2', serie: 'A-DES-1', estado: 'funcional', nivel_tecnologico: 'mediana', criticidad: 1, estado_registro: 'activo' },
      { id: 4, folio: 'EM-000004', clues: 'SLTEST000003', area_id: 1, nombre_original: 'DESFIBRILADOR', cnis_clave: '531.003', marca: 'Zoll', modelo: 'M2', serie: 'C-DESF-1', estado: 'funcional', nivel_tecnologico: 'mediana', criticidad: 1, estado_registro: 'activo' },
    ],
    costos: { 1: 900000 },
    catCnis: [
      { clave: '531.001', nombre: 'Ventilador volumétrico', tipo_bien: 'Equipo médico', nivel_tecnologico: 'alta', criticidad: 1 },
      { clave: '531.002', nombre: 'Monitor de signos vitales', tipo_bien: 'Equipo médico', nivel_tecnologico: 'mediana', criticidad: 2 },
      { clave: '531.003', nombre: 'Desfibrilador', tipo_bien: 'Equipo médico', nivel_tecnologico: 'mediana', criticidad: 1 },
    ],
    costosCnis: { '531.001': 850000, '531.003': 180000 },
    personal: [{ id: 1, clues: 'SLTEST000001', nombre: 'Ana Pérez', puesto: 'Jefa de conservación', telefono: '444 100 0001', correo: 'ana@test.mx', activo: true },
      { id: 2, clues: 'SLTEST000003', nombre: 'Luis Gómez', puesto: 'Director', telefono: '481 100 0003', correo: 'luis@test.mx', activo: true }],
    proveedores: [{ id: 1, nombre: 'Biomédica del Centro', contacto: 'Carlos', telefono: '444 200 0000', correo: 'ventas@bio.mx', servicio: 'Mantenimiento de ventiladores', activo: true }],
    catClues: [{ clues: 'SPIMB000042', nombre: 'Hospital Básico Comunitario Aquismón', tipo: 'Hospital comunitario', categoria: 'hospital', nivel_atencion: 'Segundo nivel', municipio: 'Aquismón', oficina_id: 2 }],
    nivelCnis: {}, cargas: [],
    bitacora: [
      { id: 2, en: '2026-12-14T17:05:00Z', usuario: 'Coordinación', correo: 'coord@test', nivel: 'coordinacion', tabla: 'equipos', registro_id: '1', referencia: 'EM-000001',
        accion: 'cambio_autorizado', dato: 'estado', antes: { estado: 'funcional' }, despues: { estado: 'no_funcional' }, solicitud_id: 7, clues: 'SLTEST000001' },
      { id: 1, en: '2026-12-14T16:00:00Z', usuario: 'Administrador', correo: 'admin@test', nivel: 'admin', tabla: 'proveedores', registro_id: '1', referencia: null,
        accion: 'alta', dato: null, antes: null, despues: { nombre: 'Biomédica del Centro', servicio: 'Mantenimiento' }, solicitud_id: null, clues: null },
    ], consultasBitacora: [],
    solicitudes: [], prestamos: [], bajas: [], pasosBaja: [], proyectos: [], proyectoEquipos: [], necesidades: [], pasosNecesidad: [], contratos: [], equipoContratos: [], servicios: [], fallas: [], notasFalla: [], visitas: [], muestra: [], sobrantes: [], fotos: {}, avisos: [], avisosLeidos: [], frecuencias: {}, vales: [], insumos: [], alertas: [], atenciones: [], sig: 100,
  };
}

const central = (u) => ['coordinacion', 'admin'].includes(u.nivel);
const conDirectorio = (u) => u.nivel !== 'unidad';
const unidadesVisibles = (s, u) => s.unidades.filter(x => central(u) || x.clues === u.clues || x.oficina_id === u.oficina_id);
function visibles(s, u) {
  const deOficina = (c) => u.nivel === 'oficina_regional' && s.unidades.some(x => x.clues === c && x.oficina_id === u.oficina_id);
  return s.equipos.filter(e => central(u) || e.clues === u.clues || deOficina(e.clues) ||
    s.prestamos.some(p => p.equipo_id === e.id && p.clues_destino === u.clues && !p.devuelto_en));
}

function filtrar(filas, params) {
  for (const [k, v] of params) {
    if (['select', 'order', 'offset', 'limit'].includes(k)) continue;
    if (k === 'or') {
      const t = v.match(/ilike\.\*(.*?)\*/)[1].toLowerCase();
      filas = filas.filter(f => ['folio', 'nombre_original', 'marca', 'modelo', 'serie', 'num_inventario'].some(c => String(f[c] ?? '').toLowerCase().includes(t)));
    } else if (v.startsWith('eq.')) filas = filas.filter(f => String(f[k]) === v.slice(3));
    else if (v.startsWith('in.(')) { const set = v.slice(4, -1).split(','); filas = filas.filter(f => set.includes(String(f[k]))); }
    else if (v === 'is.null') filas = filas.filter(f => f[k] == null);
  }
  return filas;
}

// Igual que importar_equipos (0029): estado vacío = por verificar; la serie repetida solo rechaza el mismo equipo.
const estadoDe = (f) => String(f.estado ?? '').trim().toLowerCase() || 'por_verificar';
const inv = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(?<=[A-Z])0+(?=\d)/g, '');
const mismoEquipo = (e, f) => (inv(f.num_inventario) !== '' && inv(e.num_inventario) === inv(f.num_inventario)) ||
  (inv(f.num_inventario) === '' && inv(e.num_inventario) === '' &&
   String(e.nombre_original).trim().slice(0, 25).toUpperCase() === String(f.nombre_original).trim().slice(0, 25).toUpperCase());

async function instalarMock(page, estado) {
  const s = estado || estadoInicial();
  let yo = null;
  // Como en Supabase: el token dice con qué se abrió la sesión (amr) y la sesión conserva su id al pasar a aal2.
  let origen = null; let sesiones = 0;
  const jwt = (u, aal = 'aal1') => ['e30', Buffer.from(JSON.stringify({ sub: u.id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated', aal, ...origen })).toString('base64url'), 'c2lnbmF0dXJl'].join('.');
  const factores = (u) => u.factor ? [{ id: 'f-' + u.id, factor_type: 'totp', status: u.factor, friendly_name: 'Inventario Estatal' }] : [];
  const usuarioAuth = (u) => ({ id: u.id, email: Object.keys(s.usuarios).find(k => s.usuarios[k] === u), aal: 'authenticated', role: 'authenticated', factors: factores(u), user_metadata: u.metadatos || {} });
  const sesion = (u, aal) => ({ access_token: jwt(u, aal), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: usuarioAuth(u) });
  const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers }, body: JSON.stringify(body) });

  await page.route('https://cdn.sheetjs.com/**', (r) => r.fulfill({ path: require('path').join(__dirname, 'vendor/xlsx.full.min.js'), contentType: 'application/javascript' }));
  await page.addInitScript((url) => { window.__SUPABASE_URL__ = url; window.__SUPABASE_ANON_KEY__ = 'anon'; }, URL_MOCK);
  await page.route(`${URL_MOCK}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    // Simula que no hay señal (las pruebas de visitas sin conexión lo prenden y apagan).
    if (s.sinRed) return route.abort('internetdisconnected');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/auth/v1/token') {
      const { email } = req.postDataJSON();
      const u = s.usuarios[email];
      if (!u) return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      yo = u;
      origen = { session_id: `s-${++sesiones}`, amr: [{ method: 'password', timestamp: 1 }] };
      return json(route, sesion(u, 'aal1'));
    }
    if (p === '/auth/v1/user' && req.method() === 'GET') {
      // El usuario sale del token (así funciona también al llegar desde un enlace de correo).
      const t = (req.headers()['authorization'] || '').split(' ')[1] || '';
      try { const sub = JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub; yo = Object.values(s.usuarios).find(u => u.id === sub) || yo; } catch { /* sin token */ }
      return json(route, usuarioAuth(yo));
    }
    if (p === '/auth/v1/user' && req.method() === 'PUT') {
      const { password, data } = req.postDataJSON();
      const { aal } = JSON.parse(Buffer.from(req.headers()['authorization'].split(' ')[1].split('.')[1], 'base64url'));
      if (password && yo.factor === 'verified' && aal !== 'aal2') return json(route, { code: 'insufficient_aal', message: 'AAL2 session is required to update email or password when MFA is enabled.' }, 401);
      if (password) s.contrasenas = { ...s.contrasenas, [yo.id]: password };
      if (data) yo.metadatos = { ...yo.metadatos, ...data };
      return json(route, usuarioAuth(yo));
    }
    if (p === '/auth/v1/recover') { s.recuperaciones = [...(s.recuperaciones || []), req.postDataJSON().email]; return json(route, {}); }
    if (p === '/auth/v1/factors' && req.method() === 'POST') {
      yo.factor = 'unverified';
      return json(route, { id: 'f-' + yo.id, type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 7 7%22><path d=%22M0 0h3v3H0zM4 0h3v3H4zM0 4h3v3H0zM4 4h1v1H4zM6 4h1v3H6zM4 6h2v1H4z%22/></svg>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' } });
    }
    if (/^\/auth\/v1\/factors\/[^/]+$/.test(p) && req.method() === 'DELETE') { yo.factor = null; return json(route, { id: p.split('/').pop() }); }
    if (/\/challenge$/.test(p)) return json(route, { id: 'reto-1', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (/\/verify$/.test(p)) {
      if (req.postDataJSON().code !== '123456') return json(route, { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' }, 422);
      yo.factor = 'verified';
      const previo = JSON.parse(Buffer.from(req.headers()['authorization'].split(' ')[1].split('.')[1], 'base64url'));
      origen = { session_id: previo.session_id, amr: [{ method: 'totp', timestamp: 2 }, ...(previo.amr || [])] };
      return json(route, sesion(yo, 'aal2'));
    }
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });

    if (p === '/functions/v1/gestionar-usuario') {
      const a = req.postDataJSON();
      s.llamadasFuncion = [...(s.llamadasFuncion || []), a];
      if (!central(yo)) return json(route, { error: 'Su nivel no puede dar de alta usuarios de ese nivel' }, 403);
      if (a.accion === 'invitar') {
        if (s.usuarios[a.correo]) return json(route, { error: 'Ese correo ya tiene cuenta' }, 400);
        s.usuarios[a.correo] = { id: 'u-' + (++s.sig), nombre: a.nombre, nivel: a.nivel, clues: a.clues, oficina_id: a.oficina_id, activo: true };
        return json(route, { ok: true, user_id: s.usuarios[a.correo].id });
      }
      const u = Object.values(s.usuarios).find(x => x.id === a.user_id);
      if (a.accion === 'desactivar' || a.accion === 'reactivar') u.activo = a.accion === 'reactivar';
      if (a.accion === 'reiniciar_2fa') u.factor = null;
      return json(route, { ok: true });
    }
    if (p.startsWith('/storage/v1/object/') && /\/bajas\//.test(p)) {
      // v1.6.0: dictámenes y fotos de baja (la base prueba quién puede subir y ver).
      const ruta = decodeURIComponent(p.replace(/^\/storage\/v1\/object\/(authenticated\/)?bajas\//, ''));
      s.archivosBaja = s.archivosBaja || {};
      if (req.method() === 'POST') { s.archivosBaja[ruta] = req.headers()['content-type'] || true; return json(route, { Key: 'bajas/' + ruta }); }
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
      return route.fulfill({ status: s.archivosBaja[ruta] ? 200 : 404, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png });
    }
    if (p.startsWith('/storage/v1/object/')) {
      const ruta = p.replace(/^\/storage\/v1\/object\/(authenticated\/)?validacion\//, '');
      if (req.method() === 'POST') { s.fotos[ruta] = true; return json(route, { Key: 'validacion/' + ruta }); }
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
      return route.fulfill({ status: s.fotos[ruta] ? 200 : 404, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png });
    }
    const tabla = p.replace('/rest/v1/', '');
    const prm = [...url.searchParams];
    const cuerpo = req.postData() ? req.postDataJSON() : null;
    const alcance = (clues) => central(yo) || clues === yo.clues || (yo.nivel === 'oficina_regional' && unidadesVisibles(s, yo).some(u => u.clues === clues));
    const necesidadesVisibles = () => s.necesidades.filter(n => alcance(n.clues));
    const enEquipo = (e) => ({ ...e, unidades: { nombre: s.unidades.find(u => u.clues === e.clues)?.nombre }, cat_cnis: e.cnis_clave ? { nombre: s.cnis[e.cnis_clave], clasificacion: s.clasificacion?.[e.cnis_clave] ?? null } : null, areas: e.area_id ? { nombre: s.areas.find(a => a.id === e.area_id)?.nombre } : null });

    if (['GET', 'HEAD'].includes(req.method())) {
      let filas;
      if (tabla === 'perfiles') {
        const todos = Object.entries(s.usuarios).map(([correo, u]) => ({ user_id: u.id, correo, ...u }));
        filas = todos.filter(u => u.user_id === yo.id || yo.nivel === 'admin' || (yo.nivel === 'coordinacion' && u.nivel !== 'admin') // 0022
          || (yo.nivel === 'oficina_regional' && u.nivel === 'unidad' && unidadesVisibles(s, yo).some(x => x.clues === u.clues)));
      }
      else if (tabla === 'areas') filas = s.areas;
      else if (tabla === 'departamentos') filas = s.departamentos;
      else if (tabla === 'fallas_atrasadas') filas = s.fallas.filter(r => r.dias_sin_movimiento && r.estado !== 'resuelto' && unidadesVisibles(s, yo).some(u => u.clues === r.clues)).map(r => ({ ...r, me_toca: yo.nivel !== 'unidad' }));
      else if (tabla === 'unidades') filas = unidadesVisibles(s, yo);
      else if (tabla === 'oficinas_regionales') filas = s.oficinas;
      else if (tabla === 'directorio_personal') filas = conDirectorio(yo) ? s.personal.filter(p => unidadesVisibles(s, yo).some(u => u.clues === p.clues)) : [];
      else if (tabla === 'proveedores') filas = conDirectorio(yo) ? s.proveedores : [];
      else if (tabla === 'resumen_unidades') filas = unidadesVisibles(s, yo).map(u => ({ ...u, oficina: s.oficinas.find(o => o.id === u.oficina_id).nombre,
        equipos: s.equipos.filter(e => e.clues === u.clues && e.estado_registro === 'activo').length }));
      else if (tabla === 'equipos') filas = visibles(s, yo).map(enEquipo);
      else if (tabla === 'cat_cnis') filas = Object.keys(s.cnis).map(clave => {
        const c = s.catCnis.find(x => x.clave === clave), n = s.nivelCnis[clave];
        return { clave, nombre: s.cnis[clave] ?? c?.nombre, tipo_bien: c?.tipo_bien ?? null,
          nivel_tecnologico: n?.nivel ?? c?.nivel_tecnologico ?? null, criticidad: n?.criticidad ?? c?.criticidad ?? null, frecuencia_preventivo: s.frecuencias[clave] ?? null };
      });
      else if (tabla === 'cnis_costos') filas = central(yo) ? Object.entries(s.costosCnis).map(([clave, costo_referencia]) => ({ clave, costo_referencia })) : [];
      else if (tabla === 'equipo_costos') filas = central(yo) ? Object.entries(s.costos).map(([id, costo]) => ({ equipo_id: Number(id), costo })) : [];
      else if (tabla === 'solicitudes_cambio') filas = s.solicitudes.filter(x => central(yo) || x.clues === yo.clues).map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id) }));
      else if (tabla === 'prestamos') filas = s.prestamos.filter(x => central(yo) || [x.clues_origen, x.clues_destino].some(c => c === yo.clues || (yo.nivel === 'oficina_regional' && unidadesVisibles(s, yo).some(u => u.clues === c)))).map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id) }));
      else if (tabla === 'solicitudes_baja') filas = s.bajas.filter(x => unidadesVisibles(s, yo).some(u => u.clues === x.clues) && (yo.nivel !== 'unidad' || x.clues === yo.clues))
        .map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id) }));
      else if (tabla === 'solicitudes_baja_pasos') filas = s.pasosBaja;
      else if (tabla === 'proyecto_equipos') filas = s.proyectoEquipos.filter(x => visibles(s, yo).some(e => e.id === x.equipo_id))
        .map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id), proyectos_sustitucion: s.proyectos.find(p => p.id === x.proyecto_id) }));
      // v1.14.0: necesidades de equipo y seguimiento de cada sustitución (las reglas completas se prueban en la base).
      else if (tabla === 'necesidades_equipo') filas = necesidadesVisibles().map(n => ({ ...n, equipos: s.equipos.find(e => e.id === n.equipo_id) ?? null, areas: s.areas.find(x => x.id === n.area_id) ?? null }));
      else if (tabla === 'necesidades_equipo_pasos') filas = s.pasosNecesidad;
      else if (tabla === 'seguimiento_sustitucion') filas = s.equipos.filter(e => alcance(e.clues)).flatMap(e => {
        const n = s.necesidades.find(x => x.equipo_id === e.id && !['no_aprobada', 'cancelada'].includes(x.estado)), b = s.bajas.filter(x => x.equipo_id === e.id).pop();
        const p = s.proyectos.find(x => x.estado !== 'cancelado' && s.proyectoEquipos.some(y => y.equipo_id === e.id && y.proyecto_id === x.id));
        return n || p ? [{ equipo_id: e.id, folio: e.folio, clues: e.clues, nombre_original: e.nombre_original, marca: e.marca, modelo: e.modelo, serie: e.serie, num_inventario: e.num_inventario ?? null,
          estado_equipo: e.estado, estado_registro: e.estado_registro, necesidad_id: n?.id ?? null, necesidad_folio: n?.folio ?? null, necesidad_estado: n?.estado ?? null, equipo_requerido: n?.equipo_requerido ?? null,
          baja_id: b?.id ?? null, baja_folio: b?.folio ?? null, baja_estado: b?.estado ?? null, proyecto_id: p?.id ?? null, proyecto_folio: p?.folio ?? null, proyecto_nombre: p?.nombre ?? null,
          proyecto_estado: p?.estado ?? null, ejercicio: p?.ejercicio ?? null }] : [];
      });
      else if (tabla === 'contratos') filas = s.contratos;
      else if (tabla === 'equipo_contratos') filas = s.equipoContratos.filter(x => visibles(s, yo).some(e => e.id === x.equipo_id))
        .map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id), contratos: s.contratos.find(c => c.id === x.contrato_id) }));
      else if (tabla === 'servicios_equipo') filas = s.servicios.filter(x => visibles(s, yo).some(e => e.id === x.equipo_id));
      else if (tabla === 'proyectos_sustitucion') filas = s.proyectos.filter(p => central(yo)
        || s.proyectoEquipos.some(x => x.proyecto_id === p.id && visibles(s, yo).some(e => e.id === x.equipo_id))
        || necesidadesVisibles().some(n => n.proyecto_id === p.id));
      else if (tabla === 'cat_clues') filas = central(yo) ? s.catClues : [];
      else if (tabla === 'tablero_totales' || tabla === 'tablero_criticos') {
        const act = visibles(s, yo).filter(e => e.estado_registro === 'activo' && s.unidades.some(u => u.clues === e.clues));
        const of = (e) => s.unidades.find(u => u.clues === e.clues).oficina_id;
        if (tabla === 'tablero_criticos') filas = act.filter(e => e.criticidad === 1 && e.estado !== 'funcional').map(e => ({ ...e,
          unidad: s.unidades.find(u => u.clues === e.clues).nombre, oficina: s.oficinas.find(o => o.id === of(e)).nombre,
          nombre_cnis: s.cnis[e.cnis_clave] || null, area: s.areas.find(a => a.id === e.area_id)?.nombre || null }));
        else {
          const g = {};
          for (const e of act) {
            const k = [of(e), e.estado, e.nivel_tecnologico ?? null, e.criticidad ?? null, !e.cnis_clave].join('|');
            g[k] = g[k] || { oficina_id: of(e), oficina: s.oficinas.find(o => o.id === of(e)).nombre, estado: e.estado,
              nivel_tecnologico: e.nivel_tecnologico ?? null, criticidad: e.criticidad ?? null, sin_cnis: !e.cnis_clave, equipos: 0 };
            g[k].equipos++;
          }
          filas = Object.values(g);
        }
      }
      else if (tabla === 'reportes_falla') {
        filas = s.fallas.filter(r => central(yo) || unidadesVisibles(s, yo).some(u => u.clues === r.clues) && (yo.nivel !== 'unidad' || r.clues === yo.clues))
          .map(r => ({ ...r, equipos: s.equipos.find(e => e.id === r.equipo_id) }));
      }
      else if (tabla === 'reportes_falla_notas') filas = s.notasFalla;
      // v1.7.0: avisos (región y Coordinación) y calendario de preventivos (las reglas completas se prueban en la base).
      else if (tabla === 'avisos') filas = s.avisos.filter(a => (yo.nivel === 'unidad') === ['falla_devuelta', 'falla_por_confirmar'].includes(a.tipo) && (central(yo) ? a.tipo !== 'falla_nueva' : true)).filter(a => unidadesVisibles(s, yo).some(u => u.clues === a.clues)
        && (yo.nivel === 'oficina_regional' ? a.tipo !== 'falla_turnada' : yo.nivel === 'admin' || !a.departamento_id || !yo.departamento_id || a.departamento_id === yo.departamento_id));
      else if (tabla === 'avisos_leidos') filas = s.avisosLeidos.filter(x => x.user_id === yo.id);
      // v1.8.0
      else if (tabla === 'vales_equipo') filas = s.vales.filter(v => visibles(s, yo).some(e => e.id === v.equipo_id)).map(v => ({ ...v, equipos: s.equipos.find(e => e.id === v.equipo_id) }));
      else if (tabla === 'insumos') filas = s.insumos;
      else if (tabla === 'necesidades_insumos') filas = s.insumos.filter(i => i.activo).flatMap(i => {
        const g = {};
        visibles(s, yo).filter(e => e.cnis_clave === i.cnis_clave && e.estado === 'funcional' && e.estado_registro === 'activo').forEach(e => { g[e.clues] = (g[e.clues] || 0) + 1; });
        return Object.entries(g).map(([clues, n]) => ({ clues, unidad: s.unidades.find(u => u.clues === clues)?.nombre, insumo_id: i.id, insumo: i.nombre, tipo: i.tipo,
          unidad_medida: i.unidad_medida, cnis_clave: i.cnis_clave, nombre_cnis: s.cnis[i.cnis_clave], equipos: n, consumo_anual: i.consumo_anual, necesidad_anual: n * i.consumo_anual }));
      });
      else if (tabla === 'vencimientos') {
        const lim = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
        filas = visibles(s, yo).filter(e => e.garantia_fin && e.garantia_fin <= lim).map(e => ({ tipo: 'garantia', referencia_id: e.id, referencia: e.folio, detalle: e.nombre_original, vence: e.garantia_fin, clues: e.clues, equipos: 1 }))
          .concat(s.contratos.filter(c => c.vigencia_fin && c.vigencia_fin <= lim).map(c => ({ tipo: 'contrato', referencia_id: c.id, referencia: c.numero, detalle: c.proveedor, vence: c.vigencia_fin, clues: null, equipos: 0 })));
      }
      else if (tabla === 'alertas_sanitarias') filas = s.alertas;
      else if (tabla === 'alertas_equipos') {
        const n = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        filas = s.alertas.flatMap(a => visibles(s, yo).filter(e => e.estado_registro === 'activo' && n(e.marca) === n(a.marca) && (!a.modelo || n(e.modelo).includes(n(a.modelo)))).map(e => {
          const t = s.atenciones.find(x => x.alerta_id === a.id && x.equipo_id === e.id);
          return { alerta_id: a.id, alerta: a.folio, equipo_id: e.id, folio: e.folio, clues: e.clues, unidad: s.unidades.find(u => u.clues === e.clues)?.nombre,
            nombre_original: e.nombre_original, marca: e.marca, modelo: e.modelo, serie: e.serie, estado: e.estado,
            atendida_en: t?.atendida_en ?? null, nota: t?.nota ?? null, atendida_por_nombre: t?.atendida_por_nombre ?? null };
        }));
      }
      else if (tabla === 'calendario_preventivo') filas = visibles(s, yo).filter(e => e.estado_registro === 'activo').map(e => {
        const u = s.unidades.find(x => x.clues === e.clues), frec = e.frecuencia_preventivo ?? s.frecuencias[e.cnis_clave] ?? null;
        const ult = s.servicios.filter(x => x.equipo_id === e.id && x.tipo === 'preventivo').map(x => x.fecha).sort().pop() ?? null;
        let prox = null;
        if (ult && frec) { const d = new Date(ult + 'T12:00:00'); d.setMonth(d.getMonth() + frec); prox = d.toISOString().slice(0, 10); }
        const hoy = new Date().toISOString().slice(0, 10), en30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
        return { equipo_id: e.id, folio: e.folio, clues: e.clues, unidad: u?.nombre, oficina_id: u?.oficina_id, oficina: s.oficinas.find(o => o.id === u?.oficina_id)?.nombre,
          nombre_original: e.nombre_original, cnis_clave: e.cnis_clave, nombre_cnis: s.cnis[e.cnis_clave] ?? null, marca: e.marca, modelo: e.modelo, serie: e.serie,
          area: s.areas.find(a => a.id === e.area_id)?.nombre ?? null, criticidad: e.criticidad, estado: e.estado, frecuencia: frec,
          frecuencia_propia: e.frecuencia_preventivo != null, ultimo: ult, proximo: prox,
          estado_preventivo: !frec ? 'sin_frecuencia' : !ult ? 'sin_registro' : prox < hoy ? 'vencido' : prox <= en30 ? 'proximo' : 'al_corriente' };
      });
      else if (tabla === 'visitas_validacion') filas = s.visitas.filter(v => central(yo) || (v.estado === 'cerrada' && unidadesVisibles(s, yo).some(u => u.clues === v.clues) && (yo.nivel !== 'unidad' || v.clues === yo.clues)))
        .map(v => ({ ...v, visita_equipos: s.muestra.filter(m => m.visita_id === v.id) }));
      else if (tabla === 'visita_equipos') filas = s.muestra.filter(m => s.visitas.some(v => v.id === m.visita_id && (central(yo) || v.estado === 'cerrada')))
        .map(m => ({ ...m, equipos: s.equipos.find(e => e.id === m.equipo_id) }));
      else if (tabla === 'visita_sobrantes') filas = s.sobrantes.filter(x => s.visitas.some(v => v.id === x.visita_id && (central(yo) || v.estado === 'cerrada')));
      else if (tabla === 'equipos_pendientes_cnis') filas = central(yo) ? s.equipos.filter(e => !e.cnis_clave && e.estado_registro === 'activo') : [];
      else if (tabla.startsWith('ratificacion')) filas = leerRatificacion(s, yo, tabla);
      else filas = [];
      filas = filtrar(filas, prm);
      const total = filas.length;
      const off = Number(url.searchParams.get('offset') || 0), lim = Number(url.searchParams.get('limit') || 1e9);
      filas = filas.slice(off, off + lim);
      return json(route, filas, 200, { 'content-range': `${off}-${off + filas.length - 1}/${total}` });
    }
    if (req.method() === 'PATCH' && tabla === 'equipos') {
      const id = Number(url.searchParams.get('id').slice(3));
      const e = visibles(s, yo).find(x => x.id === id && (central(yo) || x.clues === yo.clues));
      if (e) Object.assign(e, cuerpo);
      return json(route, e ? [{ id }] : []);
    }
    if (['directorio_personal', 'proveedores'].includes(tabla) && ['POST', 'PATCH'].includes(req.method())) {
      const lista = tabla === 'proveedores' ? s.proveedores : s.personal;
      const permitido = (c) => conDirectorio(yo) && (tabla === 'proveedores' || unidadesVisibles(s, yo).some(u => u.clues === c));
      if (req.method() === 'POST') {
        const fila = Array.isArray(cuerpo) ? cuerpo[0] : cuerpo;
        if (!permitido(fila.clues)) return json(route, { message: 'new row violates row-level security policy' }, 403);
        lista.push({ activo: true, ...fila, id: ++s.sig });
        return json(route, [{ id: s.sig }], 201);
      }
      const id = Number(url.searchParams.get('id').slice(3));
      const f = lista.find(x => x.id === id && permitido(x.clues));
      if (f) Object.assign(f, cuerpo);
      return json(route, f ? [{ id }] : []);
    }
    if (req.method() === 'PATCH' && tabla === 'oficinas_regionales') {
      const id = Number(url.searchParams.get('id').slice(3));
      const o = central(yo) && s.oficinas.find(x => x.id === id);
      if (o) Object.assign(o, cuerpo);
      return json(route, o ? [{ id }] : []);
    }
    if (tabla.startsWith('rpc/')) {
      const fn = tabla.slice(4), a = cuerpo;
      if (FUNCIONES_RATIFICACION.includes(fn)) {
        try { return json(route, llamarRatificacion(s, yo, fn, a)); }
        catch (e) { return json(route, { code: 'P0001', message: e.message }, 400); }
      }
      const registrar = (p) => {
        const clues = p.clues.replace(/\s/g, '').toUpperCase();
        const ant = s.unidades.find(u => u.clues === clues);
        const datos = { clues, nombre: p.nombre, tipo: p.tipo || null, municipio: p.municipio || null, nivel_atencion: p.nivel_atencion || null, oficina_id: p.oficina_id, es_hospital: p.categoria === 'hospital' };
        if (ant) Object.assign(ant, datos); else s.unidades.push({ ...datos, puede_dar_altas: false });
        return { clues, nueva: !ant, oficina_anterior: ant && ant.oficina_id !== p.oficina_id ? ant.oficina_id : null };
      };
      if (fn.startsWith('cargar_catalogo_')) {
        if (yo.nivel !== 'admin') return json(route, { message: 'Solo el administrador carga catálogos' }, 400);
        const tipo = fn.slice(16); s.cargas.push({ tipo, filas: a.p_filas });
        const rechazos = []; let nuevas = 0, actualizadas = 0;
        a.p_filas.forEach((f, i) => {
          if (tipo === 'cnis') {
            if (!/^\d{3}\.\d{3}\.\d{4}/.test(f.clave || '')) return rechazos.push({ fila: i + 1, motivo: 'Clave CNIS inválida' });
            if (s.cnis[f.clave]) actualizadas++; else nuevas++;
            s.cnis[f.clave] = f.nombre; s.nivelCnis[f.clave] = { nivel: f.nivel, criticidad: f.criticidad };
          } else if (tipo === 'regiones') {
            const o = s.oficinas.find(x => x.nombre.toLowerCase() === f.nombre.toLowerCase());
            const datos = { centros_salud_esperados: f.centros_salud ? Number(f.centros_salud) : null, hospitales_esperados: f.hospitales ? Number(f.hospitales) : null };
            if (o) { Object.assign(o, datos); actualizadas++; } else { s.oficinas.push({ id: ++s.sig, nombre: f.nombre, ...datos }); nuevas++; }
          } else {
            if (!/^[A-Z0-9]{6,15}$/.test(f.clues || '')) return rechazos.push({ fila: i + 1, motivo: 'CLUES inválida' });
            const reg = f.region ? s.oficinas.find(o => o.nombre.toLowerCase() === f.region.toLowerCase()) : null;
            if (f.region && !reg) return rechazos.push({ fila: i + 1, motivo: 'Oficina regional no registrada' });
            const c = s.catClues.find(x => x.clues === f.clues);
            const datos = { clues: f.clues, nombre: f.nombre, tipo: f.tipo || null, categoria: /hosp/i.test(f.categoria || '') ? 'hospital' : f.categoria ? 'centro_salud' : null,
              nivel_atencion: f.nivel_atencion || null, municipio: f.municipio || null, oficina_id: reg ? reg.id : null };
            if (c) { Object.assign(c, datos); actualizadas++; } else { s.catClues.push(datos); nuevas++; }
          }
        });
        return json(route, { nuevas, actualizadas, rechazos });
      }
      if (fn === 'consultar_bitacora' || fn === 'usuarios_en_bitacora') {
        if (yo.nivel !== 'admin') return json(route, { code: '42501', message: 'Sin permiso' }, 403);
        if (fn === 'usuarios_en_bitacora') return json(route, [{ user_id: 'u-c', nombre: 'Coordinación', correo: 'coord@test' }]);
        s.consultasBitacora.push(a);
        let filas = s.bitacora.filter(b => (!a.p_accion || b.accion === a.p_accion) && (!a.p_texto || JSON.stringify(b).toLowerCase().includes(a.p_texto.toLowerCase())));
        const total = filas.length;
        filas = filas.slice(a.p_desplazamiento, a.p_desplazamiento + a.p_limite).map(b => ({ ...b, total }));
        return json(route, filas);
      }
      if (fn === 'directorio_unidades') return json(route, s.unidades.map(u => ({ clues: u.clues, nombre: u.nombre })));
      if (fn === 'registrar_unidad') return json(route, registrar(a.p_unidad));
      if (fn === 'solicitar_cambio') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id);
        s.solicitudes.push({ id: ++s.sig, equipo_id: e.id, clues: e.clues, campo: a.p_campo, valor_actual: e[a.p_campo], valor_nuevo: a.p_valor_nuevo, motivo: a.p_motivo, estado: 'pendiente', solicitada_en: new Date().toISOString() });
        return json(route, s.sig);
      }
      if (fn === 'resolver_solicitud') {
        const x = s.solicitudes.find(y => y.id === a.p_id);
        x.estado = a.p_autorizar ? 'autorizada' : 'rechazada'; x.comentario = a.p_comentario;
        if (a.p_autorizar) s.equipos.find(e => e.id === x.equipo_id)[x.campo] = x.valor_nuevo;
        return json(route, null);
      }
      if (fn === 'reportar_falla') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id);
        if (s.fallas.some(r => r.equipo_id === e.id && r.estado !== 'resuelto')) return json(route, { message: 'Este equipo ya tiene un reporte abierto; agregue una nota a ese reporte' }, 400);
        const folio = `RF-${String(s.fallas.length + 1).padStart(5, '0')}`;
        const critica = s.areas.find(x => x.id === e.area_id)?.critica;
        const riesgo = a.p_fuera_servicio && (e.criticidad === 1 || critica) ? 'alto' : a.p_fuera_servicio || e.criticidad === 1 ? 'medio' : 'bajo';
        s.fallas.push({ id: ++s.sig, folio, equipo_id: e.id, clues: e.clues, descripcion: a.p_descripcion, fuera_servicio: a.p_fuera_servicio, riesgo, estado: 'abierto',
          etapa: central(yo) ? 'coordinacion' : 'region', departamento_id: null, espera_refaccion: false, salida: null, falla_desde: a.p_desde, quien_reporta: a.p_quien_reporta, contacto: a.p_contacto,
          proveedor: null, reportado_por_nombre: yo.nombre, reportado_en: new Date().toISOString(), resuelto_en: null });
        if (riesgo === 'alto') s.avisos.unshift({ id: ++s.sig, tipo: 'falla_riesgo_alto', clues: e.clues, equipo_id: e.id, referencia: folio,
          titulo: `Falla de riesgo alto: ${e.folio} · ${e.nombre_original}`, detalle: a.p_descripcion, creado_en: new Date().toISOString() });
        return json(route, folio);
      }
      if (fn === 'turnar_falla') { // 0035 (las reglas completas se prueban en la base)
        const r = s.fallas.find(x => x.id === a.p_reporte_id), dep = s.departamentos.find(x => x.id === a.p_departamento_id);
        r.departamento_id = a.p_departamento_id; r.etapa = 'coordinacion';
        s.notasFalla.push({ reporte_id: r.id, texto: dep ? `Turnado a ${dep.nombre}` : 'Regresado a la Coordinación, sin departamento', autor_nombre: yo.nombre, escrita_en: new Date().toISOString() });
        s.avisos = s.avisos.filter(x => !(x.referencia === r.folio && x.tipo === 'falla_turnada'));
        s.avisos.filter(x => x.referencia === r.folio).forEach(x => { x.departamento_id = a.p_departamento_id; });
        if (dep) s.avisos.unshift({ id: ++s.sig, tipo: 'falla_turnada', clues: r.clues, equipo_id: r.equipo_id, referencia: r.folio, departamento_id: dep.id,
          titulo: `Reporte turnado a ${dep.nombre}`, detalle: r.descripcion, creado_en: new Date().toISOString() });
        return json(route, null);
      }
      if (fn === 'fijar_departamento') { Object.values(s.usuarios).find(u => u.id === a.p_user).departamento_id = a.p_departamento_id; return json(route, null); }
      if (fn === 'guardar_departamento') {
        if (a.p_id) { Object.assign(s.departamentos.find(x => x.id === a.p_id), { nombre: a.p_nombre, activo: a.p_activo, funcion: a.p_funcion }); return json(route, a.p_id); }
        s.departamentos.push({ id: ++s.sig, nombre: a.p_nombre, activo: true, funcion: a.p_funcion }); return json(route, s.sig);
      }
      // 0036: flujo de los reportes de falla (permisos y avisos completos se prueban en la base).
      if (['revisar_falla', 'resolver_falla', 'confirmar_falla', 'falla_sin_reparacion'].includes(fn)) {
        const r = s.fallas.find(x => x.id === a.p_reporte_id), nota = (texto) => s.notasFalla.push({ reporte_id: r.id, texto, autor_nombre: yo.nombre, escrita_en: new Date().toISOString() });
        let folio = null;
        if (fn === 'revisar_falla') {
          if (a.p_accion === 'atender') r.estado = 'en_atencion'; else r.etapa = a.p_accion === 'enviar' ? 'coordinacion' : 'unidad';
          if (a.p_accion === 'enviar') r.departamento_id = 1;
          nota(`${{ atender: 'Lo atiende la oficina regional', enviar: 'Enviado a la Coordinación', devolver: 'Devuelto a la unidad' }[a.p_accion]}. ${a.p_nota ?? ''}`);
        } else if (fn === 'resolver_falla') {
          folio = `SV-${String(s.servicios.length + 1).padStart(5, '0')}`;
          s.servicios.push({ id: ++s.sig, folio, equipo_id: r.equipo_id, clues: r.clues, tipo: 'correctivo', fecha: new Date().toISOString().slice(0, 10), ...a.p_datos, reporte_falla_id: r.id, contrato_id: null, registrado_por_nombre: yo.nombre, registrado_en: new Date().toISOString() });
          Object.assign(r, { etapa_regreso: r.etapa, estado: 'resuelto', etapa: 'confirmar', salida: 'reparado', proveedor: a.p_datos.proveedor || r.proveedor, resuelto_en: new Date().toISOString() });
          nota(`Resuelto (${folio}). ${a.p_datos.acciones}`);
        } else if (fn === 'confirmar_falla') {
          Object.assign(r, a.p_funciona ? { etapa: 'cerrado' } : { estado: 'en_atencion', etapa: r.etapa_regreso, resuelto_en: null, salida: null });
          nota(a.p_funciona ? 'Se confirmó que ya funciona' : `Sigue fallando. ${a.p_nota}`);
        } else {
          folio = a.p_proyecto_id ? s.proyectos.find(p => p.id === a.p_proyecto_id).folio : 'SB-00001';
          Object.assign(r, { estado: 'resuelto', etapa: 'cerrado', salida: a.p_proyecto_id ? 'proyecto' : 'baja', resuelto_en: new Date().toISOString() });
          nota(a.p_motivo);
        }
        return json(route, folio);
      }
      if (fn === 'ajustar_riesgo_falla') {
        if (!central(yo)) return json(route, { message: 'Solo Coordinación o administrador ajustan el riesgo' }, 400);
        if (!String(a.p_nota || '').trim()) return json(route, { message: 'Escriba por qué cambia el riesgo' }, 400);
        const r = s.fallas.find(x => x.id === a.p_reporte_id);
        s.notasFalla.push({ reporte_id: r.id, texto: `Riesgo ${r.riesgo} → ${a.p_riesgo}: ${a.p_nota}`, autor_nombre: yo.nombre, escrita_en: new Date().toISOString() });
        r.riesgo = a.p_riesgo;
        return json(route, null);
      }
      if (fn === 'registrar_vale') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id), d = a.p_datos;
        if (!d.entrega || !d.recibe) return json(route, { message: 'Escriba quién entrega y quién recibe' }, 400);
        const folio = `VE-${String(s.vales.length + 1).padStart(5, '0')}`;
        s.vales.unshift({ id: ++s.sig, folio, equipo_id: e.id, clues: e.clues, tipo: d.tipo, entrega: d.entrega, recibe: d.recibe, destino: d.destino || null,
          motivo: d.motivo, accesorios: d.accesorios || null, salida_en: d.salida_en || new Date().toISOString().slice(0, 10), regreso_estimado: d.regreso_estimado || null,
          regreso_en: null, regreso_nota: null, registrado_por_nombre: yo.nombre });
        return json(route, folio);
      }
      if (fn === 'cerrar_vale') { Object.assign(s.vales.find(v => v.id === a.p_vale_id), { regreso_en: a.p_fecha, regreso_nota: a.p_nota }); return json(route, null); }
      if (fn === 'guardar_insumo') {
        if (!central(yo)) return json(route, { message: 'Solo Coordinación o administrador manejan el catálogo de insumos' }, 400);
        const d = { ...a.p_datos, consumo_anual: Number(a.p_datos.consumo_anual) };
        if (a.p_id) { Object.assign(s.insumos.find(i => i.id === a.p_id), d); return json(route, a.p_id); }
        s.insumos.push({ id: ++s.sig, activo: true, ...d }); return json(route, s.sig);
      }
      if (fn === 'fijar_garantia') { s.equipos.find(x => x.id === a.p_equipo_id).garantia_fin = a.p_fin; return json(route, null); }
      if (fn === 'registrar_alerta_sanitaria') {
        if (!central(yo)) return json(route, { message: 'Solo Coordinación o administrador registran alertas sanitarias' }, 400);
        const folio = `AS-${String(s.alertas.length + 1).padStart(4, '0')}`;
        s.alertas.unshift({ id: ++s.sig, folio, vigente: true, fecha: new Date().toISOString().slice(0, 10), ...a.p_datos });
        return json(route, folio);
      }
      if (fn === 'cerrar_alerta_sanitaria') { s.alertas.find(x => x.id === a.p_id).vigente = false; return json(route, null); }
      if (fn === 'atender_alerta') {
        s.atenciones = s.atenciones.filter(x => !(x.alerta_id === a.p_alerta_id && x.equipo_id === a.p_equipo_id));
        s.atenciones.push({ alerta_id: a.p_alerta_id, equipo_id: a.p_equipo_id, nota: a.p_nota, atendida_por_nombre: yo.nombre, atendida_en: new Date().toISOString() });
        return json(route, null);
      }
      if (fn === 'marcar_avisos_leidos') { a.p_ids.forEach(id => s.avisosLeidos.push({ aviso_id: id, user_id: yo.id })); return json(route, null); }
      if (['fijar_frecuencia_cnis', 'fijar_frecuencia_equipo', 'marcar_area_critica'].includes(fn) && !central(yo))
        return json(route, { message: 'Solo Coordinación o administrador fijan la frecuencia de mantenimiento' }, 400);
      if (fn === 'fijar_frecuencia_cnis') { s.frecuencias[a.p_clave] = a.p_meses; return json(route, null); }
      if (fn === 'fijar_frecuencia_equipo') { s.equipos.find(x => x.id === a.p_equipo_id).frecuencia_preventivo = a.p_meses; return json(route, null); }
      if (fn === 'marcar_area_critica') { s.areas.find(x => x.id === a.p_area_id).critica = a.p_critica; return json(route, null); }
      if (fn === 'nota_falla') { const rn = s.fallas.find(x => x.id === a.p_reporte_id); if (rn.etapa === 'unidad' && yo.nivel === 'unidad') rn.etapa = 'region'; s.notasFalla.push({ reporte_id: a.p_reporte_id, texto: a.p_texto, autor_nombre: yo.nombre, escrita_en: new Date().toISOString() }); return json(route, null); }
      if (fn === 'seguimiento_falla') {
        if (!central(yo)) return json(route, { message: 'Solo Coordinación o administrador cambian el estado de un reporte' }, 400);
        if (a.p_estado === 'resuelto' && !a.p_nota) return json(route, { message: 'Para cerrar el reporte escriba cómo se resolvió' }, 400);
        const r = s.fallas.find(x => x.id === a.p_reporte_id);
        Object.assign(r, { estado: a.p_estado, proveedor: a.p_proveedor, espera_refaccion: !!a.p_espera_refaccion, resuelto_en: a.p_estado === 'resuelto' ? new Date().toISOString() : null });
        if (a.p_nota) s.notasFalla.push({ reporte_id: r.id, texto: a.p_nota, autor_nombre: yo.nombre, escrita_en: new Date().toISOString() });
        return json(route, null);
      }
      if (fn === 'crear_visita') {
        if (!central(yo)) return json(route, { message: 'Solo Coordinación o administrador planean visitas' }, 400);
        const crit = a.p_criterios || {};
        const eqs = s.equipos.filter(e => e.clues === a.p_clues && e.estado_registro === 'activo' && Object.entries(crit).every(([k, v]) =>
          String(k === 'clasificacion' ? s.clasificacion[e.cnis_clave] : e[k]) === String(v)));
        if (!eqs.length) return json(route, { message: 'Ningún equipo activo de la unidad cumple esos criterios' }, 400);
        const id = ++s.sig;
        s.visitas.push({ id, folio: `VV-${String(s.visitas.length + 1).padStart(5, '0')}`, clues: a.p_clues, fecha: a.p_fecha, porcentaje: a.p_porcentaje,
          estado: 'en_curso', creada_por_nombre: yo.nombre, creada_en: new Date().toISOString(), cerrada_en: null, observaciones: null,
          tipo_muestra: a.p_criterios ? 'definida' : 'aleatoria', criterios: a.p_criterios || null });
        // Determinista para la prueba: primero los de mayor peso.
        const peso = (e) => (4 - (e.criticidad || 3)) * ({ alta: 3, mediana: 2 }[e.nivel_tecnologico] || 1);
        eqs.sort((x, y) => peso(y) - peso(x)).slice(0, Math.ceil(eqs.length * a.p_porcentaje / 100)).forEach(e => s.muestra.push({
          visita_id: id, equipo_id: e.id, estado_registrado: e.estado, area_registrada: e.area_id, resultado: 'pendiente', estado_encontrado: null, area_encontrada: null, foto: null, nota: null }));
        return json(route, id);
      }
      if (fn === 'validar_equipo') {
        if (s.visitas.find(x => x.id === a.p_visita_id)?.estado !== 'en_curso') return json(route, { message: 'La visita ya está cerrada' }, 400);
        const m = s.muestra.find(x => x.visita_id === a.p_visita_id && x.equipo_id === a.p_equipo_id);
        const enc = a.p_resultado === 'encontrado';
        Object.assign(m, { resultado: a.p_resultado, estado_encontrado: enc ? a.p_estado : null, area_encontrada: enc ? a.p_area_id : null, foto: enc ? a.p_foto : null, nota: a.p_nota,
          validado_por_nombre: a.p_resultado === 'pendiente' ? null : yo.nombre, validado_en: a.p_resultado === 'pendiente' ? null : new Date().toISOString() });
        return json(route, null);
      }
      if (fn === 'registrar_sobrante') {
        if (s.visitas.find(x => x.id === a.p_visita_id)?.estado !== 'en_curso') return json(route, { message: 'La visita ya está cerrada' }, 400);
        s.sobrantes.push({ id: ++s.sig, visita_id: a.p_visita_id, nombre: a.p_nombre, marca: a.p_marca, modelo: a.p_modelo, serie: a.p_serie, area_id: a.p_area_id,
          estado: a.p_estado, foto: a.p_foto, nota: a.p_nota, registrado_por_nombre: yo.nombre, folio_alta: null });
        return json(route, s.sig);
      }
      if (fn === 'cerrar_visita') {
        const v = s.visitas.find(x => x.id === a.p_visita_id);
        s.muestra.filter(m => m.visita_id === v.id).forEach(m => {
          if (m.resultado === 'pendiente') m.resultado = 'no_localizado';
          if (m.resultado === 'encontrado') { const e = s.equipos.find(x => x.id === m.equipo_id); e.estado = m.estado_encontrado; if (m.area_encontrada) e.area_id = m.area_encontrada; }
        });
        Object.assign(v, { estado: 'cerrada', cerrada_en: new Date().toISOString(), observaciones: a.p_observaciones });
        return json(route, null);
      }
      if (fn === 'alta_de_sobrante') {
        const x = s.sobrantes.find(y => y.id === a.p_sobrante_id), v = s.visitas.find(y => y.id === x.visita_id);
        const id = ++s.sig, folio = `EM-${String(id).padStart(6, '0')}`;
        s.equipos.push({ id, folio, clues: v.clues, nombre_original: x.nombre, marca: x.marca, modelo: x.modelo, serie: x.serie, area_id: x.area_id, estado: x.estado, cnis_clave: null, estado_registro: 'activo' });
        x.folio_alta = folio;
        return json(route, folio);
      }
      if (fn === 'habilitar_altas') { s.unidades.find(u => u.clues === a.p_clues).puede_dar_altas = a.p_habilitar; return json(route, null); }
      if (fn === 'dar_alta_equipo') {
        const id = ++s.sig, folio = `EM-${String(id).padStart(6, '0')}`;
        s.equipos.push({ id, folio, clues: a.p_clues, nombre_original: a.p_nombre_original, marca: a.p_marca, modelo: a.p_modelo, serie: a.p_serie, area_id: a.p_area_id, estado: a.p_estado, cnis_clave: null, estado_registro: 'activo' });
        return json(route, folio);
      }
      // v1.4.0: bajas con seguimiento y proyectos de sustitución (las reglas completas se prueban en la base).
      const puedeEquipo = (e) => e && (central(yo) || e.clues === yo.clues || (yo.nivel === 'oficina_regional' && unidadesVisibles(s, yo).some(u => u.clues === e.clues)));
      const paso = (id, estado, nota) => s.pasosBaja.push({ solicitud_id: id, estado, nota: nota || null, autor_nombre: yo.nivel === 'admin' ? 'Coordinación' : yo.nombre, hecho_en: new Date().toISOString() });
      if (fn === 'solicitar_baja') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id);
        if (!puedeEquipo(e)) return json(route, { message: 'Solo la unidad dueña, su oficina regional o Coordinación piden la baja' }, 400);
        const folio = `SB-${String(s.bajas.length + 1).padStart(5, '0')}`;
        s.bajas.push({ id: ++s.sig, folio, equipo_id: e.id, clues: e.clues, motivo: a.p_motivo, estado: 'solicitada', estado_equipo_anterior: e.estado,
          dictamen: {}, solicitada_por_nombre: yo.nombre, solicitada_en: new Date().toISOString(), cerrada_en: null });
        paso(s.sig, 'solicitada', a.p_motivo); e.estado = 'espera_baja';
        return json(route, folio);
      }
      const pasoNecesidad = (id, estado, nota) => s.pasosNecesidad.push({ necesidad_id: id, estado, nota: nota || null, autor_nombre: yo.nivel === 'admin' ? 'Coordinación' : yo.nombre, hecho_en: new Date().toISOString() });
      if (fn === 'pedir_equipo') {
        const d = a.p_datos, e = d.tipo === 'sustitucion' ? s.equipos.find(x => x.id === d.equipo_id) : null, estado = yo.nivel === 'unidad' ? 'enviada' : 'revisada';
        if (!alcance(e ? e.clues : d.clues)) return json(route, { message: 'Solo la unidad, su oficina regional o Coordinación piden equipo para la unidad' }, 400);
        if (e && s.necesidades.some(n => n.equipo_id === e.id && !['no_aprobada', 'cancelada'].includes(n.estado))) return json(route, { message: 'Este equipo ya tiene una petición de sustitución' }, 400);
        const folio = `NE-${String(s.necesidades.length + 1).padStart(5, '0')}`;
        s.necesidades.push({ id: ++s.sig, folio, tipo: d.tipo, clues: e ? e.clues : d.clues, area_id: e ? e.area_id ?? null : Number(d.area_id), equipo_id: e?.id ?? null, equipo_requerido: d.equipo_requerido,
          cnis_clave: d.cnis_clave || null, cantidad: e ? 1 : Number(d.cantidad), finalidad: d.finalidad || null, justificacion: d.justificacion, estado, proyecto_id: null,
          solicitada_por_nombre: yo.nombre, solicitada_en: new Date().toISOString() });
        pasoNecesidad(s.sig, estado);
        if (e && e.estado_registro === 'activo' && !s.bajas.some(b => b.equipo_id === e.id && ['solicitada', 'en_dictamen', 'en_revision'].includes(b.estado))) {
          s.bajas.push({ id: ++s.sig, folio: `SB-${String(s.bajas.length + 1).padStart(5, '0')}`, equipo_id: e.id, clues: e.clues, motivo: d.justificacion, estado: 'solicitada', estado_equipo_anterior: e.estado,
            dictamen: {}, solicitada_por_nombre: yo.nombre, solicitada_en: new Date().toISOString(), cerrada_en: null });
          paso(s.sig, 'solicitada', d.justificacion); e.estado = 'espera_baja';
        }
        return json(route, folio);
      }
      if (fn === 'corregir_necesidad') {
        const n = s.necesidades.find(x => x.id === a.p_id), d = a.p_datos;
        Object.assign(n, { equipo_requerido: d.equipo_requerido, cnis_clave: d.cnis_clave || null, justificacion: d.justificacion, estado: yo.nivel === 'unidad' ? 'enviada' : 'revisada' },
          n.tipo === 'sustitucion' ? {} : { area_id: Number(d.area_id), cantidad: Number(d.cantidad), finalidad: d.finalidad || null });
        pasoNecesidad(n.id, n.estado, 'Corregida y enviada de nuevo');
        return json(route, null);
      }
      if (fn === 'avanzar_necesidad') {
        const n = s.necesidades.find(x => x.id === a.p_id);
        if (['aprobada', 'no_aprobada'].includes(a.p_estado) && !central(yo)) return json(route, { message: 'Solo Coordinación aprueba o no aprueba la petición' }, 400);
        if (['devuelta', 'no_aprobada', 'cancelada'].includes(a.p_estado) && !a.p_nota) return json(route, { message: 'Escriba una nota que explique el cambio' }, 400);
        n.estado = a.p_estado; if (a.p_estado === 'cancelada') n.proyecto_id = null; pasoNecesidad(n.id, a.p_estado, a.p_nota);
        return json(route, null);
      }
      if (fn === 'proyecto_de_necesidad') {
        if (!central(yo)) return json(route, { message: 'Solo Coordinación o administrador manejan proyectos de sustitución' }, 400);
        const n = s.necesidades.find(x => x.id === a.p_id);
        if (n.tipo !== 'sustitucion') n.proyecto_id = a.p_proyecto_id;
        else {
          s.proyectoEquipos = s.proyectoEquipos.filter(x => x.equipo_id !== n.equipo_id);
          if (a.p_proyecto_id) s.proyectoEquipos.push({ equipo_id: n.equipo_id, proyecto_id: a.p_proyecto_id, agregado_en: new Date().toISOString() });
        }
        return json(route, null);
      }
      if (fn === 'guardar_dictamen') {
        const b = s.bajas.find(x => x.id === a.p_solicitud_id);
        if (!puedeEquipo(s.equipos.find(x => x.id === b.equipo_id))) return json(route, { message: 'Solo la unidad dueña, su oficina regional o Coordinación elaboran el dictamen' }, 400);
        if (b.estado === 'solicitada') paso(b.id, 'en_dictamen', 'Dictamen iniciado');
        b.dictamen = a.p_dictamen; b.estado = 'en_dictamen';
        return json(route, null);
      }
      if (fn === 'adjuntar_dictamen') {
        const b = s.bajas.find(x => x.id === a.p_solicitud_id);
        if (!String(a.p_ruta).startsWith(b.id + '/')) return json(route, { message: 'El archivo no corresponde a esta solicitud' }, 400);
        b.archivo_dictamen = a.p_ruta; b.archivo_nombre = a.p_nombre; b.estado = 'en_dictamen'; paso(b.id, 'en_dictamen', 'Dictamen adjunto: ' + a.p_nombre);
        return json(route, null);
      }
      if (fn === 'pedir_cancelacion_baja') {
        const b = s.bajas.find(x => x.id === a.p_solicitud_id);
        if (!String(a.p_motivo || '').trim()) return json(route, { message: 'Escriba por qué pide la cancelación' }, 400);
        Object.assign(b, { cancelacion_pedida_en: new Date().toISOString(), cancelacion_motivo: a.p_motivo, cancelacion_pedida_por_nombre: yo.nombre });
        paso(b.id, b.estado, 'Pidió la cancelación: ' + a.p_motivo);
        return json(route, null);
      }
      if (fn === 'avanzar_baja') {
        const b = s.bajas.find(x => x.id === a.p_solicitud_id), e = s.equipos.find(x => x.id === b.equipo_id);
        if (a.p_estado === 'cancelada' && yo.nivel === 'unidad') return json(route, { message: 'La unidad pide la cancelación; la confirma su oficina regional o Coordinación' }, 400);
        if (b.estado === 'en_revision' && a.p_estado !== 'cancelada' && !central(yo)) return json(route, { message: 'Solo Coordinación autoriza, rechaza o regresa un dictamen' }, 400);
        if (['no_procede', 'cancelada'].includes(a.p_estado) && !a.p_nota) return json(route, { message: 'Escriba una nota que explique el cambio' }, 400);
        b.estado = a.p_estado; paso(b.id, a.p_estado, a.p_nota);
        if (['autorizada', 'no_procede', 'cancelada'].includes(a.p_estado)) b.cerrada_en = new Date().toISOString();
        if (a.p_estado === 'autorizada') e.estado_registro = 'baja';
        if (['no_procede', 'cancelada'].includes(a.p_estado)) e.estado = b.estado_equipo_anterior;
        return json(route, null);
      }
      if (['crear_proyecto', 'editar_proyecto', 'agregar_equipo_proyecto', 'quitar_equipo_proyecto'].includes(fn) && !central(yo))
        return json(route, { message: 'Solo Coordinación o administrador manejan proyectos de sustitución' }, 400);
      if (['crear_contrato', 'editar_contrato', 'asignar_contrato', 'cerrar_contrato_equipo', 'fijar_propiedad'].includes(fn) && !central(yo))
        return json(route, { message: 'Solo Coordinación o administrador manejan contratos' }, 400);
      if (fn === 'crear_contrato') {
        s.contratos.push({ id: ++s.sig, numero: a.p_numero, tipo: a.p_tipo, proveedor: a.p_proveedor, objeto: a.p_objeto, vigencia_inicio: a.p_inicio, vigencia_fin: a.p_fin });
        return json(route, s.sig);
      }
      if (fn === 'editar_contrato') {
        Object.assign(s.contratos.find(x => x.id === a.p_id), { numero: a.p_numero, tipo: a.p_tipo, proveedor: a.p_proveedor, objeto: a.p_objeto, vigencia_inicio: a.p_inicio, vigencia_fin: a.p_fin });
        return json(route, null);
      }
      if (fn === 'asignar_contrato') {
        const c = s.contratos.find(x => x.id === a.p_contrato_id), desde = a.p_desde || c.vigencia_inicio;
        for (const ec of s.equipoContratos) if (ec.equipo_id === a.p_equipo_id && !ec.hasta && s.contratos.find(x => x.id === ec.contrato_id).tipo === c.tipo) ec.hasta = desde;
        s.equipoContratos.push({ equipo_id: a.p_equipo_id, contrato_id: c.id, desde, hasta: null });
        if (c.tipo !== 'mantenimiento') s.equipos.find(e => e.id === a.p_equipo_id).propiedad = c.tipo;
        return json(route, null);
      }
      if (fn === 'fijar_propiedad') { s.equipos.find(e => e.id === a.p_equipo_id).propiedad = a.p_propiedad || 'propio'; return json(route, null); }
      if (fn === 'registrar_servicio') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id);
        if (!puedeEquipo(e)) return json(route, { message: 'Solo la unidad dueña, su oficina regional o Coordinación registran servicios' }, 400);
        const folio = `SV-${String(s.servicios.length + 1).padStart(5, '0')}`, d = a.p_datos;
        s.servicios.push({ id: ++s.sig, folio, equipo_id: e.id, clues: e.clues, ...d, contrato_id: d.contrato_id ? Number(d.contrato_id) : null,
          reporte_falla_id: d.reporte_falla_id ? Number(d.reporte_falla_id) : null, registrado_por_nombre: yo.nombre, registrado_en: new Date().toISOString() });
        return json(route, folio);
      }
      if (fn === 'crear_proyecto') {
        const folio = `PS-${String(s.proyectos.length + 1).padStart(4, '0')}`;
        s.proyectos.push({ id: ++s.sig, folio, nombre: a.p_nombre, descripcion: a.p_descripcion, ejercicio: a.p_ejercicio, fuente_financiamiento: a.p_fuente,
          estado: 'planeacion', creado_en: new Date().toISOString() });
        return json(route, folio);
      }
      if (fn === 'editar_proyecto') {
        Object.assign(s.proyectos.find(x => x.id === a.p_id), { nombre: a.p_nombre, descripcion: a.p_descripcion, ejercicio: a.p_ejercicio, fuente_financiamiento: a.p_fuente, estado: a.p_estado });
        return json(route, null);
      }
      if (fn === 'agregar_equipo_proyecto') {
        const actual = s.proyectoEquipos.find(x => x.equipo_id === a.p_equipo_id);
        const pa = actual && s.proyectos.find(p => p.id === actual.proyecto_id);
        if (pa && pa.id !== a.p_proyecto_id && pa.estado !== 'cancelado') return json(route, { message: `El equipo ya está en el proyecto ${pa.folio}` }, 400);
        s.proyectoEquipos = s.proyectoEquipos.filter(x => x.equipo_id !== a.p_equipo_id);
        s.proyectoEquipos.push({ equipo_id: a.p_equipo_id, proyecto_id: a.p_proyecto_id, agregado_en: new Date().toISOString() });
        return json(route, null);
      }
      if (fn === 'quitar_equipo_proyecto') { s.proyectoEquipos = s.proyectoEquipos.filter(x => !(x.equipo_id === a.p_equipo_id && x.proyecto_id === a.p_proyecto_id)); return json(route, null); }
      if (fn === 'dar_baja' || fn === 'revertir_baja') { s.equipos.find(e => e.id === a.p_equipo_id).estado_registro = fn === 'dar_baja' ? 'baja' : 'activo'; return json(route, null); }
      if (fn === 'registrar_devolucion') { s.prestamos.find(x => x.id === a.p_prestamo_id).devuelto_en = '2026-12-15'; return json(route, null); }
      if (fn === 'registrar_prestamo') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id);
        s.prestamos.push({ id: ++s.sig, equipo_id: e.id, clues_origen: e.clues, clues_destino: a.p_clues_destino, motivo: a.p_motivo, prestado_en: '2026-12-11', devuelto_en: null });
        return json(route, s.sig);
      }
      if (fn === 'importar_equipos' || fn === 'importar_inventario_unidad') {
        const rechazos = []; let ok = 0;
        const reg = fn === 'importar_inventario_unidad' ? registrar(a.p_unidad) : null;
        if (reg) a.p_filas = a.p_filas.map(f => ({ ...f, clues: reg.clues }));
        a.p_filas.forEach((f, i) => {
          if (!s.unidades.some(u => u.clues === f.clues)) rechazos.push({ fila: i + 1, motivo: 'CLUES inexistente' });
          else if (!['funcional', 'no_funcional', 'espera_baja', 'por_verificar'].includes(estadoDe(f))) rechazos.push({ fila: i + 1, motivo: 'Estado inválido' });
          else if (f.serie && s.equipos.some(e => e.clues === f.clues && e.serie === f.serie && mismoEquipo(e, f))) rechazos.push({ fila: i + 1, motivo: 'Serie repetida en la unidad' });
          else if (!['propio', 'comodato', 'arrendamiento'].includes((f.propiedad || 'propio').trim().toLowerCase())) rechazos.push({ fila: i + 1, motivo: 'Propiedad inválida' });
          else { ok++; s.equipos.push({ id: ++s.sig, folio: `EM-${String(s.sig).padStart(6, '0')}`, ...f, estado: estadoDe(f), propiedad: (f.propiedad || 'propio').trim().toLowerCase(), estado_registro: 'activo' }); }
        });
        const imp = { id: 1, archivo: a.p_archivo, total: a.p_filas.length, aceptados: ok, rechazados: rechazos.length, rechazos };
        return json(route, reg ? { ...reg, importacion: imp } : imp);
      }
      return json(route, { message: `rpc ${fn} no simulada` }, 400);
    }
    return json(route, { message: 'no simulado' }, 400);
  });
  return s;
}

async function entrar(page, email) {
  await page.goto('/');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill('x');
  await page.getByRole('button', { name: 'Entrar' }).click();
  const codigo = page.getByLabel('Código');
  await Promise.race([page.locator('#tabla tbody tr').first().waitFor(), codigo.waitFor()]);
  if (await codigo.isVisible()) {
    await codigo.fill('123456');
    await page.getByRole('button', { name: 'Verificar' }).click();
    await page.locator('#tabla tbody tr').first().waitFor();
  }
}

async function salir(page) {
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.locator('#form-login').waitFor();
}

// Token como el que trae el enlace del correo de invitación o recuperación.
function tokenDeEnlace(id) {
  return ['e30', Buffer.from(JSON.stringify({ sub: id, session_id: 's-enlace-' + id, amr: [{ method: 'otp', timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated', aal: 'aal1' })).toString('base64url'), 'c2lnbmF0dXJl'].join('.');
}

// En el inventario, las acciones del equipo (menos Expediente) están en el menú "Más" de su renglón.
async function accionEquipo(fila, nombre) {
  await fila.getByRole('button', { name: 'Más acciones' }).click();
  await fila.getByRole('button', { name: nombre }).click();
}

module.exports = { instalarMock, entrar, salir, tokenDeEnlace, accionEquipo };
