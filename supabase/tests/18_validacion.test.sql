begin;
select plan(25);

select is(peso_validacion(1::smallint, 'alta', 1000000), 27::numeric, 'peso máximo: soporte de vida, alta tecnología, un millón');
select is(peso_validacion(3::smallint, 'baja', null), 1::numeric, 'peso mínimo: apoyo, baja tecnología, sin costo');

select login_como('unidad.a@test');
select throws_ok($$select crear_visita('SLTEST000001', current_date, 50)$$, 'P0001', 'Solo Coordinación o administrador planean visitas', 'la unidad no planea visitas');

reset role; select login_como('coord@test');
select ok(crear_visita('SLTEST000001', current_date, 50) > 0, 'Coordinación crea la visita');
select is((select count(*)::int from visita_equipos), 1, 'la muestra es el 50 % de 2 equipos, redondeado hacia arriba');
select throws_ok($$select crear_visita('SLTEST000001', current_date, 10)$$, 'P0001', 'La unidad ya tiene una visita en curso', 'una visita abierta por unidad');
select throws_ok($$select crear_visita('SLTEST000002', current_date, 0)$$, 'P0001', 'El porcentaje debe estar entre 1 y 100', 'porcentaje válido');

-- Muestra completa para probar el recorrido.
reset role; select login_como('admin@test');
select ok(crear_visita('SLTEST000003', current_date, 100) > 0, 'admin crea visita al 100 %');
select is((select count(*)::int from visita_equipos ve join visitas_validacion v on v.id = ve.visita_id where v.clues = 'SLTEST000003'), 1, 'al 100 % entran todos');

reset role; select login_como('coord@test');
create temp table vv as select v.id from visitas_validacion v where clues = 'SLTEST000001';
grant select on vv to authenticated;
-- Se fuerza una muestra con los dos equipos de la unidad A.
reset role;
insert into visita_equipos(visita_id, equipo_id, estado_registrado, area_registrada)
select (select id from vv), e.id, e.estado, e.area_id from equipos e where e.clues = 'SLTEST000001'
on conflict do nothing;
select login_como('coord@test');
select throws_ok(format($$select validar_equipo(%s, (select id from equipos where serie='A-VENT-1'), 'encontrado', 'funcional', null, null, null)$$, (select id from vv)),
  'P0001', 'Para marcarlo como encontrado indique su estado y tome la foto', 'encontrado exige foto');
select throws_ok(format($$select validar_equipo(%s, (select id from equipos where serie='A-VENT-1'), 'encontrado', 'funcional', null, '999/x.jpg', null)$$, (select id from vv)),
  'P0001', 'Foto inválida', 'la foto debe ser de la carpeta de la visita');
select lives_ok(format($$select validar_equipo(%s, (select id from equipos where serie='A-VENT-1'), 'encontrado', 'no_funcional',
  (select id from areas where nombre = 'Urgencias'), '%s/1.jpg', 'Sin batería')$$, (select id from vv), (select id from vv)), 'Coordinación registra un equipo encontrado');
select lives_ok(format($$select registrar_sobrante(%s, 'Electrocardiógrafo', 'GE', 'MAC 600', 'ECG-9', null, 'funcional', '%s/s1.jpg', null)$$,
  (select id from vv), (select id from vv)), 'registra un equipo que no está en el inventario');

select lives_ok(format($$insert into storage.objects(bucket_id, name) values ('validacion', '%s/1.jpg')$$, (select id from vv)), 'Coordinación sube fotos a la visita en curso');
reset role; select login_como('unidad.a@test');
select throws_ok(format($$insert into storage.objects(bucket_id, name) values ('validacion', '%s/x.jpg')$$, (select id from vv)), '42501', null, 'la unidad no sube fotos');
select is((select count(*)::int from storage.objects), 0, 'ni ve las fotos antes del cierre');
reset role; select login_como('coord@test');

-- Antes de cerrar, la unidad no ve la visita ni la muestra.
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from visitas_validacion), 0, 'la unidad no ve la visita en curso');
select is((select count(*)::int from visita_equipos), 0, 'ni la muestra');
select throws_ok($$select validar_equipo(1, 1, 'no_localizado', null, null, null, null)$$, 'P0001',
  'Solo Coordinación o administrador registran la validación', 'la unidad no registra validaciones');

reset role; select login_como('coord@test');
select cerrar_visita((select id from vv), 'Recorrido completo');
select is((select resultado::text from visita_equipos where visita_id = (select id from vv) and equipo_id = (select id from equipos where serie='A-MON-1')),
  'no_localizado', 'lo que quedó pendiente cuenta como no localizado');
select is((select estado::text || '/' || area_id from equipos where serie = 'A-VENT-1'), 'no_funcional/' || (select id from areas where nombre = 'Urgencias'),
  'el estado y el área encontrados pasan al inventario');
select ok(alta_de_sobrante((select id from visita_sobrantes)) like 'EM-%', 'Coordinación da de alta el sobrante');

reset role; select login_como('unidad.a@test');
select is((select count(*)::int from visita_equipos), 2, 'cerrada, la unidad ve su resultado');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from visitas_validacion), 0, 'otra unidad no lo ve');

reset role; select login_como('admin@test');
select ok((select count(*) from bitacora where accion = 'validacion' and tabla = 'equipos') >= 2, 'los cambios por validación quedan en la bitácora');
select * from finish();
rollback;
