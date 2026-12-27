-- v1.14.0 (Daniel, 22 dic 2026, punto 2 de la lista): cada equipo a sustituir enlazado con su petición, su
-- dictamen y su proyecto. El enlace es el propio equipo: no se guarda dos veces.
--   petición  necesidades_equipo.equipo_id      dictamen  solicitudes_baja.equipo_id
--   proyecto  proyecto_equipos.equipo_id
-- La ampliación y la nueva tecnología no tienen un equipo del inventario: su proyecto se guarda en la petición.

alter table necesidades_equipo add column proyecto_id bigint references proyectos_sustitucion(id),
  add constraint proyecto_de_sustitucion_va_por_equipo check (tipo <> 'sustitucion' or proyecto_id is null);
create index necesidades_equipo_proyecto_idx on necesidades_equipo(proyecto_id);
select ocultar_columnas('necesidades_equipo', array['solicitada_por']);

-- La unidad y la región también ven el proyecto que atiende una ampliación o nueva tecnología suya.
drop policy leer on proyectos_sustitucion;
create policy leer on proyectos_sustitucion for select to authenticated using (
  (select es_central())
  or exists (select 1 from proyecto_equipos pe where pe.proyecto_id = proyectos_sustitucion.id and puede_ver_equipo(pe.equipo_id))
  or exists (select 1 from necesidades_equipo n where n.proyecto_id = proyectos_sustitucion.id and puede_ver_clues(n.clues)));

-- Pone una petición aprobada en un proyecto (o la quita, con p_proyecto_id nulo). Solo Coordinación.
create or replace function proyecto_de_necesidad(p_id bigint, p_proyecto_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare n necesidades_equipo; p proyectos_sustitucion; v_actual bigint;
begin
  perform exigir_central_proyectos();
  select * into n from necesidades_equipo where id = p_id for update;
  if n.id is null then raise exception 'La petición no existe'; end if;
  if p_proyecto_id is not null and n.estado <> 'aprobada' then
    raise exception 'Primero apruebe la petición; después se agrega a un proyecto';
  end if;
  if n.tipo = 'sustitucion' then
    select proyecto_id into v_actual from proyecto_equipos where equipo_id = n.equipo_id;
    if p_proyecto_id is not null then
      perform agregar_equipo_proyecto(p_proyecto_id, n.equipo_id);
    elsif v_actual is not null then
      perform quitar_equipo_proyecto(v_actual, n.equipo_id);
    end if;
    return;
  end if;
  if p_proyecto_id is not null then
    select * into p from proyectos_sustitucion where id = p_proyecto_id;
    if p.id is null then raise exception 'El proyecto no existe'; end if;
    if p.estado in ('concluido', 'cancelado') then raise exception 'El proyecto está concluido o cancelado'; end if;
  end if;
  update necesidades_equipo set proyecto_id = p_proyecto_id, actualizada_en = now() where id = n.id;
  update proyectos_sustitucion set actualizado_en = now() where id in (p_proyecto_id, n.proyecto_id);
end $$;
revoke execute on function proyecto_de_necesidad from public, anon;
grant execute on function proyecto_de_necesidad to authenticated;

-- Una petición cancelada deja de contar en su proyecto (ampliación y nueva tecnología). En la sustitución el
-- equipo se queda en el proyecto: ahí lo puso Coordinación y ella decide si lo quita.
create or replace function necesidad_sale_del_proyecto() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.estado = 'cancelada' then new.proyecto_id := null; end if;
  return new;
end $$;
create trigger necesidad_sale_del_proyecto before update of estado on necesidades_equipo
  for each row execute function necesidad_sale_del_proyecto();
revoke execute on function necesidad_sale_del_proyecto from public, anon, authenticated;

-- Un renglón por equipo a sustituir (con petición viva o en un proyecto vigente) con sus tres partes.
-- security_invoker: cada quien ve solo lo que ya podía ver. El dictamen es el más reciente del equipo.
create view seguimiento_sustitucion with (security_invoker = true) as
select e.id as equipo_id, e.folio, e.clues, e.nombre_original, e.marca, e.modelo, e.serie, e.num_inventario,
       e.estado as estado_equipo, e.estado_registro,
       n.id as necesidad_id, n.folio as necesidad_folio, n.estado as necesidad_estado, n.equipo_requerido,
       n.solicitada_en as necesidad_en,
       b.id as baja_id, b.folio as baja_folio, b.estado as baja_estado, b.solicitada_en as baja_en,
       p.id as proyecto_id, p.folio as proyecto_folio, p.nombre as proyecto_nombre, p.estado as proyecto_estado, p.ejercicio
from equipos e
left join necesidades_equipo n on n.equipo_id = e.id and n.estado not in ('no_aprobada', 'cancelada')
left join lateral (select sb.id, sb.folio, sb.estado, sb.solicitada_en from solicitudes_baja sb
                   where sb.equipo_id = e.id order by sb.solicitada_en desc, sb.id desc limit 1) b on true
left join (proyecto_equipos pe join proyectos_sustitucion p on p.id = pe.proyecto_id and p.estado <> 'cancelado')
  on pe.equipo_id = e.id
where n.id is not null or p.id is not null;
revoke all on seguimiento_sustitucion from anon;
revoke insert, update, delete, truncate on seguimiento_sustitucion from authenticated;
grant select on seguimiento_sustitucion to authenticated;
