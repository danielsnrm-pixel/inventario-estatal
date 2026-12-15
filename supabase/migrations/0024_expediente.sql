-- v1.5.0 (Daniel, 15 dic 2026): expediente digital por equipo.
-- 1. Contratos (mantenimiento, comodato, arrendamiento): los da de alta Coordinación y les asigna equipos.
--    Cada equipo guarda su contrato vigente y los anteriores (desde / hasta). Un contrato nuevo del mismo tipo
--    cierra el anterior. Los contratos no llevan montos: los lee cualquier usuario.
-- 2. Propiedad del equipo: propio, comodato o arrendamiento (la fija Coordinación; un contrato de comodato
--    o arrendamiento la fija solo).
-- 3. Servicios (mantenimientos preventivos, correctivos, calibraciones…): quién lo dio, proveedor, contrato,
--    orden de servicio, diagnóstico, acciones, refacciones y estado final, como la orden de servicio del sistema
--    de reportes. Los registran la unidad dueña, su regional o Coordinación; un correctivo puede ligarse a su
--    reporte de falla de alta tecnología.
-- Quién registró se lee por nombre, nunca por identificador (regla de la 0022).

-- 1. Contratos -----------------------------------------------------------------------------------
create type tipo_contrato as enum ('mantenimiento', 'comodato', 'arrendamiento');

create table contratos (
  id bigint generated always as identity primary key,
  numero text not null unique check (trim(numero) <> ''),
  tipo tipo_contrato not null,
  proveedor text not null check (trim(proveedor) <> ''),
  objeto text,
  vigencia_inicio date,
  vigencia_fin date,
  creado_por uuid not null,
  creado_en timestamptz not null default now(),
  check (vigencia_fin is null or vigencia_inicio is null or vigencia_fin >= vigencia_inicio)
);

create table equipo_contratos (
  id bigint generated always as identity primary key,
  equipo_id bigint not null references equipos(id),
  contrato_id bigint not null references contratos(id),
  desde date,
  hasta date,
  asignado_por uuid not null,
  asignado_en timestamptz not null default now()
);
create index equipo_contratos_equipo_idx on equipo_contratos(equipo_id);
create index equipo_contratos_contrato_idx on equipo_contratos(contrato_id);
create unique index equipo_contrato_vigente_unico on equipo_contratos(equipo_id, contrato_id) where hasta is null;

alter table contratos enable row level security;
alter table equipo_contratos enable row level security;
revoke all on contratos, equipo_contratos from anon;
revoke insert, update, delete, truncate on contratos, equipo_contratos from authenticated;
grant select on contratos, equipo_contratos to authenticated;
create policy leer on contratos for select to authenticated using (true);
create policy leer on equipo_contratos for select to authenticated using (puede_ver_equipo(equipo_id));

create trigger contratos_bitacora after insert or update on contratos
  for each row execute function registrar_bitacora('id', 'sin_clues');
create trigger equipo_contratos_bitacora after insert or update on equipo_contratos
  for each row execute function registrar_bitacora('id', 'sin_clues');

-- 2. Propiedad ----------------------------------------------------------------------------------
alter table equipos add column propiedad text check (propiedad in ('propio', 'comodato', 'arrendamiento'));

create or replace function exigir_central_contratos() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador manejan contratos'; end if;
end $$;

create or replace function crear_contrato(p_numero text, p_tipo tipo_contrato, p_proveedor text, p_objeto text,
  p_inicio date, p_fin date) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  perform exigir_central_contratos();
  if coalesce(trim(p_numero), '') = '' then raise exception 'Escriba el número de contrato'; end if;
  if coalesce(trim(p_proveedor), '') = '' then raise exception 'Escriba el proveedor'; end if;
  if p_fin < p_inicio then raise exception 'La vigencia termina antes de empezar'; end if;
  insert into contratos(numero, tipo, proveedor, objeto, vigencia_inicio, vigencia_fin, creado_por)
  values (trim(p_numero), p_tipo, trim(p_proveedor), nullif(trim(p_objeto), ''), p_inicio, p_fin, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function editar_contrato(p_id bigint, p_numero text, p_tipo tipo_contrato, p_proveedor text,
  p_objeto text, p_inicio date, p_fin date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_central_contratos();
  if coalesce(trim(p_numero), '') = '' then raise exception 'Escriba el número de contrato'; end if;
  if coalesce(trim(p_proveedor), '') = '' then raise exception 'Escriba el proveedor'; end if;
  if p_fin < p_inicio then raise exception 'La vigencia termina antes de empezar'; end if;
  update contratos set numero = trim(p_numero), tipo = p_tipo, proveedor = trim(p_proveedor),
    objeto = nullif(trim(p_objeto), ''), vigencia_inicio = p_inicio, vigencia_fin = p_fin
  where id = p_id;
  if not found then raise exception 'El contrato no existe'; end if;
end $$;

create or replace function asignar_contrato(p_equipo_id bigint, p_contrato_id bigint, p_desde date)
returns void language plpgsql security definer set search_path = public as $$
declare c contratos; v_desde date;
begin
  perform exigir_central_contratos();
  select * into c from contratos where id = p_contrato_id;
  if c.id is null then raise exception 'El contrato no existe'; end if;
  if not exists (select 1 from equipos where id = p_equipo_id) then raise exception 'El equipo no existe'; end if;
  if exists (select 1 from equipo_contratos where equipo_id = p_equipo_id and contrato_id = p_contrato_id and hasta is null) then
    raise exception 'El equipo ya está en ese contrato';
  end if;
  v_desde := coalesce(p_desde, c.vigencia_inicio, current_date);
  -- El contrato vigente del mismo tipo pasa a ser "anterior".
  update equipo_contratos ec set hasta = greatest(v_desde - 1, coalesce(ec.desde, v_desde - 1))
  from contratos c2
  where ec.contrato_id = c2.id and c2.tipo = c.tipo and ec.equipo_id = p_equipo_id and ec.hasta is null;
  insert into equipo_contratos(equipo_id, contrato_id, desde, asignado_por) values (p_equipo_id, p_contrato_id, v_desde, auth.uid());
  if c.tipo in ('comodato', 'arrendamiento') then
    update equipos set propiedad = c.tipo::text where id = p_equipo_id;
  end if;
end $$;

create or replace function cerrar_contrato_equipo(p_equipo_id bigint, p_contrato_id bigint, p_hasta date)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_central_contratos();
  update equipo_contratos set hasta = greatest(coalesce(p_hasta, current_date), coalesce(desde, p_hasta, current_date))
  where equipo_id = p_equipo_id and contrato_id = p_contrato_id and hasta is null;
  if not found then raise exception 'El equipo no tiene ese contrato vigente'; end if;
end $$;

create or replace function fijar_propiedad(p_equipo_id bigint, p_propiedad text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_central_contratos();
  if p_propiedad is not null and p_propiedad not in ('propio', 'comodato', 'arrendamiento') then
    raise exception 'Propiedad no válida';
  end if;
  update equipos set propiedad = p_propiedad where id = p_equipo_id;
  if not found then raise exception 'El equipo no existe'; end if;
end $$;

-- 3. Servicios ----------------------------------------------------------------------------------
create type tipo_servicio as enum ('preventivo', 'correctivo', 'calibracion', 'instalacion', 'otro');
create type estado_final_servicio as enum ('operativo', 'con_observaciones', 'fuera_servicio', 'pendiente_refaccion');
create sequence folio_servicio_seq;

create table servicios_equipo (
  id bigint generated always as identity primary key,
  folio text not null unique default 'SV-' || lpad(nextval('folio_servicio_seq')::text, 5, '0'),
  equipo_id bigint not null references equipos(id),
  clues text not null references unidades(clues),
  tipo tipo_servicio not null,
  fecha date not null,
  realizado_por text not null check (trim(realizado_por) <> ''),
  proveedor text,
  contrato_id bigint references contratos(id),
  orden_servicio text,
  reporte_falla_id bigint references reportes_falla(id),
  diagnostico text,
  acciones text,
  refacciones text,
  estado_final estado_final_servicio,
  observaciones text,
  registrado_por uuid not null,
  registrado_por_nombre text not null,
  registrado_en timestamptz not null default now()
);
create index servicios_equipo_equipo_idx on servicios_equipo(equipo_id);
create index servicios_equipo_clues_idx on servicios_equipo(clues);

alter table servicios_equipo enable row level security;
revoke all on servicios_equipo from anon;
revoke insert, update, delete, truncate on servicios_equipo from authenticated;
grant select on servicios_equipo to authenticated;
create policy leer on servicios_equipo for select to authenticated using (puede_ver_clues(clues));
create trigger servicios_equipo_bitacora after insert or update on servicios_equipo
  for each row execute function registrar_bitacora('id', 'con_clues');

create or replace function registrar_servicio(p_equipo_id bigint, p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare e equipos; v_folio text; v_tipo text := p_datos->>'tipo'; v_fecha date; v_falla bigint; v_contrato bigint;
  v_estado text := nullif(p_datos->>'estado_final', '');
  t text;
begin
  select * into e from equipos where id = p_equipo_id and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not puede_prestar(e.clues) then
    raise exception 'Solo la unidad dueña, su oficina regional o Coordinación registran servicios';
  end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos del servicio no válidos'; end if;
  if v_tipo is null or v_tipo not in (select unnest(enum_range(null::tipo_servicio))::text) then
    raise exception 'Tipo de servicio no válido';
  end if;
  if v_estado is not null and v_estado not in (select unnest(enum_range(null::estado_final_servicio))::text) then
    raise exception 'Estado final no válido';
  end if;
  v_fecha := coalesce(nullif(p_datos->>'fecha', '')::date, current_date);
  if v_fecha > current_date then raise exception 'La fecha del servicio no puede ser futura'; end if;
  if coalesce(trim(p_datos->>'realizado_por'), '') = '' then raise exception 'Escriba quién realizó el servicio'; end if;
  v_falla := nullif(p_datos->>'reporte_falla_id', '')::bigint;
  if v_falla is not null and not exists (select 1 from reportes_falla where id = v_falla and equipo_id = p_equipo_id) then
    raise exception 'El reporte de falla es de otro equipo';
  end if;
  v_contrato := nullif(p_datos->>'contrato_id', '')::bigint;
  if v_contrato is not null and not exists (select 1 from contratos where id = v_contrato) then
    raise exception 'El contrato no existe';
  end if;
  insert into servicios_equipo(equipo_id, clues, tipo, fecha, realizado_por, proveedor, contrato_id, orden_servicio,
    reporte_falla_id, diagnostico, acciones, refacciones, estado_final, observaciones, registrado_por, registrado_por_nombre)
  values (p_equipo_id, e.clues, v_tipo::tipo_servicio, v_fecha, trim(p_datos->>'realizado_por'),
    nullif(trim(p_datos->>'proveedor'), ''), v_contrato, nullif(trim(p_datos->>'orden_servicio'), ''), v_falla,
    nullif(trim(p_datos->>'diagnostico'), ''), nullif(trim(p_datos->>'acciones'), ''), nullif(trim(p_datos->>'refacciones'), ''),
    v_estado::estado_final_servicio, nullif(trim(p_datos->>'observaciones'), ''), auth.uid(), mi_nombre())
  returning folio into v_folio;
  return v_folio;
end $$;

revoke execute on function exigir_central_contratos, crear_contrato, editar_contrato, asignar_contrato,
  cerrar_contrato_equipo, fijar_propiedad, registrar_servicio from public, anon;
grant execute on function crear_contrato, editar_contrato, asignar_contrato, cerrar_contrato_equipo,
  fijar_propiedad, registrar_servicio to authenticated;
revoke execute on function exigir_central_contratos from authenticated;

-- Quién hizo cada cosa no se lee desde la app (regla de la 0022).
select ocultar_columnas('contratos', array['creado_por']);
select ocultar_columnas('equipo_contratos', array['asignado_por']);
select ocultar_columnas('servicios_equipo', array['registrado_por']);
