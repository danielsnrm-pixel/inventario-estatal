// Parte del backend falso: ratificación de inventarios (0035). Los permisos y reglas completas se prueban en la base.
const FUNCIONES_RATIFICACION = ['resumen_ratificaciones', 'avance_ratificacion', 'abrir_ratificacion', 'cambiar_limite_ratificacion', 'cancelar_ratificacion', 'reabrir_ratificacion',
  'marcar_no_localizado', 'ratificar_area', 'reabrir_area', 'reportar_faltante', 'retirar_faltante', 'ratificar_inventario', 'resolver_no_localizado', 'resolver_faltante'];
const central = (yo) => ['coordinacion', 'admin'].includes(yo.nivel);
const ve = (s, yo, clues) => central(yo) || (yo.nivel === 'unidad' ? yo.clues === clues : s.unidades.find(u => u.clues === clues)?.oficina_id === yo.oficina_id);
const base = (s) => (s.rat = s.rat || { lista: [], areas: [], equipos: [], faltantes: [], sig: 0 });
const ahora = () => new Date().toISOString();
const activos = (s, clues) => s.equipos.filter(e => e.clues === clues && e.estado_registro === 'activo');

function leerRatificacion(s, yo, tabla) {
  const b = base(s), mias = b.lista.filter(r => ve(s, yo, r.clues)), ids = new Set(mias.map(r => r.id));
  if (tabla === 'ratificaciones') return [...mias].reverse();
  if (tabla === 'ratificacion_equipos') return b.equipos.filter(x => ids.has(x.ratificacion_id)).map(x => ({ ...x, equipos: s.equipos.find(e => e.id === x.equipo_id) }));
  if (tabla === 'ratificacion_faltantes') return b.faltantes.filter(x => ids.has(x.ratificacion_id));
  return [];
}

function llamarRatificacion(s, yo, fn, a) {
  const b = base(s);
  const r = b.lista.find(x => x.id === a.p_id);
  const marca = (id, eq) => b.equipos.find(x => x.ratificacion_id === id && x.equipo_id === eq);
  const poner = (id, eq, datos) => { const m = marca(id, eq); if (m) Object.assign(m, datos); else b.equipos.push({ ratificacion_id: id, equipo_id: eq, nota: null, copia: null, resolucion: null, ...datos }); };
  const avance = (x) => {
    const g = {};
    for (const e of activos(s, x.clues)) {
      const k = e.area_id ?? 0, m = marca(x.id, e.id)?.resultado ?? 'pendiente';
      g[k] = g[k] || { area_id: k, area: s.areas.find(y => y.id === k)?.nombre ?? null, equipos: 0, pendientes: 0, por_verificar: 0, no_localizados: 0 };
      g[k].equipos++; if (m === 'pendiente') g[k].pendientes++; if (m === 'no_localizado') g[k].no_localizados++;
      if (e.estado === 'por_verificar' && m !== 'no_localizado') g[k].por_verificar++;
    }
    return Object.values(g).map(f => { const z = b.areas.find(y => y.ratificacion_id === x.id && y.area_id === f.area_id);
      return { ...f, ratificada: !!z?.ratificada_en && f.pendientes === 0, ratificada_en: z?.ratificada_en ?? null, ratificada_por_nombre: z?.ratificada_por_nombre ?? null }; })
      .sort((p, q) => (p.area_id === 0) - (q.area_id === 0) || p.area.localeCompare(q.area));
  };
  const alta = (f) => {
    const x = b.lista.find(y => y.id === f.ratificacion_id), id = 900 + (++b.sig), folio = `EM-${String(id).padStart(6, '0')}`;
    s.equipos.push({ id, folio, clues: x.clues, area_id: f.area_id, nombre_original: f.nombre, cnis_clave: null, marca: f.marca, modelo: f.modelo, serie: f.serie, estado: f.estado, estado_registro: 'activo' });
    f.folio_alta = folio;
    if (x.estado === 'abierta') poner(x.id, id, { resultado: 'confirmado' });
    return folio;
  };
  if (fn === 'resumen_ratificaciones') return s.unidades.filter(u => ve(s, yo, u.clues) && activos(s, u.clues).length).map(u => {
    const v = [...b.lista].reverse().find(x => x.clues === u.clues && ['abierta', 'ratificada'].includes(x.estado));
    const eq = v ? b.equipos.filter(x => x.ratificacion_id === v.id && x.resultado !== 'pendiente') : [], n = activos(s, u.clues).length, fin = v?.estado === 'ratificada';
    return { clues: u.clues, unidad: u.nombre, oficina_id: u.oficina_id, oficina: s.oficinas.find(o => o.id === u.oficina_id).nombre,
      usuarios: Object.values(s.usuarios).filter(x => x.nivel === 'unidad' && x.activo && x.clues === u.clues).length,
      id: v?.id ?? null, folio: v?.folio ?? null, periodo: v?.periodo ?? null, fecha_limite: v?.fecha_limite ?? null, estado: v?.estado ?? null,
      equipos: fin ? v.total_equipos : n, revisados: fin ? v.total_equipos : eq.length, no_localizados: eq.filter(x => x.resultado === 'no_localizado' && !x.resolucion).length,
      faltantes: v ? b.faltantes.filter(f => f.ratificacion_id === v.id && !f.folio_alta && !f.descartado_en).length : 0,
      ultimo_movimiento: eq.length ? ahora() : null, ratificada_por_nombre: v?.ratificada_por_nombre ?? null, ratificada_en: v?.ratificada_en ?? null };
  });
  if (fn === 'avance_ratificacion') return r && ve(s, yo, r.clues) ? avance(r) : [];
  const deCentral = ['abrir_ratificacion', 'cambiar_limite_ratificacion', 'cancelar_ratificacion', 'reabrir_ratificacion', 'resolver_no_localizado', 'resolver_faltante'].includes(fn);
  if (deCentral && !central(yo)) throw new Error('Solo Coordinación o administrador');
  if (!deCentral && (yo.nivel !== 'unidad' || (r && r.clues !== yo.clues))) throw new Error('Solo la unidad ratifica su inventario');
  const nueva = (clues, periodo, fecha) => { const id = ++b.sig; b.lista.push({ id, folio: `RI-${String(id).padStart(5, '0')}`, clues, periodo, fecha_limite: fecha, estado: 'abierta', ratificada_en: null }); return id; };
  switch (fn) {
    case 'abrir_ratificacion': {
      const van = a.p_clues.filter(c => !b.lista.some(x => x.clues === c && x.estado === 'abierta'));
      van.forEach(c => nueva(c, a.p_periodo, a.p_fecha_limite));
      return { abiertas: van.length, omitidas: a.p_clues.length - van.length };
    }
    case 'cambiar_limite_ratificacion': r.fecha_limite = a.p_fecha_limite; return null;
    case 'cancelar_ratificacion': r.estado = 'cancelada'; return null;
    case 'reabrir_ratificacion': {
      r.estado = 'sustituida'; const id = nueva(r.clues, r.periodo, a.p_fecha_limite);
      b.areas.filter(x => x.ratificacion_id === r.id).forEach(x => b.areas.push({ ...x, ratificacion_id: id }));
      b.equipos.filter(x => x.ratificacion_id === r.id).forEach(x => b.equipos.push({ ...x, ratificacion_id: id, copia: null }));
      return id;
    }
    case 'marcar_no_localizado': poner(r.id, a.p_equipo_id, { resultado: a.p_no_localizado ? 'no_localizado' : 'pendiente', nota: a.p_nota }); return null;
    case 'ratificar_area': {
      const pend = activos(s, r.clues).filter(e => (e.area_id ?? 0) === a.p_area_id && (marca(r.id, e.id)?.resultado ?? 'pendiente') === 'pendiente');
      if (pend.some(e => !a.p_equipos.includes(e.id))) throw new Error('La lista del área cambió; vuelva a revisarla antes de ratificar');
      if (pend.some(e => e.estado === 'por_verificar')) throw new Error('Faltan equipos «Por verificar»');
      pend.forEach(e => poner(r.id, e.id, { resultado: 'confirmado' }));
      b.areas = b.areas.filter(x => !(x.ratificacion_id === r.id && x.area_id === a.p_area_id));
      b.areas.push({ ratificacion_id: r.id, area_id: a.p_area_id, ratificada_en: ahora(), ratificada_por_nombre: yo.nombre });
      return pend.length;
    }
    case 'reabrir_area':
      b.areas = b.areas.filter(x => !(x.ratificacion_id === r.id && x.area_id === a.p_area_id));
      activos(s, r.clues).filter(e => (e.area_id ?? 0) === a.p_area_id && marca(r.id, e.id)?.resultado === 'confirmado').forEach(e => poner(r.id, e.id, { resultado: 'pendiente' }));
      return null;
    case 'reportar_faltante': {
      const d = a.p_datos, f = { id: ++b.sig, ratificacion_id: r.id, nombre: d.nombre, marca: d.marca || null, modelo: d.modelo || null, serie: d.serie || null, num_inventario: d.num_inventario || null,
        area_id: d.area_id ? Number(d.area_id) : null, estado: d.estado, nota: d.nota || null, folio_alta: null, descartado_en: null, resolucion_nota: null };
      b.faltantes.push(f);
      return s.unidades.find(u => u.clues === r.clues).puede_dar_altas ? alta(f) : null;
    }
    case 'retirar_faltante': Object.assign(b.faltantes.find(f => f.id === a.p_faltante_id), { descartado_en: ahora(), resolucion_nota: 'Retirado por la unidad' }); return null;
    case 'ratificar_inventario': {
      if (avance(r).some(x => !x.ratificada)) throw new Error('Faltan áreas por ratificar');
      const eq = activos(s, r.clues);
      eq.forEach(e => { const p = s.prestamos.find(x => x.equipo_id === e.id && !x.devuelto_en);
        poner(r.id, e.id, { copia: { folio: e.folio, nombre: s.cnis[e.cnis_clave] ?? e.nombre_original, cnis_clave: e.cnis_clave, marca: e.marca, modelo: e.modelo, serie: e.serie,
          num_inventario: e.num_inventario ?? null, area: s.areas.find(x => x.id === e.area_id)?.nombre ?? null, estado: e.estado, prestado_a: p ? s.unidades.find(u => u.clues === p.clues_destino).nombre : null } }); });
      const nl = eq.filter(e => marca(r.id, e.id).resultado === 'no_localizado').length;
      Object.assign(r, { estado: 'ratificada', ratificada_en: ahora(), ratificada_por_nombre: yo.nombre, director: a.p_director, total_equipos: eq.length, total_no_localizados: nl, total_confirmados: eq.length - nl,
        total_faltantes: b.faltantes.filter(f => f.ratificacion_id === r.id && !f.folio_alta && !f.descartado_en).length });
      return r.folio;
    }
    case 'resolver_no_localizado':
      if (a.p_resolucion === 'eliminado') s.equipos.find(e => e.id === a.p_equipo_id).estado_registro = 'baja';
      poner(r.id, a.p_equipo_id, { resolucion: a.p_resolucion, resolucion_nota: a.p_nota }); return null;
    case 'resolver_faltante': {
      const f = b.faltantes.find(x => x.id === a.p_faltante_id);
      if (a.p_alta) return alta(f);
      Object.assign(f, { descartado_en: ahora(), resolucion_nota: a.p_nota }); return null;
    }
  }
}
module.exports = { FUNCIONES_RATIFICACION, leerRatificacion, llamarRatificacion };
