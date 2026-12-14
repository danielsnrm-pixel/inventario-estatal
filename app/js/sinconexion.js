import * as api from './api.js';

// Trabajo sin conexión para las visitas de validación (unidades con mala señal).
// Todo se guarda en IndexedDB de este navegador, separado por usuario:
//  - visitas: copia de cada visita en curso que se abrió con internet (muestra y equipos no inventariados);
//  - pendientes: lo capturado (resultado, foto, nota) que falta enviar, en el orden en que se capturó;
//  - contexto: perfil, unidades y áreas, para poder abrir la app sin internet.
// Al volver la señal los pendientes se envían solos; lo que la base rechace queda marcado para revisarlo.
const BASE = 'inventario-sin-conexion';
let conexion;
function abrir() {
  conexion ??= new Promise((ok, mal) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('visitas');
      db.createObjectStore('contexto');
      db.createObjectStore('pendientes', { keyPath: 'id', autoIncrement: true }).createIndex('usuario', 'usuario');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { conexion = null; mal(r.error); };
  });
  return conexion;
}
async function operar(almacen, modo, fn) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const t = db.transaction(almacen, modo);
    const r = fn(t.objectStore(almacen));
    t.oncomplete = () => ok(r?.result);
    t.onerror = () => mal(t.error);
  });
}
const leer = (almacen, clave) => operar(almacen, 'readonly', s => s.get(clave));
const escribir = (almacen, valor, clave) => operar(almacen, 'readwrite', s => s.put(valor, clave));
const borrar = (almacen, clave) => operar(almacen, 'readwrite', s => s.delete(clave));

// ¿Falló porque no hay red (y no porque la base lo rechazó)?
export const esErrorDeRed = (e) => !navigator.onLine ||
  /failed to fetch|networkerror|network request failed|load failed|fetch failed|internet/i.test(String(e?.message ?? e));

// Usuario de la sesión guardada en este navegador, sin preguntar al servidor (sirve sin internet).
export function usuarioLocal() {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!/^sb-.*-auth-token$/.test(k)) continue;
    try { const s = JSON.parse(localStorage.getItem(k)); if (s?.refresh_token && s.user?.id) return s.user.id; } catch { /* dañada */ }
  }
  return null;
}

export const guardarContexto = (usuario, c) => escribir('contexto', c, usuario);
export const leerContexto = (usuario) => leer('contexto', usuario);

export async function guardarVisita(usuario, datos) {
  navigator.storage?.persist?.().catch(() => {});
  await escribir('visitas', { ...datos, guardada: new Date().toISOString() }, `${usuario}:${datos.visita.id}`);
}
export const leerVisita = (usuario, id) => leer('visitas', `${usuario}:${id}`);
export const olvidarVisita = (usuario, id) => borrar('visitas', `${usuario}:${id}`);
export async function visitasGuardadas(usuario) {
  const todas = await operar('visitas', 'readonly', s => s.getAll(IDBKeyRange.bound(`${usuario}:`, `${usuario}:￿`)));
  return todas.sort((a, b) => String(b.visita.creada_en ?? '').localeCompare(String(a.visita.creada_en ?? '')));
}

export async function pendientes(usuario, visita) {
  const todos = await operar('pendientes', 'readonly', s => s.index('usuario').getAll(usuario));
  return todos.filter(p => visita == null || p.visita === visita).sort((a, b) => a.id - b.id);
}
// Un equipo de la muestra solo tiene un resultado: el nuevo reemplaza al que no se había enviado.
export async function agregarPendiente(usuario, p) {
  if (p.tipo === 'validar') {
    for (const viejo of await pendientes(usuario, p.visita)) {
      if (viejo.tipo === 'validar' && viejo.equipo === p.equipo) await borrar('pendientes', viejo.id);
    }
  }
  return operar('pendientes', 'readwrite', s => s.add({ ...p, usuario, capturado: new Date().toISOString(), error: null }));
}
export const descartarPendiente = (id) => borrar('pendientes', id);
export const pendiente = (id) => leer('pendientes', id);

// Envía lo pendiente en orden. Devuelve { enviados, errores, sinRed }.
// Cada envío se puede repetir sin duplicar: la foto tiene un nombre fijo y el equipo no inventariado se busca por su foto.
let enCurso = null;
export function sincronizar(usuario) {
  enCurso ??= (async () => {
    await null; // que enCurso ya esté asignado antes de poder limpiarlo en finally
    const r = { enviados: 0, errores: 0, sinRed: !navigator.onLine };
    try {
      if (r.sinRed) return r;
      for (const p of await pendientes(usuario)) {
        if (p.error) { r.errores++; continue; }
        try {
          if (p.fotoBlob) await api.subirFotoValidacion(p.foto, p.fotoBlob, { yaSubida: true });
          if (p.tipo === 'validar') {
            await api.validarEquipo(p.visita, p.equipo, p.resultado, p.estado, p.area_id, p.foto, p.nota);
          } else if (!(await api.sobranteConFoto(p.visita, p.foto))) {
            await api.registrarSobrante(p.visita, { ...p.datos, foto: p.foto });
          }
          await borrar('pendientes', p.id);
          r.enviados++;
        } catch (e) {
          if (esErrorDeRed(e)) { r.sinRed = true; break; }
          await escribir('pendientes', { ...p, error: e.message });
          r.errores++;
        }
      }
    } finally { enCurso = null; }
    return r;
  })();
  return enCurso;
}
