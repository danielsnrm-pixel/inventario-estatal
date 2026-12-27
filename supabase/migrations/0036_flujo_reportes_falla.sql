-- Flujo de los reportes de falla (propuesta aprobada por Daniel, 26 dic 2026):
--   unidad reporta → la oficina regional revisa primero (atiende, envía o devuelve) → el departamento que recibe
--   (Supervisión) turna a quien resuelve → se resuelve con diagnóstico y acciones → la unidad confirma que ya funciona.
--   * Se reporta todo el equipo médico, ya no solo el de alta tecnología.
--   * El riesgo alto avisa a la región y a Supervisión a la vez, sin esperar la revisión regional.
--   * Atrasado = sin movimiento de la región o la Coordinación en 3 días (riesgo alto) o 10 (los demás).
--     Los que esperan refacción no cuentan como atrasados.
-- "estado" se conserva igual (indicadores y expediente dependen de él); "etapa" dice quién tiene el reporte.

alter table reportes_falla
  add column etapa text not null default 'region' check (etapa in ('region', 'unidad', 'coordinacion', 'confirmar', 'cerrado')),
  add column etapa_regreso text check (etapa_regreso in ('region', 'coordinacion')),
  add column falla_desde date,
  add column quien_reporta text,
  add column contacto text,
  add column espera_refaccion boolean not null default false,
  add column salida text check (salida in ('reparado', 'baja', 'proyecto')),
  add column atendido_en timestamptz not null default now();
-- Lo que ya existía lo venía trabajando la Coordinación.
update reportes_falla set etapa = case when estado = 'resuelto' then 'cerrado' else 'coordinacion' end,
  salida = case when estado = 'resuelto' then 'reparado' end, atendido_en = actualizado_en;
select ocultar_columnas('reportes_falla', array['reportado_por']);

-- El departamento que recibe, solo si tiene a alguien; si no, los avisos van a toda la Coordinación.
create or replace function departamento_receptor() returns int
language sql stable security definer set search_path = public as $$
  select d.id from departamentos d where d.funcion = 'recibe' and d.activo
    and exists (select 1 from perfiles p where p.departamento_id = d.id and p.activo) $$;

-- Quién puede trabajar un reporte: Coordinación siempre; la región mientras lo tenga ella.
create or replace function puede_atender_falla(r reportes_falla) returns boolean
language sql stable security definer set search_path = public as $$
  select puede_atender_fallas() or (mi_nivel() = 'oficina_regional' and r.etapa = 'region' and puede_ver_clues(r.clues)) $$;

-- Avisos ------------------------------------------------------------------------------------------
alter table avisos drop constraint avisos_tipo_check;
alter table avisos add constraint avisos_tipo_check check (tipo in
  ('falla_riesgo_alto', 'alerta_sanitaria', 'falla_turnada', 'falla_nueva', 'falla_devuelta', 'falla_por_confirmar'));

create or replace function aviso_es_para_mi(p_tipo text, p_clues text, p_departamento_id int) returns boolean
language sql stable security definer set search_path = public as $$
  select puede_ver_clues(p_clues) and case mi_nivel()
    when 'unidad' then p_tipo in ('alerta_sanitaria', 'falla_devuelta', 'falla_por_confirmar')
    when 'oficina_regional' then p_tipo in ('alerta_sanitaria', 'falla_riesgo_alto', 'falla_nueva')
    when 'coordinacion' then p_tipo in ('alerta_sanitaria', 'falla_riesgo_alto', 'falla_turnada')
      and (p_departamento_id is null or mi_departamento() is null or p_departamento_id = mi_departamento())
    when 'admin' then p_tipo in ('alerta_sanitaria', 'falla_riesgo_alto', 'falla_turnada')
    else false end $$;

-- Aviso del paso en que quedó el reporte: reemplaza al del paso anterior (el de riesgo alto se conserva).
create or replace function avisar_falla(p_reporte_id bigint, p_tipo text, p_titulo text, p_detalle text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r reportes_falla; e equipos;
begin
  select * into r from reportes_falla where id = p_reporte_id;
  select * into e from equipos where id = r.equipo_id;
  delete from avisos_leidos where aviso_id in (select id from avisos where referencia = r.folio and tipo in ('falla_turnada', 'falla_nueva', 'falla_devuelta', 'falla_por_confirmar'));
  delete from avisos where referencia = r.folio and tipo in ('falla_turnada', 'falla_nueva', 'falla_devuelta', 'falla_por_confirmar');
  if p_tipo is null then return; end if;
  insert into avisos(tipo, clues, equipo_id, referencia, titulo, detalle, departamento_id)
  values (p_tipo, r.clues, r.equipo_id, r.folio, p_titulo || ': ' || e.folio || ' · ' || e.nombre_original,
    (select nombre from unidades where clues = r.clues) || '. ' || coalesce(nullif(trim(p_detalle), ''), r.descripcion),
    case when p_tipo = 'falla_turnada' then r.departamento_id end);
end $$;

create or replace function aviso_falla_alta(r reportes_falla) returns void
language plpgsql security definer set search_path = public as $$
declare e equipos;
begin
  select * into e from equipos where id = r.equipo_id;
  insert into avisos(tipo, clues, equipo_id, referencia, titulo, detalle, departamento_id)
  values ('falla_riesgo_alto', r.clues, r.equipo_id, r.folio,
    'Falla de riesgo alto: ' || e.folio || ' · ' || e.nombre_original,
    (select nombre from unidades where clues = r.clues) || '. ' || r.descripcion
      || case when r.fuera_servicio then ' (fuera de servicio)' else '' end, coalesce(r.departamento_id, departamento_receptor()));
end $$;

create or replace function nota_de_falla(p_reporte_id bigint, p_texto text) returns void
language sql security definer set search_path = public as $$
  insert into reportes_falla_notas(reporte_id, texto, autor, autor_nombre, nivel)
  values (p_reporte_id, trim(p_texto), auth.uid(), mi_nombre(), mi_nivel()) $$;

-- 1. La unidad reporta -----------------------------------------------------------------------------
drop function reportar_falla(bigint, text, boolean);
create function reportar_falla(p_equipo_id bigint, p_descripcion text, p_fuera_servicio boolean,
  p_desde date default null, p_quien_reporta text default null, p_contacto text default null)
returns text language plpgsql security definer set search_path = public set timezone to 'America/Mexico_City' as $$
declare e equipos; r reportes_falla; v_directo boolean;
begin
  select * into e from equipos where id = p_equipo_id and estado_registro = 'activo';
  if e.id is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not (puede_atender_fallas() or (mi_nivel() = 'unidad' and e.clues = mi_clues())) then
    raise exception 'Solo la unidad dueña del equipo o Coordinación reportan fallas';
  end if;
  if coalesce(trim(p_descripcion), '') = '' then raise exception 'Escriba qué falla presenta'; end if;
  if p_desde > current_date then raise exception 'La fecha de la falla no puede ser futura'; end if;
  if exists (select 1 from reportes_falla where equipo_id = p_equipo_id and estado <> 'resuelto') then
    raise exception 'Este equipo ya tiene un reporte abierto; agregue una nota a ese reporte';
  end if;
  -- Lo que reporta la propia Coordinación no espera la revisión regional.
  v_directo := es_central();
  insert into reportes_falla(equipo_id, clues, descripcion, fuera_servicio, reportado_por, reportado_por_nombre,
    falla_desde, quien_reporta, contacto, etapa, departamento_id)
  values (p_equipo_id, e.clues, trim(p_descripcion), coalesce(p_fuera_servicio, false), auth.uid(), mi_nombre(),
    p_desde, nullif(trim(p_quien_reporta), ''), nullif(trim(p_contacto), ''),
    case when v_directo then 'coordinacion' else 'region' end, case when v_directo then departamento_receptor() end)
  returning * into r;
  -- El de riesgo alto ya avisó a la región y a la Coordinación.
  if r.riesgo <> 'alto' then
    if v_directo then perform avisar_falla(r.id, 'falla_turnada', 'Reporte nuevo');
    else perform avisar_falla(r.id, 'falla_nueva', 'Reporte por revisar'); end if;
  end if;
  return r.folio;
end $$;

-- 2. La región revisa ------------------------------------------------------------------------------
create or replace function revisar_falla(p_reporte_id bigint, p_accion text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if r.etapa <> 'region' or not puede_atender_falla(r) then raise exception 'Este reporte no está en revisión de su oficina regional'; end if;
  if p_accion is null or p_accion not in ('atender', 'enviar', 'devolver') then raise exception 'Acción no válida'; end if;
  if p_accion <> 'atender' and coalesce(trim(p_nota), '') = '' then
    raise exception 'Escriba una nota para que quien lo recibe sepa qué hacer';
  end if;
  if p_accion = 'atender' then
    update reportes_falla set estado = 'en_atencion', actualizado_en = now(), atendido_en = now() where id = r.id;
    perform nota_de_falla(r.id, 'Lo atiende la oficina regional' || coalesce('. ' || nullif(trim(p_nota), ''), ''));
    perform avisar_falla(r.id, null, null);
  elsif p_accion = 'enviar' then
    update reportes_falla set etapa = 'coordinacion', departamento_id = departamento_receptor(), espera_refaccion = false,
      actualizado_en = now(), atendido_en = now() where id = r.id;
    perform nota_de_falla(r.id, 'Enviado a la Coordinación. ' || trim(p_nota));
    perform avisar_falla(r.id, 'falla_turnada', 'Reporte enviado por la región', p_nota);
  else
    update reportes_falla set etapa = 'unidad', actualizado_en = now(), atendido_en = now() where id = r.id;
    perform nota_de_falla(r.id, 'Devuelto a la unidad: falta información. ' || trim(p_nota));
    perform avisar_falla(r.id, 'falla_devuelta', 'Falta información en su reporte', p_nota);
  end if;
end $$;

create or replace function nota_falla(p_reporte_id bigint, p_texto text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla; v_unidad boolean;
begin
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  v_unidad := coalesce(mi_nivel() = 'unidad' and r.clues = mi_clues(), false);
  if not (v_unidad or puede_atender_falla(r)) then
    raise exception 'Solo la unidad del reporte y quien lo atiende agregan notas';
  end if;
  if r.estado = 'resuelto' then raise exception 'El reporte ya está resuelto'; end if;
  perform nota_de_falla(r.id, p_texto);
  -- La nota de la unidad no cuenta como atención; si le faltaba información, el reporte regresa a la región.
  update reportes_falla set actualizado_en = now(), atendido_en = case when v_unidad and r.etapa <> 'unidad' then atendido_en else now() end,
    etapa = case when v_unidad and r.etapa = 'unidad' then 'region' else etapa end where id = r.id;
  if v_unidad and r.etapa = 'unidad' then perform avisar_falla(r.id, 'falla_nueva', 'La unidad completó su reporte', p_texto); end if;
end $$;

-- 3. Coordinación turna ----------------------------------------------------------------------------
create or replace function turnar_falla(p_reporte_id bigint, p_departamento_id int)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla; v_nombre text;
begin
  if not puede_atender_fallas() then raise exception 'Solo Coordinación turna un reporte'; end if;
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if r.estado = 'resuelto' then raise exception 'El reporte ya está resuelto'; end if;
  if p_departamento_id is not distinct from r.departamento_id and r.etapa = 'coordinacion' then return; end if;
  if p_departamento_id is not null then
    select nombre into v_nombre from departamentos where id = p_departamento_id and activo and funcion <> 'consulta';
    if v_nombre is null then raise exception 'El departamento no existe, está desactivado o es de solo consulta'; end if;
  end if;
  update reportes_falla set departamento_id = p_departamento_id, etapa = 'coordinacion', actualizado_en = now(), atendido_en = now() where id = r.id;
  perform nota_de_falla(r.id, coalesce('Turnado a ' || v_nombre, 'Regresado a la Coordinación, sin departamento'));
  update avisos set departamento_id = p_departamento_id where referencia = r.folio and tipo = 'falla_riesgo_alto';
  perform avisar_falla(r.id, 'falla_turnada', coalesce('Reporte turnado a ' || v_nombre, 'Reporte sin departamento'));
end $$;

-- 4. Seguimiento y cierre --------------------------------------------------------------------------
drop function seguimiento_falla(bigint, estado_falla, text, text);
create function seguimiento_falla(p_reporte_id bigint, p_estado estado_falla, p_proveedor text, p_nota text, p_espera_refaccion boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if not puede_atender_falla(r) then raise exception 'Solo quien atiende el reporte cambia su estado'; end if;
  if p_estado = 'resuelto' and coalesce(trim(p_nota), '') = '' then
    raise exception 'Para cerrar el reporte escriba cómo se resolvió';
  end if;
  if p_estado <> 'resuelto' and r.estado = 'resuelto' and exists (select 1 from reportes_falla
      where equipo_id = r.equipo_id and estado <> 'resuelto' and id <> r.id) then
    raise exception 'El equipo ya tiene otro reporte abierto';
  end if;
  update reportes_falla set estado = p_estado, proveedor = nullif(trim(p_proveedor), ''), actualizado_en = now(), atendido_en = now(),
    resuelto_en = case when p_estado = 'resuelto' then coalesce(r.resuelto_en, now()) end,
    espera_refaccion = p_estado <> 'resuelto' and coalesce(p_espera_refaccion, r.espera_refaccion),
    etapa = case when p_estado = 'resuelto' and r.estado <> 'resuelto' then 'confirmar'
                 when p_estado <> 'resuelto' and r.estado = 'resuelto' then coalesce(r.etapa_regreso, 'coordinacion') else r.etapa end,
    etapa_regreso = case when p_estado = 'resuelto' and r.estado <> 'resuelto' then case when r.etapa = 'region' then 'region' else 'coordinacion' end else r.etapa_regreso end,
    salida = case when p_estado = 'resuelto' then coalesce(r.salida, 'reparado') end
  where id = p_reporte_id;
  if coalesce(trim(p_nota), '') <> '' then perform nota_de_falla(r.id, p_nota); end if;
  if p_estado = 'resuelto' and r.estado <> 'resuelto' then perform avisar_falla(r.id, 'falla_por_confirmar', '¿Ya funciona?', p_nota); end if;
end $$;

-- Resolver: el servicio queda en el expediente del equipo y la unidad confirma.
create or replace function resolver_falla(p_reporte_id bigint, p_datos jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare r reportes_falla; v_servicio text;
begin
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if not puede_atender_falla(r) then raise exception 'Solo quien atiende el reporte lo resuelve'; end if;
  if r.estado = 'resuelto' then raise exception 'El reporte ya está resuelto'; end if;
  if coalesce(trim(p_datos->>'diagnostico'), '') = '' or coalesce(trim(p_datos->>'acciones'), '') = '' then
    raise exception 'Escriba el diagnóstico y las acciones realizadas';
  end if;
  if coalesce(p_datos->>'estado_final', '') not in ('operativo', 'con_observaciones') then
    raise exception 'Solo se resuelve un reporte cuando el equipo ya funciona';
  end if;
  v_servicio := registrar_servicio(r.equipo_id, jsonb_build_object('tipo', 'correctivo', 'realizado_por', p_datos->>'realizado_por',
    'proveedor', coalesce(nullif(trim(p_datos->>'proveedor'), ''), r.proveedor), 'orden_servicio', p_datos->>'orden_servicio',
    'diagnostico', p_datos->>'diagnostico', 'acciones', p_datos->>'acciones', 'refacciones', p_datos->>'refacciones',
    'estado_final', p_datos->>'estado_final', 'reporte_falla_id', r.id));
  perform seguimiento_falla(r.id, 'resuelto', coalesce(nullif(trim(p_datos->>'proveedor'), ''), r.proveedor),
    'Resuelto (' || v_servicio || '). Diagnóstico: ' || trim(p_datos->>'diagnostico') || '. Acciones: ' || trim(p_datos->>'acciones'));
  return v_servicio;
end $$;

-- El equipo ya no conviene repararlo: el reporte termina en el proceso de baja o en un proyecto de sustitución.
create or replace function falla_sin_reparacion(p_reporte_id bigint, p_proyecto_id bigint, p_motivo text)
returns text language plpgsql security definer set search_path = public as $$
declare r reportes_falla; v_folio text;
begin
  if not puede_atender_fallas() then raise exception 'Solo Coordinación decide la baja o la sustitución'; end if;
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if r.estado = 'resuelto' then raise exception 'El reporte ya está resuelto'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escriba por qué no conviene repararlo'; end if;
  if p_proyecto_id is not null then
    perform agregar_equipo_proyecto(p_proyecto_id, r.equipo_id);
    select folio into v_folio from proyectos_sustitucion where id = p_proyecto_id;
  else
    -- Si la baja ya estaba en proceso, el reporte se liga a esa.
    select folio into v_folio from solicitudes_baja where equipo_id = r.equipo_id and estado in ('solicitada', 'en_dictamen', 'en_revision');
    if v_folio is null then v_folio := solicitar_baja(r.equipo_id, r.folio || ': ' || trim(p_motivo)); end if;
  end if;
  update reportes_falla set estado = 'resuelto', etapa = 'cerrado', etapa_regreso = 'coordinacion', resuelto_en = now(), actualizado_en = now(), atendido_en = now(),
    espera_refaccion = false, salida = case when p_proyecto_id is null then 'baja' else 'proyecto' end where id = r.id;
  perform nota_de_falla(r.id, case when p_proyecto_id is null then 'Pasa a proceso de baja ' else 'Pasa al proyecto de sustitución ' end || v_folio || '. ' || trim(p_motivo));
  perform avisar_falla(r.id, null, null);
  return v_folio;
end $$;

-- 5. La unidad confirma ----------------------------------------------------------------------------
create or replace function confirmar_falla(p_reporte_id bigint, p_funciona boolean, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if not (puede_atender_fallas() or coalesce(mi_nivel() = 'unidad' and r.clues = mi_clues(), false)) then
    raise exception 'Solo la unidad del reporte confirma si ya funciona';
  end if;
  if r.etapa <> 'confirmar' then raise exception 'Este reporte no está por confirmar'; end if;
  if p_funciona is null then raise exception 'Indique si el equipo ya funciona'; end if;
  if p_funciona then
    update reportes_falla set etapa = 'cerrado', actualizado_en = now() where id = r.id;
    perform nota_de_falla(r.id, 'Se confirmó que ya funciona' || coalesce('. ' || nullif(trim(p_nota), ''), ''));
    perform avisar_falla(r.id, null, null);
    return;
  end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escriba qué sigue fallando'; end if;
  if exists (select 1 from reportes_falla where equipo_id = r.equipo_id and estado <> 'resuelto' and id <> r.id) then
    raise exception 'El equipo ya tiene otro reporte abierto';
  end if;
  update reportes_falla set estado = 'en_atencion', etapa = coalesce(r.etapa_regreso, 'coordinacion'), resuelto_en = null, salida = null,
    actualizado_en = now(), atendido_en = now() where id = r.id;
  perform nota_de_falla(r.id, 'Sigue fallando. ' || trim(p_nota));
  perform avisar_falla(r.id, case when r.etapa_regreso = 'region' then 'falla_nueva' else 'falla_turnada' end, 'Sigue fallando', p_nota);
end $$;

-- Un departamento de solo consulta tampoco ajusta el riesgo.
create or replace function ajustar_riesgo_falla(p_reporte_id bigint, p_riesgo text, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare r reportes_falla;
begin
  if not puede_atender_fallas() then raise exception 'Solo Coordinación o administrador ajustan el riesgo'; end if;
  select * into r from reportes_falla where id = p_reporte_id for update;
  if r.id is null then raise exception 'El reporte no existe'; end if;
  if p_riesgo is null or p_riesgo not in ('alto', 'medio', 'bajo') then raise exception 'Riesgo no válido'; end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escriba por qué cambia el riesgo'; end if;
  if p_riesgo = r.riesgo then return; end if;
  update reportes_falla set riesgo = p_riesgo, actualizado_en = now(), atendido_en = now() where id = r.id;
  perform nota_de_falla(r.id, 'Riesgo ' || r.riesgo || ' → ' || p_riesgo || ': ' || trim(p_nota));
end $$;

-- 6. Atrasos: cada quien los de su alcance; "me_toca" son los que le corresponde mover o vigilar.
create view fallas_atrasadas with (security_invoker = true) as
select r.id, r.folio, r.clues, r.equipo_id, r.riesgo, r.etapa, r.departamento_id,
  floor(extract(epoch from now() - r.atendido_en) / 86400)::int as dias_sin_movimiento,
  coalesce(case mi_nivel()
    when 'oficina_regional' then r.etapa = 'region'
    when 'admin' then true
    when 'coordinacion' then case coalesce((select d.funcion from departamentos d where d.id = mi_departamento()), 'recibe')
      when 'recibe' then true when 'consulta' then r.riesgo = 'alto' else r.departamento_id = mi_departamento() end
    else false end, false) as me_toca
from reportes_falla r
where r.estado <> 'resuelto' and r.etapa in ('region', 'coordinacion') and not r.espera_refaccion
  and r.atendido_en < now() - case when r.riesgo = 'alto' then interval '3 days' else interval '10 days' end;
revoke all on fallas_atrasadas from anon;
grant select on fallas_atrasadas to authenticated;

revoke execute on function departamento_receptor, puede_atender_falla, avisar_falla, aviso_falla_alta, nota_de_falla, reportar_falla, revisar_falla,
  nota_falla, turnar_falla, seguimiento_falla, resolver_falla, falla_sin_reparacion, confirmar_falla, ajustar_riesgo_falla from public, anon;
revoke execute on function avisar_falla, nota_de_falla, aviso_falla_alta, departamento_receptor, puede_atender_falla from authenticated;
grant execute on function reportar_falla, revisar_falla, nota_falla, turnar_falla, seguimiento_falla, resolver_falla, falla_sin_reparacion,
  confirmar_falla, ajustar_riesgo_falla to authenticated;
