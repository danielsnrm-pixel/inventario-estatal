# Formato del archivo de carga

El archivo de carga es un Excel (.xlsx) con una hoja y estos encabezados exactos en la primera fila.
Se genera al procesar los Excel de formato libre de las unidades. Solo el administrador lo importa, **un archivo por unidad**:
en la pantalla de importación se capturan los datos de la unidad (CLUES, nombre, centro de salud u hospital, tipo,
nivel de atención, municipio) y la oficina regional a la que pertenece; la unidad se crea o se actualiza con esos datos.

| Columna | Obligatoria | Valores |
| --- | --- | --- |
| clues | No | Se toma de los datos de la unidad capturados en pantalla. Si viene, debe ser la misma CLUES; un archivo con otra CLUES se rechaza completo |
| nombre_original | Sí | Nombre del equipo tal como lo escribió la unidad |
| estado | Sí | `funcional`, `no_funcional` o `espera_baja` |
| area | No | Área estándar; si no existe se crea |
| area_original | No | Área tal como la escribió la unidad |
| cnis_clave | No | Clave existente en CAT_CNIS; vacía = pendiente de clave CNIS |
| marca, modelo, serie, num_inventario | No | Texto. La serie no puede repetirse dentro de la misma unidad |
| anio_adquisicion | No | Año de 4 dígitos |
| tipo_mantenimiento, contrato | No | Texto |
| costo | No | Número sin comas ni signo de pesos |
| propiedad | No | `propio`, `comodato` o `arrendamiento` (sin importar mayúsculas). Vacía = `propio` |

Motivos de rechazo por renglón: `Falta el nombre del equipo`, `Estado inválido`,
`Clave CNIS inexistente`, `Serie repetida en la unidad`, `Año inválido`, `Costo inválido`, `Propiedad inválida`.
Los renglones válidos se cargan aunque otros se rechacen.
