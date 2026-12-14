begin;
select plan(17);

-- Lo que hace el administrador queda a nombre de Coordinación.
select login_como('admin@test');
select ok(reportar_falla((select id from equipos where serie = 'A-VENT-1'), 'No enciende', true) like 'RF-%', 'el administrador reporta una falla');
select lives_ok($$select seguimiento_falla((select id from reportes_falla), 'en_atencion', null, 'Se revisa')$$, 'y le da seguimiento');
select is((select reportado_por_nombre from reportes_falla), 'Coordinación', 'el reporte queda a nombre de Coordinación');
select is((select autor_nombre || '|' || nivel from reportes_falla_notas), 'Coordinación|coordinacion', 'la nota también, con nivel Coordinación');
select is((select count(*)::int from perfiles where nivel = 'admin'), 1, 'el administrador sí ve su cuenta');
select ok((select count(*)::int from perfiles where nivel = 'coordinacion') > 0, 'y las demás');

-- Coordinación: no ve la cuenta ni la deduce.
reset role; select login_como('coord@test');
select is((select count(*)::int from perfiles where nivel = 'admin'), 0, 'Coordinación no ve cuentas de administrador');
select is((select count(*)::int from perfiles where user_id = '00000000-0000-0000-0000-0000000000f1'), 0, 'ni buscándola por su identificador');
select ok((select count(*)::int from perfiles where nivel <> 'admin') > 1, 'pero sí ve a los demás usuarios');
select throws_ok($$select creado_por from perfiles$$, '42501', null, 'no lee quién dio de alta cada cuenta');
select throws_ok($$select reportado_por from reportes_falla$$, '42501', null, 'ni quién reportó (identificador)');
select throws_ok($$select autor from reportes_falla_notas$$, '42501', null, 'ni el autor de las notas');
select throws_ok($$select solicitada_por, resuelta_por from solicitudes_cambio$$, '42501', null, 'ni quién pidió o resolvió solicitudes');
select throws_ok($$select registrado_por from prestamos$$, '42501', null, 'ni quién registró préstamos');
select lives_ok($$select id, folio, reportado_por_nombre from reportes_falla$$, 'las demás columnas se leen igual');
select ok(not puede_gestionar_usuario('00000000-0000-0000-0000-0000000000f1'), 'no puede gestionar la cuenta del administrador');

-- Unidad: ve el reporte a nombre de Coordinación.
reset role; select login_como('unidad.a@test');
select is((select reportado_por_nombre from reportes_falla), 'Coordinación', 'la unidad ve "Coordinación" como quien reportó');

select * from finish();
rollback;
