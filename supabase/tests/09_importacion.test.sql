begin;
select plan(10);
select login_como('coord@test');
select throws_ok($$select importar_equipos('x.xlsx', '[]'::jsonb)$$, 'P0001', 'Solo el administrador importa datos', 'coordinación no importa');
reset role; select login_como('admin@test');
create temp table r as select * from importar_equipos('HG_PRUEBA_A.xlsx', $j$[
 {"clues":"SLTEST000001","area":"Quirófano","area_original":"QX","nombre_original":"ELECTROCAUTERIO","cnis_clave":"531.002","marca":"Valleylab","modelo":"FT10","serie":"Q-1","estado":"funcional","costo":350000},
 {"clues":"SLFALSA00001","nombre_original":"X","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"VENTILADOR","serie":"A-VENT-1","num_inventario":"INV 001","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"MONITOR","serie":"Q-9","estado":"roto"},
 {"clues":"SLTEST000001","nombre_original":"MONITOR","cnis_clave":"999.999","serie":"Q-8","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"ELECTROCAUTERIO","serie":"Q-1","estado":"funcional"}
]$j$::jsonb);
select is((select aceptados from r), 1, '1 aceptado');
select is((select rechazados from r), 5, '5 rechazados');
select is((select rechazos->0->>'motivo' from r), 'CLUES inexistente', 'motivo CLUES');
select is((select rechazos->1->>'motivo' from r), 'Serie repetida en la unidad', 'motivo serie repetida en base');
select is((select rechazos->2->>'motivo' from r), 'Estado inválido', 'motivo estado');
select is((select rechazos->3->>'motivo' from r), 'Clave CNIS inexistente', 'motivo CNIS');
select is((select rechazos->4->>'motivo' from r), 'Serie repetida en la unidad', 'serie repetida dentro del mismo archivo');
select is((select archivo_origen || '|' || (importacion_id = (select id from r))::text || '|' || (select nombre from areas where id = area_id) from equipos where serie='Q-1'),
  'HG_PRUEBA_A.xlsx|true|Quirófano', 'equipo con origen, importación y área nueva');
select is((select costo from equipo_costos where equipo_id = (select id from equipos where serie='Q-1')), 350000::numeric, 'costo cargado');
select * from finish();
rollback;
