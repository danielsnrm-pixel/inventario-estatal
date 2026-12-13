// Datos de ejemplo para las capturas de presentación (ficticios).
const U = (clues, nombre, oficina_id, tipo, municipio, altas = false) => ({ clues, nombre, oficina_id, tipo, municipio,
  es_hospital: tipo.startsWith('Hospital'), nivel_atencion: tipo.startsWith('Hospital') ? 'Segundo nivel' : 'Primer nivel', puede_dar_altas: altas });
const unidades = [
  U('SPDEMO000001', 'Hospital General Rioverde', 1, 'Hospital General', 'Rioverde', true), U('SPDEMO000002', 'Hospital General Soledad', 2, 'Hospital General', 'Soledad de Graciano Sánchez'),
  U('SPDEMO000003', 'Hospital General Ciudad Valles', 3, 'Hospital General', 'Ciudad Valles'), U('SPDEMO000004', 'Centro de Salud Cerritos', 1, 'Centro de Salud', 'Cerritos'),
  U('SPDEMO000005', 'Centro de Salud Rayón', 1, 'Centro de Salud', 'Rayón'), U('SPDEMO000006', 'Hospital Comunitario Matehuala', 4, 'Hospital Comunitario', 'Matehuala'),
];
const oficinas = [
  { id: 1, nombre: 'Zona Media', centros_salud_esperados: 38, hospitales_esperados: 3 },
  { id: 2, nombre: 'Centro', centros_salud_esperados: 52, hospitales_esperados: 4 },
  { id: 3, nombre: 'Huasteca', centros_salud_esperados: null, hospitales_esperados: null },
  { id: 4, nombre: 'Altiplano', centros_salud_esperados: 41, hospitales_esperados: 3 },
];
const areas = ['Urgencias', 'Terapia intensiva', 'Quirófano', 'Tococirugía', 'Hospitalización', 'Consulta externa', 'Imagenología', 'Inmunizaciones', 'CEyE', 'Laboratorio']
  .map((nombre, i) => ({ id: i + 1, nombre }));
const A = Object.fromEntries(areas.map(a => [a.nombre, a.id]));
const cnis = {
  '531.034.0028': 'Ventilador volumétrico adulto/pediátrico', '531.619.0403': 'Monitor de signos vitales',
  '531.234.0019': 'Desfibrilador con monitor', '531.341.0120': 'Unidad de electrocirugía',
  '531.562.0015': 'Máquina de anestesia', '531.829.0023': 'Unidad de rayos X fija', '531.105.0011': 'Cuna de calor radiante',
  '531.787.0012': 'Refrigerador para biológicos', '531.302.0010': 'Esterilizador de vapor', '531.020.0050': 'Báscula con estadímetro',
  '531.461.0080': 'Ultrasonido diagnóstico', '531.676.0030': 'Bomba de infusión',
};
const nivel = { '531.034.0028': ['alta', 1], '531.619.0403': ['mediana', 2], '531.234.0019': ['mediana', 1], '531.341.0120': ['mediana', 2],
  '531.562.0015': ['alta', 1], '531.829.0023': ['alta', 2], '531.105.0011': ['mediana', 1], '531.787.0012': ['mediana', 1],
  '531.302.0010': ['mediana', 2], '531.020.0050': ['baja', 3], '531.461.0080': ['alta', 2], '531.676.0030': ['mediana', 1] };
const costo = { '531.034.0028': 865000, '531.619.0403': 118000, '531.234.0019': 176000, '531.341.0120': 210000, '531.562.0015': 1450000,
  '531.829.0023': 2300000, '531.105.0011': 145000, '531.787.0012': 96000, '531.302.0010': 640000, '531.020.0050': 8900, '531.461.0080': 980000, '531.676.0030': 42000 };
let id = 0;
const equipos = [];
const E = (clues, area, cnis_clave, nombre_original, marca, modelo, serie, estado, extra = {}) => {
  id++;
  const [nt, cr] = cnis_clave ? nivel[cnis_clave] : [null, null];
  equipos.push({ id, folio: `EM-${String(id).padStart(6, '0')}`, clues, area_id: A[area], nombre_original, cnis_clave, marca, modelo, serie,
    num_inventario: extra.inv ?? `AF-${String(1000 + id)}`, estado, nivel_tecnologico: nt, criticidad: cr, estado_registro: 'activo',
    tipo_mantenimiento: nt === 'alta' ? 'Contrato AT' : 'Contrato EMyBT', contrato: nt === 'alta' ? 'IB-522-2026' : 'EMyBT-SLP-2027' });
};
const R = 'SPDEMO000001';
E(R, 'Terapia intensiva', '531.034.0028', 'VENTILADOR MECANICO', 'Hamilton', 'C3', 'HC3-20418', 'funcional');
E(R, 'Terapia intensiva', '531.034.0028', 'VENTILADOR', 'Dräger', 'Savina 300', 'ASFK-0192', 'no_funcional');
E(R, 'Terapia intensiva', '531.619.0403', 'MONITOR MULTIPARAMETRO', 'Mindray', 'uMEC12', 'EB-87410', 'funcional');
E(R, 'Urgencias', '531.619.0403', 'MONITOR S.V.', 'Mindray', 'uMEC10', 'EB-66102', 'funcional');
E(R, 'Urgencias', '531.234.0019', 'DESFIBRILADOR', 'Zoll', 'R Series', 'AF14C-0331', 'funcional');
E(R, 'Urgencias', '531.676.0030', 'BOMBA DE INFUSION', 'B. Braun', 'Infusomat Space', 'BB-55120', 'espera_baja');
E(R, 'Quirófano', '531.562.0015', 'MAQUINA DE ANESTESIA', 'Dräger', 'Fabius Plus', 'ARYK-0057', 'funcional');
E(R, 'Quirófano', '531.341.0120', 'ELECTROCAUTERIO', 'Valleylab', 'FT10', 'T3G-21877', 'funcional');
E(R, 'Quirófano', '531.619.0403', 'MONITOR', 'Philips', 'IntelliVue MX450', 'DE6120-551', 'no_funcional');
E(R, 'Tococirugía', '531.105.0011', 'CUNA CALOR RADIANTE', 'GE', 'Panda iRes', 'SDJ-41022', 'funcional');
E(R, 'Imagenología', '531.829.0023', 'EQUIPO RAYOS X', 'Siemens', 'Multix Select DR', 'SM-11873', 'funcional');
E(R, 'Imagenología', '531.461.0080', 'ULTRASONIDO', 'Mindray', 'DC-40', 'UL-70045', 'funcional');
E(R, 'CEyE', '531.302.0010', 'AUTOCLAVE', 'Matachana', 'S1000', 'MT-30981', 'funcional');
E(R, 'Hospitalización', '531.020.0050', 'BASCULA C/ESTADIMETRO', 'Bame', '420', '', 'funcional', { inv: '' });
E(R, 'Urgencias', null, 'ASPIRADOR DE SECRECIONES PORTATIL', 'Thomas', '1130', 'TH-2201', 'funcional');
E('SPDEMO000002', 'Terapia intensiva', '531.034.0028', 'VENTILADOR', 'Puritan Bennett', '840', 'PB-35512', 'funcional');
E('SPDEMO000002', 'Urgencias', '531.234.0019', 'DESFIBRILADOR', 'Philips', 'HeartStart XL+', 'US-9921', 'no_funcional');
E('SPDEMO000003', 'Quirófano', '531.562.0015', 'MAQUINA ANESTESIA', 'Mindray', 'WATO EX-35', 'WT-1188', 'funcional');
E('SPDEMO000004', 'Inmunizaciones', '531.787.0012', 'REFRIGERADOR BIOLOGICO', 'Vestfrost', 'MK 204', 'VF-55871', 'funcional');
E('SPDEMO000005', 'Consulta externa', '531.020.0050', 'BASCULA', 'Seca', '700', 'SC-1209', 'funcional');
E('SPDEMO000006', 'Urgencias', '531.619.0403', 'MONITOR', 'Edan', 'iM8', 'ED-4410', 'funcional');
const costos = Object.fromEntries(equipos.filter(e => e.cnis_clave).map(e => [e.id, costo[e.cnis_clave]]));

module.exports = () => ({
  usuarios: {
    'biomedica.rioverde@demo': { id: 'u1', nombre: 'Daniel Sánchez', nivel: 'unidad', clues: R, oficina_id: null, activo: true },
    'regional.media@demo': { id: 'u2', nombre: 'Oficina Regional Zona Media', nivel: 'oficina_regional', clues: null, oficina_id: 1, activo: true, factor: 'verified' },
    'coordinacion@demo': { id: 'u3', nombre: 'Coordinación Estatal', nivel: 'coordinacion', clues: null, oficina_id: null, activo: true, factor: 'verified' },
    'admin@demo': { id: 'u4', nombre: 'Administrador', nivel: 'admin', clues: null, oficina_id: null, activo: true, factor: 'verified' },
    'enfermeria.cerritos@demo': { id: 'u5', nombre: 'Patricia Sánchez', nivel: 'unidad', clues: 'SPDEMO000004', oficina_id: null, activo: true },
    'cs.rayon@demo': { id: 'u6', nombre: 'Miguel Torres', nivel: 'unidad', clues: 'SPDEMO000005', oficina_id: null, activo: false },
    'regional.centro@demo': { id: 'u7', nombre: 'Oficina Regional Centro', nivel: 'oficina_regional', clues: null, oficina_id: 2, activo: true },
    'subcoordinacion@demo': { id: 'u8', nombre: 'Subcoordinación de Equipo Médico', nivel: 'coordinacion', clues: null, oficina_id: null, activo: true },
  },
  areas, oficinas, unidades, cnis, equipos, costos,
  personal: [
    { id: 1, clues: 'SPDEMO000001', nombre: 'Laura Martínez', puesto: 'Jefa de Conservación', telefono: '487 872 0000 ext. 120', correo: 'conservacion.hgr@demo.mx', activo: true },
    { id: 2, clues: 'SPDEMO000001', nombre: 'Jorge Hernández', puesto: 'Ingeniero biomédico', telefono: '487 872 0000 ext. 125', correo: 'biomedica.hgr@demo.mx', activo: true },
    { id: 3, clues: 'SPDEMO000004', nombre: 'Patricia Sánchez', puesto: 'Responsable de unidad', telefono: '486 863 0000', correo: 'cs.cerritos@demo.mx', activo: true },
    { id: 4, clues: 'SPDEMO000005', nombre: 'Miguel Torres', puesto: 'Responsable de unidad', telefono: '487 874 0000', correo: 'cs.rayon@demo.mx', activo: true },
  ],
  proveedores: [
    { id: 1, nombre: 'Servicios Biomédicos del Potosí', contacto: 'Ing. Ramírez', telefono: '444 811 0000', correo: 'servicio@sbp-demo.mx', servicio: 'Mantenimiento preventivo y correctivo de ventiladores y monitores', activo: true },
    { id: 2, nombre: 'Imagen Diagnóstica Integral', contacto: 'Lic. Flores', telefono: '444 822 0000', correo: 'ventas@idi-demo.mx', servicio: 'Rayos X y ultrasonido: mantenimiento y refacciones', activo: true },
    { id: 3, nombre: 'Frío Médico SLP', contacto: 'Sra. Castillo', telefono: '444 833 0000', correo: 'contacto@friomedico-demo.mx', servicio: 'Red de frío: refrigeradores para biológicos', activo: true },
  ],
  solicitudes: [
    { id: 501, equipo_id: 3, clues: R, campo: 'serie', valor_actual: 'EB-87410', valor_nuevo: 'EB-87416', motivo: 'Placa de serie verificada en sitio; error de captura', estado: 'pendiente', solicitada_en: '2026-12-10T16:00:00Z' },
    { id: 502, equipo_id: 17, clues: 'SPDEMO000002', campo: 'modelo', valor_actual: 'HeartStart XL+', valor_nuevo: 'HeartStart MRx', motivo: 'Modelo incorrecto en padrón', estado: 'pendiente', solicitada_en: '2026-12-11T09:30:00Z' },
  ],
  prestamos: [
    { id: 601, equipo_id: 4, clues_origen: R, clues_destino: 'SPDEMO000004', motivo: 'Apoyo por contingencia en traslado', prestado_en: '2026-12-08', devuelto_en: null },
    { id: 602, equipo_id: 16, clues_origen: 'SPDEMO000002', clues_destino: R, motivo: 'Ventilador en mantenimiento correctivo', prestado_en: '2026-12-09', devuelto_en: null },
  ],
  catClues: [
    { clues: 'SPIMB000042', nombre: 'Hospital Básico Comunitario Aquismón', tipo: null, categoria: 'hospital', nivel_atencion: null, municipio: null, oficina_id: null },
  ],
  nivelCnis: {}, cargas: [],
  catCnis: [], fallas: [], notasFalla: [], visitas: [], muestra: [], sobrantes: [], fotos: {},
  sig: 900,
});
