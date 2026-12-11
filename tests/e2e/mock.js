// Backend falso de Supabase (Auth + PostgREST) para probar la interfaz.
// Los permisos reales se prueban en la base (supabase/tests); aquí solo se imita
// lo que la base devolvería a cada usuario.
const URL_MOCK = 'http://mock.supabase.local';

function estadoInicial() {
  return {
    usuarios: {
      'unidad.a@test': { id: 'u-a', nombre: 'Usuario Unidad A', nivel: 'unidad', clues: 'SLTEST000001', oficina_id: null, activo: true },
      'unidad.b@test': { id: 'u-b', nombre: 'Usuario Unidad B', nivel: 'unidad', clues: 'SLTEST000002', oficina_id: null, activo: true },
      'coord@test': { id: 'u-c', nombre: 'Coordinación', nivel: 'coordinacion', clues: null, oficina_id: null, activo: true },
      'admin@test': { id: 'u-adm', nombre: 'Administrador', nivel: 'admin', clues: null, oficina_id: null, activo: true },
    },
    areas: [{ id: 1, nombre: 'Urgencias' }, { id: 2, nombre: 'Terapia intensiva' }],
    unidades: [
      { clues: 'SLTEST000001', nombre: 'Hospital de Prueba A', oficina_id: 1, puede_dar_altas: false },
      { clues: 'SLTEST000002', nombre: 'Centro de Salud Prueba B', oficina_id: 1, puede_dar_altas: false },
      { clues: 'SLTEST000003', nombre: 'Hospital de Prueba C', oficina_id: 2, puede_dar_altas: false },
    ],
    cnis: { '531.001': 'Ventilador volumétrico', '531.002': 'Monitor de signos vitales', '531.003': 'Desfibrilador' },
    equipos: [
      { id: 1, folio: 'EM-000001', clues: 'SLTEST000001', area_id: 2, nombre_original: 'VENTILADOR', cnis_clave: '531.001', marca: 'Hamilton', modelo: 'C1', serie: 'A-VENT-1', num_inventario: 'INV-001', estado: 'funcional', nivel_tecnologico: 'alta', criticidad: 1, estado_registro: 'activo' },
      { id: 2, folio: 'EM-000002', clues: 'SLTEST000001', area_id: 1, nombre_original: 'MONITOR S.V.', cnis_clave: '531.002', marca: 'Mindray', modelo: 'uMEC10', serie: 'A-MON-1', estado: 'no_funcional', nivel_tecnologico: 'mediana', criticidad: 2, estado_registro: 'activo' },
      { id: 3, folio: 'EM-000003', clues: 'SLTEST000001', area_id: 1, nombre_original: 'DESFIBRILADOR', cnis_clave: '531.003', marca: 'Zoll', modelo: 'M2', serie: 'A-DES-1', estado: 'funcional', nivel_tecnologico: 'mediana', criticidad: 1, estado_registro: 'activo' },
      { id: 4, folio: 'EM-000004', clues: 'SLTEST000003', area_id: 1, nombre_original: 'DESFIBRILADOR', cnis_clave: '531.003', marca: 'Zoll', modelo: 'M2', serie: 'C-DESF-1', estado: 'funcional', nivel_tecnologico: 'mediana', criticidad: 1, estado_registro: 'activo' },
    ],
    costos: { 1: 900000 },
    solicitudes: [], prestamos: [], sig: 100,
  };
}

const central = (u) => ['coordinacion', 'admin'].includes(u.nivel);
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

async function instalarMock(page, estado) {
  const s = estado || estadoInicial();
  let yo = null;
  const jwt = (u) => ['e30', Buffer.from(JSON.stringify({ sub: u.id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).toString('base64url'), 'x'].join('.');
  const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers }, body: JSON.stringify(body) });

  await page.route('https://cdn.sheetjs.com/**', (r) => r.fulfill({ path: require('path').join(__dirname, 'vendor/xlsx.full.min.js'), contentType: 'application/javascript' }));
  await page.addInitScript((url) => { window.__SUPABASE_URL__ = url; window.__SUPABASE_ANON_KEY__ = 'anon'; }, URL_MOCK);
  await page.route(`${URL_MOCK}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p === '/auth/v1/token') {
      const { email } = req.postDataJSON();
      const u = s.usuarios[email];
      if (!u) return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      yo = u;
      return json(route, { access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: { id: u.id, email, aud: 'authenticated', role: 'authenticated' } });
    }
    if (p === '/auth/v1/user') return json(route, { id: yo.id, aud: 'authenticated', role: 'authenticated' });
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });

    const tabla = p.replace('/rest/v1/', '');
    const prm = [...url.searchParams];
    const cuerpo = req.postData() ? req.postDataJSON() : null;
    const enEquipo = (e) => ({ ...e, unidades: { nombre: s.unidades.find(u => u.clues === e.clues)?.nombre }, cat_cnis: e.cnis_clave ? { nombre: s.cnis[e.cnis_clave] } : null, areas: e.area_id ? { nombre: s.areas.find(a => a.id === e.area_id)?.nombre } : null });

    if (req.method() === 'GET') {
      let filas;
      if (tabla === 'perfiles') filas = [{ user_id: yo.id, ...yo }];
      else if (tabla === 'areas') filas = s.areas;
      else if (tabla === 'unidades') filas = s.unidades;
      else if (tabla === 'equipos') filas = visibles(s, yo).map(enEquipo);
      else if (tabla === 'equipo_costos') filas = central(yo) ? Object.entries(s.costos).map(([id, costo]) => ({ equipo_id: Number(id), costo })) : [];
      else if (tabla === 'solicitudes_cambio') filas = s.solicitudes.filter(x => central(yo) || x.clues === yo.clues).map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id) }));
      else if (tabla === 'prestamos') filas = s.prestamos.filter(x => central(yo) || [x.clues_origen, x.clues_destino].includes(yo.clues)).map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id) }));
      else if (tabla === 'equipos_pendientes_cnis') filas = s.equipos.filter(e => !e.cnis_clave);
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
    if (tabla.startsWith('rpc/')) {
      const fn = tabla.slice(4), a = cuerpo;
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
      if (fn === 'habilitar_altas') { s.unidades.find(u => u.clues === a.p_clues).puede_dar_altas = a.p_habilitar; return json(route, null); }
      if (fn === 'dar_alta_equipo') {
        const id = ++s.sig, folio = `EM-${String(id).padStart(6, '0')}`;
        s.equipos.push({ id, folio, clues: a.p_clues, nombre_original: a.p_nombre_original, marca: a.p_marca, modelo: a.p_modelo, serie: a.p_serie, area_id: a.p_area_id, estado: a.p_estado, cnis_clave: null, estado_registro: 'activo' });
        return json(route, folio);
      }
      if (fn === 'registrar_prestamo') {
        const e = s.equipos.find(x => x.id === a.p_equipo_id);
        s.prestamos.push({ id: ++s.sig, equipo_id: e.id, clues_origen: e.clues, clues_destino: a.p_clues_destino, motivo: a.p_motivo, prestado_en: '2026-12-11', devuelto_en: null });
        return json(route, s.sig);
      }
      if (fn === 'importar_equipos') {
        const rechazos = []; let ok = 0;
        a.p_filas.forEach((f, i) => {
          if (!s.unidades.some(u => u.clues === f.clues)) rechazos.push({ fila: i + 1, motivo: 'CLUES inexistente' });
          else if (!['funcional', 'no_funcional', 'espera_baja'].includes(f.estado)) rechazos.push({ fila: i + 1, motivo: 'Estado inválido' });
          else if (s.equipos.some(e => e.clues === f.clues && e.serie === f.serie)) rechazos.push({ fila: i + 1, motivo: 'Serie repetida en la unidad' });
          else { ok++; s.equipos.push({ id: ++s.sig, folio: `EM-${String(s.sig).padStart(6, '0')}`, ...f, estado_registro: 'activo' }); }
        });
        return json(route, { id: 1, archivo: a.p_archivo, total: a.p_filas.length, aceptados: ok, rechazados: rechazos.length, rechazos });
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
  await page.locator('#tabla tbody tr').first().waitFor();
}

async function salir(page) {
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.locator('#form-login').waitFor();
}

module.exports = { instalarMock, entrar, salir };
