-- Permisos por jerarquía. La base decide qué ve y qué cambia cada usuario,
-- aunque la app tenga errores o alguien llame la API directamente.

create or replace function puede_ver_clues(p_clues text) returns boolean
language sql stable security definer set search_path = public as $$
  select case mi_nivel()
    when 'admin' then true
    when 'coordinacion' then true
    when 'oficina_regional' then exists (select 1 from unidades u where u.clues = p_clues and u.oficina_id = mi_oficina())
    when 'unidad' then p_clues = mi_clues()
    else false end $$;

-- Se reemplaza en la migración de préstamos.
create or replace function en_prestamo_a(p_equipo_id bigint, p_clues text) returns boolean
language sql stable security definer set search_path = public as $$ select false $$;

-- Sin acceso anónimo y sin borrados desde la app.
revoke all on all tables in schema public from anon;
revoke delete, truncate on all tables in schema public from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke delete, truncate on tables from authenticated;

alter table oficinas_regionales enable row level security;
alter table unidades enable row level security;
alter table cat_cnis enable row level security;
alter table cnis_costos enable row level security;
alter table areas enable row level security;
alter table perfiles enable row level security;
alter table equipos enable row level security;
alter table equipo_costos enable row level security;
alter table bitacora enable row level security;

-- Catálogos: todos los usuarios activos leen; solo central escribe.
create policy leer on oficinas_regionales for select to authenticated using (mi_nivel() is not null);
create policy escribir on oficinas_regionales for all to authenticated using (es_central()) with check (es_central());
create policy leer on unidades for select to authenticated using (mi_nivel() is not null);
create policy escribir on unidades for all to authenticated using (es_central()) with check (es_central());
create policy leer on cat_cnis for select to authenticated using (mi_nivel() is not null);
create policy escribir on cat_cnis for all to authenticated using (es_central()) with check (es_central());
create policy leer on areas for select to authenticated using (mi_nivel() is not null);
create policy escribir on areas for all to authenticated using (es_central()) with check (es_central());

-- Costos: solo central.
create policy central on cnis_costos for all to authenticated using (es_central()) with check (es_central());
create policy central on equipo_costos for all to authenticated using (es_central()) with check (es_central());

-- Perfiles: cada quien ve el suyo; central ve todos; solo admin escribe.
create policy leer on perfiles for select to authenticated using (user_id = auth.uid() or es_central());
create policy escribir on perfiles for all to authenticated using (es_admin()) with check (es_admin());

-- Equipos.
create policy leer on equipos for select to authenticated
  using (puede_ver_clues(clues) or en_prestamo_a(id, mi_clues()));
create policy cambiar on equipos for update to authenticated
  using (puede_ver_clues(clues)) with check (puede_ver_clues(clues));
create policy alta_central on equipos for insert to authenticated with check (es_central());

-- Bitácora: central ve todo; los demás, lo de sus unidades.
create policy leer on bitacora for select to authenticated
  using (es_central() or (clues is not null and puede_ver_clues(clues)));

-- Guardia de columnas: la unidad solo cambia área y estado; la oficina regional no cambia nada.
-- Las funciones internas (security definer) corren como su dueño y no pasan por aquí.
create or replace function equipos_guardia_columnas() returns trigger
language plpgsql set search_path = public as $$
declare k text; v_old jsonb := to_jsonb(old); v_new jsonb := to_jsonb(new);
begin
  if current_user not in ('authenticated', 'anon') or es_central() then return new; end if;
  if mi_nivel() is distinct from 'unidad' then
    raise exception 'Su nivel no puede modificar equipos';
  end if;
  for k in select jsonb_object_keys(v_new) loop
    if k not in ('area_id', 'estado') and (v_old -> k) is distinct from (v_new -> k) then
      raise exception 'Solo puede cambiar área o estado; para otros datos envíe una solicitud';
    end if;
  end loop;
  return new;
end $$;
create trigger equipos_guardia_columnas before update on equipos
  for each row execute function equipos_guardia_columnas();
