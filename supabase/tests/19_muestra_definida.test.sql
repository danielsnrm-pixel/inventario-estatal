begin;
select plan(14);

update cat_cnis set clasificacion = 'QUIRÓFANO/UNIDAD DE CUIDADOS INTENSIVOS' where clave = '531.001';
update cat_cnis set clasificacion = 'EQUIPO ELECTROMÉDICO' where clave = '531.002';

select login_como('unidad.a@test');
select throws_ok($$select contar_muestra('SLTEST000001', '{"criticidad": 1}')$$, 'P0001', 'Solo Coordinación o administrador planean visitas', 'la unidad no consulta muestras');

reset role; select login_como('coord@test');
select is(contar_muestra('SLTEST000001', null), 2, 'sin criterios cuenta todo el inventario activo');
select is(contar_muestra('SLTEST000001', '{"criticidad": 1}'), 1, 'por criticidad');
select is(contar_muestra('SLTEST000001', '{"nivel_tecnologico": "alta"}'), 1, 'por nivel tecnológico');
select is(contar_muestra('SLTEST000001', '{"clasificacion": "EQUIPO ELECTROMÉDICO"}'), 1, 'por clasificación del catálogo');
select is(contar_muestra('SLTEST000001', format('{"area_id": %s}', (select id from areas where nombre = 'Urgencias'))::jsonb), 1, 'por área');
select is(contar_muestra('SLTEST000001', '{"cnis_clave": "531.001", "criticidad": 2}'), 0, 'los criterios se combinan');
select throws_ok($$select contar_muestra('SLTEST000001', '{"color": "rojo"}')$$, 'P0001', 'Criterio desconocido: color', 'rechaza criterios desconocidos');

select throws_ok($$select crear_visita('SLTEST000001', current_date, 100, '{"criticidad": 3}')$$, 'P0001',
  'Ningún equipo activo de la unidad cumple esos criterios', 'avisa si nadie cumple los criterios');
select ok(crear_visita('SLTEST000001', current_date, 100, '{"nivel_tecnologico": "alta", "area_id": ""}') > 0, 'crea visita con muestra definida');
select is((select e.serie from visita_equipos ve join equipos e on e.id = ve.equipo_id), 'A-VENT-1', 'la muestra solo trae equipos que cumplen');
select is((select tipo_muestra || ' ' || criterios::text from visitas_validacion), 'definida {"nivel_tecnologico": "alta"}', 'guarda el tipo y los criterios sin los vacíos');

select ok(crear_visita('SLTEST000002', current_date, 100, '{}') > 0, 'crea visita con criterios vacíos');
select is((select tipo_muestra from visitas_validacion where clues = 'SLTEST000002'), 'aleatoria', 'criterios vacíos = muestra aleatoria');

select * from finish();
rollback;
