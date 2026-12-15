-- v1.4.0 (Daniel, 15 dic 2026)
-- 1. La oficina regional presta (y recibe de vuelta) equipo de sus unidades a cualquier unidad.
-- 2. Solicitudes de baja con seguimiento por pasos: la unidad, su regional o Coordinación la piden;
--    la regional o Coordinación dictaminan; solo Coordinación autoriza, rechaza o regresa.
--    El contenido del dictamen se guarda como objeto (jsonb) porque el formato único aún no se define:
--    cuando se elija, cambia la pantalla y el PDF, no la base.
-- 3. Proyectos de sustitución: los maneja Coordinación; cada equipo está en un solo proyecto vigente.
-- Columnas con identificador de quien actúa: se ocultan con ocultar_columnas (regla de la 0022).

alter table bitacora drop constraint bitacora_accion_check;
alter table bitacora add constraint bitacora_accion_check check (accion in ('alta','modificacion','baja','reversion_baja','importacion',
  'cambio_autorizado','solicitud','prestamo','devolucion','reasignacion','permiso_altas','validacion','solicitud_baja'));

-- 1. Préstamos -----------------------------------------------------------------------------------
create or replace function puede_prestar(p_clues text) returns boolean
language sql stable security definer set search_path = public as $$
  select es_central()
      or (mi_nivel() = 'unidad' and p_clues = mi_clues())
      or (mi_nivel() = 'oficina_regional' and exists (
            select 1 from unidades u where u.clues = p_clues and u.oficina_id = mi_oficina())) $$;

create or replace function registrar_prestamo(p_equipo_id bigint, p_clues_destino text, p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_origen text; v_id bigint;
begin
  select clues into v_origen from equipos where id = p_equipo_id and estado_registro = 'activo';
  if v_origen is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not puede_prestar(v_origen) then
    raise exception 'Solo la unidad dueña, su oficina regional o Coordinación registran préstamos';
  end if;
  if p_clues_destino = v_origen then raise exception 'El destino debe ser otra unidad'; end if;
  perform set_config('app.accion', 'prestamo', true);
  insert into prestamos(equipo_id, clues_origen, clues_destino, motivo, registrado_por)
  values (p_equipo_id, v_origen, p_clues_destino, p_motivo, auth.uid()) returning id into v_id;
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, despues, clues)
  values (auth.uid(), mi_nivel(), 'prestamos', v_id::text, 'prestamo',
          jsonb_build_object('equipo_id', p_equipo_id, 'clues_origen', v_origen), p_clues_destino);
  perform set_config('app.accion', '', true);
  return v_id;
end $$;

create or replace function registrar_devolucion(p_prestamo_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p prestamos;
begin
  select * into p from prestamos where id = p_prestamo_id and devuelto_en is null for update;
  if p.id is null then raise exception 'El préstamo no existe o ya fue devuelto'; end if;
  if not puede_prestar(p.clues_origen) then
    raise exception 'Solo la unidad dueña, su oficina regional o Coordinación registran la devolución';
  end if;
  perform set_config('app.accion', 'devolucion', true);
  update prestamos set devuelto_en = current_date where id = p_prestamo_id;
  perform set_config('app.accion', '', true);
end $$;

revoke execute on function puede_prestar from public, anon;
grant execute on function puede_prestar to authenticated;

-- 2. Proyectos de sustitución (antes que las bajas: la pantalla de bajas muestra el proyecto) ---------
create type estado_proyecto as enum ('planeacion', 'en_gestion', 'autorizado', 'en_adquisicion', 'concluido', 'cancelado');
create sequence folio_proyecto_seq;

create table proyectos_sustitucion (
  id bigint generated always as identity primary key,
  folio text not null unique default 'PS-' || lpad(nextval('folio_proyecto_seq')::text, 4, '0'),
  nombre text not null check (trim(nombre) <> ''),
  descripcion text,
  ejercicio smallint check (ejercicio between 2000 and 2100),
  fuente_financiamiento text,
  estado estado_proyecto not null default 'planeacion',
  creado_por uuid not null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- Un equipo, un proyecto (si su proyecto se cancela, puede pasar a otro).
create table proyecto_equipos (
  equipo_id bigint primary key references equipos(id),
  proyecto_id bigint not null references proyectos_sustitucion(id),
  agregado_por uuid not null,
  agregado_en timestamptz not null default now()
);
create index proyecto_equipos_proyecto_idx on proyecto_equipos(proyecto_id);

create or replace function puede_ver_equipo(p_equipo_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from equipos e where e.id = p_equipo_id and puede_ver_clues(e.clues)) $$;

alter table proyectos_sustitucion enable row level security;
alter table proyecto_equipos enable row level security;
revoke all on proyectos_sustitucion, proyecto_equipos from anon;
revoke insert, update, delete, truncate on proyectos_sustitucion, proyecto_equipos from authenticated;
grant select on proyectos_sustitucion, proyecto_equipos to authenticated;
create policy leer on proyecto_equipos for select to authenticated using (puede_ver_equipo(equipo_id));
create policy leer on proyectos_sustitucion for select to authenticated using (
  (select es_central()) or exists (select 1 from proyecto_equipos pe where pe.proyecto_id = id and puede_ver_equipo(pe.equipo_id)));

create trigger proyectos_sustitucion_bitacora after insert or update on proyectos_sustitucion
  for each row execute function registrar_bitacora('id', 'sin_clues');
create trigger proyecto_equipos_bitacora after insert or update on proyecto_equipos
  for each row execute function registrar_bitacora('equipo_id', 'sin_clues');

-- El trigger de bitácora no registra borrados: quitar un equipo de un proyecto se anota aquí.
create or replace function bitacora_quitar_de_proyecto(p_equipo_id bigint, p_proyecto_id bigint) returns void
language sql security definer set search_path = public as $$
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, antes, despues)
  values (auth.uid(), mi_nivel(), 'proyecto_equipos', p_equipo_id::text, 'modificacion', 'proyecto_id',
          jsonb_build_object('proyecto_id', p_proyecto_id), jsonb_build_object('proyecto_id', null)) $$;

create or replace function exigir_central_proyectos() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador manejan proyectos de sustitución'; end if;
end $$;

create or replace function crear_proyecto(p_nombre text, p_descripcion text, p_ejercicio int, p_fuente text)
returns text language plpgsql security definer set search_path = public as $$
declare v_folio text;
begin
  perform exigir_central_proyectos();
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escriba el nombre del proyecto'; end if;
  insert into proyectos_sustitucion(nombre, descripcion, ejercicio, fuente_financiamiento, creado_por)
  values (trim(p_nombre), nullif(trim(p_descripcion), ''), p_ejercicio, nullif(trim(p_fuente), ''), auth.uid())
  returning folio into v_folio;
  return v_folio;
end $$;

create or replace function editar_proyecto(p_id bigint, p_nombre text, p_descripcion text, p_ejercicio int,
  p_fuente text, p_estado estado_proyecto)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_central_proyectos();
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escriba el nombre del proyecto'; end if;
  update proyectos_sustitucion set nombre = trim(p_nombre), descripcion = nullif(trim(p_descripcion), ''),
    ejercicio = p_ejercicio, fuente_financiamiento = nullif(trim(p_fuente), ''),
    estado = coalesce(p_estado, estado), actualizado_en = now()
  where id = p_id;
  if not found then raise exception 'El proyecto no existe'; end if;
end $$;

create or replace function agregar_equipo_proyecto(p_proyecto_id bigint, p_equipo_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p proyectos_sustitucion; v_actual proyectos_sustitucion;
begin
  perform exigir_central_proyectos();
  select * into p from proyectos_sustitucion where id = p_proyecto_id;
  if p.id is null then raise exception 'El proyecto no existe'; end if;
  if p.estado in ('concluido', 'cancelado') then raise exception 'El proyecto está concluido o cancelado'; end if;
  if not exists (select 1 from equipos where id = p_equipo_id) then raise exception 'El equipo no existe'; end if;
  select ps.* into v_actual from proyecto_equipos pe join proyectos_sustitucion ps on ps.id = pe.proyecto_id
  where pe.equipo_id = p_equipo_id;
  if v_actual.id = p_proyecto_id then return; end if;
  if v_actual.id is not null and v_actual.estado <> 'cancelado' then
    raise exception 'El equipo ya está en el proyecto %', v_actual.folio;
  end if;
  if v_actual.id is not null then
    delete from proyecto_equipos where equipo_id = p_equipo_id;
    perform bitacora_quitar_de_proyecto(p_equipo_id, v_actual.id);
  end if;
  insert into proyecto_equipos(equipo_id, proyecto_id, agregado_por) values (p_equipo_id, p_proyecto_id, auth.uid());
  update proyectos_sustitucion set actualizado_en = now() where id = p_proyecto_id;
end $$;

create or replace function quitar_equipo_proyecto(p_proyecto_id bigint, p_equipo_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_central_proyectos();
  delete from proyecto_equipos where equipo_id = p_equipo_id and proyecto_id = p_proyecto_id;
  if not found then raise exception 'El equipo no está en ese proyecto'; end if;
  perform bitacora_quitar_de_proyecto(p_equipo_id, p_proyecto_id);
  update proyectos_sustitucion set actualizado_en = now() where id = p_proyecto_id;
end $$;

-- 3. Solicitudes de baja --------------------------------------------------------------------------
create type estado_baja as enum ('solicitada', 'en_dictamen', 'en_revision', 'autorizada', 'no_procede', 'cancelada');
create sequence folio_baja_seq;

create table solicitudes_baja (
  id bigint generated always as identity primary key,
  folio text not null unique default 'SB-' || lpad(nextval('folio_baja_seq')::text, 5, '0'),
  equipo_id bigint not null references equipos(id),
  clues text not null references unidades(clues),
  motivo text not null check (trim(motivo) <> ''),
  estado estado_baja not null default 'solicitada',
  estado_equipo_anterior estado_funcional not null,
  dictamen jsonb not null default '{}' check (jsonb_typeof(dictamen) = 'object'),
  solicitada_por uuid not null,
  solicitada_por_nombre text not null,
  solicitada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  cerrada_en timestamptz
);
create index solicitudes_baja_clues_idx on solicitudes_baja(clues);
create unique index solicitud_baja_abierta_unica on solicitudes_baja(equipo_id)
  where estado in ('solicitada', 'en_dictamen', 'en_revision');

create table solicitudes_baja_pasos (
  id bigint generated always as identity primary key,
  solicitud_id bigint not null references solicitudes_baja(id),
  estado estado_baja not null,
  nota text,
  autor uuid not null,
  autor_nombre text not null,
  nivel nivel_usuario not null,
  hecho_en timestamptz not null default now()
);
create index solicitudes_baja_pasos_idx on solicitudes_baja_pasos(solicitud_id);
create trigger solicitudes_baja_pasos_nivel_publico before insert on solicitudes_baja_pasos
  for each row execute function notas_falla_nivel_publico();

alter table solicitudes_baja enable row level security;
alter table solicitudes_baja_pasos enable row level security;
revoke all on solicitudes_baja, solicitudes_baja_pasos from anon;
revoke insert, update, delete, truncate on solicitudes_baja, solicitudes_baja_pasos from authenticated;
grant select on solicitudes_baja, solicitudes_baja_pasos to authenticated;
create policy leer on solicitudes_baja for select to authenticated using (puede_ver_clues(clues));
create policy leer on solicitudes_baja_pasos for select to authenticated
  using (exists (select 1 from solicitudes_baja s where s.id = solicitud_id and puede_ver_clues(s.clues)));

create trigger solicitudes_baja_bitacora after insert or update on solicitudes_baja
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger solicitudes_baja_pasos_bitacora after insert on solicitudes_baja_pasos
  for each row execute function registrar_bitacora('id', 'sin_clues');

create or replace function paso_baja(p_solicitud_id bigint, p_estado estado_baja, p_nota text)
returns void language sql security definer set search_path = public as $$
  insert into solicitudes_baja_pasos(solicitud_id, estado, nota, autor, autor_nombre, nivel)
  values (p_solicitud_id, p_estado, nullif(trim(p_nota), ''), auth.uid(), mi_nombre(), mi_nivel()) $$;

-- Regional de la unidad o Coordinación.
create or replace function puede_dictaminar(p_clues text) returns boolean
language sql stable security definer set search_path = public as $$
  select es_central() or (mi_nivel() = 'oficina_regional' and exists (
    select 1 from unidades u where u.clues = p_clues and u.oficina_id = mi_oficina())) $$;

create or replace function solicitar_baja(p_equipo_id bigint, p_motivo text)
returns text language plpgsql security definer set search_path = public as $$
declare e equipos; v_id bigint; v_folio text;
begin
  select * into e from equipos where id = p_equipo_id and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not puede_prestar(e.clues) then
    raise exception 'Solo la unidad dueña, su oficina regional o Coordinación piden la baja';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escriba el motivo de la baja'; end if;
  if exists (select 1 from solicitudes_baja where equipo_id = p_equipo_id and estado in ('solicitada', 'en_dictamen', 'en_revision')) then
    raise exception 'Este equipo ya tiene una solicitud de baja en proceso';
  end if;
  insert into solicitudes_baja(equipo_id, clues, motivo, estado_equipo_anterior, solicitada_por, solicitada_por_nombre)
  values (p_equipo_id, e.clues, trim(p_motivo), e.estado, auth.uid(), mi_nombre())
  returning id, folio into v_id, v_folio;
  perform paso_baja(v_id, 'solicitada', p_motivo);
  perform set_config('app.accion', 'solicitud_baja', true);
  update equipos set estado = 'espera_baja' where id = p_equipo_id;
  perform set_config('app.accion', '', true);
  return v_folio;
end $$;

create or replace function guardar_dictamen(p_solicitud_id bigint, p_dictamen jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_baja;
begin
  select * into s from solicitudes_baja where id = p_solicitud_id for update;
  if s.id is null then raise exception 'La solicitud no existe'; end if;
  if not puede_dictaminar(s.clues) then raise exception 'Solo la oficina regional o Coordinación dictaminan'; end if;
  if s.estado not in ('solicitada', 'en_dictamen') then
    raise exception 'El dictamen solo se modifica mientras la solicitud está en dictamen';
  end if;
  if p_dictamen is null or jsonb_typeof(p_dictamen) <> 'object' then
    raise exception 'El dictamen no tiene un formato válido';
  end if;
  update solicitudes_baja set dictamen = p_dictamen, estado = 'en_dictamen', actualizada_en = now() where id = s.id;
  if s.estado = 'solicitada' then perform paso_baja(s.id, 'en_dictamen', 'Dictamen iniciado'); end if;
end $$;

-- Pasos permitidos:
--   solicitada  → en_dictamen               regional o Coordinación
--   en_dictamen → en_revision               regional o Coordinación (con dictamen guardado)
--   en_revision → en_dictamen (regresa), autorizada, no_procede     solo Coordinación
--   abierta     → cancelada                 Coordinación o regional; la unidad solo mientras está "solicitada"
-- Regresar, no procede y cancelar piden nota. Autorizar da de baja el equipo; no procede y cancelar
-- regresan el equipo a su estado anterior.
create or replace function avanzar_baja(p_solicitud_id bigint, p_estado estado_baja, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_baja; v_nota text := nullif(trim(p_nota), '');
begin
  select * into s from solicitudes_baja where id = p_solicitud_id for update;
  if s.id is null or not puede_ver_clues(s.clues) then raise exception 'La solicitud no existe'; end if;
  if s.estado not in ('solicitada', 'en_dictamen', 'en_revision') then raise exception 'La solicitud ya está cerrada'; end if;

  if p_estado = 'cancelada' then
    if not (puede_dictaminar(s.clues) or (s.estado = 'solicitada' and puede_prestar(s.clues))) then
      raise exception 'La unidad solo cancela mientras la solicitud no se dictamina';
    end if;
  elsif s.estado = 'en_revision' then
    if not es_central() then raise exception 'Solo Coordinación autoriza, rechaza o regresa un dictamen'; end if;
    if p_estado not in ('en_dictamen', 'autorizada', 'no_procede') then raise exception 'Paso no permitido'; end if;
  else
    if not puede_dictaminar(s.clues) then raise exception 'Solo la oficina regional o Coordinación dictaminan'; end if;
    if p_estado = 'en_revision' and s.dictamen = '{}'::jsonb then
      raise exception 'Para enviar a revisión primero guarde el dictamen';
    end if;
    if not ((s.estado = 'solicitada' and p_estado = 'en_dictamen') or (s.estado = 'en_dictamen' and p_estado = 'en_revision')) then
      raise exception 'Paso no permitido';
    end if;
  end if;
  if v_nota is null and (p_estado in ('no_procede', 'cancelada') or (s.estado = 'en_revision' and p_estado = 'en_dictamen')) then
    raise exception 'Escriba una nota que explique el cambio';
  end if;

  update solicitudes_baja set estado = p_estado, actualizada_en = now(),
    cerrada_en = case when p_estado in ('autorizada', 'no_procede', 'cancelada') then now() end
  where id = s.id;
  perform paso_baja(s.id, p_estado, v_nota);

  if p_estado = 'autorizada' then
    perform set_config('app.accion', 'baja', true);
    update equipos set estado_registro = 'baja' where id = s.equipo_id and estado_registro = 'activo';
    if found then
      insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, despues, clues)
      values (auth.uid(), mi_nivel(), 'equipos', s.equipo_id::text, 'baja', 'motivo',
              jsonb_build_object('motivo', 'Dictamen ' || s.folio || ': ' || s.motivo), s.clues);
    end if;
    perform set_config('app.accion', '', true);
  elsif p_estado in ('no_procede', 'cancelada') then
    perform set_config('app.accion', 'solicitud_baja', true);
    update equipos set estado = s.estado_equipo_anterior where id = s.equipo_id and estado = 'espera_baja';
    perform set_config('app.accion', '', true);
  end if;
end $$;

revoke execute on function puede_ver_equipo, exigir_central_proyectos, crear_proyecto, editar_proyecto,
  agregar_equipo_proyecto, quitar_equipo_proyecto, paso_baja, puede_dictaminar, solicitar_baja,
  guardar_dictamen, avanzar_baja from public, anon;
grant execute on function puede_ver_equipo, crear_proyecto, editar_proyecto, agregar_equipo_proyecto,
  quitar_equipo_proyecto, puede_dictaminar, solicitar_baja, guardar_dictamen, avanzar_baja to authenticated;
revoke execute on function paso_baja, exigir_central_proyectos, bitacora_quitar_de_proyecto from public, anon, authenticated;

-- Quién hizo cada cosa no se lee desde la app (regla de la 0022).
select ocultar_columnas('proyectos_sustitucion', array['creado_por']);
select ocultar_columnas('proyecto_equipos', array['agregado_por']);
select ocultar_columnas('solicitudes_baja', array['solicitada_por']);
select ocultar_columnas('solicitudes_baja_pasos', array['autor']);
