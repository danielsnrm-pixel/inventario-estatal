"""Prepara los archivos de catálogo para la plataforma a partir del libro INV2026 (hojas CAT_CNIS y CAT_UNIDADES).

Uso: python3 scripts/carga/catalogos_desde_inv2026.py INV2026_Formato_Inventario_Estatal_v2.xlsx carpeta_salida

Escribe (no modifica el libro original):
  - catalogo_cnis.xlsx: clave, nombre, tipo_bien, nivel, clasificacion, criticidad (VACÍA) y dos columnas de apoyo,
    criticidad_sugerida y motivo_sugerencia. La plataforma solo lee la columna criticidad: el equipo de Coordinación
    revisa la sugerencia, la copia a criticidad donde esté de acuerdo y entonces carga el archivo.
    Se excluye el TIPO DE BIEN "MOBILIARIO" (fuera del alcance: solo equipo médico).
  - catalogo_clues.xlsx: clues, nombre, categoria (deducida del nombre: hospital si dice HOSPITAL), tipo, municipio, region
    (vacías: no vienen en la fuente; se pueden llenar antes de cargar).
  - plantilla_regiones.xlsx: nombre, centros_salud, hospitales, para capturar las oficinas regionales.
"""
import re
import sys
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill

sys.path.insert(0, str(Path(__file__).parent))
from procesar_carga import clave_texto, texto  # noqa: E402

# Reglas de sugerencia de criticidad (1 soporte de vida, 2 diagnóstico o tratamiento, 3 apoyo), en orden.
REGLAS = [
    (3, r'AGITADOR|CONTROLES BIOLOGICOS?', 'apoyo (laboratorio)'),
    (1, r'VENTILADOR|DESFIBRILADOR|ANESTESIA|INCUBADORA|CUNA DE CALOR|CALOR RADIANTE|MONITOR DE SIGNOS|MONITOR .*SIGNOS|'
        r'BOMBA DE INFUSION|BOMBA .*INFUSION|MARCAPASO|OXIGENACION EXTRACORPOREA|CONTRAPULSACION|BALON INTRAAORTICO|'
        r'HEMODIALISIS|HEMODIAFILTRACION|MAQUINA DE CIRCULACION|CPAP|RESUCITADOR|UNIDAD DE TERAPIA INTENSIVA',
     'soporte de vida'),
    (3, r'BASCULA|ESTADIMETRO|NEGATOSCOPIO|^MESA|^CARRO|^SILLA|REFRIGERADOR|CONGELADOR|AGITADOR|BANO MARIA|BAÑO|'
        r'CENTRIFUGA|ESTUFA|HORNO|DESTILADOR|DESIONIZADOR|LAVADORA|SECADORA|SELLADORA|\bCAMA\b|CAMILLA|\bCUNA\b|'
        r'LAMPARA DE EXPLORACION|ESTERILIZADOR|ROTADOR|DISPENSADOR|TERMOMETRO|PLICOMETRO',
     'apoyo'),
    (2, r'.', 'diagnóstico o tratamiento'),
]


def sugerir_criticidad(nombre):
    t = clave_texto(nombre)
    for nivel, patron, motivo in REGLAS:
        if re.search(patron, t):
            return nivel, f'Regla por nombre: {motivo}'
    return None, None


def guardar(filas, encabezados, ruta, apoyo=()):
    wb = Workbook()
    ws = wb.active
    ws.append(encabezados)
    for f in filas:
        ws.append(f)
    gris = PatternFill('solid', fgColor='F2F4F7')
    for c in ws[1]:
        c.font = Font(bold=True)
        if c.value in apoyo:
            c.fill = gris
    ws.freeze_panes = 'A2'
    wb.save(ruta)


def main(origen, salida):
    salida = Path(salida)
    salida.mkdir(parents=True, exist_ok=True)
    wb = load_workbook(origen, read_only=True, data_only=True)

    filas = wb['CAT_CNIS'].iter_rows(values_only=True)
    enc = [clave_texto(v) if v else '' for v in next(filas)]
    i = {k: enc.index(k) for k in ('NOMBRE CNIS', 'CLAVE CNIS', 'TIPO DE BIEN', 'NIVEL', 'CLASIFICACION')}
    cnis, vistos = [], set()
    for f in filas:
        clave, nombre = texto(f[i['CLAVE CNIS']]), texto(f[i['NOMBRE CNIS']])
        if not clave or not nombre or clave in vistos or clave_texto(f[i['TIPO DE BIEN']] or '') == 'MOBILIARIO':
            continue
        vistos.add(clave)
        crit, motivo = sugerir_criticidad(nombre)
        cnis.append([clave, nombre, texto(f[i['TIPO DE BIEN']]), texto(f[i['NIVEL']]), texto(f[i['CLASIFICACION']]), None, crit, motivo])
    guardar(cnis, ['clave', 'nombre', 'tipo_bien', 'nivel', 'clasificacion', 'criticidad', 'criticidad_sugerida', 'motivo_sugerencia'],
            salida / 'catalogo_cnis.xlsx', apoyo=('criticidad_sugerida', 'motivo_sugerencia'))

    filas = wb['CAT_UNIDADES'].iter_rows(values_only=True)
    next(filas)
    clues, sin_clues, vistos = [], 0, set()
    for nombre, cl in ((texto(a), texto(b)) for a, b, *_ in filas):
        if not nombre:
            continue
        if not cl:
            sin_clues += 1
            continue
        cl = cl.replace(' ', '').upper()
        if cl in vistos:
            continue
        vistos.add(cl)
        categoria = 'hospital' if 'HOSPITAL' in clave_texto(nombre) else 'centro de salud'
        clues.append([cl, nombre, categoria, None, None, None, None])
    guardar(clues, ['clues', 'nombre', 'categoria', 'tipo', 'nivel_atencion', 'municipio', 'region'], salida / 'catalogo_clues.xlsx')

    guardar([], ['nombre', 'centros_salud', 'hospitales'], salida / 'plantilla_regiones.xlsx')
    wb.close()
    conteo = {n: sum(1 for c in cnis if c[6] == n) for n in (1, 2, 3)}
    print(f'CNIS: {len(cnis)} claves (sugerencia de criticidad 1/2/3: {conteo[1]}/{conteo[2]}/{conteo[3]}); '
          f'CLUES: {len(clues)} ({sin_clues} renglones sin CLUES omitidos)')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
