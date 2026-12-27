"""Genera los archivos del buscador CNIS completo (app/datos/cnis) a partir del libro CNIS_2025_Base_de_Datos.xlsx.

Uso: python3 scripts/carga/cnis_completo.py CNIS_2025_Base_de_Datos.xlsx [carpeta_salida]

Es la base del Buscador CNIS 2025 (compendio publicado en el DOF el 26 de abril de 2025): una hoja por categoría, con
los encabezados en el primer renglón. Cada hoja sale como un archivo JSON {campos, filas} que la app descarga solo al
abrir esa categoría; indice.json lleva cuántas claves tiene cada una. Son datos de consulta: NO alimentan cat_cnis, el
catálogo de equipo médico que usa el inventario (ese se carga en Administración › Catálogos).
Un renglón repetido que solo cambia de página se une en uno con las dos páginas.
"""
import json
import sys
from pathlib import Path

from openpyxl import load_workbook

HOJAS = {
    'equipo_medico': 'Equipo_Medico', 'medicamentos': 'I_Medicamentos', 'material_curacion': 'II_Material_Curacion',
    'auxiliares_diagnostico': 'III_Auxiliares_Diagnostico', 'osteosintesis': 'V_Osteosintesis',
    'nutriologia': 'VI_Nutriologia', 'homeopaticos': 'VII_Homeopaticos', 'herbolarios': 'VIII_Herbolarios',
    'insumos_salud_publica': 'X_Insumos_Salud_Publica',
}
PAGINA = 'Página (PDF)'


def leer_hoja(renglones):
    """Devuelve (campos, filas) sin renglones vacíos ni repetidos."""
    renglones = [[str(c).strip() if c is not None else '' for c in r] for r in renglones]
    campos = [c for c in renglones[0] if c]
    p = campos.index(PAGINA) if PAGINA in campos else None
    unicas = {}
    for r in renglones[1:]:
        r = (r + [''] * len(campos))[:len(campos)]
        if not any(r):
            continue
        llave = tuple(v for i, v in enumerate(r) if i != p)
        previa = unicas.setdefault(llave, r)
        if previa is not r and p is not None and r[p] and r[p] not in previa[p].split(', '):
            previa[p] = ', '.join(x for x in (previa[p], r[p]) if x)
    return campos, list(unicas.values())


def generar(libro, salida):
    salida = Path(salida)
    salida.mkdir(parents=True, exist_ok=True)
    wb = load_workbook(libro, read_only=True, data_only=True)
    indice = {}
    for ident, hoja in HOJAS.items():
        campos, filas = leer_hoja(wb[hoja].iter_rows(values_only=True))
        j = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))  # noqa: E731
        # Una clave por renglón, para que en git se vea qué cambió al actualizar el compendio.
        (salida / f'{ident}.json').write_text(
            f'{{"campos":{j(campos)},"filas":[\n' + ',\n'.join(map(j, filas)) + '\n]}\n', encoding='utf-8')
        indice[ident] = len(filas)
    (salida / 'indice.json').write_text(json.dumps(indice, indent=1) + '\n', encoding='utf-8')
    return indice


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    destino = sys.argv[2] if len(sys.argv) > 2 else Path(__file__).resolve().parents[2] / 'app/datos/cnis'
    for k, n in generar(sys.argv[1], destino).items():
        print(f'{k}: {n}')
