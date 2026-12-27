begin;
select plan(47);
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d6','sup@test'), ('00000000-0000-0000-0000-0000000000d7','serv@test'),
  ('00000000-0000-0000-0000-0000000000d8','proy@test'), ('00000000-0000-0000-0000-0000000000d9','sub@test');
insert into perfiles(user_id, nombre, nivel, departamento_id) values
  ('00000000-0000-0000-0000-0000000000d6','Supervisión','coordinacion',(select id from departamentos where nombre='Supervisión')),
  ('00000000-0000-0000-0000-0000000000d7','Servicios','coordinacion',(select id from departamentos where nombre='Servicios Generales')),
  ('00000000-0000-0000-0000-0000000000d8','Proyectos','coordinacion',(select id from departamentos where nombre='Proyectos')),
  ('00000000-0000-0000-0000-0000000000d9','Subdirección','coordinacion',(select id from departamentos where nombre='Subdirección'));
create function pg_temp.dep(t text) returns int language sql as $$ select id from departamentos where nombre = t $$;
create function pg_temp.rep(t text) returns bigint language sql as $$ select id from reportes_falla where descripcion = t $$;
create function pg_temp.eq(t text) returns bigint language sql as $$ select id from equipos where serie = t $$;
create function pg_temp.avs(t text) returns int language sql as $$ select count(*)::int from avisos where tipo = t $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Unidad: cualquier equipo médico, con quién reporta.
select login_como('unidad.a@test');
select lives_ok($$select reportar_falla(pg_temp.eq('A-MON-1'), 'Parpadea', false, current_date - 2, 'Enf. Ruiz', 'Ext. 12')$$, 'se reporta un equipo que no es de alta tecnología');
select is((select etapa || '/' || quien_reporta || '/' || contacto from reportes_falla), 'region/Enf. Ruiz/Ext. 12', 'nace en la región, con quién reporta');
select throws_ok($$select reportar_falla(pg_temp.eq('A-VENT-1'), 'x', false, current_date + 5)$$, 'P0001', 'La fecha de la falla no puede ser futura', 'sin fechas futuras');
select throws_ok($$select revisar_falla(pg_temp.rep('Parpadea'), 'atender', null)$$, 'P0001', 'Este reporte no está en revisión de su oficina regional', 'la unidad no revisa');
select throws_ok($$select avisar_falla(pg_temp.rep('Parpadea'), 'falla_nueva', 'x')$$, '42501', null, 'las funciones internas no se llaman desde la app');

reset role; select login_como('sup@test');
select is((select count(*)::int from avisos), 0, 'riesgo bajo: la Coordinación no recibe aviso hasta que la región lo envía');
select is((select count(*)::int from reportes_falla), 1, 'aunque puede verlo');

-- Región: devuelve, la unidad completa, y envía.
reset role; select login_como('regional.centro@test');
select is(pg_temp.avs('falla_nueva'), 1, 'la región recibe el aviso de reporte por revisar');
select throws_ok($$select revisar_falla(pg_temp.rep('Parpadea'), 'devolver', ' ')$$, 'P0001', 'Escriba una nota para que quien lo recibe sepa qué hacer', 'devolver pide nota');
select lives_ok($$select revisar_falla(pg_temp.rep('Parpadea'), 'devolver', '¿Pasa con otro cable?')$$, 'la región devuelve');
select is((select count(*)::int from avisos), 0, 'ya no tiene el aviso');
reset role; select login_como('unidad.a@test');
select is(pg_temp.avs('falla_devuelta'), 1, 'la unidad recibe el aviso de que falta información');
select nota_falla(pg_temp.rep('Parpadea'), 'Sí, con otro cable también');
select is((select etapa from reportes_falla), 'region', 'al contestar regresa a la región');
reset role; select login_como('regional.centro@test');
select is(pg_temp.avs('falla_nueva'), 1, 'y la región recibe aviso');
select lives_ok($$select revisar_falla(pg_temp.rep('Parpadea'), 'enviar', 'Requiere técnico')$$, 'la región envía a la Coordinación');
select throws_ok($$select seguimiento_falla(pg_temp.rep('Parpadea'), 'en_atencion', null, 'x')$$, 'P0001', 'Solo quien atiende el reporte cambia su estado', 'ya enviado, la región no lo mueve');

-- Supervisión recibe y turna.
reset role; select login_como('serv@test');
select is((select count(*)::int from avisos), 0, 'Servicios Generales no recibe lo que llega a Supervisión');
reset role; select login_como('sup@test');
select is(pg_temp.avs('falla_turnada'), 1, 'Supervisión recibe lo que envía la región');
select throws_ok($$select turnar_falla(pg_temp.rep('Parpadea'), pg_temp.dep('Subdirección'))$$, 'P0001', 'El departamento no existe, está desactivado o es de solo consulta', 'no se turna a Subdirección');
select turnar_falla(pg_temp.rep('Parpadea'), pg_temp.dep('Servicios Generales'));
reset role; select login_como('sub@test');
select is((select count(*)::int from reportes_falla), 1, 'Subdirección consulta');
select throws_ok($$select seguimiento_falla(pg_temp.rep('Parpadea'), 'en_atencion', null, 'x')$$, 'P0001', 'Solo quien atiende el reporte cambia su estado', 'pero no cambia estados');
select throws_ok($$select turnar_falla(pg_temp.rep('Parpadea'), null)$$, 'P0001', 'Solo Coordinación turna un reporte', 'ni turna');
select throws_ok($$select ajustar_riesgo_falla(pg_temp.rep('Parpadea'), 'alto', 'x')$$, 'P0001', 'Solo Coordinación o administrador ajustan el riesgo', 'ni ajusta el riesgo');

-- Servicios Generales resuelve; queda en el expediente; la unidad confirma.
reset role; select login_como('serv@test');
select is(pg_temp.avs('falla_turnada'), 1, 'Servicios Generales recibe lo turnado');
select seguimiento_falla(pg_temp.rep('Parpadea'), 'en_atencion', 'Biomédica', 'Se pidió la pieza', true);
select ok((select espera_refaccion from reportes_falla), 'queda esperando refacción');
select throws_ok($$select resolver_falla(pg_temp.rep('Parpadea'), '{"realizado_por":"T","diagnostico":"D"}')$$, 'P0001', 'Escriba el diagnóstico y las acciones realizadas', 'resolver pide diagnóstico y acciones');
select throws_ok($$select resolver_falla(pg_temp.rep('Parpadea'), '{"realizado_por":"T","diagnostico":"D","acciones":"A","estado_final":"fuera_servicio"}')$$, 'P0001', 'Solo se resuelve un reporte cuando el equipo ya funciona', 'no se resuelve si sigue fuera de servicio');
select matches(resolver_falla(pg_temp.rep('Parpadea'), '{"realizado_por":"Téc. Lara","diagnostico":"Fuente dañada","acciones":"Se cambió","estado_final":"operativo"}'), '^SV-', 'resuelve y crea el servicio');
select is((select proveedor || '/' || tipo || '/' || (reporte_falla_id = pg_temp.rep('Parpadea')) from servicios_equipo), 'Biomédica/correctivo/true', 'ligado al reporte en el expediente');
select is((select estado || '/' || etapa || '/' || espera_refaccion from reportes_falla), 'resuelto/confirmar/false', 'queda por confirmar');
reset role; select login_como('unidad.b@test');
select throws_ok($$select confirmar_falla((select max(id) from reportes_falla), true, null)$$, 'P0001', 'El reporte no existe', 'otra unidad no confirma');
reset role; select login_como('unidad.a@test');
select is(pg_temp.avs('falla_por_confirmar'), 1, 'la unidad recibe el aviso de confirmar');
select throws_ok($$select confirmar_falla(pg_temp.rep('Parpadea'), false, '')$$, 'P0001', 'Escriba qué sigue fallando', 'si sigue fallando, dice qué');
select confirmar_falla(pg_temp.rep('Parpadea'), false, 'Volvió a parpadear');
select is((select estado || '/' || etapa || '/' || (resuelto_en is null) from reportes_falla), 'en_atencion/coordinacion/true', 'regresa a quien lo atendía');
reset role; select login_como('serv@test');
select is(pg_temp.avs('falla_turnada'), 1, 'y le vuelve a avisar');
select resolver_falla(pg_temp.rep('Parpadea'), '{"realizado_por":"Téc. Lara","diagnostico":"Cable","acciones":"Se cambió","estado_final":"con_observaciones"}');
reset role; select login_como('unidad.a@test');
select confirmar_falla(pg_temp.rep('Parpadea'), true, null);
select is((select etapa || '/' || salida from reportes_falla), 'cerrado/reparado', 'la unidad cierra');
select is((select count(*)::int from avisos), 0, 'y no quedan avisos del reporte');

-- Riesgo alto: región y Supervisión a la vez. Baja como salida.
select reportar_falla(pg_temp.eq('A-VENT-1'), 'No cicla', true);
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from avisos), 1, 'la región recibe un solo aviso del riesgo alto');
reset role; select login_como('serv@test');
select is((select count(*)::int from avisos), 0, 'Servicios Generales todavía no');
reset role; select login_como('sup@test');
select is(pg_temp.avs('falla_riesgo_alto'), 1, 'Supervisión lo recibe sin esperar a la región');
reset role; update reportes_falla set atendido_en = now() - interval '4 days' where descripcion = 'No cicla';
select login_como('sub@test');
select is((select dias_sin_movimiento || '/' || me_toca from fallas_atrasadas), '4/true', 'Subdirección ve el riesgo alto atrasado');
reset role; select login_como('serv@test');
select ok(not (select me_toca from fallas_atrasadas), 'a Servicios Generales no le toca');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from fallas_atrasadas), 0, 'otra unidad no ve atrasos ajenos');
reset role; select login_como('sup@test');
select turnar_falla(pg_temp.rep('No cicla'), pg_temp.dep('Proyectos'));
select is((select count(*)::int from fallas_atrasadas), 0, 'al moverlo deja de estar atrasado');
reset role; select login_como('proy@test');
select matches(falla_sin_reparacion(pg_temp.rep('No cicla'), null, 'Sin refacciones'), '^[A-Z]+-', 'Proyectos lo pasa a baja');
select is((select estado || '/' || etapa || '/' || salida from reportes_falla where descripcion = 'No cicla'), 'resuelto/cerrado/baja', 'el reporte termina en la baja');
reset role;
select is((select estado::text from equipos where serie = 'A-VENT-1'), 'espera_baja', 'el equipo queda en espera de baja');
select * from finish();
rollback;
