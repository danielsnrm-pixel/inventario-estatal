-- v1.1: visitas de validación con muestra definida.
-- Además de la muestra aleatoria (sorteo ponderado sobre todo el inventario de la unidad), Coordinación
-- puede definir la muestra con criterios: área, tipo de equipo (clave CNIS), nivel tecnológico,
-- clasificación del catálogo CNIS (imagenología, radioterapia, quirófano…) y criticidad.
-- Los criterios se combinan (deben cumplirse todos) y el porcentaje se aplica a los equipos que los cumplen:
-- 100 % valida todo el grupo.
alter table visitas_validacion
  add column tipo_muestra text not null default 'aleatoria' check (tipo_muestra in ('aleatoria', 'definida')),
  add column criterios jsonb,
  add constraint visita_criterios check ((tipo_muestra = 'aleatoria') = (criterios is null));

-- Equipos activos de la unidad que cumplen los criterios (sin criterios: todos los activos).
create or replace function equipos_por_criterio(p_clues text, p_criterios jsonb)
returns setof equipos language plpgsql stable security definer set search_path = public as $$
declare k text;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador planean visitas'; end if;
  if p_criterios is not null then
    if jsonb_typeof(p_criterios) <> 'object' then raise exception 'Criterios inválidos'; end if;
    for k in select jsonb_object_keys(p_criterios) loop
      if k not in ('area_id', 'cnis_clave', 'nivel_tecnologico', 'clasificacion', 'criticidad') then
        raise exception 'Criterio desconocido: %', k;
      end if;
    end loop;
  end if;
  return query
  select e.* from equipos e left join cat_cnis c on c.clave = e.cnis_clave
  where e.clues = p_clues and e.estado_registro = 'activo'
    and (p_criterios->>'area_id' is null or e.area_id = (p_criterios->>'area_id')::int)
    and (p_criterios->>'cnis_clave' is null or e.cnis_clave = p_criterios->>'cnis_clave')
    and (p_criterios->>'nivel_tecnologico' is null or e.nivel_tecnologico::text = p_criterios->>'nivel_tecnologico')
    and (p_criterios->>'clasificacion' is null or c.clasificacion = p_criterios->>'clasificacion')
    and (p_criterios->>'criticidad' is null or e.criticidad = (p_criterios->>'criticidad')::smallint);
end $$;

-- Cuántos equipos cumplen los criterios, para mostrarlo antes de crear la visita.
create or replace function contar_muestra(p_clues text, p_criterios jsonb) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from equipos_por_criterio(p_clues, p_criterios) $$;

drop function crear_visita(text, date, numeric);
create or replace function crear_visita(p_clues text, p_fecha date, p_porcentaje numeric, p_criterios jsonb default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_total int; v_n int;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador planean visitas'; end if;
  if p_porcentaje is null or p_porcentaje <= 0 or p_porcentaje > 100 then raise exception 'El porcentaje debe estar entre 1 y 100'; end if;
  -- Criterios vacíos ({} o valores en blanco) equivalen a muestra aleatoria.
  select nullif(jsonb_strip_nulls(jsonb_object_agg(key, value)), '{}'::jsonb) into p_criterios
  from jsonb_each(coalesce(p_criterios, '{}'::jsonb)) where value not in ('""'::jsonb, 'null'::jsonb);
  if exists (select 1 from visitas_validacion where clues = p_clues and estado = 'en_curso') then
    raise exception 'La unidad ya tiene una visita en curso';
  end if;
  select count(*) into v_total from equipos_por_criterio(p_clues, p_criterios);
  if v_total = 0 then
    raise exception '%', case when p_criterios is null then 'La unidad no tiene equipos activos'
      else 'Ningún equipo activo de la unidad cumple esos criterios' end;
  end if;
  v_n := ceil(v_total * p_porcentaje / 100.0);
  insert into visitas_validacion(clues, fecha, porcentaje, creada_por, creada_por_nombre, tipo_muestra, criterios)
  values (p_clues, coalesce(p_fecha, current_date), p_porcentaje, auth.uid(), mi_nombre(),
          case when p_criterios is null then 'aleatoria' else 'definida' end, p_criterios)
  returning id into v_id;
  -- Muestreo ponderado sin reemplazo (Efraimidis–Spirakis): orden por random()^(1/peso).
  insert into visita_equipos(visita_id, equipo_id, estado_registrado, area_registrada)
  select v_id, e.id, e.estado, e.area_id
  from equipos_por_criterio(p_clues, p_criterios) e left join equipo_costos c on c.equipo_id = e.id
  left join cnis_costos cc on cc.clave = e.cnis_clave
  order by power(random(), 1.0 / peso_validacion(e.criticidad, e.nivel_tecnologico, coalesce(c.costo, cc.costo_referencia))) desc
  limit v_n;
  return v_id;
end $$;

revoke execute on function equipos_por_criterio, contar_muestra, crear_visita from public, anon;
grant execute on function equipos_por_criterio, contar_muestra, crear_visita to authenticated;
