// Usuarios con acceso. Administrador y Coordinación invitan, desactivan, reactivan y reinician la 2FA;
// la oficina regional solo consulta los usuarios de sus unidades. La base decide qué ve cada quien.
import * as api from './api.js';
import { $, esc, opciones, pedir, intentar } from './ui.js';

const NIVELES = { unidad: 'Unidad', oficina_regional: 'Oficina regional', coordinacion: 'Coordinación', admin: 'Administrador' };

// Qué hace cada departamento con los reportes de falla.
const FUNCIONES = { recibe: 'Recibe los reportes y los turna', atiende: 'Atiende los que le turnan', consulta: 'Solo consulta' };

export async function montarUsuarios(raiz, ctx) {
  const gestiona = ctx.central;
  const unidades = Object.fromEntries(ctx.unidades.map(u => [u.clues, u.nombre]));
  const oficinas = Object.fromEntries(ctx.oficinas.map(o => [o.id, o.nombre]));
  const deptos = (soloActivos, actual) => Object.fromEntries(ctx.departamentos.filter(d => !soloActivos || d.activo || d.id === actual).map(d => [d.id, d.nombre]));
  const nivelesAlta = ctx.admin ? NIVELES : Object.fromEntries(Object.entries(NIVELES).filter(([k]) => k !== 'admin'));
  raiz.innerHTML = `
    <h2>${gestiona ? 'Usuarios' : 'Usuarios con acceso en mis unidades'}</h2>
    <div class="filtros">
      ${gestiona ? `<label>Nivel <select id="u-nivel">${opciones(nivelesAlta, '', 'Todos')}</select></label>` : ''}
      <label>Buscar <input id="u-texto" type="search" placeholder="Nombre, correo o unidad"></label>
      <label>Mostrar <select id="u-activos">${opciones({ si: 'Activos', todos: 'Todos' }, 'si')}</select></label>
      ${gestiona ? '<button type="button" id="u-invitar">Invitar usuario</button>' : ''}
    </div>
    <div class="desplazable"><table id="tabla-usuarios"></table></div>
    ${gestiona ? `<h2>Departamentos de la Coordinación</h2>
      <p class="sutil">Todos los departamentos pueden ver todos los reportes de falla, pero cada cuenta solo recibe avisos de los turnados al suyo.
        Lo que envían las regiones y el riesgo alto llegan al departamento que recibe; si ahí no hay nadie, avisan a toda la Coordinación.
        Una cuenta sin departamento recibe todos los avisos.</p>
      <div class="filtros"><button type="button" id="u-depto-nuevo">Agregar departamento</button></div>
      <div class="desplazable"><table id="tabla-departamentos"></table></div>` : ''}`;

  let usuarios = [], alCargar = () => {};
  const dondeTrabaja = (u) => u.nivel === 'unidad' ? unidades[u.clues] || u.clues : u.nivel === 'oficina_regional' ? oficinas[u.oficina_id] : deptos()[u.departamento_id] || 'Todo el estado';
  const puedeGestionar = (u) => gestiona && u.user_id !== ctx.perfil.user_id && (ctx.admin || u.nivel !== 'admin');

  const pintar = () => {
    const nivel = $('#u-nivel', raiz)?.value, t = $('#u-texto', raiz).value.toLowerCase(), act = $('#u-activos', raiz).value === 'si';
    const vis = usuarios.filter(u => (!nivel || u.nivel === nivel) && (!act || u.activo)
      && (!t || [u.nombre, u.correo, dondeTrabaja(u)].some(x => String(x ?? '').toLowerCase().includes(t))));
    $('#tabla-usuarios', raiz).innerHTML = vis.length === 0 ? '<tr><td class="sutil">Sin usuarios.</td></tr>' :
      `<thead><tr><th>Nombre</th><th>Correo</th><th>Nivel</th><th>Unidad, región o departamento</th><th>Estado</th>${gestiona ? '<th></th>' : ''}</tr></thead><tbody>` +
      vis.map(u => `<tr data-id="${esc(u.user_id)}"><td>${esc(u.nombre)}</td><td>${esc(u.correo)}</td><td>${esc(NIVELES[u.nivel])}</td>
        <td>${esc(dondeTrabaja(u))}</td><td>${u.activo ? 'Activo' : '<span class="etiqueta">Desactivado</span>'}</td>
        ${gestiona ? `<td class="acciones">${puedeGestionar(u) ? (u.activo
          ? (u.nivel === 'coordinacion' ? '<button data-accion="departamento" class="secundario">Departamento</button>' : '') + '<button data-accion="desactivar" class="peligro">Desactivar</button><button data-accion="reiniciar_2fa" class="secundario">Reiniciar 2FA</button>'
          : '<button data-accion="reactivar" class="secundario">Reactivar</button>') : ''}</td>` : ''}</tr>`).join('') + '</tbody>';
  };
  const cargar = async () => { usuarios = await intentar(() => api.listarUsuarios()); pintar(); alCargar(); };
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
        <label data-para="oficina_regional" hidden>Oficina regional <select name="oficina_id">${opciones(oficinas, '', 'Elegir…')}</select></label>
        <label data-para="coordinacion" hidden>Departamento <select name="departamento_id">${opciones(deptos(true), '', 'Sin departamento: recibe todos los avisos')}</select></label>`,
        'Enviar invitación', (dlg) => {
          const nivel = dlg.querySelector('[name="nivel"]');
          const ajustar = () => dlg.querySelectorAll('[data-para]').forEach(l => {
            l.hidden = l.dataset.para !== nivel.value; l.querySelector('select').required = !l.hidden && l.dataset.para !== 'coordinacion';
          });
          nivel.onchange = ajustar; ajustar();
        });
      if (!d) return;
      const alta = await intentar(() => api.gestionarUsuario({ accion: 'invitar', nombre: d.nombre, correo: d.correo, nivel: d.nivel,
        clues: d.clues || null, oficina_id: d.oficina_id ? Number(d.oficina_id) : null }), `Invitación enviada a ${d.correo}`);
      if (d.nivel === 'coordinacion' && d.departamento_id) await intentar(() => api.fijarDepartamento(alta.user_id, Number(d.departamento_id)));
      await cargar();
    };
    $('#tabla-usuarios', raiz).onclick = async (ev) => {
      const accion = ev.target.dataset.accion; if (!accion) return;
      const u = usuarios.find(x => x.user_id === ev.target.closest('tr').dataset.id);
      if (accion === 'departamento') {
        const d = await pedir(`Departamento de ${u.nombre}`, `<label>Departamento <select name="departamento_id">${opciones(deptos(true, u.departamento_id), u.departamento_id, 'Sin departamento: recibe todos los avisos')}</select></label>
          <p class="sutil">Decide qué avisos de falla recibe. No cambia lo que puede ver.</p>`);
        if (!d) return;
        await intentar(() => api.fijarDepartamento(u.user_id, Number(d.departamento_id)), 'Departamento guardado');
        return cargar();
      }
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
  if (gestiona) {
    const pintarDeptos = () => {
      $('#tabla-departamentos', raiz).innerHTML = '<thead><tr><th>Departamento</th><th>Reportes de falla</th><th>Cuentas activas</th><th>Estado</th><th></th></tr></thead><tbody>' +
        ctx.departamentos.map(d => `<tr data-id="${d.id}"><td>${esc(d.nombre)}</td><td>${esc(FUNCIONES[d.funcion])}</td><td>${usuarios.filter(u => u.activo && u.departamento_id === d.id).length}</td>
          <td>${d.activo ? 'Activo' : '<span class="etiqueta">Desactivado</span>'}</td><td><button data-depto="editar" class="secundario">Editar</button></td></tr>`).join('') + '</tbody>';
    };
    const editar = async (dep) => {
      const d = await pedir(dep ? 'Editar departamento' : 'Agregar departamento', `<label>Nombre <input name="nombre" required value="${esc(dep?.nombre ?? '')}"></label>
        <label>Reportes de falla <select name="funcion">${opciones(FUNCIONES, dep?.funcion ?? 'atiende')}</select></label>
        <p class="sutil">Solo un departamento recibe: si elige otro, el anterior pasa a atender.</p>
        ${dep ? `<label>Estado <select name="activo">${opciones({ si: 'Activo', no: 'Desactivado: ya no se le turnan reportes' }, dep.activo ? 'si' : 'no')}</select></label>` : ''}`);
      if (!d) return;
      const activo = d.activo !== 'no';
      const id = await intentar(() => api.guardarDepartamento(dep?.id ?? null, d.nombre, activo, d.funcion), 'Departamento guardado');
      if (d.funcion === 'recibe') ctx.departamentos.forEach(x => { if (x.funcion === 'recibe') x.funcion = 'atiende'; });
      if (dep) Object.assign(dep, { nombre: d.nombre.trim(), activo, funcion: d.funcion }); else ctx.departamentos.push({ id, nombre: d.nombre.trim(), activo: true, funcion: d.funcion });
      pintar(); pintarDeptos();
    };
    $('#u-depto-nuevo', raiz).onclick = () => editar(null);
    $('#tabla-departamentos', raiz).onclick = (ev) => { if (ev.target.dataset.depto) editar(ctx.departamentos.find(d => d.id === Number(ev.target.closest('tr').dataset.id))); };
    alCargar = pintarDeptos;
  }
  await cargar();
}
