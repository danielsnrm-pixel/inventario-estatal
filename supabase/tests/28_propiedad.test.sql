begin;
select plan(7);
select login_como('admin@test');
create temp table r as select * from importar_equipos('PROP.xlsx', $j$[
 {"clues":"SLTEST000001","nombre_original":"BOMBA","serie":"P-1","estado":"funcional"},
 {"clues":"SLTEST000001","nombre_original":"BOMBA","serie":"P-2","estado":"funcional","propiedad":"Comodato"},
 {"clues":"SLTEST000001","nombre_original":"BOMBA","serie":"P-3","estado":"funcional","propiedad":" ARRENDAMIENTO "},
 {"clues":"SLTEST000001","nombre_original":"BOMBA","serie":"P-4","estado":"funcional","propiedad":""},
 {"clues":"SLTEST000001","nombre_original":"BOMBA","serie":"P-5","estado":"funcional","propiedad":"prestado"}
]$j$::jsonb);
select is((select aceptados from r), 4, '4 aceptados');
select is((select rechazos->0->>'motivo' from r), 'Propiedad inválida', 'propiedad desconocida se rechaza');
select is((select string_agg(propiedad, ',' order by serie) from equipos where serie in ('P-1','P-2','P-3','P-4')),
  'propio,comodato,arrendamiento,propio', 'sin dato = propio; se aceptan mayúsculas y espacios');
select is((select count(*)::int from equipos where propiedad is null), 0, 'ningún equipo sin propiedad');
select throws_ok($$update equipos set propiedad = null where serie = 'P-1'$$, '23502', null, 'la columna no admite vacío');
select fijar_propiedad((select id from equipos where serie='P-2'), null);
select is((select propiedad from equipos where serie='P-2'), 'propio', 'quitar la propiedad la deja en propio');
select throws_ok($$select fijar_propiedad((select id from equipos where serie='P-1'), 'prestado')$$, 'P0001', 'Propiedad no válida', 'fijar valida el valor');
select * from finish();
rollback;
