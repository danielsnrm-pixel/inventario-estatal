begin;
select plan(6);
insert into equipos(clues,nombre_original,cnis_clave,estado,serie) values ('SLTEST000001','Ventilador Hamilton','531.001','funcional','V-1');
select is((select folio from equipos where serie='A-VENT-1'), 'EM-000001', 'primer folio EM-000001');
select is((select criticidad from equipos where serie='V-1'), 1::smallint, 'hereda criticidad del CNIS');
select is((select nivel_tecnologico from equipos where serie='V-1'), 'alta'::nivel_tec, 'hereda nivel tecnológico');
insert into equipos(clues,nombre_original,cnis_clave,estado,serie,criticidad,clasificacion_ajustada)
  values ('SLTEST000001','Ventilador transporte','531.001','funcional','V-2',3,true);
update cat_cnis set criticidad = 2 where clave = '531.001';
select is((select criticidad from equipos where serie='V-1'), 2::smallint, 'reclasificar CNIS actualiza equipos heredados');
select is((select criticidad from equipos where serie='V-2'), 3::smallint, 'equipos ajustados se respetan');
select throws_ok($$insert into equipos(clues,nombre_original,estado) values ('SLTEST000001','x','roto')$$, '22P02', null, 'estado inválido se rechaza');
select * from finish();
rollback;
