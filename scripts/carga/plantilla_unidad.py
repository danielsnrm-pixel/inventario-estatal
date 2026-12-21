"""Genera la plantilla de Excel que se manda a las unidades para su inventario de equipo médico.

Uso: python3 scripts/carga/plantilla_unidad.py [salida.xlsx]
Por omisión escribe app/plantillas/plantilla_inventario_unidad.xlsx (se descarga desde la app).

Las columnas son los datos acordados con Coordinación (11 dic 2026). La clasificación, la clave CNIS,
el costo y el mantenimiento los agrega el equipo estatal al procesar el archivo, no la unidad.
"""
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

# Columnas del inventario: (encabezado, ancho, nota para quien llena)
COLUMNAS = [
    ('No.', 6, 'Consecutivo'),
    ('Nombre del equipo', 34, 'Como lo llaman en la unidad. Ej.: monitor de signos vitales, baumanómetro'),
    ('Marca', 18, 'Como aparece en la placa'),
    ('Modelo', 18, 'Como aparece en la placa'),
    ('Número de serie', 20, 'Como aparece en la placa. Si no tiene, escriba SIN SERIE'),
    ('Número de inventario', 20, 'Etiqueta de activo fijo, si la tiene'),
    ('Área', 30, 'Elija de la lista o escriba la suya'),
    ('Estado', 20, 'Funcional, No funcional o En espera de baja'),
    ('Año de adquisición', 12, 'Opcional, 4 dígitos'),
    ('Costo', 14, 'Opcional, si lo conoce: costo de adquisición en pesos, sin signo'),
    ('Observaciones', 34, 'Opcional: falla, si está prestado, etc.'),
    ('Propiedad', 16, 'Propio, Comodato o Arrendamiento. Si lo deja vacío se toma como propio'),
]
ESTADOS = ['Funcional', 'No funcional', 'En espera de baja']
PROPIEDADES = ['Propio', 'Comodato', 'Arrendamiento']
AREAS = [
    'Admisión continua / Urgencias', 'Anatomía patológica', 'Banco de sangre', 'CEyE', 'Consulta externa',
    'Consultorio de medicina general', 'Consultorio dental', 'Curaciones / Procedimientos', 'Endoscopia',
    'Hemodiálisis', 'Hospitalización adultos', 'Hospitalización ginecoobstetricia', 'Hospitalización pediatría',
    'Imagenología', 'Inhaloterapia', 'Laboratorio clínico', 'Medicina preventiva / Vacunación', 'Oncología',
    'Quirófanos', 'Recuperación', 'Rehabilitación', 'Toco-cirugía / UTQ', 'UCI adultos', 'UCI pediátrica',
    'UCIN / Cuneros patológicos', 'Áreas generales', 'Otro',
]
FILAS = 1000

VERDE = PatternFill('solid', fgColor='0B6E4F')
GRIS = PatternFill('solid', fgColor='F2F4F7')
AMARILLO = PatternFill('solid', fgColor='FFF7E0')
BLANCO_NEGRITA = Font(bold=True, color='FFFFFF')
LINEA = Side(style='thin', color='D0D5DD')
BORDE = Border(left=LINEA, right=LINEA, top=LINEA, bottom=LINEA)

INSTRUCCIONES = [
    ('Inventario de equipo médico de la unidad', True),
    ('IMSS-Bienestar San Luis Potosí · Coordinación Estatal', False),
    ('', False),
    ('1. Llene la hoja DATOS DE LA UNIDAD.', False),
    ('2. En la hoja INVENTARIO registre un renglón por cada equipo médico (no mobiliario ni instrumental).', False),
    ('3. Escriba el nombre del equipo como lo llaman en la unidad; no necesita la clave CNIS.', False),
    ('4. Copie marca, modelo y número de serie tal como aparecen en la placa del equipo.', False),
    ('5. Estado: Funcional (trabaja aunque tenga detalles), No funcional (no se puede usar) o En espera de baja. Si no lo sabe, déjelo vacío: entrará como Por verificar.', False),
    ('6. Si tiene su propio archivo de activo fijo, puede mandarlo tal cual: el equipo estatal lo procesa.', False),
    ('7. Costo: solo si lo conoce (factura o resguardo). En la plataforma el costo solo lo ven Coordinación y el administrador.', False),
    ('8. Propiedad: escriba Comodato o Arrendamiento solo si el equipo no es de la unidad. Si la deja vacía, el equipo se toma como propio.', False),
    ('9. Guarde el archivo con la CLUES en el nombre, por ejemplo SPIMB000042_inventario.xlsx, y envíelo a su oficina regional.', False),
    ('', False),
    ('No cambie los encabezados ni el orden de las columnas.', True),
]
DATOS_UNIDAD = ['CLUES', 'Nombre de la unidad', 'Municipio', 'Responsable del llenado', 'Puesto', 'Teléfono',
                'Correo', 'Fecha de llenado']


def generar(salida: Path) -> Path:
    wb = Workbook()
    ins = wb.active
    ins.title = 'INSTRUCCIONES'
    ins.column_dimensions['A'].width = 110
    for i, (texto, negrita) in enumerate(INSTRUCCIONES, start=1):
        c = ins.cell(row=i, column=1, value=texto)
        c.font = Font(bold=negrita, size=14 if i == 1 else 11)
        c.alignment = Alignment(wrap_text=True)

    du = wb.create_sheet('DATOS DE LA UNIDAD')
    du.column_dimensions['A'].width = 28
    du.column_dimensions['B'].width = 50
    for i, campo in enumerate(DATOS_UNIDAD, start=1):
        a = du.cell(row=i, column=1, value=campo)
        a.font = Font(bold=True)
        a.fill = GRIS
        b = du.cell(row=i, column=2)
        b.fill = AMARILLO
        a.border = b.border = BORDE

    inv = wb.create_sheet('INVENTARIO')
    for j, (titulo, ancho, nota) in enumerate(COLUMNAS, start=1):
        c = inv.cell(row=1, column=j, value=titulo)
        c.font = BLANCO_NEGRITA
        c.fill = VERDE
        c.alignment = Alignment(wrap_text=True, vertical='center')
        c.border = BORDE
        n = inv.cell(row=2, column=j, value=nota)
        n.font = Font(italic=True, size=9, color='667085')
        n.alignment = Alignment(wrap_text=True, vertical='top')
        inv.column_dimensions[c.column_letter].width = ancho
    inv.row_dimensions[1].height = 30
    inv.row_dimensions[2].height = 42
    inv.freeze_panes = 'B3'
    for r in range(3, FILAS + 3):
        inv.cell(row=r, column=1, value=r - 2)
        inv.cell(row=r, column=10).number_format = '#,##0.00'

    listas = wb.create_sheet('LISTAS')
    for i, v in enumerate(ESTADOS, start=1):
        listas.cell(row=i, column=1, value=v)
    for i, v in enumerate(AREAS, start=1):
        listas.cell(row=i, column=2, value=v)
    for i, v in enumerate(PROPIEDADES, start=1):
        listas.cell(row=i, column=3, value=v)
    listas.sheet_state = 'hidden'

    ultima = FILAS + 2
    dv_estado = DataValidation(type='list', formula1=f'=LISTAS!$A$1:$A${len(ESTADOS)}', allow_blank=True,
                               showErrorMessage=True, errorTitle='Estado',
                               error='Elija Funcional, No funcional o En espera de baja')
    dv_area = DataValidation(type='list', formula1=f'=LISTAS!$B$1:$B${len(AREAS)}', allow_blank=True,
                             showErrorMessage=True, errorStyle='information', errorTitle='Área',
                             error='El área no está en la lista; se aceptará como la escribió.')
    dv_costo = DataValidation(type='decimal', operator='greaterThanOrEqual', formula1='0', allow_blank=True,
                              showErrorMessage=True, errorTitle='Costo', error='Escriba solo el número, sin signo de pesos ni comas')
    dv_anio = DataValidation(type='whole', operator='between', formula1='1950', formula2='2030', allow_blank=True,
                             showErrorMessage=True, errorTitle='Año', error='Escriba el año con 4 dígitos (1950 a 2030)')
    dv_prop = DataValidation(type='list', formula1=f'=LISTAS!$C$1:$C${len(PROPIEDADES)}', allow_blank=True,
                             showErrorMessage=True, errorTitle='Propiedad', error='Elija Propio, Comodato o Arrendamiento')
    for dv, col in ((dv_estado, 'H'), (dv_area, 'G'), (dv_anio, 'I'), (dv_costo, 'J'), (dv_prop, 'L')):
        inv.add_data_validation(dv)
        dv.add(f'{col}3:{col}{ultima}')

    wb.active = wb.sheetnames.index('INVENTARIO')
    salida.parent.mkdir(parents=True, exist_ok=True)
    wb.save(salida)
    return salida


if __name__ == '__main__':
    raiz = Path(__file__).resolve().parents[2]
    destino = Path(sys.argv[1]) if len(sys.argv) > 1 else raiz / 'app/plantillas/plantilla_inventario_unidad.xlsx'
    print(generar(destino))
