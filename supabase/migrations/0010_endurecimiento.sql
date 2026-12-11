-- Endurecimiento tras la revisión: permisos explícitos, funciones no expuestas a anónimos,
-- bajas que cierran préstamos, bitácora completa y políticas más rápidas.

-- 1. Permisos explícitos (no depender de los permisos por defecto del proyecto).
grant usage on schema public to authenticated;
grant select on oficinas_regionales, unidades, cat_cnis, areas, cnis_costos, perfiles, equipos, equipo_costos,
  bitacora, solicitudes_cambio, prestamos, importaciones, equipos_pendientes_cnis to authenticated;
grant insert, update on oficinas_regionales, unidades, cat_cnis, areas, cnis_costos, perfiles, equipos, equipo_costos to authenticated;
grant usage on all sequences in schema public to authenticated;


-- El préstamo solo se consulta para la unidad de quien pregunta (antes aceptaba cualquier CLUES).
create or replace function equipo_prestado_a_mi(p_equipo_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from prestamos where equipo_id = p_equipo_id
                 and clues_destino = mi_clues() and devuelto_en is null) $$;

-- 3. Políticas reescritas: cada función se evalúa una vez por consulta, no por renglón.
drop policy leer on equipos;
create policy leer on equipos for select to authenticated using (
  (select es_central())
  or clues = (select mi_clues())
  or clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina()))
  or (estado_registro = 'activo' and equipo_prestado_a_mi(id)));
drop function en_prestamo_a(bigint, text);

drop policy cambiar on equipos;
create policy cambiar on equipos for update to authenticated
  using ((select es_central()) or clues = (select mi_clues())
         or clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina())))
  with check ((select es_central()) or clues = (select mi_clues())
         or clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina())));

drop policy leer on bitacora;
create policy leer on bitacora for select to authenticated using (
  (select es_central())
  or (clues is not null and (clues = (select mi_clues())
      or clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina())))));

-- 4. Guardia: nadie cambia unidad ni estado del registro por fuera de las funciones;
--    una unidad no modifica equipos dados de baja.
create or replace function equipos_guardia_columnas() returns trigger
language plpgsql set search_path = public as $$
declare k text; v_old jsonb := to_jsonb(old); v_new jsonb := to_jsonb(new);
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.clues is distinct from old.clues or new.estado_registro is distinct from old.estado_registro then
    raise exception 'Use reasignar o dar de baja para cambiar la unidad o el registro';
  end if;
  if es_central() then return new; end if;
  if mi_nivel() is distinct from 'unidad' then
    raise exception 'Su nivel no puede modificar equipos';
  end if;
  if old.estado_registro = 'baja' then raise exception 'El equipo está dado de baja'; end if;
  for k in select jsonb_object_keys(v_new) loop
    if k not in ('area_id', 'estado') and (v_old -> k) is distinct from (v_new -> k) then
      raise exception 'Solo puede cambiar área o estado; para otros datos envíe una solicitud';
    end if;
  end loop;
  return new;
end $$;

-- 5. La baja cierra el préstamo abierto.
create or replace function dar_baja(p_equipo_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador'; end if;
  perform set_config('app.accion', 'devolucion', true);
  update prestamos set devuelto_en = current_date where equipo_id = p_equipo_id and devuelto_en is null;
  perform set_config('app.accion', 'baja', true);
  update equipos set estado_registro = 'baja' where id = p_equipo_id and estado_registro = 'activo';
  if not found then raise exception 'El equipo no existe o ya está dado de baja'; end if;
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, despues, clues)
  select auth.uid(), mi_nivel(), 'equipos', p_equipo_id::text, 'baja', 'motivo', jsonb_build_object('motivo', p_motivo), clues
  from equipos where id = p_equipo_id;
  perform set_config('app.accion', '', true);
end $$;

-- 6. Una solicitud vieja no pisa cambios posteriores.
create or replace function resolver_solicitud(p_id bigint, p_autorizar boolean, p_comentario text)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_cambio; e equipos;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador autorizan cambios'; end if;
  select * into s from solicitudes_cambio where id = p_id for update;
  if s.id is null then raise exception 'La solicitud no existe'; end if;
  if s.estado <> 'pendiente' then raise exception 'La solicitud ya fue resuelta'; end if;
  if p_autorizar then
    select * into e from equipos where id = s.equipo_id for update;
    if e.estado_registro <> 'activo' or e.clues <> s.clues
       or (to_jsonb(e) ->> s.campo) is distinct from s.valor_actual then
      raise exception 'El equipo cambió desde que se hizo la solicitud; recházela y pida una nueva';
    end if;
  end if;
  perform set_config('app.accion', 'cambio_autorizado', true);
  perform set_config('app.solicitud_id', p_id::text, true);
  update solicitudes_cambio
     set estado = case when p_autorizar then 'autorizada' else 'rechazada' end,
         resuelta_por = auth.uid(), resuelta_en = now(), comentario = p_comentario
   where id = p_id;
  if p_autorizar then
    execute format('update equipos set %I = $1::%s where id = $2', s.campo,
                   case when s.campo = 'anio_adquisicion' then 'smallint' else 'text' end)
      using s.valor_nuevo, s.equipo_id;
  end if;
  perform set_config('app.accion', '', true);
  perform set_config('app.solicitud_id', '', true);
end $$;

-- 7. Bitácora también para usuarios, catálogos y costos de referencia (solo la ve central).
drop trigger unidades_bitacora on unidades;
create trigger unidades_bitacora after insert or update on unidades
  for each row execute function registrar_bitacora('clues', 'con_clues');
create trigger perfiles_bitacora after insert or update on perfiles
  for each row execute function registrar_bitacora('user_id', 'sin_clues');
create trigger cat_cnis_bitacora after insert or update on cat_cnis
  for each row execute function registrar_bitacora('clave', 'sin_clues');
create trigger cnis_costos_bitacora after insert or update on cnis_costos
  for each row execute function registrar_bitacora('clave', 'sin_clues');
create trigger areas_bitacora after insert or update on areas
  for each row execute function registrar_bitacora('id', 'sin_clues');
create trigger oficinas_bitacora after insert or update on oficinas_regionales
  for each row execute function registrar_bitacora('id', 'sin_clues');

-- 2. Al final: ninguna función se ejecuta sin sesión; solo usuarios con sesión llaman las RPC.
--    (El permiso por defecto a PUBLIC solo se retira de forma global, sin IN SCHEMA.)
revoke execute on all functions in schema public from public, anon;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
grant execute on all functions in schema public to authenticated;
