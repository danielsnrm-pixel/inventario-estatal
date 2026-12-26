begin;
select plan(58);

-- 1. La unidad pide la sustitución de un equipo suyo: se toman sus datos y se inicia el dictamen
select login_como('unidad.a@test');
select matches(pedir_equipo(jsonb_build_object('tipo', 'sustitucion', 'equipo_id', (select id from equipos where serie='A-MON-1'),
  'equipo_requerido', 'Monitor de signos vitales', 'cnis_clave', '531.002', 'cantidad', 5, 'finalidad', 'actualizacion',
  'justificacion', 'Pantalla rota, sin refacción')), '^NE-\d{5}$', 'la unidad pide la sustitución y recibe folio');
select is((select clues from necesidades_equipo), 'SLTEST000001', 'la unidad sale del equipo');
select is((select a.nombre from necesidades_equipo n join areas a on a.id = n.area_id), 'Urgencias', 'el servicio sale del equipo');
select is((select cantidad from necesidades_equipo), 1, 'la sustitución siempre es de un equipo');
select is((select finalidad from necesidades_equipo), null, 'y no lleva finalidad');
select is((select estado::text from necesidades_equipo), 'enviada', 'entra por revisar');
select is((select estado::text from solicitudes_baja where equipo_id = (select id from equipos where serie='A-MON-1')), 'solicitada',
  'se inicia el proceso de baja del equipo');
select is((select motivo from solicitudes_baja limit 1), 'Pantalla rota, sin refacción', 'con la misma justificación');
select is((select estado::text from equipos where serie='A-MON-1'), 'espera_baja', 'el equipo pasa a espera de baja');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo', 'sustitucion', 'equipo_id', (select id from equipos where serie='A-MON-1'),
  'equipo_requerido', 'x', 'justificacion', 'x'))$$, 'P0001', 'Este equipo ya tiene una petición de sustitución', 'no se pide dos veces');

-- Con un dictamen ya abierto, se aprovecha
select solicitar_baja((select id from equipos where serie='A-VENT-1'), 'Compresor dañado');
select lives_ok($$select pedir_equipo(jsonb_build_object('tipo', 'sustitucion', 'equipo_id', (select id from equipos where serie='A-VENT-1'),
  'equipo_requerido', 'Ventilador', 'justificacion', 'Compresor dañado'))$$, 'se puede pedir con el dictamen ya iniciado');
select is((select count(*)::int from solicitudes_baja where equipo_id = (select id from equipos where serie='A-VENT-1')), 1, 'y no se duplica el dictamen');

-- 2. Ampliación y nueva tecnología
select throws_ok($$select pedir_equipo('{"tipo":"ampliacion","clues":"SLTEST000001","equipo_requerido":"Monitor","justificacion":"x"}')$$,
  'P0001', 'Elija el servicio que necesita el equipo', 'la ampliación pide el servicio');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000001','area_id',(select min(id) from areas),'justificacion','x'))$$,
  'P0001', 'Escriba el equipo que necesita', 'y el equipo');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000001','area_id',(select min(id) from areas),'equipo_requerido','Monitor'))$$,
  'P0001', 'Escriba la justificación', 'y la justificación');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000001','area_id',(select min(id) from areas),'equipo_requerido','Monitor','justificacion','x','cantidad',0))$$,
  'P0001', 'La cantidad debe ser de 1 a 999', 'y una cantidad válida');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000001','area_id',(select min(id) from areas),'equipo_requerido','Monitor','justificacion','x','cnis_clave','999'))$$,
  'P0001', 'La clave CNIS no está en el catálogo', 'la clave CNIS, si se pone, debe existir');
select lives_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000001','area_id',(select id from areas where nombre='Urgencias'),
  'equipo_requerido','Monitor de signos vitales','cnis_clave','531.002','justificacion','Se abrieron 4 camas','cantidad',4))$$, 'pide una ampliación');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','nueva_tecnologia','clues','SLTEST000001','area_id',(select min(id) from areas),'equipo_requerido','Tomógrafo','justificacion','x'))$$,
  'P0001', 'Indique si es para ampliar la cartera de servicios o para actualizar la tecnología', 'la nueva tecnología pide su finalidad');
select lives_ok($$select pedir_equipo(jsonb_build_object('tipo','nueva_tecnologia','clues','SLTEST000001','area_id',(select min(id) from areas),
  'equipo_requerido','Tomógrafo de 64 cortes','justificacion','Hoy se refiere a otra unidad','finalidad','ampliar_cartera'))$$, 'pide nueva tecnología sin clave CNIS');
select throws_ok($$select pedir_equipo('{"tipo":"otro"}')$$, 'P0001', 'Elija qué necesita: sustitución, ampliación o nueva tecnología', 'solo tres tipos');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000002','area_id',(select min(id) from areas),'equipo_requerido','x','justificacion','x'))$$,
  'P0001', 'Solo la unidad, su oficina regional o Coordinación piden equipo para la unidad', 'la unidad no pide para otra');
select throws_ok($$insert into necesidades_equipo(tipo,clues,equipo_requerido,justificacion,solicitada_por,solicitada_por_nombre) values ('ampliacion','SLTEST000001','x','x',auth.uid(),'x')$$,
  '42501', null, 'no se escribe directo en la tabla');
select throws_ok($$select solicitada_por from necesidades_equipo$$, '42501', null, 'quién la pidió no se lee por identificador');
select throws_ok($$select paso_necesidad(1, 'aprobada', 'x')$$, '42501', null, 'los pasos solo los escribe la base');

-- La unidad no revisa ni aprueba
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'revisada', null)$$,
  'P0001', 'Solo la oficina regional o Coordinación revisan la petición', 'la unidad no se revisa a sí misma');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'aprobada', null)$$,
  'P0001', 'Solo Coordinación aprueba o no aprueba la petición', 'ni se aprueba');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'devuelta', 'x')$$,
  'P0001', 'Solo quien revisa la petición la regresa para corrección', 'ni la regresa');

-- 3. Otra unidad y otra región no la ven
reset role; select login_como('unidad.b@test');
select is((select count(*)::int from necesidades_equipo), 0, 'otra unidad no ve las peticiones');
select is((select count(*)::int from necesidades_equipo_pasos), 0, 'ni su historial');
select throws_ok($$select pedir_equipo('{"tipo":"sustitucion","equipo_id":4,"equipo_requerido":"x","justificacion":"x"}')$$,
  'P0001', 'El equipo no existe', 'ni pide sustituir equipo ajeno');
select throws_ok($$select avanzar_necesidad(1, 'cancelada', 'x')$$, 'P0001', 'La petición no existe', 'ni la cancela aunque conozca el número');
reset role; select login_como('regional.centro@test', 'aal1');
select is((select count(*)::int from necesidades_equipo), 0, 'la regional sin verificación en dos pasos no ve nada');

-- 4. La oficina regional revisa
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from necesidades_equipo), 4, 'la regional ve las de sus unidades');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'devuelta', ' ')$$,
  'P0001', 'Escriba una nota que explique el cambio', 'regresar pide nota');
select lives_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'devuelta', 'Falta el número de camas')$$, 'la regresa para corregir');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='nueva_tecnologia'), 'aprobada', null)$$,
  'P0001', 'Solo Coordinación aprueba o no aprueba la petición', 'la regional no aprueba');
select lives_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='nueva_tecnologia'), 'revisada', 'Procede')$$, 'da su visto bueno');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='nueva_tecnologia'), 'devuelta', 'x')$$,
  'P0001', 'Solo quien revisa la petición la regresa para corrección', 'ya revisada, solo Coordinación la regresa');
select lives_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000002','area_id',(select min(id) from areas),'equipo_requerido','Báscula','justificacion','x'))$$,
  'la regional pide para una de sus unidades');
select is((select estado::text from necesidades_equipo where clues='SLTEST000002'), 'revisada', 'y entra ya revisada');
select throws_ok($$select pedir_equipo(jsonb_build_object('tipo','ampliacion','clues','SLTEST000003','area_id',(select min(id) from areas),'equipo_requerido','x','justificacion','x'))$$,
  'P0001', 'Solo la unidad, su oficina regional o Coordinación piden equipo para la unidad', 'no pide para otra región');

-- 5. La unidad corrige y reenvía
reset role; select login_como('unidad.a@test');
select throws_ok($$select corregir_necesidad((select id from necesidades_equipo where tipo='nueva_tecnologia'), '{"equipo_requerido":"x","justificacion":"x"}')$$,
  'P0001', 'Solo se corrige una petición regresada para corrección', 'solo corrige lo que le regresaron');
select lives_ok($$select corregir_necesidad((select id from necesidades_equipo where tipo='ampliacion'),
  jsonb_build_object('equipo_requerido','Monitor de signos vitales','justificacion','4 camas nuevas','cantidad',3,'area_id',(select id from areas where nombre='Urgencias')))$$, 'corrige');
select results_eq($$select estado::text, cantidad from necesidades_equipo where tipo='ampliacion'$$, $$values ('enviada', 3)$$, 'y vuelve a quedar por revisar');

-- 6. Coordinación decide
reset role; select login_como('coord@test');
select lives_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='nueva_tecnologia'), 'aprobada', null)$$, 'Coordinación aprueba');
select lives_ok($$select avanzar_necesidad((select id from necesidades_equipo n where equipo_requerido='Monitor de signos vitales' and tipo='sustitucion'), 'aprobada', null)$$,
  'y puede decidir aunque la regional no haya revisado');
select is((select estado::text from solicitudes_baja where motivo='Pantalla rota, sin refacción'), 'solicitada', 'aprobar la petición no autoriza la baja');
select is((select estado_registro::text from equipos where serie='A-MON-1'), 'activo', 'el equipo sigue en el inventario');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where equipo_requerido='Ventilador'), 'no_aprobada', null)$$,
  'P0001', 'Escriba una nota que explique el cambio', 'no aprobar pide nota');
select lives_ok($$select avanzar_necesidad((select id from necesidades_equipo where equipo_requerido='Ventilador'), 'no_aprobada', 'Se repara')$$, 'no aprueba');
select is((select estado::text from solicitudes_baja where motivo='Compresor dañado'), 'solicitada', 'su dictamen sigue su propio proceso');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where equipo_requerido='Ventilador'), 'aprobada', null)$$,
  'P0001', 'La petición ya está cerrada', 'una petición cerrada no se reabre');

reset role; select login_como('unidad.a@test');
select throws_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='nueva_tecnologia'), 'cancelada', 'x')$$,
  'P0001', 'Una petición aprobada solo la cancela Coordinación', 'la unidad no cancela lo aprobado');
select lives_ok($$select avanzar_necesidad((select id from necesidades_equipo where tipo='ampliacion'), 'cancelada', 'Ya no se requiere')$$, 'pero sí lo que sigue en trámite');
select lives_ok($$select pedir_equipo(jsonb_build_object('tipo', 'sustitucion', 'equipo_id', (select id from equipos where serie='A-VENT-1'),
  'equipo_requerido', 'Ventilador', 'justificacion', 'Volvió a fallar'))$$, 'tras un "no aprobada" se puede pedir de nuevo');

-- 7. Lo que hace el administrador figura como Coordinación
reset role; select login_como('admin@test');
select avanzar_necesidad((select id from necesidades_equipo where clues='SLTEST000002'), 'aprobada', null);
select results_eq($$select autor_nombre, nivel::text from necesidades_equipo_pasos order by id desc limit 1$$,
  $$values ('Coordinación', 'coordinacion')$$, 'el administrador no se delata');
select ok(exists (select 1 from bitacora where tabla='necesidades_equipo' and accion='alta'), 'todo queda en la bitácora');

select * from finish();
rollback;
