begin;
select plan(31);

-- Carga del catálogo CNIS: solo el administrador.
select login_como('coord@test');
select throws_ok($$select cargar_catalogo_cnis('[]')$$, 'P0001', 'Solo el administrador carga catálogos', 'coordinación no carga catálogos');
reset role; select login_como('admin@test');
create temp table r_cnis as select cargar_catalogo_cnis($j$[
  {"clave":"531.005.0017","nombre":"ACELERADOR LINEAL DE ALTA ENERGIA","nivel":"ALTA","clasificacion":"EQUIPO DE RADIOTERAPIA"},
  {"clave":"531.619.0403","nombre":"MONITOR DE SIGNOS VITALES","nivel":"MYB","tipo_bien":"EQUIPO MÉDICO","criticidad":"2"},
  {"clave":"531.001","nombre":"Ventilador volumétrico","nivel":"alta"},
  {"clave":"531.234.0019","nombre":"","nivel":"ALTA"},
  {"clave":"531.234.0020","nombre":"X","nivel":"SUPER"},
  {"clave":"531.234.0021","nombre":"X","criticidad":"5"}]$j$) as x;
select is((select (x->>'nuevas')::int from r_cnis), 2, 'dos claves nuevas');
select is((select jsonb_array_length(x->'rechazos') from r_cnis), 4, 'cuatro renglones rechazados');
select is((select string_agg(e->>'motivo', '|' order by (e->>'fila')::int) from r_cnis, jsonb_array_elements(x->'rechazos') e),
  'Clave CNIS inválida|Falta el nombre|Nivel tecnológico inválido|Criticidad inválida (1, 2 o 3)', 'motivos de rechazo');
select is((select nivel_tecnologico::text || '|' || coalesce(criticidad::text, 'por asignar') from cat_cnis where clave = '531.005.0017'),
  'alta|por asignar', 'ALTA se normaliza; criticidad queda por asignar');
select is((select nivel_tecnologico::text || '|' || criticidad from cat_cnis where clave = '531.619.0403'),
  'mediana_baja|2', 'MYB se guarda como mediana/baja');
select is((select clasificacion from cat_cnis where clave = '531.005.0017'), 'EQUIPO DE RADIOTERAPIA', 'guarda la clasificación');

-- Recargar sin criticidad no borra la asignada; con criticidad la cambia y se propaga a los equipos.
create temp table r2 as select cargar_catalogo_cnis($j$[
  {"clave":"531.619.0403","nombre":"MONITOR DE SIGNOS VITALES","nivel":"MYB"},
  {"clave":"531.005.0017","nombre":"ACELERADOR LINEAL DE ALTA ENERGIA","nivel":"ALTA","clasificacion":"EQUIPO DE RADIOTERAPIA"}]$j$) as x;
select is((select criticidad from cat_cnis where clave = '531.619.0403'), 2::smallint, 'una criticidad vacía no borra la asignada');
select is((select (x->>'actualizadas')::int from r2), 0, 'renglones sin cambios no cuentan como actualizados');
insert into equipos(clues, nombre_original, cnis_clave, estado, serie) values ('SLTEST000001', 'ACELERADOR', '531.005.0017', 'funcional', 'ACL-1');
select is((select criticidad from equipos where serie = 'ACL-1'), null::smallint, 'equipo con clave sin criticidad queda por asignar');
select cargar_catalogo_cnis('[{"clave":"531.005.0017","nombre":"ACELERADOR LINEAL DE ALTA ENERGIA","criticidad":"2"}]');
select is((select criticidad from equipos where serie = 'ACL-1'), 2::smallint, 'la criticidad asignada se propaga a los equipos');
select ok(exists(select 1 from bitacora where tabla = 'cat_cnis' and registro_id = '531.005.0017' and accion = 'importacion'),
  'la carga del catálogo queda en bitácora');

-- Regiones.
create temp table r_reg as select cargar_catalogo_regiones($j$[
  {"nombre":"Huasteca  Sur","centros_salud":"40","hospitales":"3"},
  {"nombre":"centro","centros_salud":"55"},
  {"nombre":"Altiplano","hospitales":"dos"},
  {"nombre":""}]$j$) as x;
select is((select x->>'nuevas' || '/' || (x->>'actualizadas') || '/' || jsonb_array_length(x->'rechazos') from r_reg), '1/1/2',
  'una región nueva, una actualizada, dos rechazos');
select is((select centros_salud_esperados || '|' || hospitales_esperados from oficinas_regionales where nombre = 'Huasteca Sur'),
  '40|3', 'región nueva con sus totales (espacios normalizados)');
select is((select centros_salud_esperados from oficinas_regionales where nombre = 'Centro'), 55, 'región existente: se busca sin importar mayúsculas');

-- CLUES de referencia.
create temp table r_cl as select cargar_catalogo_clues($j$[
  {"clues":"spimb002101","nombre":"16 DE SEPTIEMBRE","categoria":"Centro de salud","municipio":"Tamazunchale","region":"Huasteca Sur"},
  {"clues":"SPIMB000042","nombre":"HOSPITAL BÁSICO COMUNITARIO AQUISMÓN","categoria":"hospital"},
  {"clues":"","nombre":"SIN CLUES"},
  {"clues":"SPIMB000771","nombre":"ACAYO","region":"Inexistente"},
  {"clues":"SPIMB000772","nombre":"X","categoria":"clínica"}]$j$) as x;
select is((select x->>'nuevas' || '/' || jsonb_array_length(x->'rechazos') from r_cl), '2/3', 'dos CLUES nuevas, tres rechazadas');
select is((select c.categoria || '|' || o.nombre from cat_clues c join oficinas_regionales o on o.id = c.oficina_id where clues = 'SPIMB002101'),
  'centro_salud|Huasteca Sur', 'CLUES normalizada, ligada a su región');
select is((select string_agg(e->>'motivo', '|' order by (e->>'fila')::int) from r_cl, jsonb_array_elements(x->'rechazos') e),
  'CLUES inválida|Oficina regional no registrada|Categoría inválida (centro de salud u hospital)', 'motivos de rechazo de CLUES');
select cargar_catalogo_clues('[{"clues":"SPIMB000042","nombre":"HOSPITAL BÁSICO COMUNITARIO AQUISMÓN"}]');
select is((select categoria from cat_clues where clues = 'SPIMB000042'), 'hospital', 'recargar sin categoría no la borra');

-- Quién ve el catálogo de CLUES.
reset role; select login_como('regional.centro@test');
select is((select count(*)::int from cat_clues), 0, 'la oficina regional no ve el catálogo de CLUES');
select throws_ok($$select cargar_catalogo_clues('[]')$$, 'P0001', 'Solo el administrador carga catálogos', 'regional no carga catálogos');
reset role; select login_como('coord@test');
select is((select count(*)::int from cat_clues), 2, 'coordinación consulta el catálogo de CLUES');

-- Tablero: equipo crítico no funcional y totales según el nivel.
reset role;
update equipos set estado = 'no_funcional' where serie = 'C-DESF-1';
update equipos set estado = 'espera_baja' where serie = 'B-REF-1';
select login_como('coord@test');
select is((select count(*)::int from tablero_criticos), 2, 'coordinación ve los críticos no funcionales de todo el estado');
select is((select sum(equipos)::int from tablero_totales), 5, 'coordinación: total estatal de equipos activos');
select is((select sum(equipos)::int from tablero_totales where estado = 'no_funcional'), 2, 'totales por estado');
select is((select sum(equipos)::int from tablero_totales where oficina = 'Huasteca Norte'), 1, 'totales por región');
select is((select sum(equipos)::int from tablero_totales where criticidad = 2), 2, 'totales por criticidad');
reset role; select login_como('regional.centro@test');
select is((select string_agg(folio || ':' || estado, ',' order by folio) from tablero_criticos),
  (select folio || ':espera_baja' from equipos where serie = 'B-REF-1'), 'regional: solo los críticos de su región');
select is((select sum(equipos)::int from tablero_totales), 4, 'regional: solo los equipos de su región');
reset role; select login_como('unidad.c@test');
select is((select count(*)::int from tablero_criticos), 1, 'la unidad ve sus propios críticos no funcionales');
select is((select sum(equipos)::int from tablero_totales), 1, 'la unidad ve solo sus totales');

select * from finish();
rollback;
