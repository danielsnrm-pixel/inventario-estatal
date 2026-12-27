# Guía de capacitación por nivel — Plataforma de Inventario Estatal de Equipo Médico v1.0

IMSS-Bienestar San Luis Potosí · para el piloto

Esta guía se usa en sesiones cortas, una por nivel. Cada sección dice qué ve el usuario, qué puede hacer y un
ejercicio para practicar en la beta con datos de prueba. La versión que se está usando aparece abajo del inicio
de sesión y junto al nombre de la plataforma (debe decir **v1.0.0**).

## Para todos

**Primer ingreso.** Llega un correo de invitación. El enlace abre la plataforma para definir la contraseña:
al menos 12 caracteres con mayúsculas, minúsculas y números. Las oficinas regionales y Coordinación
tienen dos pasos: **primero** registran la **verificación en dos pasos** (se escanea el código con una app de
autenticación del celular y se escribe el código de 6 dígitos que muestra, igual que en cada ingreso) y **después**
definen su contraseña. Si se cierra o recarga la página a medio camino, al volver a abrir la plataforma en el mismo
navegador se continúa donde se quedó.

**Olvidé mi contraseña.** En la pantalla de entrada, *¿Olvidó su contraseña?*: llega un enlace al correo.
Si se cambió o perdió el celular de la verificación en dos pasos, pedir a Coordinación que la reinicie.

**Cierre automático.** Tras 30 minutos sin usar la plataforma la sesión se cierra sola. No compartir la cuenta ni
dejarla abierta en equipos compartidos.

**Pestañas comunes.**
- *Inventario*: lista del equipo con filtros (unidad, área, estado, nivel tecnológico, criticidad, texto) y botón
  *Descargar Excel* con lo filtrado.
- *Tablero*: equipos activos, cuántos funcionan, no funcionales, en espera de baja, equipo crítico sin funcionar
  (criticidad 1, soporte de vida), equipos sin clave CNIS y sin criticidad; tablas por región y por nivel tecnológico,
  y la lista de equipo crítico que no funciona con su descarga a Excel. Cada nivel ve solo lo de su alcance.
- *Solicitudes* y *Préstamos*: ver más abajo.
- *Bajas*: equipos en proceso de baja y su avance paso a paso (solicitada, en dictamen, en revisión, autorizada,
  no procede o cancelada), qué dictamen tienen y el proyecto de sustitución en que esté el equipo.
- *Mantenimiento* (v1.7): calendario de mantenimiento preventivo: qué equipos tienen el preventivo vencido o
  próximo (30 días), cuántos tocan cada mes y descarga a Excel. El preventivo se registra en el *Expediente* del equipo
  (*Registrar servicio*, tipo preventivo) y con eso se recalcula la fecha del siguiente. Desde la v1.8 también tiene
  **Indicadores**, **Prioridad de sustitución** (puntaje de 0 a 100), **Insumos** (necesidad anual estimada) y
  **Alertas sanitarias** (equipos afectados y su atención).
- *Tablero*: además, **resumen de la semana** (fallas nuevas y de riesgo alto, preventivos, vencimientos, bajas, alertas)
  con botón para imprimirlo (v1.8).
- **Avisos** (botón en la barra): alertas sanitarias que afectan a sus equipos y contratos o garantías por vencer (v1.8).
- *Expediente* (v1.5): todo lo de un equipo en una ficha (contratos, propiedad, fallas, servicios, préstamos, bajas),
  con *Descargar PDF*. Se abre buscando el equipo o con el botón *Expediente* de cada renglón del Inventario.
- *Necesidades* (v1.14): peticiones de equipo de las unidades y **Seguimiento de sustituciones**, que muestra cada equipo
  a sustituir con su petición, su dictamen de baja, su proyecto y lo que falta. No es lo mismo que *Solicitudes*, que son
  correcciones a los datos de un equipo.
- *Ratificación* (v1.16): cada unidad confirma, área por área, que su inventario es correcto; al terminar sale una
  constancia para firmar. Se usa cuando Coordinación abre un periodo.
- *Proyectos* (v1.4): proyectos de sustitución; cada quien ve los que incluyen equipo de sus unidades o atienden sus peticiones.
- *Herramientas › Buscador CNIS* (v1.15): consulta las nueve categorías del compendio CNIS 2025 (equipo médico, material de
  curación, medicamentos y las demás). Se escribe la clave o parte del nombre y se toca un renglón para abrir la ficha. Una
  clave de equipo marcada *Solo en el compendio* todavía no se puede asignar a un equipo del inventario.

**Estados del equipo.** *Funcional* (trabaja, aunque tenga detalles), *No funcional* (no se puede usar),
*En espera de baja* (propuesto o en trámite de baja).

**Criticidad.** 1 soporte de vida, 2 diagnóstico o tratamiento, 3 apoyo. **Nivel tecnológico**: alta, mediana,
baja o mediana/baja (claves del contrato de mediana y baja que aún no se separan). Ambos vienen de la clave CNIS;
los asigna el equipo estatal.

## Unidad médica

**Ve:** solo el inventario de su unidad (sin costos, aunque los haya anotado en la plantilla), su tablero, sus solicitudes y préstamos.

**Puede:**
- Cambiar el **área** y el **estado** de sus equipos directamente en la tabla de *Inventario* (queda registrado quién y cuándo).
- En *Inventario*, el botón **Más** de cada renglón reúne *Solicitar cambio*, *Prestar* y *Comenzar proceso de baja* (v1.13).
- **Solicitar cambio** de serie, marca, modelo, número de inventario o año: se escribe el valor correcto y el motivo;
  Coordinación lo autoriza o lo rechaza. Mientras tanto el dato no cambia.
- **Prestar** un equipo a otra unidad y registrar la **devolución**. El equipo prestado aparece también en la unidad que lo recibe.
- **Reportar falla** (*Inventario* › **Más**, o *Herramientas › Reportes de falla*): sirve para cualquier equipo médico. Se
  escribe qué falla, desde cuándo, si quedó fuera de servicio y quién reporta. La columna *En qué va* dice quién lo tiene.
  Si la región pide información, **Contestar**; cuando lo den por resuelto, **¿Ya funciona?**: *Sí* lo cierra y *No* lo regresa.
- Al **reportar una falla**, la plataforma le asigna un **riesgo** (alto, medio o bajo) según si quedó fuera de servicio,
  si es de soporte de vida y si está en un área crítica. Con riesgo alto se avisa a su oficina regional y a Coordinación.
- **Registrar servicio** (mantenimiento preventivo o correctivo, calibración…) en el *Expediente* del equipo: quién lo
  dio, proveedor, contrato, orden de servicio, diagnóstico, acciones, refacciones, tiempo y estado final (v1.5). En el
  historial, **Tiquete de servicio** imprime la orden para firmar (v1.8).
- **Vales de equipo** en *Préstamos* (v1.8): salida a reparación, préstamo o resguardo, con quién entrega y quién
  recibe; se imprime para firmar y se registra el regreso.
- **Alertas sanitarias** en *Mantenimiento*: registrar qué se hizo con cada equipo afectado (v1.8).
- **Comenzar proceso de baja** (botón en *Bajas* o en **Más**, en el renglón del equipo en *Inventario*): buscar el equipo, revisar
  que sus datos son correctos, marcar *Revisé los datos* y escribir el motivo. El equipo pasa a *En espera de baja*.
- En cada equipo en proceso de baja (v1.6):
  - **Crear dictamen (formato B)**: formulario de 9 secciones; la identificación y los antecedentes salen solos.
    Se puede guardar y corregir hasta enviarlo. **PDF del dictamen** para imprimir y firmar.
  - **Subir dictamen**: si lo hizo un proveedor, se sube su archivo (PDF o foto, hasta 10 MB).
  - **Enviar a revisión** de Coordinación; desde ahí ya no se modifica.
  - **Ver estado**: historial de cada paso, con fecha y quién lo hizo.
  - **Pedir cancelación** con motivo; la confirma su oficina regional o Coordinación.
- **Pedir equipo** en *Necesidades* (v1.14): **sustituir** un equipo (también con **Más** › *Pedir sustitución* en
  *Inventario*, o desde *Bajas*), **ampliar un servicio** o **nueva tecnología**. Al pedir una sustitución se inicia el
  dictamen de baja y el equipo pasa a *En espera de baja*; el dictamen se llena en *Bajas*. La revisa la oficina regional
  y la aprueba Coordinación. Si la regresan, se arregla con **Corregir**; mientras no esté aprobada se puede **Cancelar**.
- **Ratificar su inventario** en *Ratificación* (v1.16), cuando Coordinación abre el periodo: entrar a cada área, corregir
  el estado o el área que no coincida, marcar **No está** lo que no se encontró, reportar el equipo que falta en la lista y
  ratificar el área. Un equipo *Por verificar* detiene su área hasta elegir su estado. Con todas las áreas listas se
  ratifica el inventario y se imprime la **constancia**. Hay una lista para imprimir y hacer el recorrido.
- **Dar de alta** equipo solo si Coordinación le habilitó el permiso; el equipo nuevo queda pendiente de clave CNIS.
- Descargar su inventario en Excel.

**No puede:** borrar equipos, ver costos ni ver otras unidades.

**Ejercicio (15 min):** filtrar por *No funcional*; cambiar un equipo a *Funcional*; solicitar corregir una serie;
prestar un equipo y registrar la devolución; descargar el Excel.

**Carga inicial:** la unidad llena la **plantilla de Excel** (nombre del equipo como lo llaman, marca, modelo, serie,
número de inventario, área, estado, año y, si lo conoce, el costo) o manda su propio archivo de activo fijo a su oficina regional. No necesita
la clave CNIS.

## Oficina regional

**Ve:** el inventario, tablero, usuarios (solo consulta) y directorios de **las unidades de su región**; sin costos.

**Puede:**
- *Unidades*: avance de registro de su región (unidades registradas contra las que supervisa) y lista de sus unidades.
- *Directorios*: dar de alta y actualizar el **personal de sus unidades** (puesto, teléfono, correo) y los
  **proveedores** (servicio en texto libre). No se borra: se marca como inactivo.
- *Tablero*: seguimiento del equipo crítico que no funciona en su región.
- **Prestar** equipo (*Inventario* › **Más**) de una de sus unidades a cualquier unidad y registrar la devolución (v1.4).
- **Reportes de falla**: la región los **revisa primero**. Puede atenderlos y resolverlos, **enviarlos a la Coordinación** o
  **devolverlos** a la unidad si falta información. *Lo que me toca* muestra los que esperan a la región.
- **Avisos** (botón en la barra): fallas nuevas, de riesgo alto y atrasadas de sus unidades; el número indica los que no ha leído.
- *Bajas*: comenzar el proceso de baja de equipo de sus unidades, **crear el dictamen (formato B)** o subir el de un
  proveedor y enviarlo a revisión de Coordinación; **cancelar** un proceso (por ejemplo, cuando la unidad lo pide).

- *Necesidades*: **Revisar** las peticiones de sus unidades (v1.14): dar visto bueno y enviarlas a Coordinación, o
  regresarlas con una nota. También puede pedir equipo para una de sus unidades.

- *Ratificación* (v1.16): consultar el **avance** de sus unidades. No ratifica por ellas.

**No puede:** autorizar solicitudes, aprobar peticiones de equipo, crear usuarios ni registrar unidades.

**Ejercicio (20 min):** revisar el tablero de la región y descargar la lista de críticos; ubicar una unidad en
*Unidades*; agregar un contacto de personal y un proveedor; revisar que solo aparecen sus unidades.

**Papel en el piloto:** repartir la plantilla, recibir los archivos de sus unidades y enviarlos a Coordinación;
dar seguimiento al equipo crítico no funcional.

## Coordinación Estatal

**Ve:** todo el estado, incluidos **costos**.

**Puede:**
- *Solicitudes*: **autorizar o rechazar** los cambios que piden las unidades (al autorizar, el dato se cambia solo).
- *Administración*: dar o retirar el **permiso de altas** por unidad; ver los **equipos pendientes de clave CNIS**;
  **invitar, desactivar o reactivar usuarios** de unidad, oficina regional y Coordinación, y **reiniciar la verificación en dos pasos**.
- *Inventario* › **Más**: **Eliminar** un equipo del inventario (registros equivocados o duplicados) con motivo, y **Restaurarlo**.
  No es lo mismo que la baja: la baja de un equipo se hace con *Comenzar proceso de baja* y su dictamen en la pestaña *Bajas*.
- *Bajas*: con **Revisar**, ver el dictamen (o descargar el del proveedor) y **autorizar**, decir que **no procede** o
  **regresar** con nota; **cancelar** procesos; agregar el equipo a un proyecto de sustitución desde *Ver estado*.
- *Necesidades* (v1.14): con **Revisar**, **aprobar**, **no aprobar** o **regresar** una petición, y con **Agregar a
  proyecto** ponerla en un proyecto. Aprobar una petición no autoriza la baja: el dictamen se revisa en *Bajas*.
- *Ratificación* (v1.16): **abrir** el periodo de una o varias unidades con fecha límite, ver el avance, **resolver** los
  equipos no localizados y los faltantes, y reabrir una ratificación terminada. Vencida la fecha, la unidad aún puede
  terminar. Antes de abrir, revisar que la unidad tenga al menos un usuario.
- *Expediente › Contratos*: dar de alta contratos de mantenimiento, comodato o arrendamiento y asignarles equipos por
  folio; en la ficha del equipo, marcar si es propio, comodato o arrendamiento (v1.5).
- **Reportes de falla por departamento**: todos ven todos los reportes, y cada departamento recibe avisos solo de lo suyo.
  Supervisión recibe lo que envían las regiones y lo **turna** a Servicios Generales o Proyectos; Subdirección solo consulta.
  Quien atiende registra avances, marca **Está esperando refacción**, lo da por **resuelto** (queda en el expediente) o lo pasa a
  baja o a un proyecto. *Informe de la semana* trae el de cada área, en PDF y Excel. Los departamentos y las cuentas de cada
  uno se asignan en *Administración › Usuarios*.
- En *Herramientas › Reportes de falla*, **ajustar el riesgo**
  con una nota.
- *Mantenimiento*: fijar la **frecuencia de preventivo por clave CNIS** (o la propia de un equipo) y marcar las
  **áreas críticas** (v1.7); llevar el **catálogo de insumos** por clave CNIS y registrar o cerrar **alertas
  sanitarias** (v1.8).
- *Expediente › Contrato y propiedad*: registrar el **fin de la garantía** del equipo (v1.8).
- *Proyectos*: crear proyectos de sustitución, cambiar su estado y agregar o quitar equipos; ve el costo de los equipos (v1.4).
- *Unidades*: capturar cuántos centros de salud y hospitales supervisa cada región.
- *Tablero estatal*: totales por región y estado, y equipo crítico sin funcionar.

**Ejercicio (30 min):** autorizar una solicitud y rechazar otra con comentario; habilitar altas a una unidad;
invitar a un usuario de unidad; revisar el tablero estatal y la lista de pendientes de clave CNIS.

**Visitas de validación con mala señal (v1.2):**
1. **Antes de salir, con internet**, entrar a la app en el teléfono y abrir la visita en *Herramientas › Validación de
   inventarios*. Al abrirla queda guardada en el teléfono ("Guardada en este equipo").
2. En la unidad se captura igual que siempre. Si no hay señal, cada resultado queda marcado **Por enviar**; las fotos
   se pueden ver. Si el teléfono cierra la app, se vuelve a abrir la misma dirección y entra en modo **Sin conexión**
   con las visitas guardadas (no hay que poner contraseña mientras no se haya cerrado la sesión).
3. Al volver la señal todo se envía solo (o con **Enviar ahora**). Si la base rechaza algo (p. ej. alguien cerró la
   visita), aparece en rojo para corregirlo o descartarlo.
4. **Cerrar la visita** y dar de alta equipos no inventariados necesitan conexión.
5. Ojo: la sesión se cierra tras 30 minutos sin tocar la app. Sin señal ya no se puede volver a entrar hasta tener
   conexión; lo capturado no se pierde y se envía al volver a entrar con el mismo usuario en el mismo teléfono.
   No usar ventanas de incógnito: al cerrarlas se borra lo guardado.

## Plan sugerido para el piloto

1. **Semana 1:** sesión con Coordinación; cargar catálogos; registrar 1 oficina regional y 3 a 5 unidades
   (al menos un hospital y un centro de salud).
2. **Semana 2:** sesión con la oficina regional y las unidades del piloto; recibir sus Excel, procesarlos e importarlos.
3. **Semanas 3 y 4:** uso diario: cambios de estado, solicitudes, préstamos, tablero.
4. **Cierre:** reunión de 30 minutos con cada nivel. Preguntas guía:
   - ¿Qué dato le costó más capturar o encontrar?
   - ¿Qué pantalla no usó y por qué?
   - ¿Qué necesita ver en el tablero que no está?
   - ¿Hubo cambios que tuvo que pedir por fuera de la plataforma?

**Qué medir en el piloto:** tiempo de llenado de la plantilla por unidad; porcentaje de renglones que el
procesamiento marcó para revisar; solicitudes de cambio y días en resolverse; usuarios que necesitaron reinicio de
contraseña o de verificación en dos pasos.
