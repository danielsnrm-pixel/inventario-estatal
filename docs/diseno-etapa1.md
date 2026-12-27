# Diseño: Plataforma de Inventario Estatal de Equipo Médico SLP — Etapa 1

11 dic 2026 · Daniel

## Propósito

La etapa 1 construye la base de datos estatal del equipo médico de IMSS-Bienestar San Luis Potosí: un solo inventario confiable de todas las unidades, con permisos por jerarquía y un historial completo de cambios. Las herramientas (visitas de validación, solicitudes, contratos, consumibles) se construyen encima en etapas posteriores.

**Por qué.** Hoy el inventario se maneja en archivos Excel por unidad (formato INV2026). Esto genera cuatro problemas:

- las unidades capturan con errores y les cuesta identificar la clave CNIS;
- consolidar los archivos toma mucho tiempo;
- la Coordinación no tiene una vista del estado completo;
- con más de 216 unidades con equipo, el equipo de trabajo no alcanza a revisar y validar todo.

**Para qué se usarán los datos.** Gestión de contratos de mantenimiento, necesidades de consumibles y accesorios, y proyectos de sustitución y actualización de equipo. Por eso cada equipo necesita datos confiables de identificación, estado, clasificación y mantenimiento.

## Objetivos, no objetivos y anti-objetivos

**Objetivos de la etapa 1**

- Una base única con todo el equipo médico de las unidades de SLP, ligado a su CLUES y a su clave CNIS.
- Permisos por jerarquía: cada usuario ve y cambia solo lo que le corresponde.
- Historial completo de cada cambio: quién, cuándo, valor anterior y valor nuevo, incluyendo eliminaciones.
- Flujo de autorización para cambios sensibles (serie, marca, modelo).
- Importar el inventario ya limpio que se prepara a partir de los Excel de las unidades.
- Consulta y descarga del inventario según los permisos de cada usuario.

**No objetivos (etapas posteriores)**

- Visitas de validación escalonadas con foto y trabajo sin conexión.
- Solicitudes de sustitución y fortalecimiento, gestión de contratos, consumibles y accesorios.
- Cruces automáticos con la gestión federal, el PIMEP y los contratos de mantenimiento.
- Clasificación de criticidad de los centros de salud.
- Mobiliario e instrumental: el alcance es solo equipo médico.

**Anti-objetivos (fallaría aunque funcione)**

- Que una unidad pueda ver información de otra unidad o ver costos.
- Que un cambio no deje rastro o que se pierda un registro al eliminarse.
- Que la plataforma obligue a las unidades a capturar de nuevo lo que ya tienen.

## Usuarios, jerarquía y permisos

Hay cuatro niveles: **unidad → oficina regional → Coordinación Estatal → administrador**. Cada nivel ve todo lo que está debajo de él; los costos solo se ven desde la Coordinación hacia arriba. El administrador tiene acceso a todo, y es el único que consulta la bitácora de modificaciones. Se estiman de 300 a 500 usuarios.

| Acción | Unidad | Oficina regional | Coordinación | Administrador |
| --- | --- | --- | --- | --- |
| Ver, filtrar y buscar en el inventario | Solo su unidad | Sus unidades | Todo el estado | Todo el estado |
| Ver costos | No | No | Sí | Sí |
| Cambiar área o estado de un equipo | Sí, directo | Por definir | Sí | Sí |
| Validar equipo | Sí | Por definir | Sí | Sí |
| Cambiar serie, marca o modelo | Solo por solicitud | Solo por solicitud | Sí, y autoriza | Sí, y autoriza |
| Dar de alta equipo nuevo | Solo si la Coordinación le habilita el permiso | No | Sí, y habilita o retira el permiso a cada unidad | Sí |
| Registrar préstamo de equipo a otra unidad | Sí | No | Sí | Sí |
| Dar de baja un equipo de la lista | No; puede ponerlo en estado "en espera de baja" | No | Sí | Sí |
| Descargar inventario (Excel) | Solo su unidad, con los filtros aplicados | Sus unidades | Todo | Todo |
| Importar datos y administrar catálogos | No | No | Por definir | Sí |
| Dar de alta, desactivar y reiniciar 2FA de usuarios | No | No; solo consulta los usuarios de sus unidades | Sí, salvo administradores | Sí |
| Ver la bitácora de modificaciones | No | No | No | Sí, solo el administrador |
| Ver la lista de unidades (pestaña Unidades) | No | Solo las de su región | Todas, de todas las regiones | Todas |
| Consultar y cargar el directorio de personal de las unidades | No | Sus unidades | Todas | Todas |
| Consultar y cargar el directorio de proveedores | No | Sí | Sí | Sí |
| Registrar una unidad y su región | No | No | Sí | Sí, también al importar su inventario |

- **Autorizan cambios:** solo la Coordinación y el administrador (Daniel).
- **Baja (propuesta de Claude):** la unidad avisa poniendo el estado "en espera de baja"; solo la Coordinación o el administrador dan de baja el registro, y pueden revertirlo.
- **Nada se borra físicamente:** un equipo dado de baja sale de la lista, pero el registro y su historial se conservan.
- **Otros datos (propuesta de Claude):** número de inventario y año de adquisición siguen la misma regla que serie, marca y modelo (solicitud autorizada). Clave CNIS, clasificación, costo y mantenimiento solo los cambian la Coordinación y el administrador.
- Un usuario se asigna a una sola unidad u oficina regional. Si una persona atiende varias unidades, es una decisión pendiente.

## Datos: qué se guarda de cada equipo

Cada equipo es un registro ligado a una unidad (CLUES) y a una clave CNIS. Sus datos vienen de tres orígenes: lo que entrega la unidad, lo que agrega el equipo de trabajo al procesar y lo que genera la plataforma con el uso.

| Dato | Origen | Notas |
| --- | --- | --- |
| Folio interno | Plataforma | Identificador único y permanente, por ejemplo `EM-000001` |
| Unidad (CLUES) | Equipo de trabajo | De CAT_UNIDADES; la oficina regional sale de la unidad |
| Área | Unidad, normalizada | Catálogo de áreas estándar; se guarda también el texto original |
| Nombre como lo llama la unidad | Unidad | Se conserva tal cual, para rastrear el origen |
| Nombre y clave CNIS | Equipo de trabajo | De CAT_CNIS (752 equipos); trae tipo de bien y nivel de atención |
| Marca, modelo, número de serie | Unidad | Cambios posteriores solo por solicitud autorizada |
| Número de inventario o activo fijo | Unidad | No todos los equipos lo tienen |
| Estado | Unidad | Funcional, no funcional o en espera de baja |
| Año de adquisición | Unidad, si lo tiene | Opcional |
| Nivel tecnológico | Equipo de trabajo | Alta, mediana o baja |
| Criticidad | Equipo de trabajo | 1, 2 o 3 |
| Costo de referencia | Equipo de trabajo | Por clave CNIS, con ajuste por equipo; en tabla aparte, visible solo desde la Coordinación |
| Tipo de mantenimiento y contrato | Equipo de trabajo | Cruce con los listados de AT y EMyBT |
| Estado del registro | Plataforma | Activo o dado de baja (distinto del estado funcional) |
| Validación | Plataforma | Fecha, quién y cómo se validó; se usará en la etapa de visitas |
| Archivo de origen | Plataforma | De qué Excel e importación vino |

**Catálogos y tablas de apoyo**

- **Oficinas regionales**, con cuántos centros de salud y hospitales supervisa cada una (dato opcional que captura la Coordinación, para ver el avance de registro).
- **Unidades**: no hay una lista previa de unidades por región, así que cada unidad se registra al importar su inventario (ver la sección de unidades por región).
- **CAT_CNIS** con los 752 equipos, su nivel tecnológico y su criticidad por defecto.
- **Áreas estándar**, para que "UCI", "Terapia intensiva" y "T.I." queden como una sola.
- **Usuarios**, con su nivel y la unidad u oficina que tienen asignada.
- **Bitácora** y **solicitudes de cambio** (sección de bitácora y autorizaciones).
- **Importaciones**: registro de cada carga, con su archivo y su resultado.

## Unidades por región (cambio del 13 dic 2026)

Cada oficina regional supervisa cierto número de centros de salud y hospitales, pero no se tiene la lista de cuáles son. Por eso la lista de unidades de cada región se arma conforme se carga el inventario: al importar el inventario de una unidad se capturan también los datos de la unidad y la región a la que pertenece.

**Datos de la unidad que se capturan al importar** (propuesta de Claude)

| Dato | Obligatorio | Nota |
| --- | --- | --- |
| CLUES | Sí | Se guarda en mayúsculas y sin espacios. Si ya existe, se actualizan sus datos en lugar de crear otra |
| Nombre de la unidad | Sí | |
| Centro de salud u hospital | Sí | Sirve para contar el avance de cada región y para la clasificación de criticidad |
| Tipo | No | Texto libre: Hospital General, Hospital Comunitario, Centro de Salud rural, UNEME… |
| Nivel de atención | No | Primer, segundo o tercer nivel |
| Municipio | No | |
| Oficina regional | Sí | Se elige de la lista de regiones |

**Cómo funciona**

1. El administrador abre Administración → "Importar inventario de una unidad", captura los datos de la unidad, elige la región y adjunta el Excel de carga de esa unidad. El archivo es opcional: sin archivo solo se registra la unidad.
2. Si la CLUES ya existe, el formulario muestra sus datos y avisa si se va a mover de región. Todo cambio de datos o de región queda en la bitácora.
3. La unidad y su inventario se guardan juntos: si la importación falla, la unidad tampoco queda registrada. Un archivo con renglones de otra CLUES se rechaza completo (un archivo por unidad).
4. La unidad aparece de inmediato en la lista de su región.

**Quién ve qué**

- La oficina regional ve en la pestaña **Unidades** solo las unidades de su región, con su número de equipos y el avance "registrados X de Y" de centros de salud y hospitales.
- La Coordinación y el administrador ven todas las unidades, pueden filtrar por región y capturan cuántos centros de salud y hospitales supervisa cada región.
- La unidad solo ve su propio registro.
- Esto lo aplica la base de datos (reglas por fila), no solo la pantalla.
- Excepción: para registrar un préstamo, cualquier usuario puede ver el nombre y la CLUES de todas las unidades (solo esos dos datos), porque necesita elegir la unidad que recibe el equipo.

## Publicación: beta en GitHub Pages, después GoDaddy (13 dic 2026)

La beta se publica en GitHub Pages como sandbox mientras se autoriza la compra de un dominio y hosting en GoDaddy. La app es estática y la base de datos vive en Supabase, así que cambiar de hosting solo mueve los archivos de la app.

| Tema | Beta en GitHub Pages | Producción en GoDaddy |
| --- | --- | --- |
| Dirección | `https://<usuario>.github.io/<repositorio>/` | `https://<dominio>/` o un subdominio |
| Publicación | Automática al cambiar `app/` en `main` (GitHub Actions) | Subir `app/` y `.htaccess` por cPanel o FTP |
| Configuración | URL y llave pública de Supabase como variables del repositorio; la llave de servicio nunca va en GitHub | `config.js` con los mismos dos datos |
| Encabezados de seguridad | No se pueden poner: la política de contenido va en `index.html` y la app se niega a abrirse dentro de otra página | `.htaccess` con HTTPS obligatorio, HSTS, bloqueo de marcos y demás |
| Repositorio | Público con la cuenta gratuita (código y documentos visibles; los datos no) | Puede volver a ser privado |

- GitHub pide no usar Pages para manejar contraseñas ni información sensible: la beta debe usarse con usuarios y datos de prueba.
- Supabase debe tener como direcciones permitidas la de la beta y, al migrar, la de GoDaddy; mientras convivan, las dos.
- Al cambiar de dominio, los usuarios vuelven a iniciar sesión; sus cuentas, contraseñas y 2FA no cambian.
- Pasos de migración: `deploy/godaddy/LEEME.md`.

## Usuarios y seguridad de acceso (13 dic 2026)

Daniel eligió que el administrador y la Coordinación den de alta a los usuarios; las regionales solo consultan quién tiene acceso en sus unidades.

| Tema | Cómo funciona |
| --- | --- |
| Alta | Administrador o Coordinación capturan nombre, correo, nivel y unidad o región. La persona recibe un correo de invitación y define su contraseña; nadie más la conoce. Coordinación no crea ni gestiona administradores; nadie se gestiona a sí mismo. |
| Contraseña | Mínimo 10 caracteres. Nadie puede registrarse por su cuenta. |
| Verificación en dos pasos (2FA) | Con app de autenticación (Google o Microsoft Authenticator), sin costo. Obligatoria para Coordinación y administrador: sin ella la base no les muestra ningún dato. Opcional para los demás. |
| Recuperación | "¿Olvidó su contraseña?" envía un enlace por correo. Si alguien pierde su celular, administrador o Coordinación reinician su 2FA y la registra de nuevo al entrar. |
| Baja | Desactivar bloquea el acceso de inmediato y conserva el historial; se puede reactivar. Altas, bajas y cambios quedan en la bitácora. |

- Requisito: un servidor de correo propio (correo institucional o un servicio como Brevo). El de Supabase solo manda 2 correos por hora y solo al equipo del proyecto.
- Las cuentas se crean con una función de servidor que guarda la llave de servicio fuera de la app; los permisos los decide la base con la sesión de quien la llama.
- El primer administrador (Daniel) se crea una sola vez desde el panel de Supabase.

## Directorios de personal y de proveedores (13 dic 2026)

Dos directorios que consultan y cargan la oficina regional, la Coordinación y el administrador. La unidad no los ve. El catálogo de CLUES es la lista de unidades de la pestaña Unidades; el directorio de personal cuelga de cada CLUES.

| Directorio | Datos | Quién ve y carga |
| --- | --- | --- |
| Personal de las unidades | Unidad (CLUES), nombre, puesto, teléfono, correo | Oficina regional: solo sus unidades. Coordinación y administrador: todas |
| Proveedores | Nombre o razón social, servicio que ofrece, persona de contacto, teléfono, correo | Oficina regional, Coordinación y administrador: todos (es estatal) |

- Obligatorios: unidad y nombre en personal; nombre y servicio en proveedores. El correo se valida.
- Nada se borra: una persona o proveedor que ya no está se marca como inactivo (propuesta de Claude). Las altas y cambios quedan en la bitácora.
- Ambos directorios se filtran, se buscan y se descargan en Excel.
- El servicio del proveedor queda como texto libre (decisión del 13 dic 2026). Contratos y servicios que no son de equipo médico se ven en etapas futuras.

## Clasificación tecnológica y de criticidad

La clasificación se asigna una vez por clave CNIS y cada equipo la hereda; así es pareja en todo el estado. Cada equipo guarda si su clasificación es heredada o ajustada: si cambia la clasificación de una clave CNIS, se actualizan los equipos heredados y los ajustados se respetan (propuesta de Claude).

- **Nivel tecnológico:** alta, mediana o baja. Lo que está en el listado de contratos de alta tecnología es alta; lo del listado de EMyBT se separa en mediana o baja. Mientras no se separe, las claves que el catálogo INV2026 marca como MYB se guardan como "mediana/baja" (v1.0).
- **Criticidad:** 1 = soporte de vida (ventilador, desfibrilador, máquina de anestesia); 2 = diagnóstico o tratamiento (monitores, rayos X, electrocauterio); 3 = apoyo (básculas y similares).
- **Hospitales:** basta el tipo de equipo; el área donde está no cambia la criticidad.
- **Centros de salud:** usarán otros criterios, según el tamaño del centro y su cartera de servicios. Se definen más adelante; la base ya permite asignar una clasificación distinta por unidad.
- Esta clasificación es la que después decidirá qué porcentaje del inventario se valida en cada visita.

## Carga inicial desde Excel de formato libre

Las unidades entregan su inventario en el Excel que ya manejan; la limpieza se hace fuera de la plataforma, con Claude, y a la base entra un archivo ya estándar. Así no se les carga trabajo a las unidades y la plataforma no necesita una herramienta de limpieza.

**Datos que se piden a la unidad** (en su formato, con los nombres de columna que usen)

1. Nombre del equipo, como ellos lo llaman
2. Marca
3. Modelo
4. Número de serie
5. Número de inventario o activo fijo
6. Área donde está
7. Estado: funcional, no funcional o en espera de baja
8. Año de adquisición, si lo tienen
9. Costo, si lo tienen (opcional; agregado el 13 dic 2026)

**Proceso**

1. Se juntan los Excel de las unidades.
2. Se procesan con Claude: reconocer columnas, normalizar áreas, asignar clave CNIS con la coincidencia más probable, detectar duplicados y agregar clasificación, costo y mantenimiento.
3. El equipo de trabajo revisa lo que quedó marcado como dudoso.
4. Se genera un archivo de carga con el formato de la base.
5. La plataforma lo importa unidad por unidad: con el archivo se capturan los datos de la unidad y su región (la unidad se crea o se actualiza), se valida que cada clave CNIS exista, se rechaza lo que no cumpla y se registra la importación en la bitácora.

Cada equipo conserva el texto original que mandó la unidad (nombre, área) y el archivo del que vino, para poder rastrear cualquier dato a su origen. La carga desde Excel se hace una sola vez por unidad: después, la unidad mantiene su inventario dentro de la plataforma.

## Bitácora y autorizaciones

Todo cambio queda registrado y nada se borra: la bitácora la escribe la propia base de datos, así que no depende de que la app lo recuerde.

**Qué guarda la bitácora en cada cambio**

- Quién lo hizo y desde qué nivel.
- Cuándo, con fecha y hora.
- Qué equipo, qué dato, el valor anterior y el valor nuevo.
- El tipo de cambio: alta, modificación, marcado para baja, baja, importación o cambio autorizado.
- Si vino de una solicitud, quién la pidió y quién la autorizó.

Nadie puede editar ni borrar la bitácora, ni siquiera el administrador. Solo el administrador la consulta (regla del 13 dic 2026): el administrador tiene acceso a todo.

**Cambios que requieren autorización** (serie, marca y modelo)

1. El usuario de unidad u oficina regional captura el cambio y el motivo. El equipo no cambia todavía.
2. La solicitud queda pendiente y aparece a la Coordinación y al administrador.
3. Uno de ellos la autoriza o la rechaza, con un comentario.
4. Si se autoriza, el dato se actualiza y la bitácora guarda la solicitud y la autorización. Si se rechaza, el equipo queda igual y el solicitante ve el motivo.

Cambiar área o estado no requiere autorización, pero también queda en la bitácora.

**Altas de equipo nuevo**

La Coordinación habilita el permiso de altas en el perfil de una unidad y lo retira cuando ya no convenga; el cambio de permiso también queda en la bitácora. Propuesta de Claude: la unidad captura el equipo con los mismos datos que se piden en la carga inicial, y queda como "pendiente de clave CNIS" hasta que la Coordinación le asigna clave y clasificación.

**Préstamos entre unidades**

Las unidades se prestan equipo. Propuesta de Claude:

1. La unidad dueña registra el préstamo: equipo, unidad que lo recibe, fecha y motivo.
2. Mientras dure, el equipo sigue perteneciendo a la unidad dueña, y la unidad que lo recibe también lo ve en su inventario como "en préstamo".
3. La unidad dueña registra la devolución; el historial completo se queda siempre con el equipo y con la unidad dueña.
4. Un cambio definitivo de unidad (reasignación) solo lo hacen la Coordinación o el administrador.

## Versión 1.0 (13 dic 2026)

Lo que agrega la v1.0 para empezar el piloto:

- **Catálogos desde Excel** (solo administrador, *Administración › Catálogos*): oficinas regionales (con cuántos centros de salud y hospitales supervisan), claves CNIS con tipo de bien, nivel tecnológico, clasificación y criticidad, y el catálogo de CLUES de referencia (nombre, categoría, tipo, municipio y, si se sabe, región). Acepta las hojas CAT_CNIS y CAT_UNIDADES del libro INV2026 tal cual. Cargar de nuevo agrega y actualiza; nunca borra, y un dato vacío no borra el que ya estaba. Cada carga queda en la bitácora. Al registrar una unidad cuya CLUES está en el catálogo, sus datos se llenan solos. El catálogo de CLUES solo lo ven Coordinación y el administrador.
- **Criticidad por asignar:** ninguna fuente trae la criticidad. Una clave CNIS puede cargarse sin ella y sus equipos quedan "sin criticidad" (el tablero los cuenta). El archivo preparado trae una *criticidad sugerida* por reglas de nombre (40 claves en 1, 505 en 2, 95 en 3) para que el equipo la revise; la plataforma solo toma la columna que el equipo llene.
- **Plantilla de Excel para las unidades** con los datos acordados y una columna opcional de costo (pedido de Daniel, 13 dic 2026; el procesamiento lo pasa al archivo de carga y la base lo guarda aparte, visible solo para Coordinación y administrador), listas de estado y área, y hoja de datos de la unidad. Se descarga desde *Administración*. Las unidades pueden seguir mandando su propio Excel.
- **Procesamiento de la carga inicial** (`scripts/carga/procesar_carga.py`, fuera de la plataforma): reconoce las columnas de la plantilla, del formato INV2026 o de un Excel libre; normaliza estado, serie, año y área; asigna la clave CNIS si viene en el archivo, si el equipo ya la asignó antes (archivo de equivalencias) o si el parecido es alto; y deja una hoja de revisión con tres sugerencias y avisos (estado no reconocido, serie repetida, clave por asignar). Probado con archivos reales de precarga de hospitales.
- **Tablero** (todas las personas usuarias, cada una con su alcance): equipos activos, funcionando, no funcionales, en espera de baja, críticos sin funcionar, sin clave CNIS y sin criticidad; tablas por región (con unidades registradas contra esperadas) y por nivel tecnológico; lista de equipo de criticidad 1 no funcional o en espera de baja, descargable. Sin costos.
- **Guía de capacitación por nivel** y **lista de pasos para Supabase real** en `docs/v1/`.

## Enfoques considerados y arquitectura elegida

Se eligió **Supabase** (PostgreSQL administrado), porque los permisos por jerarquía y la bitácora quedan dentro de la base y no dependen del código de la app.

| Enfoque | A favor | En contra | Decisión |
| --- | --- | --- | --- |
| Google Sheets + Apps Script (como activo fijo) | Ya conocido, sin costo | Atiende ~30 peticiones a la vez; permisos y bitácora programados a mano; un error expone datos de otras unidades | Descartado |
| **Supabase (PostgreSQL)** | Permisos por fila en la base; bitácora automática; aguanta el volumen; guarda fotos | Tecnología nueva para el proyecto; costo mensual en producción | **Elegido** |
| SharePoint / Power Apps | Cuentas institucionales; la Coordinación ya usa SharePoint | Licencias premium; depende de sistemas; poco control | Descartado |

**Piezas**

- **Base de datos (PostgreSQL en Supabase):** tablas del inventario, catálogos, usuarios, bitácora y solicitudes. Los permisos se aplican con reglas por fila (*row level security*): la base solo entrega a cada usuario los registros de su unidad u oficina, y los costos van en una tabla aparte que solo leen Coordinación y administrador.
- **Bitácora:** disparadores (*triggers*) en la base que copian cada cambio a la tabla de bitácora.
- **Inicio de sesión:** Supabase Auth, con correo y contraseña.
- **App web:** página estática (como la de activo fijo), sin servidor propio. Beta en GitHub Pages; producción en el dominio y hosting de GoDaddy (ver sección de publicación).
- **Archivos y fotos:** Supabase Storage, para las etapas de validación.

**Costo.** El plan gratuito sirve para desarrollo, pero pausa el proyecto tras una semana sin uso y no incluye respaldos. Para producción se recomienda el plan Pro, desde 25 USD al mes: 8 GB de base, 100 GB de archivos, respaldos diarios y sin pausas ([precios de Supabase](https://supabase.com/pricing), consultados el 11 dic 2026).

## Pestaña Herramientas

Pedido de Daniel (11 dic 2026); alcance aprobado el 13 dic 2026. Las tres herramientas viven en esta misma base, ligadas al folio de cada equipo y con los permisos por jerarquía. No se enlazan a las plataformas de Sheets.

- **Buscador CNIS:** busca por clave o nombre (sin importar acentos) en el catálogo CNIS de equipo médico, con filtros de nivel tecnológico y criticidad, y descarga a Excel. Lo ven todos; el costo de referencia solo Coordinación y administrador. Las otras categorías del CNIS (medicamentos, material de curación) quedan fuera.
- **Reportes de falla de alta tecnología** (migración 0017): la unidad reporta fallas de sus equipos de alta tecnología y agrega notas; la región consulta los de sus unidades; Coordinación y administrador ven todos y son los únicos que cambian el estado (abierto, en atención, resuelto) y el proveedor (texto libre). Un equipo no tiene dos reportes abiertos a la vez y para cerrar se pide cómo se resolvió. Quedan fuera por ahora: órdenes de servicio, insumos y avisos por Telegram o correo.
  - *Actualización (migraciones 0035 y 0036, aprobada el 27 dic 2026):* se reporta todo el equipo médico. Unidad → oficina regional → Coordinación (Supervisión turna a Servicios Generales o Proyectos) → la unidad confirma el cierre. Todos los departamentos ven todos los reportes y cada uno recibe avisos solo de lo suyo. Cada área tiene su informe semanal en pantalla, PDF y Excel; nada sale por correo.
- **Validación de inventarios** (migración 0018): Coordinación o administrador crean una visita a una unidad con un porcentaje; la base sortea la muestra con más peso para equipos más críticos, de mayor nivel tecnológico y de mayor costo. En el recorrido cada equipo se marca como encontrado (estado, área y foto obligatoria) o no localizado, y los equipos que no estaban en el inventario se registran con foto para darlos de alta después. Al cerrar, lo pendiente cuenta como no localizado y el estado y área encontrados pasan al inventario (en la bitácora como "validación"). La unidad y su región ven el resultado solo cuando la visita se cierra. Las fotos se guardan reducidas en la carpeta privada `validacion` de Supabase Storage. Funciona con internet; el modo sin conexión queda para después (decisión de Daniel, 13 dic 2026).

**Contratos y servicios no médicos (a futuro).** Más adelante la plataforma abarcará contratos y servicios que no son exclusivos de equipo médico; ahí se decidirá si los proveedores se ligan a contratos. Antes, la prioridad es asentar las bases: revisar problemas de implementación y capacitación, y qué partes resultan útiles y cuáles no.

## Restricciones y pendientes

**Restricciones**

- Las unidades no ven costos, y cada unidad solo ve su propia información.
- Los datos oficiales no se corrigen sin validación: los errores de las fuentes se reportan, no se corrigen por cuenta propia.
- Alcance: solo equipo médico (electromédico, imagenología, electromecánico y red de frío).
- Volumen estimado: de 15 a 40 mil equipos y de 300 a 500 usuarios.

**Decisiones pendientes**

- [ ] Quién hace el primer levantamiento: la unidad con su personal o el equipo de trabajo en la visita. La base sirve para los dos casos.
- [ ] Qué puede cambiar y validar la oficina regional.
- [x] Si la Coordinación también administra usuarios e importa datos: administra usuarios (salvo administradores); importar y cargar catálogos queda solo al administrador (13 dic 2026).
- [ ] Criterios de criticidad para centros de salud.
- [ ] Si la institución permite guardar estos datos en un servicio externo como Supabase.
- [ ] Quién paga el plan de producción y a nombre de qué cuenta queda.

**Decisiones que quedan al constructor**

- Los nombres exactos de tablas y columnas, y el formato del folio interno.
- El diseño de las pantallas de consulta, solicitudes y descarga.
- El formato del archivo de carga, siempre que contenga los datos de la sección de datos.
