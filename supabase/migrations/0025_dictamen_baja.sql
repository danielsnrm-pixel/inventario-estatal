-- v1.6.0 (Daniel, 15 dic 2026): proceso de baja desde la pestaña Bajas para todos los niveles.
-- 1. La unidad dueña también elabora el dictamen (formato B por formulario) o sube el que expidió un proveedor.
--    Lo envía a revisión quien lo elaboró; solo Coordinación autoriza, rechaza o regresa.
-- 2. Archivos (dictamen del proveedor y fotos de evidencia): carpeta privada "bajas/<solicitud>/…".
--    Suben la unidad dueña, su regional y Coordinación mientras la solicitud está abierta; los ve quien ve la solicitud.
-- 3. La unidad ya no cancela directo: pide la cancelación, y la confirma su regional o Coordinación.

alter table solicitudes_baja
  add column archivo_dictamen text,
  add column archivo_nombre text,
  add column cancelacion_pedida_en timestamptz,
  add column cancelacion_motivo text,
  add column cancelacion_pedida_por_nombre text;
-- Lectura por columna (0022): las columnas nuevas se vuelven a habilitar.
select ocultar_columnas('solicitudes_baja', array['solicitada_por']);

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('bajas', 'bajas', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy bajas_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'bajas' and exists (select 1 from solicitudes_baja s
    where s.id::text = (storage.foldername(name))[1] and s.estado in ('solicitada', 'en_dictamen') and puede_prestar(s.clues)));
create policy bajas_ver on storage.objects for select to authenticated
  using (bucket_id = 'bajas' and exists (select 1 from solicitudes_baja s
    where s.id::text = (storage.foldername(name))[1] and puede_ver_clues(s.clues)));

create or replace function guardar_dictamen(p_solicitud_id bigint, p_dictamen jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_baja;
begin
  select * into s from solicitudes_baja where id = p_solicitud_id for update;
  if s.id is null then raise exception 'La solicitud no existe'; end if;
  if not puede_prestar(s.clues) then raise exception 'Solo la unidad dueña, su oficina regional o Coordinación elaboran el dictamen'; end if;
  if s.estado not in ('solicitada', 'en_dictamen') then
    raise exception 'El dictamen solo se modifica mientras la solicitud está en dictamen';
  end if;
  if p_dictamen is null or jsonb_typeof(p_dictamen) <> 'object' then
    raise exception 'El dictamen no tiene un formato válido';
  end if;
  update solicitudes_baja set dictamen = p_dictamen, estado = 'en_dictamen', actualizada_en = now() where id = s.id;
  if s.estado = 'solicitada' then perform paso_baja(s.id, 'en_dictamen', 'Dictamen iniciado'); end if;
end $$;

create or replace function adjuntar_dictamen(p_solicitud_id bigint, p_ruta text, p_nombre text)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_baja;
begin
  select * into s from solicitudes_baja where id = p_solicitud_id for update;
  if s.id is null then raise exception 'La solicitud no existe'; end if;
  if not puede_prestar(s.clues) then raise exception 'Solo la unidad dueña, su oficina regional o Coordinación elaboran el dictamen'; end if;
  if s.estado not in ('solicitada', 'en_dictamen') then
    raise exception 'El dictamen solo se modifica mientras la solicitud está en dictamen';
  end if;
  if p_ruta is null or p_ruta not like s.id::text || '/%' then raise exception 'El archivo no corresponde a esta solicitud'; end if;
  update solicitudes_baja set archivo_dictamen = p_ruta, archivo_nombre = nullif(trim(p_nombre), ''),
    estado = 'en_dictamen', actualizada_en = now() where id = s.id;
  perform paso_baja(s.id, 'en_dictamen', 'Dictamen adjunto: ' || coalesce(nullif(trim(p_nombre), ''), 'archivo'));
end $$;

create or replace function pedir_cancelacion_baja(p_solicitud_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_baja;
begin
  select * into s from solicitudes_baja where id = p_solicitud_id for update;
  if s.id is null or not puede_prestar(s.clues) then raise exception 'La solicitud no existe'; end if;
  if s.estado not in ('solicitada', 'en_dictamen', 'en_revision') then raise exception 'La solicitud ya está cerrada'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escriba por qué pide la cancelación'; end if;
  update solicitudes_baja set cancelacion_pedida_en = now(), cancelacion_motivo = trim(p_motivo),
    cancelacion_pedida_por_nombre = mi_nombre(), actualizada_en = now() where id = s.id;
  perform paso_baja(s.id, s.estado, 'Pidió la cancelación: ' || trim(p_motivo));
end $$;

create or replace function avanzar_baja(p_solicitud_id bigint, p_estado estado_baja, p_nota text)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_baja; v_nota text := nullif(trim(p_nota), '');
begin
  select * into s from solicitudes_baja where id = p_solicitud_id for update;
  if s.id is null or not puede_ver_clues(s.clues) then raise exception 'La solicitud no existe'; end if;
  if s.estado not in ('solicitada', 'en_dictamen', 'en_revision') then raise exception 'La solicitud ya está cerrada'; end if;

  if p_estado = 'cancelada' then
    if not puede_dictaminar(s.clues) then
      raise exception 'La unidad pide la cancelación; la confirma su oficina regional o Coordinación';
    end if;
  elsif s.estado = 'en_revision' then
    if not es_central() then raise exception 'Solo Coordinación autoriza, rechaza o regresa un dictamen'; end if;
    if p_estado not in ('en_dictamen', 'autorizada', 'no_procede') then raise exception 'Paso no permitido'; end if;
  else
    if not puede_prestar(s.clues) then raise exception 'Solo la unidad dueña, su oficina regional o Coordinación elaboran el dictamen'; end if;
    if p_estado = 'en_revision' and s.dictamen = '{}'::jsonb and s.archivo_dictamen is null then
      raise exception 'Para enviar a revisión primero guarde el dictamen';
    end if;
    if not ((s.estado = 'solicitada' and p_estado = 'en_dictamen') or (s.estado = 'en_dictamen' and p_estado = 'en_revision')) then
      raise exception 'Paso no permitido';
    end if;
  end if;
  if v_nota is null and (p_estado in ('no_procede', 'cancelada') or (s.estado = 'en_revision' and p_estado = 'en_dictamen')) then
    raise exception 'Escriba una nota que explique el cambio';
  end if;

  update solicitudes_baja set estado = p_estado, actualizada_en = now(),
    cerrada_en = case when p_estado in ('autorizada', 'no_procede', 'cancelada') then now() end
  where id = s.id;
  perform paso_baja(s.id, p_estado, v_nota);

  if p_estado = 'autorizada' then
    perform set_config('app.accion', 'baja', true);
    update equipos set estado_registro = 'baja' where id = s.equipo_id and estado_registro = 'activo';
    if found then
      insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, despues, clues)
      values (auth.uid(), mi_nivel(), 'equipos', s.equipo_id::text, 'baja', 'motivo',
              jsonb_build_object('motivo', 'Dictamen ' || s.folio || ': ' || s.motivo), s.clues);
    end if;
    perform set_config('app.accion', '', true);
  elsif p_estado in ('no_procede', 'cancelada') then
    perform set_config('app.accion', 'solicitud_baja', true);
    update equipos set estado = s.estado_equipo_anterior where id = s.equipo_id and estado = 'espera_baja';
    perform set_config('app.accion', '', true);
  end if;
end $$;

revoke execute on function adjuntar_dictamen, pedir_cancelacion_baja from public, anon;
grant execute on function adjuntar_dictamen, pedir_cancelacion_baja to authenticated;
