begin;
select plan(19);

select login_como('unidad.a@test');
select is(reportar_falla((select id from equipos where serie = 'A-VENT-1'), 'No enciende', true), 'RF-00001', 'la unidad reporta una falla de su equipo de alta tecnología');
select is((select reportado_por_nombre from reportes_falla), 'Usuario Unidad A', 'el nombre de quien reporta lo pone la base');
select throws_ok($$select reportar_falla((select id from equipos where serie = 'A-VENT-1'), 'Otra', false)$$, 'P0001',
  'Este equipo ya tiene un reporte abierto; agregue una nota a ese reporte', 'no hay dos reportes abiertos del mismo equipo');
select throws_ok($$select reportar_falla((select id from equipos where serie = 'A-MON-1'), 'Pantalla', false)$$, 'P0001',
  'Esta herramienta es para equipos de alta tecnología', 'solo equipos de alta tecnología');
select lives_ok($$select nota_falla((select id from reportes_falla), 'Se llamó al proveedor')$$, 'la unidad agrega notas');
select throws_ok($$select seguimiento_falla((select id from reportes_falla), 'resuelto', null, 'x')$$, 'P0001',
  'Solo Coordinación o administrador cambian el estado de un reporte', 'la unidad no cambia el estado');
select throws_ok($$insert into reportes_falla_notas(reporte_id, texto, autor, autor_nombre, nivel) values (1, 'x', auth.uid(), 'x', 'unidad')$$,
  '42501', null, 'nadie escribe directo en las tablas');
select throws_ok($$update reportes_falla set estado = 'resuelto'$$, '42501', null, 'ni cambia el reporte directo');

reset role; select login_como('unidad.b@test');
select is((select count(*)::int from reportes_falla), 0, 'otra unidad no ve el reporte');
select is((select count(*)::int from reportes_falla_notas), 0, 'ni sus notas');
select throws_ok($$select reportar_falla((select id from equipos where serie = 'A-VENT-1'), 'x', true)$$, 'P0001',
  'El equipo no existe o está dado de baja', 'otra unidad no reporta equipos ajenos');

reset role; select login_como('regional.centro@test');
select is((select count(*)::int from reportes_falla), 1, 'la región ve los reportes de sus unidades');
select throws_ok($$select nota_falla((select id from reportes_falla), 'x')$$, 'P0001',
  'Solo la unidad del reporte o Coordinación agregan notas', 'la región solo consulta');

reset role; select login_como('coord@test');
select lives_ok($$select seguimiento_falla((select id from reportes_falla), 'en_atencion', 'Biomédica del Centro', 'Visita programada')$$, 'Coordinación pone el reporte en atención');
select throws_ok($$select seguimiento_falla((select id from reportes_falla), 'resuelto', null, ' ')$$, 'P0001',
  'Para cerrar el reporte escriba cómo se resolvió', 'para cerrar pide la solución');
select seguimiento_falla((select id from reportes_falla), 'resuelto', 'Biomédica del Centro', 'Se cambió la fuente');
select ok((select resuelto_en is not null from reportes_falla), 'se guarda la fecha de cierre');
select is((select count(*)::int from reportes_falla_notas), 3, 'las notas quedan con su autor');

reset role; select login_como('unidad.a@test');
select lives_ok($$select reportar_falla((select id from equipos where serie = 'A-VENT-1'), 'Falla de nuevo', true)$$, 'resuelto el anterior, se puede reportar otra vez');

reset role; select login_como('admin@test');
select ok((select count(*) from bitacora where tabla = 'reportes_falla') >= 4, 'los reportes quedan en la bitácora');
select * from finish();
rollback;
