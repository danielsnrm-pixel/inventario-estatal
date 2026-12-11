-- Préstamos entre unidades y reasignación definitiva.
create table prestamos (
  id bigint generated always as identity primary key,
  equipo_id bigint not null references equipos(id),
  clues_origen text not null references unidades(clues),
  clues_destino text not null references unidades(clues),
  motivo text,
  prestado_en date not null default current_date,
  devuelto_en date,
  registrado_por uuid not null,
  check (clues_origen <> clues_destino)
);
create unique index prestamo_abierto_unico on prestamos(equipo_id) where devuelto_en is null;
alter table prestamos enable row level security;
revoke insert, update, delete, truncate on prestamos from authenticated;
create policy leer on prestamos for select to authenticated
  using (puede_ver_clues(clues_origen) or puede_ver_clues(clues_destino));
create trigger prestamos_bitacora after insert or update on prestamos
  for each row execute function registrar_bitacora('id', 'con_clues');

create or replace function en_prestamo_a(p_equipo_id bigint, p_clues text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_clues is not null and exists (select 1 from prestamos
    where equipo_id = p_equipo_id and clues_destino = p_clues and devuelto_en is null) $$;

create or replace function registrar_prestamo(p_equipo_id bigint, p_clues_destino text, p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_origen text; v_id bigint;
begin
  select clues into v_origen from equipos where id = p_equipo_id and estado_registro = 'activo';
  if v_origen is null then raise exception 'El equipo no existe o está dado de baja'; end if;
  if not (es_central() or (mi_nivel() = 'unidad' and v_origen = mi_clues())) then
    raise exception 'Solo la unidad dueña o Coordinación registran préstamos';
  end if;
  if p_clues_destino = v_origen then raise exception 'El destino debe ser otra unidad'; end if;
  perform set_config('app.accion', 'prestamo', true);
  insert into prestamos(equipo_id, clues_origen, clues_destino, motivo, registrado_por)
  values (p_equipo_id, v_origen, p_clues_destino, p_motivo, auth.uid()) returning id into v_id;
  -- También visible en la bitácora de la unidad que recibe.
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, despues, clues)
  values (auth.uid(), mi_nivel(), 'prestamos', v_id::text, 'prestamo',
          jsonb_build_object('equipo_id', p_equipo_id, 'clues_origen', v_origen), p_clues_destino);
  perform set_config('app.accion', '', true);
  return v_id;
end $$;

create or replace function registrar_devolucion(p_prestamo_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p prestamos;
begin
  select * into p from prestamos where id = p_prestamo_id and devuelto_en is null for update;
  if p.id is null then raise exception 'El préstamo no existe o ya fue devuelto'; end if;
  if not (es_central() or (mi_nivel() = 'unidad' and p.clues_origen = mi_clues())) then
    raise exception 'Solo la unidad dueña o Coordinación registran la devolución';
  end if;
  perform set_config('app.accion', 'devolucion', true);
  update prestamos set devuelto_en = current_date where id = p_prestamo_id;
  perform set_config('app.accion', '', true);
end $$;

create or replace function reasignar_equipo(p_equipo_id bigint, p_clues_nueva text, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_central() then raise exception 'Solo Coordinación o administrador'; end if;
  perform set_config('app.accion', 'devolucion', true);
  update prestamos set devuelto_en = current_date where equipo_id = p_equipo_id and devuelto_en is null;
  perform set_config('app.accion', 'reasignacion', true);
  update equipos set clues = p_clues_nueva where id = p_equipo_id;
  if not found then raise exception 'El equipo no existe'; end if;
  insert into bitacora(user_id, nivel, tabla, registro_id, accion, dato, despues, clues)
  values (auth.uid(), mi_nivel(), 'equipos', p_equipo_id::text, 'reasignacion', 'motivo',
          jsonb_build_object('motivo', p_motivo), null);
  perform set_config('app.accion', '', true);
end $$;

revoke execute on function registrar_prestamo, registrar_devolucion, reasignar_equipo from anon;
