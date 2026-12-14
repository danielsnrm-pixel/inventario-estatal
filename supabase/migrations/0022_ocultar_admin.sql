-- La cuenta de administrador no se ve ni se deduce desde ninguna otra cuenta (Daniel, 14 dic 2026).
-- 1. Perfiles: Coordinación ve a todos menos a los administradores; solo el administrador ve su cuenta.
-- 2. Lo que hace el administrador queda a nombre de "Coordinación" en lo que otros leen
--    (reportes de falla, notas, visitas, sobrantes). La bitácora (solo administrador) conserva quién fue.
-- 3. Las columnas con el identificador de quién hizo algo (creado_por, solicitada_por, registrado_por…)
--    ya no se leen desde la app: un identificador sin perfil visible delataría una cuenta oculta.
--    IMPORTANTE: en estas tablas el permiso de lectura es por columna. Si una migración futura les agrega
--    columnas, debe volver a llamar a ocultar_columnas(...) o dar "grant select (columna)".

-- 1. Perfiles
drop policy leer on perfiles;
create policy leer on perfiles for select to authenticated using (
  user_id = auth.uid() or (select es_admin())
  or (nivel <> 'admin' and (select mi_nivel()) = 'coordinacion')
  or (nivel = 'unidad' and (select mi_nivel()) = 'oficina_regional'
      and clues in (select u.clues from unidades u where u.oficina_id = (select mi_oficina()))));

-- 2. Nombre y nivel con que queda registrado quien actúa
create or replace function mi_nombre() returns text
language sql stable security definer set search_path = public as $$
  select case when nivel = 'admin' then 'Coordinación' else nombre end
  from perfiles where user_id = auth.uid() and activo $$;

create or replace function notas_falla_nivel_publico() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.nivel = 'admin' then new.nivel := 'coordinacion'; end if;
  return new;
end $$;
create trigger notas_falla_nivel_publico before insert on reportes_falla_notas
  for each row execute function notas_falla_nivel_publico();
revoke execute on function notas_falla_nivel_publico from public, anon, authenticated;

-- Lo que ya estaba registrado a nombre de un administrador
update reportes_falla set reportado_por_nombre = 'Coordinación'
  where reportado_por in (select user_id from perfiles where nivel = 'admin');
update reportes_falla_notas set autor_nombre = 'Coordinación', nivel = 'coordinacion'
  where autor in (select user_id from perfiles where nivel = 'admin') or nivel = 'admin';
update visitas_validacion set creada_por_nombre = 'Coordinación'
  where creada_por in (select user_id from perfiles where nivel = 'admin');
update visita_equipos set validado_por_nombre = 'Coordinación'
  where validado_por_nombre in (select nombre from perfiles where nivel = 'admin');
update visita_sobrantes set registrado_por_nombre = 'Coordinación'
  where registrado_por_nombre in (select nombre from perfiles where nivel = 'admin');

-- 3. Lectura por columna: todas menos las indicadas
create or replace function ocultar_columnas(p_tabla text, p_ocultas text[]) returns void
language plpgsql set search_path = public as $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = p_tabla and column_name <> all (p_ocultas);
  execute format('revoke select on %I from authenticated', p_tabla);
  execute format('grant select (%s) on %I to authenticated', v_cols, p_tabla);
end $$;
revoke execute on function ocultar_columnas from public, anon, authenticated;

select ocultar_columnas('perfiles', array['creado_por']);
select ocultar_columnas('solicitudes_cambio', array['solicitada_por', 'resuelta_por']);
select ocultar_columnas('prestamos', array['registrado_por']);
select ocultar_columnas('importaciones', array['hecha_por']);
select ocultar_columnas('unidades', array['registrada_por']);
select ocultar_columnas('directorio_personal', array['registrado_por']);
select ocultar_columnas('proveedores', array['registrado_por']);
select ocultar_columnas('visitas_validacion', array['creada_por']);
select ocultar_columnas('reportes_falla', array['reportado_por']);
select ocultar_columnas('reportes_falla_notas', array['autor']);
