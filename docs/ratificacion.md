# Ratificación de inventarios por las unidades

Aprobada por Daniel el 27 dic 2026 (opción "por áreas"). Migración `0034_ratificacion.sql`; pantalla `app/js/ratificacion.js`.

1. La Coordinación abre la ratificación de una o varias unidades con periodo y fecha límite. Pasada la fecha se marca como vencida, pero la unidad aún puede terminar.
2. La unidad revisa área por área. Cambia estado o área, solicita cambios de serie, marca o modelo (flujo existente), marca «No está» o reporta un equipo que falta. Al ratificar el área, lo demás queda confirmado.
3. Un equipo «Por verificar» detiene su área hasta que se elija su estado o se marque «No está». La falta de clave CNIS o de área no detiene nada.
4. Un equipo que llega a un área ya ratificada la deja otra vez pendiente.
5. Con todas las áreas listas, la unidad ratifica el inventario y se emite la constancia (folio RI-…), con copia fija de cada equipo.
6. La Coordinación resuelve los no localizados (al terminar la unidad) y los faltantes. Si la unidad tiene permiso de altas, el faltante entra de una vez.
7. Reabrir una ratificación terminada conserva la constancia anterior como sustituida.

Solo un usuario de la unidad ratifica; la Coordinación no lo hace por ella. La región consulta el avance de sus unidades.
