begin;
select plan(45);

-- 1. Préstamos hechos por la oficina regional
select login_como('regional.centro@test');
select ok(registrar_prestamo((select id from equipos where serie='A-MON-1'), 'SLTEST000003', 'Apoyo a otra región') > 0,
  'la regional presta equipo de una de sus unidades, también a otra región');
select lives_ok($$select registrar_devolucion((select id from prestamos where devuelto_en is null limit 1))$$,
  'la regional registra la devolución');
select throws_ok($$select registrar_prestamo((select id from equipos where serie='C-DESF-1'), 'SLTEST000001', 'x')$$,
  'P0001', 'El equipo no existe o está dado de baja', 'no presta equipo de unidades de otra región (ni lo ve)');
reset role; select login_como('unidad.b@test');
select throws_ok($$select registrar_prestamo((select id from equipos where serie='A-MON-1'), 'SLTEST000002', 'x')$$,
  'P0001', 'El equipo no existe o está dado de baja', 'una unidad no presta equipo ajeno');

-- 2. Solicitud de baja
reset role; select login_como('unidad.c@test');
select throws_ok($$select solicitar_baja((select id from equipos where serie='A-VENT-1'), 'x')$$,
  'P0001', 'El equipo no existe o está dado de baja', 'una unidad no pide la baja de equipo ajeno');
select throws_ok($$select solicitar_baja(1, 'x')$$,
  'P0001', 'Solo la unidad dueña, su oficina regional o Coordinación piden la baja', 'aunque conozca el número del equipo');
reset role; select login_como('unidad.a@test');
select throws_ok($$select solicitar_baja((select id from equipos where serie='A-VENT-1'), '  ')$$,
  'P0001', 'Escriba el motivo de la baja', 'el motivo es obligatorio');
select matches(solicitar_baja((select id from equipos where serie='A-VENT-1'), 'Tarjeta principal dañada'), '^SB-\d{5}$',
  'la unidad dueña pide la baja y recibe folio');
select is((select estado::text from equipos where serie='A-VENT-1'), 'espera_baja', 'el equipo pasa a espera de baja');
select throws_ok($$select solicitar_baja((select id from equipos where serie='A-VENT-1'), 'otra')$$,
  'P0001', 'Este equipo ya tiene una solicitud de baja en proceso', 'no hay dos solicitudes abiertas del mismo equipo');
select throws_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'cancelada', 'x')$$,
  'P0001', 'La unidad pide la cancelación; la confirma su oficina regional o Coordinación', 'la unidad no cancela directo (v1.6)');
select throws_ok($$select guardar_dictamen((select id from solicitudes_baja limit 1), '[1]')$$,
  'P0001', 'El dictamen no tiene un formato válido', 'el dictamen de la unidad también se valida (v1.6)');
select is((select solicitada_por_nombre from solicitudes_baja limit 1), 'Usuario Unidad A', 'queda el nombre de quien pidió');
select is((select count(*)::int from solicitudes_baja_pasos), 1, 'el primer paso queda en el historial');

-- Otra unidad no ve la solicitud
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from solicitudes_baja), 0, 'otra unidad no ve la solicitud');

-- 3. Dictamen por la regional
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from solicitudes_baja), 1, 'la regional ve las solicitudes de sus unidades');
select throws_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'en_revision', null)$$,
  'P0001', 'Para enviar a revisión primero guarde el dictamen', 'no se manda a revisión sin dictamen');
select lives_ok($$select guardar_dictamen((select id from solicitudes_baja limit 1),
  '{"causas":["Sin refacciones"],"diagnostico":"Tarjeta principal quemada","resultado":"procede"}')$$, 'la regional guarda el dictamen');
select is((select estado::text from solicitudes_baja limit 1), 'en_dictamen', 'al guardar el dictamen pasa a "en dictamen"');
select throws_ok($$select guardar_dictamen((select id from solicitudes_baja limit 1), '[1,2]')$$,
  'P0001', 'El dictamen no tiene un formato válido', 'el dictamen es un objeto');
select lives_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'en_revision', 'Listo para revisión')$$, 'la regional lo manda a revisión');
select throws_ok($$select guardar_dictamen((select id from solicitudes_baja limit 1), '{"diagnostico":"y"}')$$,
  'P0001', 'El dictamen solo se modifica mientras la solicitud está en dictamen', 'en revisión ya no se edita');
select throws_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'autorizada', 'ok')$$,
  'P0001', 'Solo Coordinación autoriza, rechaza o regresa un dictamen', 'la regional no autoriza');

-- 4. Coordinación regresa y luego autoriza
reset role; select login_como('coord@test');
select throws_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'en_dictamen', '')$$,
  'P0001', 'Escriba una nota que explique el cambio', 'regresar pide nota');
select lives_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'en_dictamen', 'Falta foto de la placa')$$, 'Coordinación lo regresa');
reset role; select login_como('regional.centro@test');
select avanzar_baja((select id from solicitudes_baja limit 1), 'en_revision', 'Foto agregada');
reset role; select login_como('admin@test');
select lives_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'autorizada', 'Autorizada')$$, 'el administrador autoriza');
select is((select estado_registro::text from equipos where serie='A-VENT-1'), 'baja', 'al autorizar el equipo queda dado de baja');
select ok((select cerrada_en is not null from solicitudes_baja limit 1), 'la solicitud queda cerrada');
select is((select count(*)::int from bitacora where tabla='equipos' and accion='baja' and dato='motivo'), 1, 'la baja queda en la bitácora');
select throws_ok($$select avanzar_baja((select id from solicitudes_baja limit 1), 'en_dictamen', 'x')$$,
  'P0001', 'La solicitud ya está cerrada', 'una solicitud cerrada no se mueve');
reset role; select login_como('unidad.a@test');
select is((select autor_nombre from solicitudes_baja_pasos order by id desc limit 1), 'Coordinación', 'lo que hace el administrador aparece como Coordinación');
select is((select nivel::text from solicitudes_baja_pasos order by id desc limit 1), 'coordinacion', 'y con nivel Coordinación');
select throws_ok($$select solicitada_por from solicitudes_baja$$, '42501', null, 'el identificador de quien pidió no se lee');
select throws_ok($$select autor from solicitudes_baja_pasos$$, '42501', null, 'ni el de quien hizo cada paso');

-- 5. Cancelación y no procede regresan el estado anterior
select solicitar_baja((select id from equipos where serie='A-MON-1'), 'Pantalla rota');
reset role; select login_como('regional.centro@test');
select lives_ok($$select avanzar_baja((select id from solicitudes_baja where estado='solicitada'), 'cancelada', 'Se reparó')$$,
  'la regional cancela la solicitud');
reset role; select login_como('unidad.a@test');
select is((select estado::text from equipos where serie='A-MON-1'), 'no_funcional', 'el equipo regresa a su estado anterior');

-- 6. Proyectos de sustitución
reset role; select login_como('regional.centro@test');
select throws_ok($$select crear_proyecto('x', null, 2027, null)$$, 'P0001', 'Solo Coordinación o administrador manejan proyectos de sustitución', 'la regional no crea proyectos');
reset role; select login_como('coord@test');
select matches(crear_proyecto('Sustitución de ventiladores 2027', 'Hospitales de la región Centro', 2027, 'Fondo estatal'), '^PS-\d{4}$', 'Coordinación crea un proyecto');
select lives_ok($$select agregar_equipo_proyecto((select id from proyectos_sustitucion limit 1), (select id from equipos where serie='B-REF-1'))$$, 'agrega un equipo');
select crear_proyecto('Otro proyecto', null, 2027, null);
select throws_ok($$select agregar_equipo_proyecto((select id from proyectos_sustitucion where nombre='Otro proyecto'), (select id from equipos where serie='B-REF-1'))$$,
  'P0001', 'El equipo ya está en el proyecto PS-0001', 'un equipo está en un solo proyecto');
select editar_proyecto((select id from proyectos_sustitucion limit 1), 'Sustitución de ventiladores 2027', null, 2027, 'Fondo estatal', 'cancelado');
select lives_ok($$select agregar_equipo_proyecto((select id from proyectos_sustitucion where nombre='Otro proyecto'), (select id from equipos where serie='B-REF-1'))$$,
  'si su proyecto se canceló, pasa a otro');
select agregar_equipo_proyecto((select id from proyectos_sustitucion where nombre='Otro proyecto'), (select id from equipos where serie='C-DESF-1'));
select lives_ok($$select quitar_equipo_proyecto((select id from proyectos_sustitucion where nombre='Otro proyecto'), (select id from equipos where serie='C-DESF-1'))$$, 'quita un equipo del proyecto');
reset role; select login_como('admin@test');
select is((select count(*)::int from bitacora where tabla='proyecto_equipos' and dato='proyecto_id' and despues->'proyecto_id' = 'null'::jsonb), 2,
  'quitar un equipo de un proyecto (o cambiarlo de proyecto) queda en la bitácora');
reset role; select login_como('unidad.b@test');
select is((select p.nombre from proyecto_equipos pe join proyectos_sustitucion p on p.id = pe.proyecto_id), 'Otro proyecto', 'la unidad ve en qué proyecto está su equipo');
reset role; select login_como('unidad.c@test');
select is((select count(*)::int from proyectos_sustitucion), 0, 'otra unidad no ve proyectos sin equipo suyo');

select * from finish();
rollback;
