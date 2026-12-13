-- Versión 1.0: carga de catálogos desde Excel (CNIS con su clasificación, CLUES de referencia y
-- oficinas regionales) y tablero estatal.

-- 1. Nivel tecnológico "mediana/baja": el catálogo INV2026 marca MYB a las claves del contrato de
--    mediana y baja tecnología (EMyBT) sin separar mediana de baja. Se guarda tal cual hasta que el
--    equipo lo precise. (El valor nuevo no se usa en esta misma migración.)
alter type nivel_tec add value if not exists 'mediana_baja';

-- 2. La clasificación puede quedar "por asignar": las fuentes no traen criticidad para todas las
--    claves y el equipo de Coordinación la asigna después. Equipos con clave sin criticidad quedan
--    con criticidad vacía y el tablero los cuenta como pendientes.
alter table cat_cnis
  alter column nivel_tecnologico drop not null,
  alter column criticidad drop not null,
  add column clasificacion text,
  add column actualizado_en timestamptz not null default now();

-- 3. Catálogo de CLUES de referencia (todas las unidades del estado, aunque aún no se registren).
--    Sirve para llenar solo los datos al registrar una unidad. Solo lo ven Coordinación y administrador.
create table cat_clues (
  clues text primary key check (clues ~ '^[A-Z0-9]{6,15}$'),
  nombre text not null,
  tipo text,
  categoria text check (categoria in ('centro_salud', 'hospital')),
  nivel_atencion text,
  municipio text,
  oficina_id int references oficinas_regionales(id),
  actualizado_en timestamptz not null default now()
);
alter table cat_clues enable row level security;
create policy leer on cat_clues for select to authenticated using ((select es_central()));
revoke all on cat_clues from anon;
grant select on cat_clues to authenticated;
create trigger cat_clues_bitacora after insert or update on cat_clues
  for each row execute function registrar_bitacora('clues', 'sin_clues');

-- Normaliza el nivel tecnológico como viene en los catálogos (ALTA, MYB, Mediana, Baja…).
create or replace function normalizar_nivel(p text) returns nivel_tec
language plpgsql immutable set search_path = public as $$
declare v text := lower(translate(trim(coalesce(p, '')), 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou'));
begin
  if v = '' then return null; end if;
  if v in ('alta', 'at', 'alta tecnologia') then return 'alta'; end if;
  if v in ('mediana', 'media') then return 'mediana'; end if;
  if v = 'baja' then return 'baja'; end if;
  if v in ('myb', 'mediana_baja', 'mediana/baja', 'mediana y baja', 'emybt') then return 'mediana_baja'; end if;
  raise exception 'Nivel tecnológico inválido: %', p;
end $$;

-- 4. Carga del catálogo CNIS (solo administrador). Agrega claves nuevas y actualiza las existentes;
--    no borra claves. Una criticidad o nivel vacío en el archivo NO borra el que ya estaba asignado.
--    p_filas: [{clave, nombre, tipo_bien, nivel, clasificacion, criticidad}]
create or replace function cargar_catalogo_cnis(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  f jsonb; i int := 0; v_clave text; v_nombre text; v_nivel nivel_tec; v_crit smallint; v_ant cat_cnis;
  nuevas int := 0; actualizadas int := 0; rechazos jsonb := '[]';
begin
  if not es_admin() then raise exception 'Solo el administrador carga catálogos'; end if;
  perform set_config('app.accion', 'importacion', true);
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]')) loop
    i := i + 1;
    v_clave := nullif(trim(f->>'clave'), '');
    v_nombre := nullif(trim(f->>'nombre'), '');
    if v_clave is null or v_clave !~ '^\d{3}\.\d{3}\.\d{4}(\.\d{2})?$' then
      rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Clave CNIS inválida'); continue;
    end if;
    if v_nombre is null then
      rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Falta el nombre'); continue;
    end if;
    begin
      v_nivel := normalizar_nivel(f->>'nivel');
    exception when others then
      rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Nivel tecnológico inválido'); continue;
    end;
    if coalesce(f->>'criticidad', '') !~ '^\s*[123]?\s*$' then
      rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Criticidad inválida (1, 2 o 3)'); continue;
    end if;
    v_crit := nullif(trim(f->>'criticidad'), '')::smallint;
    select * into v_ant from cat_cnis where clave = v_clave;
    if v_ant.clave is null then
      insert into cat_cnis(clave, nombre, tipo_bien, nivel_tecnologico, criticidad, clasificacion)
      values (v_clave, v_nombre, nullif(trim(f->>'tipo_bien'), ''), v_nivel, v_crit, nullif(trim(f->>'clasificacion'), ''));
      nuevas := nuevas + 1;
    else
      update cat_cnis set nombre = v_nombre,
        tipo_bien = coalesce(nullif(trim(f->>'tipo_bien'), ''), tipo_bien),
        nivel_tecnologico = coalesce(v_nivel, nivel_tecnologico),
        criticidad = coalesce(v_crit, criticidad),
        clasificacion = coalesce(nullif(trim(f->>'clasificacion'), ''), clasificacion),
        actualizado_en = now()
      where clave = v_clave
        and (nombre, tipo_bien, nivel_tecnologico, criticidad, clasificacion) is distinct from
            (v_nombre, coalesce(nullif(trim(f->>'tipo_bien'), ''), tipo_bien), coalesce(v_nivel, nivel_tecnologico),
             coalesce(v_crit, criticidad), coalesce(nullif(trim(f->>'clasificacion'), ''), clasificacion));
      if found then actualizadas := actualizadas + 1; end if;
    end if;
  end loop;
  perform set_config('app.accion', '', true);
  return jsonb_build_object('nuevas', nuevas, 'actualizadas', actualizadas, 'rechazos', rechazos);
end $$;

-- 5. Carga de oficinas regionales (solo administrador). Por nombre: crea las nuevas y actualiza
--    cuántos centros de salud y hospitales supervisa cada una. p_filas: [{nombre, centros_salud, hospitales}]
create or replace function cargar_catalogo_regiones(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  f jsonb; i int := 0; v_nombre text; v_cs int; v_h int; v_id int;
  nuevas int := 0; actualizadas int := 0; rechazos jsonb := '[]';
begin
  if not es_admin() then raise exception 'Solo el administrador carga catálogos'; end if;
  perform set_config('app.accion', 'importacion', true);
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]')) loop
    i := i + 1;
    v_nombre := nullif(regexp_replace(trim(f->>'nombre'), '\s+', ' ', 'g'), '');
    if v_nombre is null then rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Falta el nombre'); continue; end if;
    if coalesce(f->>'centros_salud', '') !~ '^\s*\d*\s*$' or coalesce(f->>'hospitales', '') !~ '^\s*\d*\s*$' then
      rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Los totales deben ser números enteros'); continue;
    end if;
    v_cs := nullif(trim(f->>'centros_salud'), '')::int;
    v_h := nullif(trim(f->>'hospitales'), '')::int;
    select id into v_id from oficinas_regionales where lower(nombre) = lower(v_nombre);
    if v_id is null then
      insert into oficinas_regionales(nombre, centros_salud_esperados, hospitales_esperados) values (v_nombre, v_cs, v_h);
      nuevas := nuevas + 1;
    else
      update oficinas_regionales set centros_salud_esperados = coalesce(v_cs, centros_salud_esperados),
        hospitales_esperados = coalesce(v_h, hospitales_esperados)
      where id = v_id and (centros_salud_esperados, hospitales_esperados) is distinct from
        (coalesce(v_cs, centros_salud_esperados), coalesce(v_h, hospitales_esperados));
      if found then actualizadas := actualizadas + 1; end if;
    end if;
  end loop;
  perform set_config('app.accion', '', true);
  return jsonb_build_object('nuevas', nuevas, 'actualizadas', actualizadas, 'rechazos', rechazos);
end $$;

-- 6. Carga del catálogo de CLUES (solo administrador). La región es opcional y se busca por nombre.
--    p_filas: [{clues, nombre, tipo, categoria, nivel_atencion, municipio, region}]
create or replace function cargar_catalogo_clues(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  f jsonb; i int := 0; v_clues text; v_nombre text; v_cat text; v_of int; v_reg text;
  nuevas int := 0; actualizadas int := 0; rechazos jsonb := '[]';
begin
  if not es_admin() then raise exception 'Solo el administrador carga catálogos'; end if;
  perform set_config('app.accion', 'importacion', true);
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]')) loop
    i := i + 1;
    v_clues := upper(regexp_replace(coalesce(f->>'clues', ''), '\s', '', 'g'));
    v_nombre := nullif(trim(f->>'nombre'), '');
    v_cat := lower(translate(trim(coalesce(f->>'categoria', '')), 'ÁÉÍÓÚáéíóú ', 'AEIOUaeiou_'));
    v_cat := case when v_cat = '' then null when v_cat like 'hosp%' then 'hospital'
                  when v_cat like 'centro%' or v_cat in ('cs', 'centro_salud') then 'centro_salud' else 'x' end;
    v_reg := nullif(trim(f->>'region'), '');
    v_of := null;
    if v_clues !~ '^[A-Z0-9]{6,15}$' then rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'CLUES inválida'); continue; end if;
    if v_nombre is null then rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Falta el nombre'); continue; end if;
    if v_cat = 'x' then rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Categoría inválida (centro de salud u hospital)'); continue; end if;
    if v_reg is not null then
      select id into v_of from oficinas_regionales where lower(nombre) = lower(v_reg);
      if v_of is null then rechazos := rechazos || jsonb_build_object('fila', i, 'motivo', 'Oficina regional no registrada'); continue; end if;
    end if;
    if exists (select 1 from cat_clues where clues = v_clues) then
      update cat_clues set nombre = v_nombre,
        tipo = coalesce(nullif(trim(f->>'tipo'), ''), tipo), categoria = coalesce(v_cat, categoria),
        nivel_atencion = coalesce(nullif(trim(f->>'nivel_atencion'), ''), nivel_atencion),
        municipio = coalesce(nullif(trim(f->>'municipio'), ''), municipio),
        oficina_id = coalesce(v_of, oficina_id), actualizado_en = now()
      where clues = v_clues and (nombre, tipo, categoria, nivel_atencion, municipio, oficina_id) is distinct from
        (v_nombre, coalesce(nullif(trim(f->>'tipo'), ''), tipo), coalesce(v_cat, categoria),
         coalesce(nullif(trim(f->>'nivel_atencion'), ''), nivel_atencion), coalesce(nullif(trim(f->>'municipio'), ''), municipio),
         coalesce(v_of, oficina_id));
      if found then actualizadas := actualizadas + 1; end if;
    else
      insert into cat_clues(clues, nombre, tipo, categoria, nivel_atencion, municipio, oficina_id)
      values (v_clues, v_nombre, nullif(trim(f->>'tipo'), ''), v_cat, nullif(trim(f->>'nivel_atencion'), ''),
              nullif(trim(f->>'municipio'), ''), v_of);
      nuevas := nuevas + 1;
    end if;
  end loop;
  perform set_config('app.accion', '', true);
  return jsonb_build_object('nuevas', nuevas, 'actualizadas', actualizadas, 'rechazos', rechazos);
end $$;

-- 7. Tablero estatal. Las vistas respetan los permisos de quien consulta: la unidad ve lo suyo,
--    la oficina regional sus unidades, Coordinación y administrador todo. No incluyen costos.
create view tablero_totales with (security_invoker = true) as
select u.oficina_id, o.nombre as oficina, e.estado, e.nivel_tecnologico, e.criticidad,
       (e.cnis_clave is null) as sin_cnis, count(*)::int as equipos, count(distinct e.clues)::int as unidades
from equipos e join unidades u on u.clues = e.clues join oficinas_regionales o on o.id = u.oficina_id
where e.estado_registro = 'activo'
group by u.oficina_id, o.nombre, e.estado, e.nivel_tecnologico, e.criticidad, (e.cnis_clave is null);

-- Equipo crítico (criticidad 1: soporte de vida) que no está funcionando.
create view tablero_criticos with (security_invoker = true) as
select e.id, e.folio, e.clues, u.nombre as unidad, o.nombre as oficina, e.nombre_original, e.cnis_clave,
       c.nombre as nombre_cnis, e.marca, e.modelo, e.serie, e.num_inventario, e.estado, a.nombre as area
from equipos e join unidades u on u.clues = e.clues join oficinas_regionales o on o.id = u.oficina_id
left join cat_cnis c on c.clave = e.cnis_clave left join areas a on a.id = e.area_id
where e.estado_registro = 'activo' and e.criticidad = 1 and e.estado <> 'funcional';

revoke all on tablero_totales, tablero_criticos from anon;
grant select on tablero_totales, tablero_criticos to authenticated;

revoke execute on function normalizar_nivel, cargar_catalogo_cnis, cargar_catalogo_regiones, cargar_catalogo_clues from public, anon;
grant execute on function cargar_catalogo_cnis, cargar_catalogo_regiones, cargar_catalogo_clues to authenticated;
