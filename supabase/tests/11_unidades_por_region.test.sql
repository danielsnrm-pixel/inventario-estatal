begin;
select plan(22);

-- Visibilidad del catálogo de unidades.
select login_como('regional.centro@test');
select is((select count(*)::int from unidades), 2, 'regional ve solo las unidades de su región');
select is((select count(*)::int from unidades where clues = 'SLTEST000003'), 0, 'regional no ve unidades de otra región');
select is((select count(*)::int from resumen_unidades), 2, 'resumen de regional: solo sus unidades');
select is((select equipos from resumen_unidades where clues = 'SLTEST000001'), 2, 'resumen cuenta los equipos activos');
select is((select count(*)::int from directorio_unidades()), 3, 'el directorio para préstamos lista todas');
select throws_ok($$select registrar_unidad('{"clues":"SLNUEVA00001","nombre":"X","categoria":"hospital","oficina_id":1}')$$,
  'P0001', 'Solo Coordinación o administrador registran unidades', 'regional no registra unidades');
reset role; select login_como('unidad.a@test');
select is((select count(*)::int from unidades), 1, 'unidad ve solo la suya');
reset role; select login_como('coord@test');
select is((select count(*)::int from unidades), 3, 'coordinación ve todas');
select is((select count(*)::int from resumen_unidades), 3, 'resumen de coordinación: todas');

-- Validaciones al registrar.
select throws_ok($$select registrar_unidad('{"clues":"no válida!","nombre":"X","categoria":"hospital","oficina_id":1}')$$,
  'P0001', 'CLUES inválida', 'CLUES inválida');
select throws_ok($$select registrar_unidad('{"clues":"SLNUEVA00001","nombre":"X","oficina_id":1}')$$,
  'P0001', 'Indique si la unidad es centro de salud u hospital', 'falta categoría');
select throws_ok($$select registrar_unidad('{"clues":"SLNUEVA00001","nombre":"X","categoria":"hospital"}')$$,
  'P0001', 'Indique la oficina regional', 'falta región');

-- Importar inventario de una unidad nueva: la registra en su región.
reset role; select login_como('coord@test');
select throws_ok($$select importar_inventario_unidad('{}', 'x.xlsx', '[]')$$, 'P0001', 'Solo el administrador importa datos',
  'coordinación no importa inventario');
reset role; select login_como('admin@test');
create temp table r as select importar_inventario_unidad(
  jsonb_build_object('clues', ' slnueva00001 ', 'nombre', 'Centro de Salud Nuevo', 'categoria', 'centro_salud',
    'tipo', 'Centro de Salud', 'municipio', 'Ciudad Valles', 'oficina_id', (select id from oficinas_regionales where nombre = 'Huasteca Norte')),
  'CS_NUEVO.xlsx', $j$[
   {"nombre_original":"BASCULA","estado":"funcional","serie":"N-1"},
   {"clues":"SLNUEVA00001","nombre_original":"REFRIGERADOR","estado":"funcional"},
   {"nombre_original":"MONITOR","estado":"roto"}]$j$) as x;
select is((select x->>'clues' from r), 'SLNUEVA00001', 'CLUES normalizada');
select is((select (x->>'nueva')::boolean from r), true, 'unidad nueva');
select is((select (x->'importacion'->>'aceptados')::int || '/' || (x->'importacion'->>'rechazados') from r), '2/1', '2 aceptados, 1 rechazado');
select is((select o.nombre || '|' || u.es_hospital || '|' || u.municipio from unidades u join oficinas_regionales o on o.id = u.oficina_id
           where clues = 'SLNUEVA00001'), 'Huasteca Norte|false|Ciudad Valles', 'unidad ligada a su región');
select is((select clues from importaciones where id = (select (x->'importacion'->>'id')::bigint from r)), 'SLNUEVA00001', 'importación ligada a la unidad');

select throws_ok($$select importar_inventario_unidad(
  jsonb_build_object('clues','SLNUEVA00001','nombre','Centro de Salud Nuevo','categoria','centro_salud','oficina_id',1),
  'MEZCLA.xlsx', '[{"clues":"SLTEST000001","nombre_original":"X","estado":"funcional"}]')$$,
  'P0001', 'El archivo trae renglones de otra unidad (CLUES SLTEST000001); cargue un archivo por unidad', 'archivo con otra unidad se rechaza');

-- Actualizar una unidad existente cambiándola de región.
select is((select (registrar_unidad(jsonb_build_object('clues','SLNUEVA00001','nombre','CS Nuevo','categoria','centro_salud',
  'oficina_id',(select id from oficinas_regionales where nombre='Centro'))) ->> 'oficina_anterior')::int),
  (select id from oficinas_regionales where nombre = 'Huasteca Norte'), 'avisa la región anterior');
reset role; select login_como('regional.centro@test');
select is((select nombre || '|' || equipos from resumen_unidades where clues = 'SLNUEVA00001'), 'CS Nuevo|2', 'la nueva región ya la ve con sus equipos');
reset role;
select ok(exists(select 1 from bitacora where tabla = 'unidades' and registro_id = 'SLNUEVA00001' and dato = 'oficina_id'),
  'el cambio de región queda en bitácora');

select * from finish();
rollback;
