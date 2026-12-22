// Pasos de seguridad antes de entrar: definir contraseña (invitación o recuperación),
// verificación en dos pasos (2FA) y "olvidé mi contraseña".
import * as api from './api.js';
import { $, esc } from './ui.js';

export const MIN_CONTRASENA = 12; // igual que en Supabase (ver docs/seguridad/protocolos-seguridad.md)
const CON_2FA_OBLIGATORIA = ['oficina_regional', 'coordinacion', 'admin'];

// Muestra una tarjeta con campos y resuelve con los valores cuando la acción termina sin error.
// `accion` recibe los valores; si lanza un error, se muestra y la tarjeta sigue abierta.
function paso(html, accion) {
  return new Promise((resolver) => {
    $('#login').hidden = true; $('#app').hidden = true; $('#paso').hidden = false;
    const f = $('#form-paso');
    const cerrar = (r) => { $('#paso').hidden = true; f.innerHTML = ''; resolver(r); };
    f.innerHTML = html + '<p class="error" role="alert" id="paso-error"></p>';
    f.onsubmit = async (e) => {
      e.preventDefault();
      const boton = f.querySelector('button[type="submit"]'); boton.disabled = true;
      try { cerrar(await accion(Object.fromEntries(new FormData(f)))); }
      catch (err) { $('#paso-error').textContent = err.message; boton.disabled = false; }
    };
    const c = f.querySelector('[data-cancelar]');
    if (c) c.onclick = () => cerrar(null);
    f.querySelector('input')?.focus();
  });
}

const textoAvance = (t) => (t ? `<p class="avance">${esc(t)}</p>` : '');

export function pedirContrasenaNueva(titulo, avance = '') {
  return paso(`${textoAvance(avance)}<h1>${esc(titulo)}</h1>
    <p class="sutil">Mínimo ${MIN_CONTRASENA} caracteres, con mayúsculas, minúsculas y números. No la comparta con nadie.</p>
    <label>Contraseña nueva <input name="p1" type="password" required autocomplete="new-password"></label>
    <label>Repetir contraseña <input name="p2" type="password" required autocomplete="new-password"></label>
    <button type="submit">Guardar contraseña</button>`, async ({ p1, p2 }) => {
    if (p1.length < MIN_CONTRASENA) throw new Error(`La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres`);
    if (!/[a-z]/.test(p1) || !/[A-Z]/.test(p1) || !/\d/.test(p1)) throw new Error('La contraseña debe tener mayúsculas, minúsculas y números');
    if (p1 !== p2) throw new Error('Las contraseñas no coinciden');
    await api.definirContrasena(p1);
  });
}

export function pedirRecuperacion() {
  return paso(`<h1>Recuperar contraseña</h1>
    <p class="sutil">Le enviaremos un enlace para definir una contraseña nueva.</p>
    <label>Correo <input name="email" type="email" required autocomplete="username"></label>
    <button type="submit">Enviar enlace</button>
    <button type="button" class="enlace" data-cancelar>Volver</button>`, async ({ email }) => {
    await api.recuperarContrasena(email.trim());
    return true;
  });
}

// Exige la 2FA cuando la cuenta la tiene, y obliga a registrarla a Coordinación y administrador.
// Devuelve false si el usuario no la completa (la app queda en la pantalla de inicio).
// `faltaContrasena`: llegó por un enlace de correo y después de este paso definirá su contraseña.
export async function verificarDosPasos(perfil, faltaContrasena = false) {
  const avance = textoAvance(faltaContrasena && 'Paso 1 de 2: verificación. El paso 2 es definir su contraseña.');
  const { currentLevel, nextLevel } = await api.nivelSesion();
  if (currentLevel === 'aal2') return true;
  if (nextLevel === 'aal2') {
    const factor = await api.factorTotp();
    const r = await paso(`${avance}<h1>Verificación en dos pasos</h1>
      <p class="sutil">Escriba el código de 6 dígitos de su app de autenticación.</p>
      <label>Código <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
      <button type="submit">Verificar</button>
      <p class="sutil">¿Perdió su celular? Pida a la Coordinación que reinicie su verificación.</p>
      <button type="button" class="enlace" data-cancelar>Salir</button>`, ({ code }) => api.verificarCodigo(factor.id, code.trim()).then(() => true));
    return !!r;
  }
  if (!CON_2FA_OBLIGATORIA.includes(perfil.nivel)) return true; // para las unidades es opcional
  const t = await api.registrarTotp();
  const r = await paso(`${avance}<h1>Active la verificación en dos pasos</h1>
    <p class="sutil">Su nivel consulta información de varias unidades y datos del personal, por eso es obligatoria.
      1) Instale en su celular una app de autenticación (Google Authenticator, Microsoft Authenticator o similar).
      2) Escanee este código. 3) Escriba el código de 6 dígitos que le muestra la app.</p>
    <div class="qr"><img alt="Código QR para la app de autenticación" src="${esc(t.qr)}"></div>
    <p class="sutil">Si no puede escanear, capture esta clave: <code class="secreto">${esc(t.secreto)}</code></p>
    <label>Código <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <button type="submit">Activar</button>
    <button type="button" class="enlace" data-cancelar>Salir</button>`, ({ code }) => api.verificarCodigo(t.id, code.trim()).then(() => true));
  return !!r;
}
