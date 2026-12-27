begin;
select plan(25);

select login_como('unidad.a@test');
select pedir_equipo(jsonb_build_object('tipo', 'sustitucion', 'equipo_id', (select id from equipos where serie='A-MON-1'),
  'equipo_requerido', 'Monitor de signos vitales', 'justificacion', 'Pantalla rota'));
select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000001','area_id',(select min(id) from areas),
  'equipo_requerido','Monitor','justificacion','Más camas','cantidad',2));
select results_eq($$select necesidad_estado::text, baja_estado::text, proyecto_folio from seguimiento_sustitucion$$,
  $$values ('enviada', 'solicitada', null::text)$$, 'el seguimiento junta la petición con el dictamen; aún sin proyecto');
select throws_ok($$select proyecto_de_necesidad((select id from necesidades_equipo limit 1), 1)$$,
  'P0001', 'Solo Coordinación o administrador manejan proyectos de sustitución', 'la unidad no toca proyectos');

reset role; select login_como('coord@test');
select crear_proyecto('Monitores 2027', null, 2027, 'Fondo estatal');
select crear_proyecto('Otro', null, 2027, null);
select throws_ok($$select proyecto_de_necesidad((select id from necesidades_equipo where tipo='sustitucion'), (select id from proyectos_sustitucion where nombre='Monitores 2027'))$$,
  'P0001', 'Primero apruebe la petición; después se agrega a un proyecto', 'primero se aprueba');
select avanzar_necesidad(id, 'aprobada', null) from necesidades_equipo;
select lives_ok($$select proyecto_de_necesidad((select id from necesidades_equipo where tipo='sustitucion'), (select id from proyectos_sustitucion where nombre='Monitores 2027'))$$, 'agrega la sustitución');
select is((select count(*)::int from proyecto_equipos), 1, 'queda como equipo del proyecto, igual que desde Bajas o Proyectos');
select is((select proyecto_id from necesidades_equipo where tipo='sustitucion'), null, 'sin guardar el enlace dos veces');
select lives_ok($$select proyecto_de_necesidad((select id from necesidades_equipo where tipo='ampliacion'), (select id from proyectos_sustitucion where nombre='Monitores 2027'))$$, 'agrega la ampliación');
select throws_ok($$select proyecto_de_necesidad((select id from necesidades_equipo where tipo='sustitucion'), (select id from proyectos_sustitucion where nombre='Otro'))$$,
  'P0001', null, 'un equipo sigue en un solo proyecto vigente');
select throws_ok($$select proyecto_de_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 999999)$$, 'P0001', 'El proyecto no existe', 'el proyecto debe existir');

reset role; select login_como('unidad.a@test');
select results_eq($$select necesidad_estado::text, baja_estado::text, proyecto_nombre from seguimiento_sustitucion$$,
  $$values ('aprobada', 'solicitada', 'Monitores 2027')$$, 'la unidad sigue su equipo de punta a punta');
select is((select count(*)::int from proyectos_sustitucion), 1, 'y ve solo el proyecto que la incluye');
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from seguimiento_sustitucion), 0, 'otra unidad no ve el seguimiento');
select is((select count(*)::int from proyectos_sustitucion), 0, 'ni el proyecto');
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from seguimiento_sustitucion), 1, 'la regional sí');

-- Un proyecto que solo tiene la ampliación también lo ve la unidad
reset role; select login_como('coord@test');
select proyecto_de_necesidad((select id from necesidades_equipo where tipo='sustitucion'), null);
select is((select count(*)::int from proyecto_equipos), 0, 'Coordinación quita la sustitución del proyecto');
reset role; select login_como('unidad.a@test');
select is((select nombre from proyectos_sustitucion), 'Monitores 2027', 'la unidad ve el proyecto de su ampliación');

-- El dictamen autorizado saca el equipo del inventario, pero el seguimiento no se pierde
select guardar_dictamen((select id from solicitudes_baja), '{"formato":"B","resultado":"procede"}');
select avanzar_baja((select id from solicitudes_baja), 'en_revision', null);
reset role; select login_como('coord@test');
select avanzar_baja((select id from solicitudes_baja), 'autorizada', null);
reset role; select login_como('unidad.a@test');
select results_eq($$select necesidad_estado::text, baja_estado::text, estado_registro::text from seguimiento_sustitucion$$,
  $$values ('aprobada', 'autorizada', 'baja')$$, 'sigue visible para la unidad después de autorizada la baja');

-- Se pide la sustitución de un equipo que ya había salido con dictamen
reset role; select login_como('coord@test');
select avanzar_necesidad((select id from necesidades_equipo where tipo='sustitucion'), 'cancelada', 'Se vuelve a pedir');
select is((select count(*)::int from seguimiento_sustitucion), 0, 'cancelada, sale del seguimiento');
reset role; select login_como('unidad.a@test');
select lives_ok($$select pedir_equipo(jsonb_build_object('tipo','sustitucion','equipo_id',(select equipo_id from solicitudes_baja),'equipo_requerido','Monitor','justificacion','Ya salió con dictamen'))$$,
  'se puede pedir después de la baja autorizada');
select is((select count(*)::int from solicitudes_baja), 1, 'sin abrir otro dictamen');
reset role; select login_como('coord@test');
select dar_baja((select id from equipos where serie='A-VENT-1'), 'Registro duplicado');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','sustitucion','equipo_id',(select id from equipos where serie='A-VENT-1'),'equipo_requerido','x','justificacion','x'))$$,
  'P0001', 'El equipo no existe o está dado de baja', 'pero no por un registro eliminado sin dictamen');

-- Cancelar una ampliación aprobada la saca de su proyecto
select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'cancelada', 'Sin espacio');
select is((select proyecto_id from necesidades_equipo where tipo='ampliacion'), null, 'la ampliación cancelada sale del proyecto');
select throws_ok($$select proyecto_de_necesidad((select id from necesidades_equipo where tipo='ampliacion'), (select min(id) from proyectos_sustitucion))$$,
  'P0001', 'Primero apruebe la petición; después se agrega a un proyecto', 'y ya no se agrega');

-- Un equipo puesto directo en un proyecto también aparece, sin petición
select agregar_equipo_proyecto((select id from proyectos_sustitucion where nombre='Otro'), (select id from equipos where serie='C-DESF-1'));
select results_eq($$select necesidad_folio, baja_folio, proyecto_nombre from seguimiento_sustitucion where serie='C-DESF-1'$$,
  $$values (null::text, null::text, 'Otro')$$, 'el equipo de un proyecto sin petición ni dictamen también se sigue');
select ok(not has_table_privilege('anon', 'seguimiento_sustitucion', 'select'), 'sin sesión no se ve');

select * from finish();
rollback;
