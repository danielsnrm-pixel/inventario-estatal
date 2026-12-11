# Formato del archivo de carga

El archivo de carga es un Excel (.xlsx) con una hoja y estos encabezados exactos en la primera fila.
Se genera al procesar los Excel de formato libre de las unidades. Solo el administrador lo importa.

| Columna | Obligatoria | Valores |
| --- | --- | --- |
| clues | Sí | CLUES existente en el catálogo de unidades |
| nombre_original | Sí | Nombre del equipo tal como lo escribió la unidad |
| estado | Sí | `funcional`, `no_funcional` o `espera_baja` |
| area | No | Área estándar; si no existe se crea |
| area_original | No | Área tal como la escribió la unidad |
| cnis_clave | No | Clave existente en CAT_CNIS; vacía = pendiente de clave CNIS |
| marca, modelo, serie, num_inventario | No | Texto. La serie no puede repetirse dentro de la misma unidad |
| anio_adquisicion | No | Año de 4 dígitos |
| tipo_mantenimiento, contrato | No | Texto |
| costo | No | Número sin comas ni signo de pesos |

Motivos de rechazo por renglón: `CLUES inexistente`, `Falta el nombre del equipo`, `Estado inválido`,
`Clave CNIS inexistente`, `Serie repetida en la unidad`, `Año inválido`, `Costo inválido`.
Los renglones válidos se cargan aunque otros se rechacen.
