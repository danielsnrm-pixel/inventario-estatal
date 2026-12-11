begin;
select plan(17);
-- Unidad A
select login_como('unidad.a@test');
select is((select count(*)::int from equipos where clues='SLTEST000003'), 0, 'unidad no ve equipos de otra unidad');
select is((select count(*)::int from equipos where id=(select id from equipos where serie='C-DESF-1')), 0, 'ni pidiéndolo por id');
select is((select count(*)::int from equipos), 2, 'unidad ve solo sus 2 equipos');
update equipos set estado='espera_baja' where serie='A-MON-1';
select is((select estado::text from equipos where serie='A-MON-1'), 'espera_baja', 'unidad cambia estado directo');
select throws_ok($$update equipos set serie='X' where serie='A-VENT-1'$$, 'P0001',
  'Solo puede cambiar área o estado; para otros datos envíe una solicitud', 'unidad no cambia serie directo');
select throws_ok($$delete from equipos where serie='A-VENT-1'$$, '42501', null, 'unidad no borra equipos');
select is((select count(*)::int from equipo_costos), 0, 'unidad no ve costos por equipo');
select is((select count(*)::int from cnis_costos), 0, 'unidad no ve costos de referencia');
select throws_ok($$insert into equipos(clues,nombre_original,estado) values ('SLTEST000001','x','funcional')$$, '42501', null, 'unidad no inserta directo');
update equipos set estado='funcional' where serie='C-DESF-1';
reset role;
select is((select count(*)::int from bitacora where registro_id=(select id::text from equipos where serie='A-VENT-1') and dato='serie'), 0, 'intento rechazado no deja bitácora');
select is((select estado::text from equipos where serie='C-DESF-1'), 'funcional', 'update a otra unidad no afecta');
-- Oficina regional Centro
select login_como('regional.centro@test');
select is((select count(*)::int from equipos), 3, 'regional ve sus unidades (A y B)');
select throws_ok($$update equipos set estado='funcional' where serie='A-MON-1'$$, 'P0001', 'Su nivel no puede modificar equipos', 'regional no modifica');
-- Inactivo
reset role; select login_como('inactivo@test');
select is((select count(*)::int from equipos), 0, 'usuario inactivo no ve nada');
-- Coordinación
reset role; select login_como('coord@test');
select is((select count(*)::int from equipos), 4, 'coordinación ve todo');
select is((select costo from equipo_costos limit 1), 900000::numeric, 'coordinación ve costos');
select throws_ok($$delete from bitacora$$, '42501', null, 'nadie borra la bitácora');
select * from finish();
rollback;
