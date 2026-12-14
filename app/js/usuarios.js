// Usuarios con acceso. Administrador y Coordinación invitan, desactivan, reactivan y reinician la 2FA;
// la oficina regional solo consulta los usuarios de sus unidades. La base decide qué ve cada quien.
import * as api from './api.js';
import { $, esc, opciones, pedir, intentar } from './ui.js';

const NIVELES = { unidad: 'Unidad', oficina_regional: 'Oficina regional', coordinacion: 'Coordinación', admin: 'Administrador' };

export async function montarUsuarios(raiz, ctx) {
  const gestiona = ctx.central;
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const oficinas = Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre]));
  const nivelesAlta = ctx.admin ? NIVELES : Object.fromEntries(Object.entries(NIVELES).filter(([k]) => k !== 'admin'));
  raiz.innerHTML = `
    <h2>${gestiona ? 'Usuarios' : 'Usuarios con acceso en mis unidades'}</h2>
    <div class="filtros">
      ${gestiona ? `<label>Nivel <select id="u-nivel">${opciones(nivelesAlta, '', 'Todos')}</select></label>` : ''}
      <label>Buscar <input id="u-texto" type="search" placeholder="Nombre, correo o unidad"></label>
      <label>Mostrar <select id="u-activos">${opciones({ si: 'Activos', todos: 'Todos' }, 'si')}</select></label>
      ${gestiona ? '<button type="button" id="u-invitar">Invitar usuario</button>' : ''}
    </div>
    <div style="overflow:auto"><table id="tabla-usuarios"></table></div>`;

  let usuarios = [];
  const dondeTrabaja = (u) => u.nivel === 'unidad' ? unidades[u.clues] || u.clues : u.nivel === 'oficina_regional' ? oficinas[u.oficina_id] : 'Todo el estado';
  const puedeGestionar = (u) => gestiona && u.user_id !== ctx.perfil.user_id && (ctx.admin || u.nivel !== 'admin');

  const pintar = () => {
    const nivel = $('#u-nivel', raiz)?.value, t = $('#u-texto', raiz).value.toLowerCase(), act = $('#u-activos', raiz).value === 'si';
    const vis = usuarios.filter(u => (!nivel || u.nivel === nivel) && (!act || u.activo)
      && (!t || [u.nombre, u.correo, dondeTrabaja(u)].some(x => String(x ?? '').toLowerCase().includes(t))));
    $('#tabla-usuarios', raiz).innerHTML = vis.length === 0 ? '<tr><td class="sutil">Sin usuarios.</td></tr>' :
      `<thead><tr><th>Nombre</th><th>Correo</th><th>Nivel</th><th>Unidad o región</th><th>Estado</th>${gestiona ? '<th></th>' : ''}</tr></thead><tbody>` +
      vis.map(u => `<tr data-id="${esc(u.user_id)}"><td>${esc(u.nombre)}</td><td>${esc(u.correo)}</td><td>${esc(NIVELES[u.nivel])}</td>
        <td>${esc(dondeTrabaja(u))}</td><td>${u.activo ? 'Activo' : '<span class="etiqueta">Desactivado</span>'}</td>
        ${gestiona ? `<td class="acciones">${puedeGestionar(u) ? (u.activo
          ? '<button data-accion="desactivar" class="peligro">Desactivar</button><button data-accion="reiniciar_2fa" class="secundario">Reiniciar 2FA</button>'
          : '<button data-accion="reactivar" class="secundario">Reactivar</button>') : ''}</td>` : ''}</tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { usuarios = await intentar(() => api.listarUsuarios()); pintar(); };
  raiz.querySelectorAll('.filtros select, .filtros input').forEach(el => { el.oninput = pintar; });

  if (gestiona) {
    $('#u-invitar', raiz).onclick = async () => {
      const d = await pedir('Invitar usuario', `
        <p class="sutil">La persona recibe un correo para definir su contraseña. ${ctx.admin ? 'Oficina regional, Coordinación y administrador' : 'Oficina regional y Coordinación'}
          deberán activar la verificación en dos pasos al entrar.</p>
        <label>Nombre completo <input name="nombre" required></label>
        <label>Correo <input name="correo" type="email" required></label>
        <label>Nivel <select name="nivel" required>${opciones(nivelesAlta, 'unidad')}</select></label>
        <label data-para="unidad">Unidad <select name="clues">${opciones(unidades, '', 'Elegir…')}</select></label>
        <label data-para="oficina_regional" hidden>Oficina regional <select name="oficina_id">${opciones(oficinas, '', 'Elegir…')}</select></label>`,
        'Enviar invitación', (dlg) => {
          const nivel = dlg.querySelector('[name="nivel"]');
          const ajustar = () => dlg.querySelectorAll('[data-para]').forEach(l => {
            l.hidden = l.dataset.para !== nivel.value; l.querySelector('select').required = !l.hidden;
          });
          nivel.onchange = ajustar; ajustar();
        });
      if (!d) return;
      await intentar(() => api.gestionarUsuario({ accion: 'invitar', nombre: d.nombre, correo: d.correo, nivel: d.nivel,
        clues: d.clues || null, oficina_id: d.oficina_id ? Number(d.oficina_id) : null }), `Invitación enviada a ${d.correo}`);
      await cargar();
    };
    $('#tabla-usuarios', raiz).onclick = async (ev) => {
      const accion = ev.target.dataset.accion; if (!accion) return;
      const u = usuarios.find(x => x.user_id === ev.target.closest('tr').dataset.id);
      const textos = {
        desactivar: [`Desactivar a ${u.nombre}`, 'Pierde el acceso de inmediato. Su historial se conserva y puede reactivarse.', 'Desactivar', 'Usuario desactivado'],
        reactivar: [`Reactivar a ${u.nombre}`, 'Vuelve a entrar con su misma contraseña.', 'Reactivar', 'Usuario reactivado'],
        reiniciar_2fa: [`Reiniciar 2FA de ${u.nombre}`, 'Úselo si perdió su celular. Al entrar de nuevo registrará la verificación otra vez.', 'Reiniciar', 'Verificación reiniciada'],
      }[accion];
      if (!(await pedir(textos[0], `<p>${esc(textos[1])}</p>`, textos[2]))) return;
      await intentar(() => api.gestionarUsuario({ accion, user_id: u.user_id }), textos[3]);
      await cargar();
    };
  }
  await cargar();
}
