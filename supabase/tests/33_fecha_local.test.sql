begin;
select plan(18);

-- La fecha de "hoy" debe ser la de San Luis Potosí aunque la conexión use otra zona horaria.
-- Para que la prueba falle a cualquier hora del día si se pierde el arreglo, se usa una zona donde AHORA es otro día:
-- UTC+14 va 20 h adelante de San Luis Potosí y UTC-12 va 6 h atrás; siempre hay al menos una con fecha distinta.
create function pg_temp.hoy_mx() returns date language sql as $$ select (now() at time zone 'America/Mexico_City')::date $$;
grant execute on function pg_temp.hoy_mx() to public;
select set_config('timezone', case when (now() at time zone 'Pacific/Kiritimati')::date <> pg_temp.hoy_mx()
  then 'Pacific/Kiritimati' else 'Etc/GMT+12' end, true);
select isnt(current_date, pg_temp.hoy_mx(), 'la conexión de prueba está en otro día');

-- Préstamos
select login_como('unidad.a@test');
select registrar_prestamo((select id from equipos where serie='A-MON-1'), 'SLTEST000002', 'Apoyo');
select is((select prestado_en from prestamos limit 1), pg_temp.hoy_mx(), 'préstamo con la fecha local');
select registrar_devolucion((select id from prestamos limit 1));
select is((select devuelto_en from prestamos limit 1), pg_temp.hoy_mx(), 'devolución con la fecha local');

-- Vales
select registrar_vale((select id from equipos where serie='A-MON-1'), '{"tipo":"resguardo","entrega":"a","recibe":"b","motivo":"c"}');
select is((select salida_en from vales_equipo limit 1), pg_temp.hoy_mx(), 'salida del vale con la fecha local');
select lives_ok($$select cerrar_vale((select id from vales_equipo limit 1), pg_temp.hoy_mx(), null)$$, 'el vale de hoy se cierra hoy');
select registrar_vale((select id from equipos where serie='A-MON-1'), '{"tipo":"resguardo","entrega":"a","recibe":"b","motivo":"c"}');
select cerrar_vale((select max(id) from vales_equipo), null, null);
select is((select regreso_en from vales_equipo order by id desc limit 1), pg_temp.hoy_mx(), 'regreso sin fecha con la fecha local');

-- Servicios
select registrar_servicio((select id from equipos where serie='A-VENT-1'), '{"tipo":"correctivo","realizado_por":"Técnico X"}');
select is((select fecha from servicios_equipo limit 1), pg_temp.hoy_mx(), 'servicio con la fecha local');
select throws_ok($$select registrar_servicio((select id from equipos where serie='A-VENT-1'),
  jsonb_build_object('tipo','correctivo','realizado_por','X','fecha', pg_temp.hoy_mx() + 1))$$,
  'P0001', 'La fecha del servicio no puede ser futura', 'mañana es futuro');

-- Contratos, visitas y alertas
reset role; select login_como('coord@test');
select crear_contrato('TZ-1', 'mantenimiento', 'Proveedor', null, null, pg_temp.hoy_mx() + 60);
select asignar_contrato((select id from equipos where serie='A-MON-1'), (select id from contratos where numero='TZ-1'), null);
select is((select desde from equipo_contratos limit 1), pg_temp.hoy_mx(), 'contrato asignado con la fecha local');
select is((select count(*)::int from vencimientos where referencia='TZ-1'), 1, 'vence en 60 días: sale en vencimientos');
select cerrar_contrato_equipo((select id from equipos where serie='A-MON-1'), (select id from contratos where numero='TZ-1'), null);
select is((select hasta from equipo_contratos limit 1), pg_temp.hoy_mx(), 'contrato cerrado con la fecha local');
select crear_contrato('TZ-2', 'mantenimiento', 'Proveedor', null, null, pg_temp.hoy_mx() - 30);
select is((select count(*)::int from vencimientos where referencia='TZ-2'), 1, 'venció hace 30 días: sigue en vencimientos');
select crear_visita('SLTEST000003', null, 100, '{}');
select is((select fecha from visitas_validacion limit 1), pg_temp.hoy_mx(), 'visita con la fecha local');
select registrar_alerta_sanitaria('{"fuente":"COFEPRIS","titulo":"Alerta","marca":"Hamilton","descripcion":"d","accion":"a"}');
select is((select fecha from alertas_sanitarias limit 1), pg_temp.hoy_mx(), 'alerta con la fecha local');

-- Preventivo que toca hoy: ni vencido ayer ni mañana
select fijar_frecuencia_equipo((select id from equipos where serie='A-VENT-1'), 12);
reset role;
update servicios_equipo set tipo = 'preventivo', fecha = (pg_temp.hoy_mx() - interval '12 months')::date;
select login_como('coord@test');
select is((select estado_preventivo from calendario_preventivo where equipo_id = (select id from equipos where serie='A-VENT-1')),
  case when (((pg_temp.hoy_mx() - interval '12 months')::date) + interval '12 months')::date < pg_temp.hoy_mx() then 'vencido' else 'proximo' end,
  'el preventivo de hoy no sale vencido');

-- Bitácora: el filtro por día usa el día local
reset role; select login_como('admin@test');
select ok((select count(*) from consultar_bitacora(p_desde => pg_temp.hoy_mx(), p_hasta => pg_temp.hoy_mx())) > 0, 'la bitácora de hoy trae lo de hoy');
reset role;
select set_config('timezone', 'UTC', true);
insert into bitacora(en, tabla, registro_id, accion) values ('2026-01-10 19:00-06', 'prueba_tz', '1', 'alta');
select login_como('admin@test');
select is((select count(*)::int from consultar_bitacora(p_desde => '2026-01-10', p_hasta => '2026-01-10', p_tabla => 'prueba_tz')), 1,
  'lo hecho a las 7 p. m. sale en ese mismo día');

-- Vigilancia: ninguna función, valor por defecto ni vista nueva debe volver a depender de la zona de la conexión.
reset role;
select is((select string_agg(o, ', ' order by o) from (
    select p.proname::text as o from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and p.prosrc ~* '\mcurrent_date\M|now\(\)::date|::timestamptz' and not coalesce(p.proconfig::text, '') ~* 'timezone=America/Mexico_City'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    union all
    select c.relname || '.' || a.attname from pg_attrdef d join pg_class c on c.oid = d.adrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = d.adnum
     where c.relnamespace = 'public'::regnamespace and pg_get_expr(d.adbin, d.adrelid) ~* 'current_date'
    union all
    select viewname::text from pg_views where schemaname = 'public' and definition ~* 'current_date') x), null,
  'nada usa la fecha de la conexión: poner "set timezone to ''America/Mexico_City''" en la función o usar hoy_local()');
select * from finish();
rollback;
