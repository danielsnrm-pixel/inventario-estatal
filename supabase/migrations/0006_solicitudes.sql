-- Solicitudes de cambio a datos de identificación; las autorizan Coordinación o administrador.
create table solicitudes_cambio (
  id bigint generated always as identity primary key,
  equipo_id bigint not null references equipos(id),
  clues text not null,
  campo text not null check (campo in ('serie','marca','modelo','num_inventario','anio_adquisicion')),
  valor_actual text,
  valor_nuevo text not null,
  motivo text not null,
  solicitada_por uuid not null,
  solicitada_en timestamptz not null default now(),
  estado text not null default 'pendiente' check (estado in ('pendiente','autorizada','rechazada')),
  resuelta_por uuid,
  resuelta_en timestamptz,
  comentario text
);
alter table solicitudes_cambio enable row level security;
revoke insert, update, delete, truncate on solicitudes_cambio from authenticated;
create policy leer on solicitudes_cambio for select to authenticated using (puede_ver_clues(clues));

create trigger solicitudes_bitacora after insert or update on solicitudes_cambio
  for each row execute function registrar_bitacora('id', 'con_clues');

create or replace function solicitar_cambio(p_equipo_id bigint, p_campo text, p_valor_nuevo text, p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_clues text; v_actual text; v_id bigint;
begin
  select clues, to_jsonb(e) ->> p_campo into v_clues, v_actual from equipos e where id = p_equipo_id;
  if v_clues is null or not puede_ver_clues(v_clues) then
    raise exception 'No tiene acceso a ese equipo';
  end if;
  perform set_config('app.accion', 'solicitud', true);
  insert into solicitudes_cambio(equipo_id, clues, campo, valor_actual, valor_nuevo, motivo, solicitada_por)
  values (p_equipo_id, v_clues, p_campo, v_actual, p_valor_nuevo, p_motivo, auth.uid())
  returning id into v_id;
  perform set_config('app.accion', '', true);
  return v_id;
end $$;

create or replace function resolver_solicitud(p_id bigint, p_autorizar boolean, p_comentario text)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitudes_cambio;
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador autorizan cambios'; end if;
  select * into s from solicitudes_cambio where id = p_id for update;
  if s.id is null then raise exception 'La solicitud no existe'; end if;
  if s.estado <> 'pendiente' then raise exception 'La solicitud ya fue resuelta'; end if;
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

revoke execute on function solicitar_cambio, resolver_solicitud from anon;
