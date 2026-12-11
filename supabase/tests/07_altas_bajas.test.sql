begin;
select plan(11);
select login_como('unidad.a@test');
select throws_ok($$select dar_alta_equipo('SLTEST000001','Oxímetro','Nonin','9590','OX-1',null,null,'funcional',2024::smallint)$$,
  'P0001', 'Su unidad no tiene habilitadas las altas', 'sin permiso no hay altas');
select throws_ok($$select habilitar_altas('SLTEST000001', true)$$, 'P0001', 'Solo Coordinación o administrador', 'unidad no se habilita a sí misma');
reset role; select login_como('coord@test');
select habilitar_altas('SLTEST000001', true);
reset role; select login_como('unidad.a@test');
select matches(dar_alta_equipo('SLTEST000001','Oxímetro','Nonin','9590','OX-1',null,null,'funcional',2024::smallint), '^EM-[0-9]{6}$', 'con permiso da alta y recibe folio');
select is((select cnis_clave from equipos where serie='OX-1'), null, 'queda pendiente de clave CNIS');
select throws_ok($$select dar_alta_equipo('SLTEST000003','x',null,null,'Z',null,null,'funcional',null)$$, 'P0001', 'No tiene acceso a esa unidad', 'no da altas en otra unidad');
select throws_ok($$select dar_baja((select id from equipos where serie='A-MON-1'),'x')$$, 'P0001', 'Solo Coordinación o administrador', 'unidad no da de baja');
reset role; select login_como('coord@test');
select is((select count(*)::int from equipos_pendientes_cnis where serie='OX-1'), 1, 'aparece en pendientes de CNIS');
select habilitar_altas('SLTEST000001', false);
select dar_baja((select id from equipos where serie='A-MON-1'), 'Sin reparación');
select is((select estado_registro::text from equipos where serie='A-MON-1'), 'baja', 'baja marcada, el registro sigue');
select revertir_baja((select id from equipos where serie='A-MON-1'), 'Error de captura');
select is((select estado_registro::text from equipos where serie='A-MON-1'), 'activo', 'baja revertida');
reset role; select login_como('unidad.a@test');
select throws_ok($$select dar_alta_equipo('SLTEST000001','x',null,null,'Z',null,null,'funcional',null)$$, 'P0001', 'Su unidad no tiene habilitadas las altas', 'permiso retirado');
reset role;
select is((select array_agg(distinct accion order by accion) from bitacora where accion in ('permiso_altas','alta','baja','reversion_baja') and en >= now()),
  array['alta','baja','permiso_altas','reversion_baja'], 'todo queda en bitácora');
select * from finish();
rollback;
