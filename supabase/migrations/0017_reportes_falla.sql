-- Herramientas: reportes de falla de equipos de alta tecnología.
-- La unidad reporta y agrega notas; la oficina regional consulta los de sus unidades;
-- Coordinación y administrador ven todos y son los únicos que cambian el estado.
-- Todo se escribe por funciones: así quién, cuándo y la unidad los pone la base y no quien llama.
create type estado_falla as enum ('abierto', 'en_atencion', 'resuelto');
create sequence folio_falla_seq;

create table reportes_falla (
  id bigint generated always as identity primary key,
  folio text not null unique default 'RF-' || lpad(nextval('folio_falla_seq')::text, 5, '0'),
  equipo_id bigint not null references equipos(id),
  clues text not null references unidades(clues),
  descripcion text not null check (trim(descripcion) <> ''),
  fuera_servicio boolean not null,
  estado estado_falla not null default 'abierto',
  proveedor text,
  reportado_por uuid not null,
  reportado_por_nombre text not null,
  reportado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  resuelto_en timestamptz
);
create index reportes_falla_clues_idx on reportes_falla(clues);
-- Un equipo no tiene dos reportes abiertos a la vez: se sigue el que ya existe.
create unique index reporte_falla_abierto_unico on reportes_falla(equipo_id) where estado <> 'resuelto';

create table reportes_falla_notas (
  id bigint generated always as identity primary key,
  reporte_id bigint not null references reportes_falla(id),
  texto text not null check (trim(texto) <> ''),
  autor uuid not null,
  autor_nombre text not null,
  nivel nivel_usuario not null,
  escrita_en timestamptz not null default now()
);
create index reportes_falla_notas_idx on reportes_falla_notas(reporte_id);

alter table reportes_falla enable row level security;
alter table reportes_falla_notas enable row level security;
revoke all on reportes_falla, reportes_falla_notas from anon;
revoke insert, update, delete, truncate on reportes_falla, reportes_falla_notas from authenticated;
grant select on reportes_falla, reportes_falla_notas to authenticated;

create policy leer on reportes_falla for select to authenticated using (puede_ver_clues(clues));
create policy leer on reportes_falla_notas for select to authenticated
  using (exists (select 1 from reportes_falla r where r.id = reporte_id and puede_ver_clues(r.clues)));

create trigger reportes_falla_bitacora after insert or update on reportes_falla
  for each row execute function registrar_bitacora('id', 'con_clues');
create trigger reportes_falla_notas_bitacora after insert on reportes_falla_notas
  for each row execute function registrar_bitacora('id', 'sin_clues');

create or replace function mi_nombre() returns text
language sql stable security definer set search_path = public as $$
  select nombre from perfiles where user_id = auth.uid() and activo $$;

create or replace function reportar_falla(p_equipo_id bigint, p_descripcion text, p_fuera_servicio boolean)
returns text language plpgsql security definer set search_path = public as $$
declare e equipos; v_folio text;
begin
  select * into e from equipos where id = p_equipo_id and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not (es_central() or (mi_nivel() = 'unidad' and e.clues = mi_clues())) then
    raise exception 'Solo la unidad dueña del equipo o Coordinación reportan fallas';
  end if;
  if e.nivel_tecnologico is distinct from 'alta' then
    raise exception 'Esta herramienta es para equipos de alta tecnología';
  end if;
  if exists (select 1 from reportes_falla where equipo_id = p_equipo_id and estado <> 'resuelto') then
    raise exception 'Este equipo ya tiene un reporte abierto; agregue una nota a ese reporte';
  end if;
  insert into reportes_falla(equipo_id, clues, descripcion, fuera_servicio, reportado_por, reportado_por_nombre)
  values (p_equipo_id, e.clues, trim(p_descripcion), coalesce(p_fuera_servicio, false), auth.uid(), mi_nombre())
  returning folio into v_folio;
  return v_folio;
end $$;

create or replace function nota_falla(p_reporte_id bigint, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  select * into r from reportes_falla where id = p_reporte_id;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if not (es_central() or (mi_nivel() = 'unidad' and r.clues = mi_clues())) then
    raise exception 'Solo la unidad del reporte o Coordinación agregan notas';
  end if;
  if r.estado = 'resuelto' then raise exception 'El reporte ya está resuelto'; end if;
  insert into reportes_falla_notas(reporte_id, texto, autor, autor_nombre, nivel)
  values (p_reporte_id, trim(p_texto), auth.uid(), mi_nombre(), mi_nivel());
  update reportes_falla set actualizado_en = now() where id = p_reporte_id;
end $$;

-- Coordinación y administrador: cambian estado y proveedor; la nota explica el cambio.
create or replace function seguimiento_falla(p_reporte_id bigint, p_estado estado_falla, p_proveedor text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador cambian el estado de un reporte'; end if;
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if p_estado = 'resuelto' and coalesce(trim(p_nota), '') = '' then
    raise exception 'Para cerrar el reporte escriba cómo se resolvió';
  end if;
  if p_estado <> 'resuelto' and r.estado = 'resuelto' and exists (select 1 from reportes_falla
      where equipo_id = r.equipo_id and estado <> 'resuelto' and id <> r.id) then
    raise exception 'El equipo ya tiene otro reporte abierto';
  end if;
  update reportes_falla set estado = p_estado, proveedor = nullif(trim(p_proveedor), ''), actualizado_en = now(),
    resuelto_en = case when p_estado = 'resuelto' then coalesce(r.resuelto_en, now()) end
  where id = p_reporte_id;
  if coalesce(trim(p_nota), '') <> '' then
    insert into reportes_falla_notas(reporte_id, texto, autor, autor_nombre, nivel)
    values (p_reporte_id, trim(p_nota), auth.uid(), mi_nombre(), mi_nivel());
  end if;
end $$;

revoke execute on function mi_nombre, reportar_falla, nota_falla, seguimiento_falla from public, anon;
grant execute on function mi_nombre, reportar_falla, nota_falla, seguimiento_falla to authenticated;
