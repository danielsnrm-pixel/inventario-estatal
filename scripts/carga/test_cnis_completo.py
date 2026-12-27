import json
import unittest
from pathlib import Path

from cnis_completo import HOJAS, leer_hoja

DATOS = Path(__file__).resolve().parents[2] / 'app/datos/cnis'


class CnisCompleto(unittest.TestCase):
    def test_une_repetidos_y_quita_vacios(self):
        campos, filas = leer_hoja([
            ('Grupo', 'Clave CNIS', 'Página (PDF)', None), ('GUANTES', '060.1', 837, None), (None, None, None, None),
            ('GUANTES', '060.1', '939', None), ('GUANTES', '060.2 ', '939', None)])
        self.assertEqual(campos, ['Grupo', 'Clave CNIS', 'Página (PDF)'])
        self.assertEqual(filas, [['GUANTES', '060.1', '837, 939'], ['GUANTES', '060.2', '939']])

    def test_archivos_publicados(self):
        indice = json.loads((DATOS / 'indice.json').read_text(encoding='utf-8'))
        self.assertEqual(set(indice), set(HOJAS))
        for ident, n in indice.items():
            d = json.loads((DATOS / f'{ident}.json').read_text(encoding='utf-8'))
            self.assertEqual(len(d['filas']), n)
            self.assertTrue(all(len(f) == len(d['campos']) for f in d['filas']), ident)
            if 'Clave CNIS' in d['campos']:
                claves = [f[d['campos'].index('Clave CNIS')] for f in d['filas']]
                self.assertEqual(len(set(claves)), n, ident)
                self.assertTrue(all(claves), ident)


if __name__ == '__main__':
    unittest.main()
