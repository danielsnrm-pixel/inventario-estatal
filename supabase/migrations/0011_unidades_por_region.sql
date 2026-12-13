-- Unidades por región: los datos de la unidad y su oficina regional se capturan al importar
-- su inventario (no hay lista previa de unidades por región). Cada oficina regional ve solo
-- sus unidades; Coordinación y administrador ven todas.

-- 1. Datos nuevos.
alter table oficinas_regionales
  add column centros_salud_esperados int check (centros_salud_esperados >= 0),
  add column hospitales_esperados int check (hospitales_esperados >= 0);

alter table unidades
  add column municipio text,
  add column registrada_por uuid,
  add column registrada_en timestamptz not null default now();

alter table importaciones add column clues text references unidades(clues);

-- 2. Visibilidad del catálogo de unidades: central todo, oficina regional sus unidades, unidad la suya.
drop policy leer on unidades;
create policy leer on unidades for select to authenticated using (
  (select es_central()) or clues = (select mi_clues()) or oficina_id = (select mi_oficina()));

-- Directorio mínimo (CLUES y nombre) de todas las unidades: lo necesitan los préstamos para elegir
-- la unidad que recibe y para mostrar quién presta. No expone región, tipo ni permisos.
create or replace function directorio_unidades() returns table(clues text, nombre text)
language sql stable security definer set search_path = public as $$
  select u.clues, u.nombre from unidades u where mi_nivel() is not null order by u.nombre $$;

-- 3. Resumen por unidad (respeta los permisos de quien consulta).
create view resumen_unidades with (security_invoker = true) as
select u.clues, u.nombre, u.tipo, u.es_hospital, u.nivel_atencion, u.municipio, u.oficina_id,
       o.nombre as oficina, u.registrada_en,
       (select count(*) from equipos e where e.clues = u.clues and e.estado_registro = 'activo')::int as equipos
from unidades u join oficinas_regionales o on o.id = u.oficina_id;
revoke all on resumen_unidades from anon;
grant select on resumen_unidades to authenticated;

-- 4. Alta o actualización de una unidad con su región.
-- p_unidad: clues, nombre, categoria ('centro_salud' | 'hospital'), tipo, nivel_atencion, municipio, oficina_id.
create or replace function registrar_unidad(p_unidad jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clues text := upper(regexp_replace(coalesce(p_unidad->>'clues', ''), '\s', '', 'g'));
  v_nombre text := nullif(trim(p_unidad->>'nombre'), '');
  v_cat text := p_unidad->>'categoria';
  v_oficina int;
  v_ant unidades;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador registran unidades'; end if;
  if v_clues !~ '^[A-Z0-9]{6,15}$' then raise exception 'CLUES inválida'; end if;
  if v_nombre is null then raise exception 'Falta el nombre de la unidad'; end if;
  if coalesce(v_cat, '') not in ('centro_salud', 'hospital') then
    raise exception 'Indique si la unidad es centro de salud u hospital';
  end if;
  if coalesce(p_unidad->>'oficina_id', '') !~ '^\d+$' then raise exception 'Indique la oficina regional'; end if;
  v_oficina := (p_unidad->>'oficina_id')::int;
  if not exists (select 1 from oficinas_regionales where id = v_oficina) then
    raise exception 'La oficina regional no existe';
  end if;

  select * into v_ant from unidades where clues = v_clues for update;
  if v_ant.clues is null then
    insert into unidades(clues, nombre, tipo, nivel_atencion, municipio, oficina_id, es_hospital, registrada_por)
    values (v_clues, v_nombre, nullif(trim(p_unidad->>'tipo'), ''), nullif(trim(p_unidad->>'nivel_atencion'), ''),
            nullif(trim(p_unidad->>'municipio'), ''), v_oficina, v_cat = 'hospital', auth.uid());
  else
    update unidades set nombre = v_nombre,
      tipo = coalesce(nullif(trim(p_unidad->>'tipo'), ''), tipo),
      nivel_atencion = coalesce(nullif(trim(p_unidad->>'nivel_atencion'), ''), nivel_atencion),
      municipio = coalesce(nullif(trim(p_unidad->>'municipio'), ''), municipio),
      oficina_id = v_oficina, es_hospital = (v_cat = 'hospital')
    where clues = v_clues;
  end if;
  return jsonb_build_object('clues', v_clues, 'nueva', v_ant.clues is null,
    'oficina_anterior', case when v_ant.oficina_id is distinct from v_oficina then v_ant.oficina_id end);
end $$;

-- 5. Importar el inventario de UNA unidad junto con sus datos y su región, todo o nada:
--    si la importación falla, la unidad tampoco queda registrada.
create or replace function importar_inventario_unidad(p_unidad jsonb, p_archivo text, p_filas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_reg jsonb; v_clues text; v_otra text; imp importaciones;
begin
  if not es_admin() then raise exception 'Solo el administrador importa datos'; end if;
  v_reg := registrar_unidad(p_unidad);
  v_clues := v_reg->>'clues';
  select upper(trim(f->>'clues')) into v_otra from jsonb_array_elements(coalesce(p_filas, '[]')) f
   where nullif(trim(f->>'clues'), '') is not null and upper(trim(f->>'clues')) <> v_clues limit 1;
  if v_otra is not null then
    raise exception 'El archivo trae renglones de otra unidad (CLUES %); cargue un archivo por unidad', v_otra;
  end if;
  select * into imp from importar_equipos(p_archivo,
    coalesce((select jsonb_agg(f || jsonb_build_object('clues', v_clues)) from jsonb_array_elements(p_filas) f), '[]'));
  update importaciones set clues = v_clues where id = imp.id returning * into imp;
  return v_reg || jsonb_build_object('importacion', to_jsonb(imp));
end $$;

revoke execute on function directorio_unidades, registrar_unidad, importar_inventario_unidad from public, anon;
grant execute on function directorio_unidades, registrar_unidad, importar_inventario_unidad to authenticated;
