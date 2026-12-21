"""Procesa los Excel de inventario que mandan las unidades (plantilla o formato libre) y genera,
por cada unidad, el archivo de carga que importa el administrador en la plataforma.

Uso:
  python3 scripts/carga/procesar_carga.py --cnis CATALOGO_CNIS.xlsx --salida carpeta_salida archivo1.xlsx [archivo2.xlsx ...]
  (también acepta carpetas: procesa todos los .xlsx que contengan)

Opciones:
  --cnis           Catálogo CNIS: la hoja CAT_CNIS del libro INV2026 o el archivo de catálogo de la plataforma.
  --equivalencias  Opcional. Excel o CSV con columnas nombre, cnis_clave: nombres que el equipo ya asignó a mano.
                   Cada vez que revisen un archivo pueden agregar ahí sus asignaciones y el siguiente sale mejor.
  --umbral         Parecido mínimo (0 a 1) para asignar la clave CNIS sin revisión. Por omisión 0.86.

Por cada archivo de entrada escribe carga_<CLUES>.xlsx con dos hojas:
  - Carga: columnas del formato de carga (docs/formato_carga.md), lista para importar.
  - Revision: cada renglón con lo que se cambió, la clave CNIS sugerida y los avisos para revisar.
Además escribe resumen_procesamiento.xlsx con una línea por archivo.

Nunca modifica los archivos de entrada.
"""
import argparse
import csv
import datetime as dt
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill

# ---------- Normalización de texto ----------

def sin_acentos(t):
    return ''.join(c for c in unicodedata.normalize('NFD', str(t)) if unicodedata.category(c) != 'Mn')


def clave_texto(t):
    """Texto en mayúsculas, sin acentos ni signos, con espacios simples."""
    return re.sub(r'\s+', ' ', re.sub(r'[^A-Z0-9 ]+', ' ', sin_acentos(t).upper())).strip()


def vacio(v):
    return v is None or (isinstance(v, str) and v.strip() == '')


# ---------- Reconocer encabezados ----------
# Por cada campo, nombres posibles de la columna (ya normalizados con clave_texto), en orden de preferencia.
SINONIMOS = {
    'nombre_original': ['NOMBRE DEL EQUIPO', 'EQUIPO MEDICO', 'NOMBRE DEL BIEN', 'DESCRIPCION DEL BIEN', 'DESCRIPCION DEL EQUIPO', 'EQUIPO',
                        'NOMBRE', 'DESCRIPCION', 'BIEN', 'DENOMINACION', 'NOMBRE ORIGINAL'],
    'marca': ['MARCA'],
    'modelo': ['MODELO'],
    'serie': ['NUMERO DE SERIE', 'NO DE SERIE', 'NUM DE SERIE', 'SERIE', 'N S', 'NS', 'NO SERIE'],
    'num_inventario': ['NUMERO DE INVENTARIO', 'NO DE INVENTARIO', 'NUM INVENTARIO', 'INVENTARIO', 'NO INVENTARIO',
                       'ACTIVO FIJO', 'NO DE ACTIVO', 'NUMERO DE ACTIVO', 'ETIQUETA'],
    'area_original': ['AREA', 'AREA SERVICIO', 'SERVICIO', 'ESPECIALIDAD AREA DEL HOSPITAL', 'DEPARTAMENTO', 'UBICACION'],
    'estado': ['ESTADO', 'ESTADO FUNCIONAL', 'FUNCIONAL SI NO', 'FUNCIONAL', 'CONDICIONES DEL EQUIPO', 'CONDICION',
               'ESTADO DEL EQUIPO', 'ESTATUS DEL EQUIPO'],
    'anio_adquisicion': ['ANO DE ADQUISICION', 'ANO', 'ANIO', 'FECHA DE ADQUISICION', 'ANO ADQUISICION'],
    'costo': ['COSTO', 'COSTO DE ADQUISICION', 'VALOR', 'VALOR REGISTRADO', 'VALOR DE ADQUISICION', 'PRECIO',
              'IMPORTE', 'MONTO', 'COSTO UNITARIO'],
    'clues': ['CLUES'],
    'cnis_clave': ['CLAVE CNIS', 'CNIS'],
    'observaciones': ['OBSERVACIONES', 'COMENTARIOS', 'CAUSA DE NO FUNCIONAMIENTO'],
    'propiedad': ['PROPIEDAD', 'PROPIEDAD DEL EQUIPO', 'TIPO DE PROPIEDAD'],
}
OBLIGATORIO = 'nombre_original'


def mapear_encabezados(fila):
    """Devuelve {campo: índice de columna} para una fila candidata a encabezado.
    Primero busca el encabezado exacto; si no, uno que empiece igual (p. ej. "FECHA DE ADQUISICIÓN (dd/mm/aaaa)")."""
    normal = [clave_texto(v) if not vacio(v) else '' for v in fila]
    mapa = {}
    for exacto in (True, False):
        for campo, nombres in SINONIMOS.items():
            if campo in mapa or (not exacto and campo == OBLIGATORIO):
                continue
            for nombre in nombres:
                i = next((i for i, h in enumerate(normal) if i not in mapa.values()
                          and (h == nombre if exacto else h.startswith(nombre + ' '))), None)
                if i is not None:
                    mapa[campo] = i
                    break
    return mapa


def buscar_tabla(wb):
    """Encuentra la hoja y el renglón de encabezados con más columnas reconocidas."""
    mejor = None
    for ws in wb.worksheets:
        if ws.sheet_state != 'visible':
            continue
        for i, fila in enumerate(ws.iter_rows(min_row=1, max_row=15, values_only=True), start=1):
            mapa = mapear_encabezados(fila)
            if OBLIGATORIO not in mapa:
                continue
            puntos = len(mapa) + (2 if 'serie' in mapa else 0) + (1 if 'estado' in mapa else 0)
            if mejor is None or puntos > mejor[0]:
                mejor = (puntos, ws, i, mapa)
    return mejor


# ---------- Valores ----------
ESTADOS = [  # (patrón sobre el texto normalizado, estado, aviso)
    (r'^(EN )?(ESPERA DE )?BAJA$|PROPUESTO PARA BAJA|ESPERA DE BAJA|PARA BAJA|DICTAMEN DE BAJA', 'espera_baja', None),
    (r'^NO FUNCIONAL$|^NO$|^NO FUNCIONA$|FUERA DE SERVICIO|DESCOMPUESTO|^MALO$|NO SIRVE|INSERVIBLE|AVERIADO', 'no_funcional', None),
    (r'CON FALLA|FUNCIONA CON|REGULAR', 'funcional', 'Funciona con falla: revise si debe quedar como no funcional'),
    (r'NUEVO SIN INSTALAR|SIN INSTALAR', 'funcional', 'Nuevo sin instalar: confirme el estado'),
    (r'^FUNCIONAL$|^FUNCIONANDO$|^SI$|^BUENO$|^FUNCIONA$|^OPERANDO$|^OPERATIVO$|^EN USO$|^OK$', 'funcional', None),
]
SIN_DATO = {'S N', 'SN', 'SIN SERIE', 'SIN NUMERO', 'SIN NUMERO DE SERIE', 'N A', 'NA', 'NO VISIBLE', 'NO TIENE',
                 'ILEGIBLE', 'NO APLICA', 'SIN DATO', 'X', '0', 'ND', 'N D', 'S D', 'SD', 'NINGUNO', 'S M', 'SIN MARCA',
            'SIN MODELO', 'SE DESCONOCE', 'DESCONOCIDO', 'SIN INFORMACION'}


def normalizar_estado(v):
    if vacio(v):
        return None, 'Sin estado: entrará como Por verificar'
    t = clave_texto(v)
    for patron, estado, aviso in ESTADOS:
        if re.search(patron, t):
            return estado, aviso
    return None, f'Estado no reconocido ("{v}"): entrará como Por verificar'


def normalizar_propiedad(v):
    """Regla de Daniel (21 dic 2026): si no dice comodato o arrendamiento, el equipo es propio."""
    t = clave_texto(v) if not vacio(v) else ''
    if 'COMODATO' in t:
        return 'comodato'
    if 'ARRENDAMIENTO' in t or 'ARRENDADO' in t:
        return 'arrendamiento'
    return 'propio'


def normalizar_serie(v):
    if vacio(v):
        return None, None
    s = re.sub(r'\s+', ' ', str(v)).strip()
    if isinstance(v, float) and v.is_integer():
        s = str(int(v))
    if clave_texto(s) in SIN_DATO or not re.search(r'[A-Za-z0-9]', s):
        return None, f'Sin número de serie ("{s}")'
    return s, None


def normalizar_anio(v):
    if vacio(v) or clave_texto(v) in SIN_DATO:
        return None, None
    if isinstance(v, (dt.date, dt.datetime)):
        return v.year, None
    m = re.search(r'(19[5-9]\d|20[0-4]\d)', str(v))
    if m:
        return int(m.group(1)), None
    return None, f'Año no reconocido ("{v}")'


def normalizar_costo(v):
    """Número sin signo de pesos ni comas. Vacío o "sin dato" = sin costo."""
    if vacio(v) or clave_texto(v) in SIN_DATO:
        return None, None
    if isinstance(v, (int, float)):
        return (round(float(v), 2), None) if v >= 0 else (None, f'Costo inválido ("{v}")')
    t = re.sub(r'(?i)mxn|m\.?n\.?|pesos|[$\s]', '', str(v)).replace(',', '')
    if re.fullmatch(r'\d+(\.\d+)?', t):
        return round(float(t), 2), None
    return None, f'Costo no reconocido ("{v}")'


def texto(v, sin_dato=False):
    """Texto limpio. Con sin_dato=True, valores como S/N, N/A o "sin marca" cuentan como vacíos."""
    if vacio(v) or (sin_dato and clave_texto(v) in SIN_DATO):
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return re.sub(r'\s+', ' ', str(v)).strip()


# ---------- Áreas estándar ----------
AREAS = ['Admisión continua / Urgencias', 'Anatomía patológica', 'Banco de sangre', 'CEyE', 'Consulta externa',
         'Consultorio de medicina general', 'Consultorio dental', 'Curaciones / Procedimientos', 'Endoscopia',
         'Hemodiálisis', 'Hospitalización adultos', 'Hospitalización ginecoobstetricia', 'Hospitalización pediatría',
         'Imagenología', 'Inhaloterapia', 'Laboratorio clínico', 'Medicina preventiva / Vacunación', 'Oncología',
         'Quirófanos', 'Recuperación', 'Rehabilitación', 'Toco-cirugía / UTQ', 'UCI adultos', 'UCI pediátrica',
         'UCIN / Cuneros patológicos', 'Áreas generales']
AREAS_ALIAS = {'URGENCIAS': 'Admisión continua / Urgencias', 'ADMISION CONTINUA': 'Admisión continua / Urgencias',
               'CEYE': 'CEyE', 'LABORATORIO': 'Laboratorio clínico', 'RAYOS X': 'Imagenología', 'RX': 'Imagenología',
               'IMAGEN': 'Imagenología', 'QUIROFANO': 'Quirófanos', 'VACUNACION': 'Medicina preventiva / Vacunación',
               'INMUNIZACIONES': 'Medicina preventiva / Vacunación', 'DENTAL': 'Consultorio dental',
               'ODONTOLOGIA': 'Consultorio dental', 'TOCOCIRUGIA': 'Toco-cirugía / UTQ', 'UTQ': 'Toco-cirugía / UTQ',
               'UCI': 'UCI adultos', 'UCIN': 'UCIN / Cuneros patológicos', 'CONSULTORIO': 'Consultorio de medicina general',
               'MEDICINA GENERAL': 'Consultorio de medicina general'}


def area_estandar(v):
    if vacio(v):
        return None
    t = clave_texto(v)
    if t in AREAS_ALIAS:
        return AREAS_ALIAS[t]
    mejor, punt = None, 0
    for a in AREAS:
        p = SequenceMatcher(None, t, clave_texto(a)).ratio()
        if p > punt:
            mejor, punt = a, p
    return mejor if punt >= 0.8 else None


# ---------- Catálogo CNIS y sugerencias ----------
VACIAS_NOMBRE = {'DE', 'LA', 'EL', 'LOS', 'LAS', 'PARA', 'CON', 'Y', 'DEL', 'EN', 'TIPO', 'EQUIPO', 'A', 'O', 'POR', 'SIN'}
ABREVIATURAS = {'S V': 'SIGNOS VITALES', 'SV': 'SIGNOS VITALES', 'ECG': 'ELECTROCARDIOGRAFO', 'EKG': 'ELECTROCARDIOGRAFO',
                'BAUMANOMETRO': 'ESFIGMOMANOMETRO', 'TENSIOMETRO': 'ESFIGMOMANOMETRO', 'AUTOCLAVE': 'ESTERILIZADOR',
                'REFRI': 'REFRIGERADOR', 'USG': 'ULTRASONIDO', 'ULTRASONOGRAFO': 'ULTRASONIDO', 'RX': 'RAYOS X',
                'OXIMETRO': 'OXIMETRO DE PULSO'}


def palabras(nombre):
    t = clave_texto(nombre)
    for abrev, completo in ABREVIATURAS.items():
        t = re.sub(rf'\b{abrev}\b', completo, t)
    return [p for p in t.split() if p not in VACIAS_NOMBRE and len(p) > 1]


def parecido(a, b):
    """0 a 1: combina palabras en común (sin importar el orden) y parecido de letras."""
    pa, pb = set(a), set(b)
    if not pa or not pb:
        return 0.0
    comun = len(pa & pb) / max(len(pa), len(pb))
    # Palabras casi iguales (plural, errores de dedo) cuentan a medias.
    for x in pa - pb:
        if any(SequenceMatcher(None, x, y).ratio() >= 0.85 for y in pb - pa):
            comun += 0.5 / max(len(pa), len(pb))
    letras = SequenceMatcher(None, ' '.join(sorted(pa)), ' '.join(sorted(pb))).ratio()
    return round(min(1.0, 0.7 * comun + 0.3 * letras), 3)


def leer_cnis(ruta):
    wb = load_workbook(ruta, read_only=True, data_only=True)
    ws = wb['CAT_CNIS'] if 'CAT_CNIS' in wb.sheetnames else wb.worksheets[0]
    filas = ws.iter_rows(values_only=True)
    enc = [clave_texto(v) if v else '' for v in next(filas)]
    i_clave = next(i for i, h in enumerate(enc) if h in ('CLAVE CNIS', 'CLAVE'))
    i_nombre = next(i for i, h in enumerate(enc) if h in ('NOMBRE CNIS', 'NOMBRE'))
    i_tipo = next((i for i, h in enumerate(enc) if h in ('TIPO DE BIEN', 'TIPO BIEN')), None)
    catalogo = {}
    for f in filas:
        clave, nombre = texto(f[i_clave]), texto(f[i_nombre])
        if not clave or not nombre or not re.match(r'^\d{3}\.\d{3}\.\d{4}', clave):
            continue
        if i_tipo is not None and clave_texto(f[i_tipo] or '') == 'MOBILIARIO':
            continue  # fuera del alcance: solo equipo médico
        catalogo[clave] = {'nombre': nombre, 'palabras': palabras(nombre)}
    wb.close()
    return catalogo


def leer_equivalencias(ruta):
    if not ruta:
        return {}
    ruta = Path(ruta)
    if ruta.suffix.lower() == '.csv':
        with ruta.open(encoding='utf-8-sig') as f:
            filas = [(r.get('nombre'), r.get('cnis_clave')) for r in csv.DictReader(f)]
    else:
        wb = load_workbook(ruta, read_only=True, data_only=True)
        it = wb.worksheets[0].iter_rows(values_only=True)
        enc = [clave_texto(v) if v else '' for v in next(it)]
        i_n, i_c = enc.index('NOMBRE'), enc.index('CNIS CLAVE')
        filas = [(r[i_n], r[i_c]) for r in it]
    return {clave_texto(n): texto(c) for n, c in filas if not vacio(n) and not vacio(c)}


def sugerir(nombre, catalogo, cache):
    llave = clave_texto(nombre)
    if llave not in cache:
        p = palabras(nombre)
        puntuados = sorted(((parecido(p, d['palabras']), clave) for clave, d in catalogo.items()), reverse=True)
        cache[llave] = puntuados[:3]
    return cache[llave]


# ---------- Procesar un archivo ----------
COLUMNAS_CARGA = ['clues', 'nombre_original', 'estado', 'area', 'area_original', 'cnis_clave', 'marca', 'modelo',
                  'serie', 'num_inventario', 'anio_adquisicion', 'costo', 'propiedad']
PATRON_CLUES = re.compile(r'(?<![A-Z0-9])([A-Z]{2}[A-Z0-9]{3}\d{6})(?![0-9])')


def detectar_clues(wb, ruta, ws, fila_enc, mapa):
    for hoja in wb.worksheets:  # hoja de datos de la unidad (plantilla o INV2026): celda "CLUES" y su valor a la derecha
        if clave_texto(hoja.title) in ('DATOS DE LA UNIDAD', 'DATOS UNIDAD'):
            for fila in hoja.iter_rows(min_row=1, max_row=15, values_only=True):
                for j, v in enumerate(fila):
                    if isinstance(v, str) and clave_texto(v).startswith('CLUES'):
                        valor = next((x for x in fila[j + 1:] if not vacio(x)), None)
                        if valor and PATRON_CLUES.search(clave_texto(valor).replace(' ', '')):
                            return PATRON_CLUES.search(clave_texto(valor).replace(' ', '')).group(1)
    if 'clues' in mapa:
        vistos = {clave_texto(f[mapa['clues']]).replace(' ', '') for f in ws.iter_rows(min_row=fila_enc + 1, values_only=True)
                  if len(f) > mapa['clues'] and not vacio(f[mapa['clues']])
                  and not any(isinstance(v, str) and clave_texto(v) == 'EJEMPLO' for v in f)}
        if len(vistos) == 1:
            return vistos.pop()
        if len(vistos) > 1:
            return 'VARIAS:' + ','.join(sorted(vistos)[:5])
    m = PATRON_CLUES.search(ruta.stem.upper())
    return m.group(1) if m else None


def procesar_archivo(ruta, catalogo, equivalencias, umbral, salida, cache):
    wb = load_workbook(ruta, read_only=False, data_only=True)
    hallado = buscar_tabla(wb)
    if not hallado:
        return {'archivo': ruta.name, 'error': 'No se encontró una tabla con el nombre del equipo'}
    _, ws, fila_enc, mapa = hallado
    clues = detectar_clues(wb, ruta, ws, fila_enc, mapa)
    carga, revision, series = [], [], {}
    cuenta = {'renglones': 0, 'sin_estado': 0, 'con_cnis': 0, 'por_revisar': 0}

    def celda(fila, campo):
        i = mapa.get(campo)
        return fila[i] if i is not None and i < len(fila) else None

    for n, fila in enumerate(ws.iter_rows(min_row=fila_enc + 1, values_only=True), start=fila_enc + 1):
        nombre = texto(celda(fila, 'nombre_original'))
        otros = [celda(fila, c) for c in ('marca', 'modelo', 'serie', 'num_inventario')]
        if not nombre and all(vacio(v) for v in otros):
            continue
        # Filas de ayuda o de ejemplo bajo los encabezados (plantilla y formato INV2026).
        if (nombre and nombre.startswith('Como lo llaman en la unidad')) or any(clave_texto(v) == 'EJEMPLO' for v in fila if isinstance(v, str)):
            continue
        avisos = []
        if not nombre:
            avisos.append('Falta el nombre del equipo')
        estado, aviso = normalizar_estado(celda(fila, 'estado'))
        if aviso:
            avisos.append(aviso)
        serie, aviso = normalizar_serie(celda(fila, 'serie'))
        if aviso:
            avisos.append(aviso)
        if serie:
            llave = serie.upper()
            if llave in series:
                avisos.append(f'Serie repetida (también en el renglón {series[llave]})')
            else:
                series[llave] = n
        anio, aviso = normalizar_anio(celda(fila, 'anio_adquisicion'))
        if aviso:
            avisos.append(aviso)
        costo, aviso = normalizar_costo(celda(fila, 'costo'))
        if aviso:
            avisos.append(aviso)
        area_orig = texto(celda(fila, 'area_original'), True)
        area = area_estandar(area_orig)

        # Clave CNIS: la que traiga el archivo si existe, luego las equivalencias del equipo, luego la sugerencia.
        cnis, origen, sugerencias = None, '', []
        traida = texto(celda(fila, 'cnis_clave'))
        if traida and traida in catalogo:
            cnis, origen = traida, 'venía en el archivo'
        elif nombre and clave_texto(nombre) in equivalencias and equivalencias[clave_texto(nombre)] in catalogo:
            cnis, origen = equivalencias[clave_texto(nombre)], 'equivalencias del equipo'
        if nombre:
            sugerencias = sugerir(nombre, catalogo, cache)
            if not cnis and sugerencias and sugerencias[0][0] >= umbral:
                cnis, origen = sugerencias[0][1], f'parecido {sugerencias[0][0]:.0%}'
        if traida and traida not in catalogo:
            avisos.append(f'La clave CNIS del archivo ({traida}) no está en el catálogo')
        if not cnis:
            avisos.append('Asignar clave CNIS (ver sugerencias)')

        cuenta['renglones'] += 1
        cuenta['sin_estado'] += estado is None
        cuenta['con_cnis'] += cnis is not None
        cuenta['por_revisar'] += bool(avisos)
        carga.append({
            'clues': clues if clues and not clues.startswith('VARIAS') else None,
            'nombre_original': nombre, 'estado': estado, 'area': area, 'area_original': area_orig,
            'cnis_clave': cnis, 'marca': texto(celda(fila, 'marca'), True), 'modelo': texto(celda(fila, 'modelo'), True),
            'serie': serie, 'num_inventario': texto(celda(fila, 'num_inventario'), True), 'anio_adquisicion': anio,
            'costo': costo, 'propiedad': normalizar_propiedad(celda(fila, 'propiedad')),
        })
        sug = [f'{catalogo[c]["nombre"]} ({c}) {p:.0%}' for p, c in sugerencias if p > 0.3]
        revision.append([n, nombre, texto(celda(fila, 'estado')), estado, area_orig, area, cnis,
                         catalogo[cnis]['nombre'] if cnis else None, origen, *(sug + [None] * 3)[:3],
                         texto(celda(fila, 'observaciones')), '; '.join(avisos) or None])
    wb.close()

    salida.mkdir(parents=True, exist_ok=True)
    destino = salida / f'carga_{clues if clues and not clues.startswith("VARIAS") else ruta.stem}.xlsx'
    libro = Workbook()
    hc = libro.active
    hc.title = 'Carga'
    hc.append(COLUMNAS_CARGA)
    for r in carga:
        hc.append([r[c] for c in COLUMNAS_CARGA])
    hr = libro.create_sheet('Revision')
    hr.append(['Renglón en el archivo', 'Nombre del equipo', 'Estado escrito', 'Estado asignado', 'Área escrita',
               'Área estándar', 'Clave CNIS asignada', 'Nombre CNIS', 'Cómo se asignó', 'Sugerencia 1', 'Sugerencia 2',
               'Sugerencia 3', 'Observaciones', 'Avisos'])
    amarillo = PatternFill('solid', fgColor='FFF7E0')
    for r in revision:
        hr.append(r)
        if r[-1]:
            for c in hr[hr.max_row]:
                c.fill = amarillo
    for hoja in (hc, hr):
        for c in hoja[1]:
            c.font = Font(bold=True)
        hoja.freeze_panes = 'A2'
    libro.save(destino)
    return {'archivo': ruta.name, 'hoja': ws.title, 'fila_encabezados': fila_enc, 'clues': clues,
            'columnas': ', '.join(sorted(mapa)), 'salida': destino.name, **cuenta}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('entradas', nargs='+')
    ap.add_argument('--cnis', required=True)
    ap.add_argument('--salida', required=True)
    ap.add_argument('--equivalencias')
    ap.add_argument('--umbral', type=float, default=0.86)
    a = ap.parse_args(argv)

    catalogo = leer_cnis(a.cnis)
    equivalencias = leer_equivalencias(a.equivalencias)
    salida = Path(a.salida)
    archivos = []
    for e in map(Path, a.entradas):
        archivos += sorted(p for p in e.rglob('*.xlsx') if not p.name.startswith('~$')) if e.is_dir() else [e]
    cache, resumen = {}, []
    for ruta in archivos:
        try:
            r = procesar_archivo(ruta, catalogo, equivalencias, a.umbral, salida, cache)
        except Exception as ex:  # un archivo dañado no detiene a los demás
            r = {'archivo': ruta.name, 'error': str(ex)}
        resumen.append(r)
        print(f"{ruta.name}: {r.get('error') or str(r['renglones']) + ' equipos, ' + str(r['por_revisar']) + ' por revisar'}")

    libro = Workbook()
    h = libro.active
    h.title = 'Resumen'
    campos = ['archivo', 'clues', 'hoja', 'fila_encabezados', 'renglones', 'con_cnis', 'sin_estado', 'por_revisar',
              'columnas', 'salida', 'error']
    h.append(['Archivo', 'CLUES detectada', 'Hoja', 'Renglón de encabezados', 'Equipos', 'Con clave CNIS',
              'Sin estado', 'Renglones por revisar', 'Columnas reconocidas', 'Archivo de carga', 'Error'])
    for r in resumen:
        h.append([r.get(c) for c in campos])
    for c in h[1]:
        c.font = Font(bold=True)
    salida.mkdir(parents=True, exist_ok=True)
    libro.save(salida / 'resumen_procesamiento.xlsx')
    return resumen


if __name__ == '__main__':
    main(sys.argv[1:])
