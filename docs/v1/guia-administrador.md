# Guía del administrador (solo Daniel; no se reparte)

La cuenta de administrador no aparece para nadie más en la plataforma (desde v1.3.0): Coordinación no la ve en
*Administración › Usuarios*, y lo que el administrador registra (reportes de falla, notas, visitas) aparece a nombre
de **"Coordinación"**. Por eso la guía de capacitación no menciona este nivel. Para no delatarla:
- No repartir este archivo ni el README técnico.
- Usar para la cuenta un correo que el personal no conozca.
- La bitácora sí guarda quién fue en realidad; solo el administrador la consulta.

## Qué puede hacer

Todo lo de Coordinación, más:
- *Administración › Catálogos*: cargar desde Excel **oficinas regionales**, **claves CNIS con su clasificación**
  y el **catálogo de CLUES**. Se agregan y actualizan registros; no se borra nada.
- *Administración › Importar inventario de una unidad*: registrar la unidad con su región (si la CLUES está en el
  catálogo, sus datos se llenan solos) y cargar su archivo de inventario procesado.
- Dar de alta usuarios **administradores**.
- **Bitácora** (pestaña propia, solo visible para el administrador):
  quién, cuándo, qué dato cambió, valor anterior y nuevo, incluidas eliminaciones, bajas y cargas.

**Procesamiento de la carga inicial:** ver `pasos-supabase-real.md`, paso 10.

