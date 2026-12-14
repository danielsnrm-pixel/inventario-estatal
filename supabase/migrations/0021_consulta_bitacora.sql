-- Consulta de la bitácora desde la app. Solo el administrador: la tabla ya solo se le muestra a él (0012);
-- esta función agrega quién hizo cada cambio (nombre y correo del perfil) y el folio del equipo,
-- con filtros y páginas. Para cualquier otro usuario la función responde como si no existiera nada que ver.

create or replace function consultar_bitacora(
  p_desde date default null,
  p_hasta date default null,
  p_tabla text default null,
  p_accion text default null,
  p_clues text default null,
  p_usuario uuid default null,
  p_texto text default null,
  p_limite int default 100,
  p_desplazamiento int default 0
) returns table (
  id bigint, en timestamptz, usuario text, correo text, nivel nivel_usuario, tabla text, registro_id text,
  referencia text, accion text, dato text, antes jsonb, despues jsonb, solicitud_id bigint, clues text, total bigint
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_texto text := nullif(trim(coalesce(p_texto, '')), '');
begin
  if not es_admin() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return query
  with f as (
    select b.*,
           case when b.tabla = 'equipos' then (select e.folio from equipos e where e.id::text = b.registro_id)
                when b.tabla = 'equipo_costos' then (select e.folio from equipos e where e.id::text = b.registro_id)
                when b.tabla = 'perfiles' then (select p2.nombre from perfiles p2 where p2.user_id::text = b.registro_id)
                when b.tabla = 'unidades' then (select u.nombre from unidades u where u.clues = b.registro_id)
           end as ref
    from bitacora b
    where (p_desde is null or b.en >= p_desde::timestamptz)
      and (p_hasta is null or b.en < (p_hasta + 1)::timestamptz)
      and (p_tabla is null or b.tabla = p_tabla)
      and (p_accion is null or b.accion = p_accion)
      and (p_clues is null or b.clues = p_clues)
      and (p_usuario is null or b.user_id = p_usuario)
  ), g as (
    select f.* from f
    where v_texto is null
       or f.registro_id ilike '%' || v_texto || '%'
       or f.ref ilike '%' || v_texto || '%'
       or f.dato ilike '%' || v_texto || '%'
       or f.antes::text ilike '%' || v_texto || '%'
       or f.despues::text ilike '%' || v_texto || '%'
  )
  select g.id, g.en, p.nombre, p.correo, g.nivel, g.tabla, g.registro_id, g.ref, g.accion, g.dato,
         g.antes, g.despues, g.solicitud_id, g.clues, count(*) over ()
  from g left join perfiles p on p.user_id = g.user_id
  order by g.en desc, g.id desc
  limit least(greatest(coalesce(p_limite, 100), 1), 5000) offset greatest(coalesce(p_desplazamiento, 0), 0);
end $$;

-- Lista de quienes aparecen en la bitácora, para el filtro "Usuario".
create or replace function usuarios_en_bitacora()
returns table (user_id uuid, nombre text, correo text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return query
  select p.user_id, p.nombre, p.correo from perfiles p
  where exists (select 1 from bitacora b where b.user_id = p.user_id)
  order by p.nombre;
end $$;

revoke execute on function consultar_bitacora, usuarios_en_bitacora from public, anon;
grant execute on function consultar_bitacora, usuarios_en_bitacora to authenticated;
