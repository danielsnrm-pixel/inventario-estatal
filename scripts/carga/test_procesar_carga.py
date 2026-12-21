"""Pruebas del procesamiento de la carga inicial. Uso: python3 -m unittest discover scripts/carga"""
import sys
import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook, load_workbook

sys.path.insert(0, str(Path(__file__).parent))
import plantilla_unidad  # noqa: E402
import procesar_carga as pc  # noqa: E402


def libro(ruta, hojas):
    wb = Workbook()
    wb.remove(wb.active)
    for nombre, filas in hojas.items():
        ws = wb.create_sheet(nombre)
        for f in filas:
            ws.append(f)
    wb.save(ruta)
    return ruta


class ProcesarCarga(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.cnis = libro(self.dir / 'cnis.xlsx', {'CAT_CNIS': [
            ['NOMBRE CNIS', 'CLAVE CNIS', 'TIPO DE BIEN', 'NIVEL'],
            ['NO APLICA / NO ESTÁ EN CNIS', None, None, None],
            ['MONITOR DE SIGNOS VITALES INTERMEDIO', '531.619.0403', 'EQUIPO MÉDICO', 'MYB'],
            ['ESFIGMOMANOMETRO ANEROIDE DE PARED', '531.341.0120', 'EQUIPO MÉDICO', 'MYB'],
            ['REFRIGERADOR PARA VACUNAS', '533.786.0034', 'EQUIPO MÉDICO', 'MYB'],
            ['SILLA DE RUEDAS', '513.000.0001', 'MOBILIARIO', None]]})

    def procesar(self, *archivos, **kw):
        return pc.main(['--cnis', str(self.cnis), '--salida', str(self.dir / 'salida'), *map(str, archivos),
                        *sum((['--' + k, str(v)] for k, v in kw.items()), [])])

    def test_formato_libre(self):
        entrada = libro(self.dir / 'CS_SPIMB001232_activo.xlsx', {'Hoja1': [
            ['INVENTARIO DEL CENTRO DE SALUD'], [],
            ['No.', 'Descripción del bien', 'Marca', 'Modelo', 'No. de serie', 'No. de inventario', 'Servicio', 'Estatus del equipo', 'Fecha de adquisición', 'Valor'],
            [1, 'Refri de vacunas', 'Ojeda', 'RVBM-290', 'A-1', 'IB-1', 'Inmunizaciones', 'Bueno', '15/03/2019', '$95,000.50'],
            [2, 'Monitor S.V.', 'Mindray', 'uMEC10', 'S/N', 'N/A', 'Urgencias', 'fuera de servicio', None, 120000],
            [3, 'Baumanómetro', 'Riester', None, 'A-1', None, 'Consulta', 'propuesto para baja', 'sin dato', 'N/A'],
            [4, 'Cosa rara', None, None, None, None, None, 'quién sabe', None, 'mucho'],
            [None, None, None, None, None, None, None, None, None, None]]})
        r = self.procesar(entrada)[0]
        self.assertEqual(r['clues'], 'SPIMB001232')  # tomada del nombre del archivo
        self.assertEqual(r['renglones'], 4)
        wb = load_workbook(self.dir / 'salida' / 'carga_SPIMB001232.xlsx')
        filas = list(wb['Carga'].iter_rows(values_only=True))
        enc = filas[0]
        d = [dict(zip(enc, f)) for f in filas[1:]]
        self.assertEqual([x['estado'] for x in d], ['funcional', 'no_funcional', 'espera_baja', None])
        self.assertEqual(d[0]['cnis_clave'], '533.786.0034')  # "refri" = refrigerador
        self.assertEqual(d[0]['anio_adquisicion'], 2019)
        self.assertEqual([x['costo'] for x in d], [95000.5, 120000, None, None])
        self.assertIn('Costo no reconocido', list(wb['Revision'].iter_rows(values_only=True))[4][-1])
        self.assertEqual(d[0]['area'], 'Medicina preventiva / Vacunación')
        self.assertIsNone(d[1]['serie'])
        self.assertIsNone(d[1]['num_inventario'])
        self.assertEqual(d[1]['area'], 'Admisión continua / Urgencias')
        self.assertTrue(all(x['clues'] == 'SPIMB001232' for x in d))
        rev = {f[0]: f for f in list(wb['Revision'].iter_rows(values_only=True))[1:]}
        self.assertIn('Serie repetida (también en el renglón 4)', rev[6][-1])
        self.assertIn('Estado no reconocido', rev[7][-1])
        self.assertIn('ESFIGMOMANOMETRO', rev[6][9])  # sugerencia para baumanómetro
        self.assertNotIn('SILLA', str(rev[7]))  # el mobiliario queda fuera del catálogo

    def test_plantilla_y_equivalencias(self):
        plantilla = plantilla_unidad.generar(self.dir / 'p.xlsx')
        wb = load_workbook(plantilla)
        wb['DATOS DE LA UNIDAD']['B1'] = 'spimb000042'
        ws = wb['INVENTARIO']
        ws['B3'], ws['E3'], ws['H3'], ws['J3'] = 'Monitor de cama', 'M-1', 'Funcional', 85000
        ws['B4'], ws['E4'], ws['H4'], ws['L4'] = 'Baumanómetro', 'B-1', 'No funcional', 'Comodato'
        wb.save(self.dir / 'unidad.xlsx')
        equiv = libro(self.dir / 'equiv.xlsx', {'E': [['nombre', 'cnis_clave'], ['MONITOR DE CAMA', '531.619.0403']]})
        r = self.procesar(self.dir / 'unidad.xlsx', equivalencias=equiv)[0]
        self.assertEqual((r['clues'], r['renglones'], r['sin_estado']), ('SPIMB000042', 2, 0))
        filas = list(load_workbook(self.dir / 'salida' / 'carga_SPIMB000042.xlsx')['Revision'].iter_rows(values_only=True))
        self.assertEqual((filas[1][6], filas[1][8]), ('531.619.0403', 'equivalencias del equipo'))
        carga = list(load_workbook(self.dir / 'salida' / 'carga_SPIMB000042.xlsx')['Carga'].iter_rows(values_only=True))
        self.assertEqual((carga[0][-2], carga[1][-2], carga[2][-2]), ('costo', 85000, None))
        self.assertEqual((carga[0][-1], carga[1][-1], carga[2][-1]), ('propiedad', 'propio', 'comodato'))  # vacío = propio

    def test_archivo_sin_tabla(self):
        entrada = libro(self.dir / 'vacio.xlsx', {'Hoja1': [['nada que ver'], [1, 2, 3]]})
        self.assertIn('No se encontró', self.procesar(entrada)[0]['error'])


if __name__ == '__main__':
    unittest.main()
