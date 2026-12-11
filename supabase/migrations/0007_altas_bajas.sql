-- Altas de equipo nuevo (habilitables por unidad), bajas y reversión.

create or replace function habilitar_altas(p_clues text, p_habilitar boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador'; end if;
  perform set_config('app.accion', 'permiso_altas', true);
  update unidades set puede_dar_altas = p_habilitar where clues = p_clues;
  if not found then raise exception 'La unidad no existe'; end if;
  perform set_config('app.accion', '', true);
end $$;

create or replace function dar_alta_equipo(p_clues text, p_nombre_original text, p_marca text, p_modelo text,
  p_serie text, p_num_inventario text, p_area_id int, p_estado estado_funcional, p_anio smallint)
returns text language plpgsql security definer set search_path = public as $$
declare v_folio text;
begin
  if not es_central() then
    if mi_nivel() is distinct from 'unidad' or p_clues is distinct from mi_clues() then
      raise exception 'No tiene acceso a esa unidad';
    end if;
    if not (select puede_dar_altas from unidades where clues = p_clues) then
      raise exception 'Su unidad no tiene habilitadas las altas';
    end if;
  end if;
  if coalesce(trim(p_nombre_original), '') = '' then raise exception 'Falta el nombre del equipo'; end if;
  perform set_config('app.accion', 'alta', true);
  insert into equipos(clues, nombre_original, marca, modelo, serie, num_inventario, area_id, estado, anio_adquisicion)
  values (p_clues, trim(p_nombre_original), p_marca, p_modelo, p_serie, p_num_inventario, p_area_id, p_estado, p_anio)
  returning folio into v_folio;
  perform set_config('app.accion', '', true);
  return v_folio;
end $$;

create or replace function dar_baja(p_equipo_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador'; end if;
  perform set_config('app.accion', 'baja', true);
  update equipos set estado_registro = 'baja' where id = p_equipo_id and estado_registro = 'activo';
  if not found then raise exception 'El equipo no existe o ya está dado de baja'; end if;
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, despues, clues)
  select auth.uid(), mi_nivel(), 'equipos', p_equipo_id::text, 'baja', 'motivo', jsonb_build_object('motivo', p_motivo), clues
  from equipos where id = p_equipo_id;
  perform set_config('app.accion', '', true);
end $$;

create or replace function revertir_baja(p_equipo_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador'; end if;
  perform set_config('app.accion', 'reversion_baja', true);
  update equipos set estado_registro = 'activo' where id = p_equipo_id and estado_registro = 'baja';
  if not found then raise exception 'El equipo no existe o no está dado de baja'; end if;
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, despues, clues)
  select auth.uid(), mi_nivel(), 'equipos', p_equipo_id::text, 'reversion_baja', 'motivo', jsonb_build_object('motivo', p_motivo), clues
  from equipos where id = p_equipo_id;
  perform set_config('app.accion', '', true);
end $$;

create view equipos_pendientes_cnis with (security_invoker = true) as
  select * from equipos where cnis_clave is null and estado_registro = 'activo' and es_central();

revoke execute on function habilitar_altas, dar_alta_equipo, dar_baja, revertir_baja from anon;
revoke all on equipos_pendientes_cnis from anon;
