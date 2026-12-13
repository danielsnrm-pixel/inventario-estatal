// Función de servidor para gestionar cuentas: invitar, desactivar, reactivar y reiniciar la 2FA.
// Necesita la llave de servicio (nunca va en la app), por eso vive aquí y no en el navegador.
// Los permisos NO se deciden aquí: se consultan a la base con la sesión de quien llama
// (puede_gestionar_nivel / puede_gestionar_usuario y las reglas de la tabla perfiles).
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'; // versión fija: se actualiza a propósito, no sola

const URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICIO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Dirección pública de la app, a donde llega el enlace del correo. Puede llevar varias separadas por comas
// (por ejemplo GitHub Pages y el dominio de GoDaddy durante la migración): la PRIMERA es la oficial y a ella
// llevan las invitaciones; todas pueden llamar a la función desde el navegador.
const APP_URLS = (Deno.env.get('APP_URL') ?? '').split(',').map(u => u.trim()).filter(Boolean);
const APP_URL = APP_URLS[0];
const ORIGENES = APP_URLS.map(u => new globalThis.URL(u).origin);

// Solo la app publicada puede llamar a la función desde el navegador (sin APP_URL no se responde a nadie).
const cors = (origen: string | null) => ({
  'Access-Control-Allow-Origin': origen && ORIGENES.includes(origen) ? origen : (ORIGENES[0] ?? 'null'),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

Deno.serve(async (req) => {
  // Encabezados por solicitud (varias pueden atenderse a la vez).
  const CORS = cors(req.headers.get('Origin'));
  const responder = (cuerpo: unknown, status = 200) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const negar = (mensaje: string, status = 403) => responder({ error: mensaje }, status);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return negar('Método no permitido', 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return negar('Sin sesión', 401);

  // Cliente con la sesión de quien llama: la base aplica sus permisos (incluida la 2FA).
  const yo = createClient(URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(URL, SERVICIO, { auth: { persistSession: false } });

  let d: Record<string, unknown>;
  try { d = await req.json(); } catch { return negar('Solicitud inválida', 400); }

  try {
    if (d.accion === 'invitar') {
      const correo = String(d.correo ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) return negar('Correo inválido', 400);
      if (!String(d.nombre ?? '').trim()) return negar('Falta el nombre', 400);
      if (d.nivel === 'unidad' && !d.clues) return negar('Elija la unidad', 400);
      if (d.nivel === 'oficina_regional' && !d.oficina_id) return negar('Elija la oficina regional', 400);
      const { data: puede, error: e1 } = await yo.rpc('puede_gestionar_nivel', { p_nivel: d.nivel });
      if (e1 || !puede) return negar('Su nivel no puede dar de alta usuarios de ese nivel');

      const inv = await admin.auth.admin.inviteUserByEmail(correo, { redirectTo: APP_URL });
      if (inv.error) return negar(/already|registered|exists/i.test(inv.error.message)
        ? 'Ese correo ya tiene cuenta' : 'No se pudo enviar la invitación: ' + inv.error.message, 400);

      // El perfil se guarda con la sesión de quien llama, así las reglas de la base deciden.
      const perfil = { user_id: inv.data.user.id, nombre: String(d.nombre ?? '').trim(), nivel: d.nivel, correo,
        clues: d.nivel === 'unidad' ? d.clues : null, oficina_id: d.nivel === 'oficina_regional' ? d.oficina_id : null };
      const ins = await yo.from('perfiles').insert(perfil);
      if (ins.error) {
        await admin.auth.admin.deleteUser(inv.data.user.id); // no dejar cuentas sin perfil
        return negar('No se pudo guardar el perfil: ' + ins.error.message, 400);
      }
      return responder({ ok: true, user_id: inv.data.user.id });
    }

    const userId = String(d.user_id ?? '');
    const { data: puede, error: e2 } = await yo.rpc('puede_gestionar_usuario', { p_user: userId });
    if (e2 || !puede) return negar('No puede gestionar esa cuenta');

    if (d.accion === 'desactivar' || d.accion === 'reactivar') {
      const activo = d.accion === 'reactivar';
      const upd = await yo.from('perfiles').update({ activo }).eq('user_id', userId).select('user_id');
      if (upd.error || !upd.data?.length) return negar('No se pudo actualizar el perfil');
      // Bloquea también el inicio de sesión (el perfil inactivo ya no ve datos desde este momento).
      const ban = await admin.auth.admin.updateUserById(userId, { ban_duration: activo ? 'none' : '876000h' });
      if (ban.error) return negar('Perfil actualizado, pero no se pudo bloquear la cuenta: ' + ban.error.message, 500);
      return responder({ ok: true });
    }

    if (d.accion === 'reiniciar_2fa') {
      const lista = await admin.auth.admin.mfa.listFactors({ userId });
      if (lista.error) return negar(lista.error.message, 500);
      for (const f of lista.data.factors) {
        const del = await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id });
        if (del.error) return negar(del.error.message, 500);
      }
      return responder({ ok: true, eliminados: lista.data.factors.length });
    }

    return negar('Acción desconocida', 400);
  } catch (e) {
    console.error('gestionar-usuario', e); // el detalle queda en los registros de Supabase, no en la respuesta
    return negar('Error interno; intente de nuevo o avise al administrador', 500);
  }
});
