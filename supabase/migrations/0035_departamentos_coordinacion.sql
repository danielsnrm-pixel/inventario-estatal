-- Departamentos de la Coordinación (Daniel, 26 dic 2026): por ahora Supervisión, Proyectos, Servicios Generales y
-- Subdirección; se pueden agregar más sin tocar el código.
-- Regla elegida por Daniel (27 dic 2026): todos los departamentos VEN todos los reportes de falla, pero solo reciben
-- AVISOS de los turnados al suyo.
--   * Un reporte sin turnar avisa a toda la Coordinación, como antes (nadie se queda sin enterarse).
--   * Una cuenta de Coordinación sin departamento, o con uno desactivado, recibe todos los avisos.
--   * El administrador y las oficinas regionales reciben lo mismo que antes; la región no recibe los avisos de turno.
-- Las alertas sanitarias siguen llegando a todos.

create table departamentos (
  id int generated always as identity primary key,
  nombre text not null check (trim(nombre) <> ''),
  -- recibe: le llegan los reportes que envían las regiones y los de riesgo alto, y los turna (uno solo).
  -- atiende: trabaja los que le turnan. consulta: ve todo pero no captura ni cambia estados.
  funcion text not null default 'atiende' check (funcion in ('recibe', 'atiende', 'consulta')),
  activo boolean not null default true
);
create unique index departamentos_un_receptor on departamentos (funcion) where funcion = 'recibe';
create unique index departamentos_nombre_unico on departamentos (lower(trim(nombre)));
insert into departamentos(nombre, funcion) values ('Supervisión', 'recibe'), ('Proyectos', 'atiende'), ('Servicios Generales', 'atiende'), ('Subdirección', 'consulta');
alter table departamentos enable row level security;
revoke all on departamentos from anon;
revoke insert, update, delete, truncate on departamentos from authenticated;
grant select on departamentos to authenticated;
create policy leer on departamentos for select to authenticated using (mi_nivel() is not null);
create trigger departamentos_bitacora after insert or update on departamentos
  for each row execute function registrar_bitacora('id', 'sin_clues');

alter table perfiles add column departamento_id int references departamentos(id),
  add constraint departamento_solo_coordinacion check (departamento_id is null or nivel = 'coordinacion');
alter table reportes_falla add column departamento_id int references departamentos(id);
alter table avisos add column departamento_id int references departamentos(id);
create index avisos_referencia_idx on avisos(referencia);
-- Lectura por columna (0022): se vuelve a habilitar con la columna nueva.
select ocultar_columnas('perfiles', array['creado_por']);
select ocultar_columnas('reportes_falla', array['reportado_por']);

create or replace function mi_departamento() returns int
language sql stable security definer set search_path = public as $$
  select d.id from perfiles p join departamentos d on d.id = p.departamento_id and d.activo
  where p.user_id = auth.uid() and p.activo $$;

-- Coordinación atiende reportes, salvo las cuentas de un departamento de solo consulta.
create or replace function puede_atender_fallas() returns boolean
language sql stable security definer set search_path = public as $$
  select es_central() and not exists (select 1 from departamentos where id = mi_departamento() and funcion = 'consulta') $$;

-- ¿Este aviso es para quien consulta? Un solo lugar para la lectura y para marcarlos como leídos.
create or replace function aviso_es_para_mi(p_tipo text, p_clues text, p_departamento_id int) returns boolean
language sql stable security definer set search_path = public as $$
  select puede_ver_clues(p_clues) and case mi_nivel()
    when 'admin' then true
    when 'coordinacion' then p_departamento_id is null or mi_departamento() is null or p_departamento_id = mi_departamento()
    when 'oficina_regional' then p_tipo <> 'falla_turnada'
    when 'unidad' then p_tipo = 'alerta_sanitaria'
    else false end $$;

alter table avisos drop constraint avisos_tipo_check;
alter table avisos add constraint avisos_tipo_check check (tipo in ('falla_riesgo_alto', 'alerta_sanitaria', 'falla_turnada'));
drop policy leer on avisos;
create policy leer on avisos for select to authenticated using (aviso_es_para_mi(tipo, clues, departamento_id));

create or replace function marcar_avisos_leidos(p_ids bigint[])
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into avisos_leidos(aviso_id, user_id)
  select a.id, auth.uid() from avisos a
  where a.id = any(p_ids) and aviso_es_para_mi(a.tipo, a.clues, a.departamento_id)
  on conflict do nothing;
end $$;

-- El aviso de riesgo alto nace dirigido al departamento que ya tenga el reporte (sin turnar = toda la Coordinación).
create or replace function aviso_falla_alta(r reportes_falla) returns void
language plpgsql security definer set search_path = public as $$
declare e equipos;
begin
  select * into e from equipos where id = r.equipo_id;
  insert into avisos(tipo, clues, equipo_id, referencia, titulo, detalle, departamento_id)
  values ('falla_riesgo_alto', r.clues, r.equipo_id, r.folio,
    'Falla de riesgo alto: ' || e.folio || ' · ' || e.nombre_original,
    (select nombre from unidades where clues = r.clues) || '. ' || r.descripcion
      || case when r.fuera_servicio then ' (fuera de servicio)' else '' end, r.departamento_id);
end $$;

create or replace function turnar_falla(p_reporte_id bigint, p_departamento_id int)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla; e equipos; v_nombre text;
begin
  if not puede_atender_fallas() then raise exception 'Solo Coordinación turna un reporte'; end if;
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if r.estado = 'resuelto' then raise exception 'El reporte ya está resuelto'; end if;
  if p_departamento_id is not distinct from r.departamento_id then return; end if;
  if p_departamento_id is not null then
    select nombre into v_nombre from departamentos where id = p_departamento_id and activo and funcion <> 'consulta';
    if v_nombre is null then raise exception 'El departamento no existe, está desactivado o es de solo consulta'; end if;
  end if;
  update reportes_falla set departamento_id = p_departamento_id, actualizado_en = now() where id = r.id;
  insert into reportes_falla_notas(reporte_id, texto, autor, autor_nombre, nivel)
  values (r.id, coalesce('Turnado a ' || v_nombre, 'Regresado a la Coordinación, sin departamento'), auth.uid(), mi_nombre(), mi_nivel());
  -- El aviso de riesgo alto sigue al reporte, y el turno anterior deja de avisar.
  update avisos set departamento_id = p_departamento_id where referencia = r.folio and tipo = 'falla_riesgo_alto';
  delete from avisos_leidos where aviso_id in (select id from avisos where referencia = r.folio and tipo = 'falla_turnada');
  delete from avisos where referencia = r.folio and tipo = 'falla_turnada';
  if p_departamento_id is not null then
    select * into e from equipos where id = r.equipo_id;
    insert into avisos(tipo, clues, equipo_id, referencia, titulo, detalle, departamento_id)
    values ('falla_turnada', r.clues, r.equipo_id, r.folio, 'Reporte turnado a ' || v_nombre || ': ' || e.folio || ' · ' || e.nombre_original,
      (select nombre from unidades where clues = r.clues) || '. ' || r.descripcion, p_departamento_id);
  end if;
end $$;

create or replace function guardar_departamento(p_id int, p_nombre text, p_activo boolean, p_funcion text default 'atiende')
returns int language plpgsql security definer set search_path = public as $$
declare v_id int;
begin
  if not es_central() then raise exception 'Solo Coordinación maneja los departamentos'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Escriba el nombre del departamento'; end if;
  if exists (select 1 from departamentos where lower(trim(nombre)) = lower(trim(p_nombre)) and id is distinct from p_id) then
    raise exception 'Ya existe un departamento con ese nombre';
  end if;
  if p_funcion is null or p_funcion not in ('recibe', 'atiende', 'consulta') then raise exception 'Función no válida'; end if;
  -- Solo uno recibe: el que lo hacía pasa a atender.
  if p_funcion = 'recibe' then update departamentos set funcion = 'atiende' where funcion = 'recibe' and id is distinct from p_id; end if;
  if p_id is null then
    insert into departamentos(nombre, funcion) values (trim(p_nombre), p_funcion) returning id into v_id;
  else
    update departamentos set nombre = trim(p_nombre), activo = coalesce(p_activo, activo), funcion = p_funcion where id = p_id returning id into v_id;
    if v_id is null then raise exception 'El departamento no existe'; end if;
  end if;
  return v_id;
end $$;

create or replace function fijar_departamento(p_user uuid, p_departamento_id int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not puede_gestionar_usuario(p_user) then raise exception 'No puede gestionar esa cuenta'; end if;
  if p_departamento_id is not null and not exists (select 1 from departamentos where id = p_departamento_id and activo) then
    raise exception 'El departamento no existe o está desactivado';
  end if;
  update perfiles set departamento_id = p_departamento_id where user_id = p_user and nivel = 'coordinacion';
  if not found then raise exception 'Solo las cuentas de Coordinación llevan departamento'; end if;
end $$;

revoke execute on function mi_departamento, puede_atender_fallas, aviso_es_para_mi, aviso_falla_alta, turnar_falla, guardar_departamento, fijar_departamento from public, anon;
grant execute on function mi_departamento, puede_atender_fallas, aviso_es_para_mi, turnar_falla, guardar_departamento, fijar_departamento to authenticated;
