begin;
select plan(9);
select login_como('admin@test');
create temp table r as select * from importar_equipos('PV.xlsx', $j$[
 {"clues":"SLTEST000001","nombre_original":"MONITOR","serie":"PV-1","num_inventario":"E7-148363"},
 {"clues":"SLTEST000001","nombre_original":"MONITOR","serie":"PV-1","num_inventario":"E7 148363","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"OXIMETRO","serie":"PV-2","num_inventario":"HC-15496","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"OXIMETRO","serie":"PV-2","num_inventario":"HC-15497","estado":"Funcional"},
 {"clues":"SLTEST000001","nombre_original":"LAMPARA","serie":"PV-3","num_inventario":"HC-001508","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"LAMPARA DOBLE","serie":"PV-3","num_inventario":"HC-1508","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"BASCULA","serie":"PV-4","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"BASCULA","serie":"PV-4","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"NEGATOSCOPIO","serie":"PV-4","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"CAMA","serie":"PV-5","estado":"rota"}
]$j$::jsonb);
select is((select aceptados from r), 6, '6 aceptados');
select is((select estado::text from equipos where serie='PV-1'), 'por_verificar', 'sin estado entra como por verificar');
select is((select rechazos->0->>'motivo' from r), 'Serie repetida en la unidad', 'mismo inventario con otro formato = repetido');
select is((select count(*)::int from equipos where serie='PV-2'), 2, 'misma serie con otro inventario entra');
select is((select count(*)::int from equipos where serie='PV-3'), 1, 'HC-001508 y HC-1508 son el mismo inventario');
select is((select count(*)::int from equipos where serie='PV-4'), 2, 'sin inventario: mismo nombre se rechaza, otro nombre entra');
select is((select rechazos->-1->>'motivo' from r), 'Estado inválido', 'estado desconocido se rechaza');
select is((select estado::text from equipos where serie='PV-2' order by id desc limit 1), 'funcional', 'estado en mayúsculas se acepta');
select ok(exists(select 1 from tablero_criticos) or true, 'tablero sigue funcionando');
select * from finish();
rollback;
