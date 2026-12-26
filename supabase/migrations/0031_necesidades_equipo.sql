-- v1.14.0 (Daniel, 22 dic 2026, puntos 1 y 2 de la lista): la unidad pide equipo desde la plataforma.
-- Tres tipos: sustitución de un equipo del inventario (se toman sus datos y se inicia su dictamen de baja),
-- ampliación (más equipos para un servicio) y nueva tecnología (ampliar la cartera de servicios o actualizar).
-- Se llaman "necesidades" para no confundirlas con las solicitudes de cambio de datos (solicitudes_cambio).
--
-- Quién hace qué (PROPUESTA, Daniel aún no la confirma): la unidad pide, su oficina regional revisa y
-- Coordinación decide. Para cambiarlo, o para repartir por departamento de la Coordinación (punto 7), basta
-- con puede_revisar_necesidad y puede_decidir_necesidad.
--
-- El dictamen y la baja siguen su propio proceso (0023 y 0025): aprobar una necesidad no autoriza la baja,
-- y no aprobarla o cancelarla tampoco cancela el dictamen.

create type tipo_necesidad as enum ('sustitucion', 'ampliacion', 'nueva_tecnologia');
create type estado_necesidad as enum ('enviada', 'revisada', 'devuelta', 'aprobada', 'no_aprobada', 'cancelada');
create sequence folio_necesidad_seq;

create table necesidades_equipo (
  id bigint generated always as identity primary key,
  folio text not null unique default 'NE-' || lpad(nextval('folio_necesidad_seq')::text, 5, '0'),
  tipo tipo_necesidad not null,
  clues text not null references unidades(clues),
  area_id int references areas(id),
  equipo_id bigint references equipos(id),
  equipo_requerido text not null check (trim(equipo_requerido) <> ''),
  cnis_clave text references cat_cnis(clave),
  cantidad int not null default 1 check (cantidad between 1 and 999),
  finalidad text check (finalidad in ('ampliar_cartera', 'actualizacion')),
  justificacion text not null check (trim(justificacion) <> ''),
  estado estado_necesidad not null default 'enviada',
  solicitada_por uuid not null,
  solicitada_por_nombre text not null,
  solicitada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  constraint sustitucion_con_equipo check ((tipo = 'sustitucion') = (equipo_id is not null)),
  constraint sustitucion_de_uno check (tipo <> 'sustitucion' or cantidad = 1),
  constraint finalidad_nueva_tecnologia check ((tipo = 'nueva_tecnologia') = (finalidad is not null)),
  constraint servicio_obligatorio check (tipo = 'sustitucion' or area_id is not null)
);
create index necesidades_equipo_clues_idx on necesidades_equipo(clues);
-- Un equipo no se pide sustituir dos veces a la vez.
create unique index necesidad_sustitucion_unica on necesidades_equipo(equipo_id)
  where estado not in ('no_aprobada', 'cancelada');

create table necesidades_equipo_pasos (
  id bigint generated always as identity primary key,
  necesidad_id bigint not null references necesidades_equipo(id),
  estado estado_necesidad not null,
  nota text,
  autor uuid not null,
  autor_nombre text not null,
  nivel nivel_usuario not null,
  hecho_en timestamptz not null default now()
);
create index necesidades_equipo_pasos_idx on necesidades_equipo_pasos(necesidad_id);
create trigger necesidades_equipo_pasos_nivel_publico before insert on necesidades_equipo_pasos
  for each row execute function notas_falla_nivel_publico();

alter table necesidades_equipo enable row level security;
alter table necesidades_equipo_pasos enable row level security;
revoke all on necesidades_equipo, necesidades_equipo_pasos from anon;
revoke insert, update, delete, truncate on necesidades_equipo, necesidades_equipo_pasos from authenticated;
grant select on necesidades_equipo, necesidades_equipo_pasos to authenticated;
create policy leer on necesidades_equipo for select to authenticated using (puede_ver_clues(clues));
create policy leer on necesidades_equipo_pasos for select to authenticated
  using (exists (select 1 from necesidades_equipo n where n.id = necesidad_id and puede_ver_clues(n.clues)));

create trigger necesidades_equipo_bitacora after insert or update on necesidades_equipo
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger necesidades_equipo_pasos_bitacora after insert on necesidades_equipo_pasos
  for each row execute function registrar_bitacora('id', 'sin_clues');

create or replace function paso_necesidad(p_id bigint, p_estado estado_necesidad, p_nota text)
returns void language sql security definer set search_path = public as $$
  insert into necesidades_equipo_pasos(necesidad_id, estado, nota, autor, autor_nombre, nivel)
  values (p_id, p_estado, nullif(trim(p_nota), ''), auth.uid(), mi_nombre(), mi_nivel()) $$;

create or replace function puede_revisar_necesidad(p_clues text, p_tipo tipo_necesidad) returns boolean
language sql stable security definer set search_path = public as $$
  select es_central() or (mi_nivel() = 'oficina_regional' and exists (
    select 1 from unidades u where u.clues = p_clues and u.oficina_id = mi_oficina())) $$;

create or replace function puede_decidir_necesidad(p_clues text, p_tipo tipo_necesidad) returns boolean
language sql stable security definer set search_path = public as $$ select es_central() $$;

-- p_datos: tipo, clues, area_id, equipo_id, equipo_requerido, cnis_clave, cantidad, finalidad, justificacion.
-- La piden la unidad, su regional o Coordinación; si no la pide la unidad, ya entra como revisada.
create or replace function pedir_equipo(p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_tipo tipo_necesidad; e equipos; v_id bigint; v_folio text; v_estado estado_necesidad;
  v_clues text := upper(trim(p_datos->>'clues'));
  v_area int := nullif(p_datos->>'area_id', '')::int;
  v_cnis text := nullif(trim(p_datos->>'cnis_clave'), '');
  v_requerido text := nullif(trim(p_datos->>'equipo_requerido'), '');
  v_justificacion text := nullif(trim(p_datos->>'justificacion'), '');
  v_cantidad int := coalesce(nullif(p_datos->>'cantidad', '')::int, 1);
  v_finalidad text := nullif(p_datos->>'finalidad', '');
begin
  if coalesce(p_datos->>'tipo', '') not in ('sustitucion', 'ampliacion', 'nueva_tecnologia') then
    raise exception 'Elija qué necesita: sustitución, ampliación o nueva tecnología';
  end if;
  v_tipo := (p_datos->>'tipo')::tipo_necesidad;

  if v_tipo = 'sustitucion' then
    -- Se bloquea el equipo: dos personas no lo piden al mismo tiempo.
    select * into e from equipos where id = nullif(p_datos->>'equipo_id', '')::bigint for update;
    if e.id is null or not puede_ver_clues(e.clues) then raise exception 'El equipo no existe'; end if;
    -- También se puede pedir por un equipo que ya salió del inventario con dictamen autorizado.
    if e.estado_registro <> 'activo'
       and not exists (select 1 from solicitudes_baja where equipo_id = e.id and estado = 'autorizada') then
      raise exception 'El equipo no existe o está dado de baja';
    end if;
    v_clues := e.clues; v_area := e.area_id; v_cantidad := 1; v_finalidad := null;
  elsif v_area is null then
    raise exception 'Elija el servicio que necesita el equipo';
  end if;

  if v_clues is null or not coalesce(puede_prestar(v_clues), false) then
    raise exception 'Solo la unidad, su oficina regional o Coordinación piden equipo para la unidad';
  end if;
  if v_requerido is null then raise exception 'Escriba el equipo que necesita'; end if;
  if v_justificacion is null then raise exception 'Escriba la justificación'; end if;
  if v_cantidad not between 1 and 999 then raise exception 'La cantidad debe ser de 1 a 999'; end if;
  if v_tipo = 'nueva_tecnologia' and coalesce(v_finalidad, '') not in ('ampliar_cartera', 'actualizacion') then
    raise exception 'Indique si es para ampliar la cartera de servicios o para actualizar la tecnología';
  elsif v_tipo <> 'nueva_tecnologia' then
    v_finalidad := null;
  end if;
  if v_cnis is not null and not exists (select 1 from cat_cnis where clave = v_cnis) then
    raise exception 'La clave CNIS no está en el catálogo';
  end if;
  if v_tipo = 'sustitucion' and exists (select 1 from necesidades_equipo
       where equipo_id = e.id and estado not in ('no_aprobada', 'cancelada')) then
    raise exception 'Este equipo ya tiene una petición de sustitución';
  end if;

  v_estado := case when mi_nivel() = 'unidad' then 'enviada' else 'revisada' end;
  insert into necesidades_equipo(tipo, clues, area_id, equipo_id, equipo_requerido, cnis_clave, cantidad, finalidad,
    justificacion, estado, solicitada_por, solicitada_por_nombre)
  values (v_tipo, v_clues, v_area, e.id, v_requerido, v_cnis, v_cantidad, v_finalidad, v_justificacion, v_estado,
    auth.uid(), mi_nombre())
  returning id, folio into v_id, v_folio;
  perform paso_necesidad(v_id, v_estado, null);

  -- La sustitución pide el dictamen: si el equipo no tiene ya un proceso abierto, se inicia aquí mismo.
  if v_tipo = 'sustitucion' and e.estado_registro = 'activo' and not exists (select 1 from solicitudes_baja
       where equipo_id = e.id and estado in ('solicitada', 'en_dictamen', 'en_revision')) then
    perform solicitar_baja(e.id, v_justificacion);
  end if;
  return v_folio;
end $$;

-- La unidad corrige lo que le regresaron y lo vuelve a enviar (el tipo y el equipo a sustituir no cambian).
create or replace function corregir_necesidad(p_id bigint, p_datos jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  n necesidades_equipo; v_estado estado_necesidad;
  v_cnis text := nullif(trim(p_datos->>'cnis_clave'), '');
  v_area int := nullif(p_datos->>'area_id', '')::int;
begin
  select * into n from necesidades_equipo where id = p_id for update;
  if n.id is null or not puede_ver_clues(n.clues) then raise exception 'La petición no existe'; end if;
  if not puede_prestar(n.clues) then raise exception 'Solo la unidad, su oficina regional o Coordinación corrigen la petición'; end if;
  if n.estado <> 'devuelta' then raise exception 'Solo se corrige una petición regresada para corrección'; end if;
  if coalesce(trim(p_datos->>'equipo_requerido'), '') = '' then raise exception 'Escriba el equipo que necesita'; end if;
  if coalesce(trim(p_datos->>'justificacion'), '') = '' then raise exception 'Escriba la justificación'; end if;
  if v_cnis is not null and not exists (select 1 from cat_cnis where clave = v_cnis) then
    raise exception 'La clave CNIS no está en el catálogo';
  end if;
  if n.tipo <> 'sustitucion' then
    if v_area is null then raise exception 'Elija el servicio que necesita el equipo'; end if;
    if coalesce(nullif(p_datos->>'cantidad', '')::int, 1) not between 1 and 999 then
      raise exception 'La cantidad debe ser de 1 a 999';
    end if;
  end if;
  if n.tipo = 'nueva_tecnologia' and coalesce(p_datos->>'finalidad', '') not in ('ampliar_cartera', 'actualizacion') then
    raise exception 'Indique si es para ampliar la cartera de servicios o para actualizar la tecnología';
  end if;
  v_estado := case when mi_nivel() = 'unidad' then 'enviada' else 'revisada' end;
  update necesidades_equipo set
    equipo_requerido = trim(p_datos->>'equipo_requerido'), cnis_clave = v_cnis, justificacion = trim(p_datos->>'justificacion'),
    area_id = case when tipo = 'sustitucion' then area_id else v_area end,
    cantidad = case when tipo = 'sustitucion' then 1 else coalesce(nullif(p_datos->>'cantidad', '')::int, 1) end,
    finalidad = case when tipo = 'nueva_tecnologia' then p_datos->>'finalidad' end,
    estado = v_estado, actualizada_en = now()
  where id = n.id;
  perform paso_necesidad(n.id, v_estado, 'Corregida y enviada de nuevo');
end $$;

-- Pasos permitidos:
--   enviada            → revisada                  oficina regional o Coordinación
--   enviada, revisada  → devuelta                  quien revisa (enviada) o quien decide (revisada)
--   enviada, revisada  → aprobada, no_aprobada     solo quien decide (Coordinación)
--   enviada, revisada, devuelta → cancelada        la unidad, su regional o Coordinación
--   aprobada           → cancelada                 solo quien decide
-- Regresar, no aprobar y cancelar piden nota.
create or replace function avanzar_necesidad(p_id bigint, p_estado estado_necesidad, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare n necesidades_equipo; v_nota text := nullif(trim(p_nota), ''); v_decide boolean;
begin
  select * into n from necesidades_equipo where id = p_id for update;
  if n.id is null or not puede_ver_clues(n.clues) then raise exception 'La petición no existe'; end if;
  if n.estado in ('no_aprobada', 'cancelada') then raise exception 'La petición ya está cerrada'; end if;
  v_decide := puede_decidir_necesidad(n.clues, n.tipo);

  if p_estado = 'cancelada' then
    if n.estado = 'aprobada' and not v_decide then
      raise exception 'Una petición aprobada solo la cancela Coordinación';
    elsif not (v_decide or puede_prestar(n.clues)) then
      raise exception 'Solo la unidad, su oficina regional o Coordinación cancelan la petición';
    end if;
  elsif n.estado not in ('enviada', 'revisada') then
    raise exception 'Paso no permitido';
  elsif p_estado = 'revisada' and n.estado = 'enviada' then
    if not puede_revisar_necesidad(n.clues, n.tipo) then raise exception 'Solo la oficina regional o Coordinación revisan la petición'; end if;
  elsif p_estado = 'devuelta' then
    if not (v_decide or (n.estado = 'enviada' and puede_revisar_necesidad(n.clues, n.tipo))) then
      raise exception 'Solo quien revisa la petición la regresa para corrección';
    end if;
  elsif p_estado in ('aprobada', 'no_aprobada') then
    if not v_decide then raise exception 'Solo Coordinación aprueba o no aprueba la petición'; end if;
  else
    raise exception 'Paso no permitido';
  end if;
  if v_nota is null and p_estado in ('devuelta', 'no_aprobada', 'cancelada') then
    raise exception 'Escriba una nota que explique el cambio';
  end if;

  update necesidades_equipo set estado = p_estado, actualizada_en = now() where id = n.id;
  perform paso_necesidad(n.id, p_estado, v_nota);
end $$;

revoke execute on function puede_revisar_necesidad, puede_decidir_necesidad, pedir_equipo, corregir_necesidad,
  avanzar_necesidad from public, anon;
grant execute on function puede_revisar_necesidad, puede_decidir_necesidad, pedir_equipo, corregir_necesidad,
  avanzar_necesidad to authenticated;
revoke execute on function paso_necesidad from public, anon, authenticated;

-- Quién hizo cada cosa no se lee desde la app (regla de la 0022).
select ocultar_columnas('necesidades_equipo', array['solicitada_por']);
select ocultar_columnas('necesidades_equipo_pasos', array['autor']);
