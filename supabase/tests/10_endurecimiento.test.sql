begin;
select plan(13);
select ok(not has_function_privilege('anon', 'dar_baja(bigint,text)', 'execute'), 'anónimo no ejecuta RPC');
select ok(not has_function_privilege('anon', 'equipo_prestado_a_mi(bigint)', 'execute'), 'anónimo no consulta préstamos');
select ok(has_function_privilege('authenticated', 'solicitar_cambio(bigint,text,text,text)', 'execute'), 'usuario con sesión sí llama RPC');
-- Baja con préstamo abierto
select login_como('unidad.a@test');
select registrar_prestamo((select id from equipos where serie='A-MON-1'), 'SLTEST000002', 'x');
reset role; select login_como('coord@test');
select dar_baja((select id from equipos where serie='A-MON-1'), 'Sin reparación');
select is((select count(*)::int from prestamos where devuelto_en is null), 0, 'la baja cierra el préstamo');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from equipos where serie='A-MON-1'), 0, 'quien lo tenía prestado ya no lo ve');
reset role; select login_como('unidad.a@test');
select throws_ok($$update equipos set estado='funcional' where serie='A-MON-1'$$, 'P0001', 'El equipo está dado de baja', 'unidad no modifica equipos dados de baja');
-- Central no cambia unidad ni registro directo
reset role; select login_como('coord@test');
select throws_ok($$update equipos set clues='SLTEST000003' where serie='A-VENT-1'$$, 'P0001', 'Use reasignar o dar de baja para cambiar la unidad o el registro', 'reasignación solo por función');
select throws_ok($$update equipos set estado_registro='baja' where serie='A-VENT-1'$$, 'P0001', 'Use reasignar o dar de baja para cambiar la unidad o el registro', 'baja solo por función');
-- Solicitud vieja
reset role; select login_como('unidad.a@test');
select solicitar_cambio((select id from equipos where serie='A-VENT-1'),'marca','Drager','x');
reset role; select login_como('coord@test');
update equipos set marca='Hamilton Medical' where serie='A-VENT-1';
select throws_ok($$select resolver_solicitud((select id from solicitudes_cambio where campo='marca'), true, 'ok')$$, 'P0001',
  'El equipo cambió desde que se hizo la solicitud; recházela y pida una nueva', 'solicitud vieja no se aplica');
select lives_ok($$select resolver_solicitud((select id from solicitudes_cambio where campo='marca'), false, 'obsoleta')$$, 'pero sí se puede rechazar');
-- Bitácora de perfiles y catálogos
reset role; select login_como('admin@test');
update perfiles set activo = false where nombre = 'Usuario Unidad C';
update cnis_costos set costo_referencia = 1 where clave = '531.004';
reset role;
select is((select count(*)::int from bitacora where tabla='perfiles' and dato='activo'), 1, 'cambio de perfil en bitácora');
select is((select count(*)::int from bitacora where tabla='cnis_costos' and dato='costo_referencia' and clues is null), 1, 'cambio de costo en bitácora, solo para central');
select login_como('unidad.a@test');
select is((select count(*)::int from bitacora where tabla in ('perfiles','cnis_costos','equipo_costos')), 0, 'unidad no ve esa bitácora');
select * from finish();
rollback;
