-- Datos mínimos para pruebas locales. No usar en producción.
insert into oficinas_regionales(nombre) values ('Centro'), ('Huasteca Norte');
insert into unidades(clues,nombre,tipo,oficina_id,es_hospital) values
 ('SLTEST000001','Hospital de Prueba A','Hospital General',(select id from oficinas_regionales where nombre='Centro'),true),
 ('SLTEST000002','Centro de Salud Prueba B','Centro de Salud',(select id from oficinas_regionales where nombre='Centro'),false),
 ('SLTEST000003','Hospital de Prueba C','Hospital Comunitario',(select id from oficinas_regionales where nombre='Huasteca Norte'),true);
insert into cat_cnis(clave,nombre,tipo_bien,nivel_tecnologico,criticidad) values
 ('531.001','Ventilador volumétrico','Equipo médico','alta',1),
 ('531.002','Monitor de signos vitales','Equipo médico','mediana',2),
 ('531.003','Desfibrilador','Equipo médico','mediana',1),
 ('531.004','Báscula con estadímetro','Equipo médico','baja',3),
 ('531.005','Refrigerador para vacunas','Red de frío','mediana',1);
insert into areas(nombre) values ('Urgencias'),('Terapia intensiva'),('Consulta externa'),('Inmunizaciones');
insert into auth.users(id,email) values
 ('00000000-0000-0000-0000-0000000000a1','unidad.a@test'),
 ('00000000-0000-0000-0000-0000000000b1','unidad.b@test'),
 ('00000000-0000-0000-0000-0000000000c1','unidad.c@test'),
 ('00000000-0000-0000-0000-0000000000d1','regional.centro@test'),
 ('00000000-0000-0000-0000-0000000000e1','coord@test'),
 ('00000000-0000-0000-0000-0000000000f1','admin@test'),
 ('00000000-0000-0000-0000-000000000099','inactivo@test');
insert into perfiles(user_id,nombre,nivel,clues,oficina_id,activo) values
 ('00000000-0000-0000-0000-0000000000a1','Usuario Unidad A','unidad','SLTEST000001',null,true),
 ('00000000-0000-0000-0000-0000000000b1','Usuario Unidad B','unidad','SLTEST000002',null,true),
 ('00000000-0000-0000-0000-0000000000c1','Usuario Unidad C','unidad','SLTEST000003',null,true),
 ('00000000-0000-0000-0000-0000000000d1','Oficina Centro','oficina_regional',null,(select id from oficinas_regionales where nombre='Centro'),true),
 ('00000000-0000-0000-0000-0000000000e1','Coordinación','coordinacion',null,null,true),
 ('00000000-0000-0000-0000-0000000000f1','Administrador','admin',null,null,true),
 ('00000000-0000-0000-0000-000000000099','Inactivo','unidad','SLTEST000001',null,false);
insert into cnis_costos(clave,costo_referencia) values ('531.001',850000),('531.002',120000),('531.003',180000),('531.004',9000),('531.005',95000);
-- Equipos de prueba (el primero recibe el folio EM-000001).
insert into equipos(clues,area_id,nombre_original,cnis_clave,marca,modelo,serie,num_inventario,estado) values
 ('SLTEST000001',(select id from areas where nombre='Terapia intensiva'),'VENTILADOR','531.001','Hamilton','C1','A-VENT-1','INV-001','funcional'),
 ('SLTEST000001',(select id from areas where nombre='Urgencias'),'MONITOR S.V.','531.002','Mindray','uMEC10','A-MON-1',null,'no_funcional'),
 ('SLTEST000002',(select id from areas where nombre='Inmunizaciones'),'REFRIGERADOR BIOLOGICOS','531.005','Vestfrost','MK204','B-REF-1',null,'funcional'),
 ('SLTEST000003',(select id from areas where nombre='Urgencias'),'DESFIBRILADOR','531.003','Zoll','M2','C-DESF-1',null,'funcional');
insert into equipo_costos(equipo_id,costo) select id, 900000 from equipos where serie='A-VENT-1';
