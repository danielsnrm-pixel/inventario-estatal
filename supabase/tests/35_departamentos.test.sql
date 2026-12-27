begin;
select plan(24);
update equipos set nivel_tecnologico = 'alta';
select is((select count(*)::int from departamentos where activo), 4, 'cuatro departamentos de inicio');
-- Dos cuentas más de Coordinación, para tener una por departamento y otra sin departamento.
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d7','serv@test'), ('00000000-0000-0000-0000-0000000000d8','proy@test');
insert into perfiles(user_id, nombre, nivel) values ('00000000-0000-0000-0000-0000000000d7','Servicios','coordinacion'), ('00000000-0000-0000-0000-0000000000d8','Proyectos','coordinacion');
create function pg_temp.dep(t text) returns int language sql as $$ select id from departamentos where nombre = t $$;
create function pg_temp.rep(t text) returns bigint language sql as $$ select id from reportes_falla where descripcion = t $$;

grant execute on all functions in schema pg_temp to authenticated;
select login_como('coord@test');
select lives_ok($$select fijar_departamento('00000000-0000-0000-0000-0000000000d7', pg_temp.dep('Servicios Generales'))$$, 'Coordinación asigna departamento');
select lives_ok($$select fijar_departamento('00000000-0000-0000-0000-0000000000d8', pg_temp.dep('Proyectos'))$$, 'y otro');
select throws_ok($$select fijar_departamento((select user_id from perfiles where nivel='unidad' limit 1), 1)$$, 'P0001', 'Solo las cuentas de Coordinación llevan departamento', 'una unidad no lleva departamento');
select throws_ok($$select guardar_departamento(null, ' proyectos ', true)$$, 'P0001', 'Ya existe un departamento con ese nombre', 'no se repiten nombres');
select lives_ok($$select guardar_departamento(null, 'Conservación', true)$$, 'se agregan departamentos');
select is(mi_departamento(), null, 'la cuenta de siempre sigue sin departamento');

reset role; select login_como('unidad.a@test');
select reportar_falla((select id from equipos where serie='A-VENT-1'), 'No cicla', true);
select throws_ok($$select turnar_falla(pg_temp.rep('No cicla'), 1)$$, 'P0001', 'Solo Coordinación turna un reporte', 'la unidad no turna');
select throws_ok($$select guardar_departamento(null, 'X', true)$$, 'P0001', 'Solo Coordinación maneja los departamentos', 'ni crea departamentos');

reset role; select login_como('proy@test');
select is((select count(*)::int from avisos), 1, 'sin turnar, avisa a todos los departamentos');

reset role; select login_como('coord@test');
select lives_ok($$select turnar_falla(pg_temp.rep('No cicla'), pg_temp.dep('Servicios Generales'))$$, 'Coordinación turna');
select is((select count(*)::int from avisos), 2, 'quien no tiene departamento recibe todo');

reset role; select login_como('serv@test');
select is((select count(*)::int from avisos), 2, 'Servicios Generales recibe el riesgo alto y el turno');
reset role; select login_como('proy@test');
select is((select count(*)::int from avisos), 0, 'Proyectos ya no recibe avisos de ese reporte');
select is((select count(*)::int from reportes_falla), 1, 'pero sí puede ver el reporte');
select marcar_avisos_leidos(array(select generate_series(1, 10000)::bigint));
select is((select count(*)::int from avisos_leidos), 0, 'ni marca como leído un aviso ajeno');

reset role; select login_como('regional.centro@test');
select is((select count(*)::int from avisos), 1, 'la región recibe el riesgo alto, no el turno');
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from avisos), 0, 'la unidad no recibe avisos de fallas');
select is((select texto from reportes_falla_notas), 'Turnado a Servicios Generales', 'pero ve en las notas quién lo tiene');

reset role; select login_como('serv@test');
select turnar_falla(pg_temp.rep('No cicla'), pg_temp.dep('Proyectos'));
select is((select count(*)::int from avisos), 0, 'al pasarlo a otro departamento deja de avisarle');
reset role; select login_como('proy@test');
select is((select count(*)::int from avisos), 2, 'y le avisa al nuevo');

reset role; select login_como('coord@test');
select guardar_departamento(pg_temp.dep('Proyectos'), 'Proyectos', false);
select throws_ok($$select turnar_falla(pg_temp.rep('No cicla'), null); select turnar_falla(pg_temp.rep('No cicla'), pg_temp.dep('Proyectos'))$$,
  'P0001', 'El departamento no existe, está desactivado o es de solo consulta', 'no se turna a uno desactivado');
reset role; select login_como('coord@test', 'aal1');
select is((select count(*)::int from departamentos), 0, 'sin verificación en dos pasos no se ve nada');
reset role; select login_como('admin@test');
select is((select count(*)::int from avisos), 2, 'el administrador recibe todo');
select * from finish();
rollback;
