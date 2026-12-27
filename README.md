# Plataforma de Inventario Estatal de Equipo Médico — SLP (v1.0)

Base de datos estatal del equipo médico de IMSS-Bienestar San Luis Potosí, con permisos por jerarquía
(unidad, oficina regional, Coordinación, administrador), bitácora inmutable, solicitudes de cambio,
altas habilitables por unidad, préstamos entre unidades, importación del inventario, tablero estatal,
directorios y la pestaña **Herramientas** (buscador CNIS, reportes de falla de alta tecnología y validación
de inventarios por muestreo con foto).

**Este README es la guía única para poner en marcha la plataforma** (sección *Puesta en marcha*, con comandos
para Windows). Documentos de apoyo:

- Diseño: `docs/diseno-etapa1.md` · Plan: `docs/plan-etapa1.md` · Formato de carga: `docs/formato_carga.md`
- Guía de capacitación por nivel: `docs/v1/guia-capacitacion.md` · versión comentada de estos pasos: `docs/v1/pasos-supabase-real.md`
- Seguridad: `docs/seguridad/protocolos-seguridad.md` (revisión, respaldos, contraseñas, datos personales, incidentes)
- Mover a GoDaddy: `deploy/godaddy/LEEME.md`

## Estructura

```
supabase/migrations/   0001 catálogos · 0002 perfiles · 0003 equipos · 0004 bitácora · 0005 permisos
                       0006 solicitudes · 0007 altas y bajas · 0008 préstamos · 0009 importación
                       0010 endurecimiento (permisos explícitos, bitácora completa)
                       0011 unidades por región · 0012 directorios y bitácora solo admin · 0013 usuarios y 2FA
                       0014 revisión de seguridad (datos de auditoría inmutables) · 0015 2FA para regionales
                       0016 catálogos desde Excel (CNIS, CLUES, regiones) y tablero
                       0017 Herramientas: reportes de falla de alta tecnología
                       0018 Herramientas: validación por muestreo (crea la carpeta privada `validacion` de Storage)
                       0019 v1.1: visitas con muestra definida (área, tipo de equipo, nivel, clasificación, criticidad)
                       0021 v1.2: consulta de la bitácora desde la app (solo administrador)
                       0022 v1.3: la cuenta de administrador no se ve ni se deduce desde otras cuentas
                       0023 v1.4: préstamos por la oficina regional, solicitudes de baja con seguimiento, proyectos de sustitución
                       0024 v1.5: expediente por equipo (contratos vigentes y anteriores, propiedad, servicios y mantenimientos)
                       0025 v1.6: la unidad elabora o sube el dictamen de baja y pide la cancelación (crea la carpeta privada `bajas` de Storage)
                       0026 v1.7: riesgo automático en fallas, avisos en la plataforma, áreas críticas, calendario de preventivos
                       0027 v1.8: tiempo de servicio, insumos, vales de equipo, garantías y vencimientos, alertas sanitarias
                       0035 departamentos de la Coordinación: turnar reportes de falla y avisos por departamento
                       0036 flujo de los reportes de falla: región, Coordinación, cierre con servicio y confirmación, atrasos
supabase/functions/    gestionar-usuario (invitar, desactivar, reactivar, reiniciar 2FA)
supabase/seed.sql      datos de prueba (NO se sube a producción)
supabase/tests/        pruebas de la base (pgTAP) + emulación mínima de Supabase para correrlas
app/                   index.html, css, js (api.js es lo único que habla con Supabase), vendor
                       pestañas: Inventario · Tablero · Solicitudes · Préstamos · Unidades · Directorios ·
                       Herramientas (herramientas.js, cnis.js, fallas.js, validacion.js) · Pendientes (equipos sin clave CNIS) · Administración
app/datos/cnis/        compendio CNIS 2025 por categoría, solo consulta (scripts/carga/cnis_completo.py)
app/plantillas/        plantilla de Excel para las unidades (se descarga desde la app)
scripts/carga/         plantilla_unidad.py · procesar_carga.py (Excel de las unidades → archivo de carga)
                       catalogos_desde_inv2026.py (archivos de catálogo a partir del libro INV2026)
.github/workflows/     pages.yml: publica app/ en GitHub Pages · respaldo.yml: respaldo diario cifrado (docs/respaldos.md)
scripts/respaldo/      descarga de las fotos de Storage para el respaldo
deploy/godaddy/        .htaccess y pasos para el hosting definitivo
tests/e2e/             pruebas de la app (Playwright, con un backend simulado)
docs/v1/               guía de capacitación por nivel y pasos comentados para Supabase real
```

## Puesta en marcha (lo hace Daniel con su cuenta, en Windows)

Una mañana para los pasos 0 a 9, más lo que tarde Sistemas en dar el correo del paso 4. Los comandos son para
**PowerShell**, abierto en la carpeta del proyecto, `Escritorio\plataforma inventario estatal\plataforma-inventario`
(en el Explorador: clic derecho en la carpeta › *Abrir en Terminal*).

### 0. Requisitos (una sola vez)

| Qué | Para qué | Cómo |
| --- | --- | --- |
| Cuenta de **Supabase** | base de datos, usuarios, correo, fotos | https://supabase.com, con un correo del área, no personal |
| Cuenta de **GitHub** | publicar la beta | https://github.com |
| **Git** | subir el código a GitHub | `winget install --id Git.Git -e` |
| **Node.js 20 o más reciente** | trae `npx`, con el que corre la consola de Supabase (no hay que instalarla aparte) | `winget install OpenJS.NodeJS.LTS` |
| **Python 3** + **openpyxl** | scripts de catálogos y de carga inicial | `winget install Python.Python.3.12` y luego `py -m pip install openpyxl` |
| App de autenticación en el celular | verificación en dos pasos | Google Authenticator, Microsoft Authenticator u otra |

Después de instalar, **cierre y vuelva a abrir PowerShell** y compruebe: `git --version`, `node --version`
(20 o más), `py --version`. Docker **no** hace falta.

**Permitir que corran npm y npx (una sola vez).** En PowerShell 5.1 de Windows, `npm install` falla con
*"No se puede cargar el archivo C:\Program Files\nodejs\npm.ps1 porque la ejecución de scripts está
deshabilitada"*. Se arregla así (responda **S** cuando pregunte):

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

Solo cambia su usuario y permite scripts locales y firmados. Si no puede o no quiere cambiarla, escriba `npm.cmd`
y `npx.cmd` en lugar de `npm` y `npx` en todos los comandos de esta guía.

**Otros tropiezos comunes en Windows**

| Si pasa esto | Haga esto |
| --- | --- |
| `npm`, `git` o `py` "no se reconoce como nombre de un cmdlet" | Cierre y vuelva a abrir PowerShell después de instalar. Si sigue, reinicie la sesión de Windows. |
| La ruta tiene espacios (`plataforma inventario estatal`) y el comando falla o toma solo una parte | Ponga la ruta entre comillas: `cd "C:\Users\<usuario>\OneDrive\Escritorio\plataforma inventario estatal\plataforma-inventario"` |
| `python` abre la Microsoft Store o no hace nada | Use siempre `py` (así viene en esta guía). Opcional: *Configuración › Aplicaciones › Configuración avanzada de aplicaciones › Alias de ejecución de aplicaciones* y apagar los de `python.exe` y `python3.exe`. |
| `py -m pip install openpyxl` dice que no encuentra `pip` | `py -m ensurepip --upgrade` y repita. |
| PowerShell marca error con `<` o `>` | Los textos entre `< >` de esta guía (`<ID_DEL_PROYECTO>`, `<usuario>`) se reemplazan **completos, sin los signos**. |
| `npx supabase login` abre el navegador | Es normal: inicie sesión en Supabase y autorice; vuelva a PowerShell, que sigue solo. Si no se abre, copie la dirección que muestra en el navegador y pegue en PowerShell el código que le dé la página. |
| `npx supabase db push` falla con *ECONNREFUSED 127.0.0.1:54322* o dice *Target: local stack* | Falta `--remote`: `npx supabase db push --remote` (vea el paso 3). |
| `npx supabase link` o `db push --remote` piden la contraseña de la base y no se ve lo que escribe | Es normal: escríbala (o péguela con clic derecho) y Enter. |
| Git dice *"detected dubious ownership in repository"* | `git config --global --add safe.directory "C:/Users/<usuario>/OneDrive/Escritorio/plataforma inventario estatal/plataforma-inventario"` (con diagonales `/`). |
| `git push` pide usuario y contraseña | Git abre una ventana para iniciar sesión en GitHub en el navegador; no escriba su contraseña en PowerShell. |
| `npm install` tarda mucho o OneDrive se queda sincronizando | La carpeta `node_modules` tiene miles de archivos. Puede pausar la sincronización de OneDrive mientras instala; `node_modules` no se sube a GitHub. |
| Un aviso de *npm warn deprecated* o *funding* | Es informativo; solo importan las líneas que dicen **ERR!**. |

Decida también quién será el **administrador de respaldo**: si Daniel pierde su celular, solo otro administrador
puede reiniciarle la verificación en dos pasos.

### 1. Instalar dependencias del proyecto

```powershell
cd "C:\Users\<usuario>\OneDrive\Escritorio\plataforma inventario estatal\plataforma-inventario"
npm install
```

Instala la consola de Supabase dentro del proyecto (por eso los comandos empiezan con `npx supabase`). Termina con
una línea como *added NNN packages*.

### 2. Crear el proyecto en Supabase

En https://supabase.com › *New project*: nombre `inventario-estatal-slp`, región la más cercana a México. Guarde
la contraseña de la base en un lugar seguro (no en el repositorio ni en un correo). Para la beta basta el plan
gratuito (se pausa tras una semana sin uso); para producción, plan **Pro** (no se pausa y tiene respaldos diarios).
El *Project ID* aparece en *Project Settings › General*.

### 3. Subir la base de datos y la función de usuarios

```powershell
npx supabase login                                  # abre el navegador para autorizar
npx supabase link --project-ref <ID_DEL_PROYECTO>   # pide la contraseña de la base
npx supabase db push --remote                       # aplica las migraciones 0001–0019 al proyecto ligado; NO sube seed.sql
npx supabase migration list --remote                # comprobación: las 18 migraciones con fecha en la columna Remote
npx supabase secrets set APP_URL=https://<usuario>.github.io/<repositorio>/
npx supabase functions deploy gestionar-usuario --use-api
```

- **Importante: `--remote`.** Desde la versión 3 de la consola, `db push` (igual que `db dump` y `migration list`)
  trabaja contra una base **local** si no se le dice otra cosa, y sin Docker falla con
  *ECONNREFUSED 127.0.0.1:54322*. `--remote` lo manda al proyecto ligado con `link`. Pide la contraseña de la base
  (no se ve al escribirla). `--linked` todavía funciona pero la consola avisa que se quitará; use `--remote`.
  `secrets set` y `functions deploy` siempre van al proyecto ligado y no necesitan la bandera.

- `db push` crea también la carpeta privada `validacion` de *Storage* (fotos de las visitas de validación).
  Compruebe en *Table Editor* que existen `equipos`, `cat_cnis`, `cat_clues` y `visitas_validacion`, y en
  *Storage* la carpeta `validacion`.
- `--use-api` empaqueta la función en los servidores de Supabase, sin Docker.
- `APP_URL` es la dirección de la app (paso 6); puede llevar varias separadas por comas. La primera es la que va
  en las invitaciones. La llave de servicio (*service_role* / *secret*) **nunca** se copia a la app ni a GitHub.

### 4. Correo y seguridad de acceso (panel de Supabase › Authentication)

- *Emails › SMTP Settings*: activar **Custom SMTP** con el correo que dé Sistemas o un servicio como Brevo. El
  correo de Supabase solo manda 2 por hora y solo al equipo del proyecto: sin esto no llegan invitaciones ni
  recuperaciones. En *Emails › Templates* traducir al español **Invite user** y **Reset password**.
- *Sign In / Providers*: desactivar **Allow new users to sign up** (nadie se registra solo).
- *Sign In / Providers › Email*: contraseña mínima de **12** caracteres con dígitos, minúsculas y mayúsculas; en
  plan Pro, activar *Prevent use of leaked passwords*. El resto, en `docs/seguridad/protocolos-seguridad.md`.
- *Multi-Factor*: dejar habilitado **TOTP**.
- *URL Configuration*: *Site URL* = `https://<usuario>.github.io/<repositorio>/` y en *Redirect URLs*
  `https://<usuario>.github.io/<repositorio>/**`.

### 5. Primer administrador (una sola vez)

En *Authentication › Users › Add user* crear la cuenta de Daniel (correo y contraseña, *Auto confirm user*) y en
*SQL Editor*:

```sql
insert into perfiles(user_id, nombre, nivel, correo)
select id, 'Daniel ...', 'admin', email from auth.users where email = 'correo@dominio';
```

Repetir con el administrador de respaldo. Todo lo demás (usuarios, catálogos, unidades) se hace desde la app.

### 6. Publicar la beta en GitHub Pages

Sandbox mientras se autoriza el dominio y hosting de GoDaddy.

1. En GitHub, *New repository* (por ejemplo `inventario-estatal`). Con la cuenta gratuita Pages solo publica
   repositorios **públicos**: el código y los documentos quedan a la vista (los datos no, viven en Supabase).
   Para que sea privado hace falta GitHub Pro. No agregue README ni licencia al crearlo.
2. Subir el código. La carpeta `plataforma-inventario` del escritorio ya trae su historial de git; desde ella:
   ```powershell
   git remote add origin https://github.com/<usuario>/<repositorio>.git
   git push -u origin master
   ```
   GitHub pide iniciar sesión la primera vez (se abre el navegador).
3. *Settings › Secrets and variables › Actions › Variables*: crear `SUPABASE_URL` (*Project URL*) y
   `SUPABASE_ANON_KEY` (*anon* o *publishable key*), de *Project Settings › API* en Supabase. Son públicas por
   diseño; lo que protege los datos son los permisos de la base. El flujo de publicación rechaza la llave de servicio.
4. *Settings › Pages › Source*: **GitHub Actions**. Luego *Actions › Publicar app en GitHub Pages › Run workflow*.
   Después, cada cambio en `app/` que se suba a `master` (o `main`) publica solo.
5. La dirección queda en `https://<usuario>.github.io/<repositorio>/`: debe coincidir con la de los pasos 3 y 4.

Limitaciones de GitHub Pages: no permite encabezados de seguridad (la app lleva su política de contenido en
`index.html` y se niega a mostrarse dentro de otra página), y GitHub pide no usar Pages para manejar contraseñas:
úsese como beta con usuarios de prueba.

### 7. Cargar catálogos (en la app, *Administración › Catálogos*)

Preparar los archivos a partir del libro INV2026 (ya están hechos en la carpeta `carga-inicial\catalogos` del
escritorio; esto los rehace):

```powershell
py scripts\carga\catalogos_desde_inv2026.py "C:\Users\<usuario>\OneDrive\Escritorio\yiria\INV2026_Formato_Inventario_Estatal_v2.xlsx" catalogos
```

Cargar en este orden: **oficinas regionales** (`plantilla_regiones.xlsx`, con cuántos centros de salud y hospitales
supervisa cada una) → **claves CNIS** (`catalogo_cnis.xlsx`) → **CLUES** (`catalogo_clues.xlsx`). La columna
*criticidad* de CNIS va vacía: el equipo copia la *criticidad_sugerida* donde esté de acuerdo. Volver a cargar
solo agrega y actualiza; nunca borra. Cada carga dice cuántos registros entraron y el motivo de los rechazados.

### 8. Usuarios y unidades del piloto (en la app)

- *Administración › Usuarios › Invitar usuario*: Coordinación y oficinas regionales. Les llega un correo para
  definir contraseña y registrar la verificación en dos pasos.
- *Administración › Importar inventario de una unidad*: registrar cada unidad con su región (si su CLUES está en
  el catálogo, los datos se llenan solos) y después invitar a su usuario.

### 9. Carga inicial de inventarios

1. Mandar a las unidades la plantilla (*Administración › Plantilla de Excel para las unidades*; trae costo
   opcional). También pueden mandar su propio Excel de activo fijo.
2. Procesar lo recibido:
   ```powershell
   py scripts\carga\procesar_carga.py --cnis catalogos\catalogo_cnis.xlsx --salida procesados "C:\ruta\archivos_recibidos"
   ```
   Por unidad sale `carga_<CLUES>.xlsx`: hoja **Carga** (para importar) y hoja **Revision** (renglones en amarillo =
   revisar: estado no reconocido, serie repetida, costo ilegible, clave CNIS por asignar con 3 sugerencias).
   `resumen_procesamiento.xlsx` resume cada archivo. Opcional: `--equivalencias equivalencias.xlsx` (columnas
   *nombre*, *cnis_clave*) con los nombres que el equipo ya asignó a mano.
3. Importar cada archivo en *Administración › Importar inventario de una unidad* (ver `docs/formato_carga.md`).

### 10. Verificación final

- [ ] La pantalla de entrada dice **v1.1.0** abajo del formulario.
- [ ] Daniel entra, registra la verificación en dos pasos y ve todas las pestañas, incluida *Herramientas*.
- [ ] *¿Olvidó su contraseña?* manda el correo de recuperación y llega (revisar también *spam*).
- [ ] Invitar a un usuario de prueba de una unidad: le llega el correo, define su contraseña y solo ve su
      unidad, sin costos y sin las pestañas *Unidades*, *Directorios* ni *Administración*.
- [ ] Un usuario de oficina regional de prueba ve solo las unidades de su región en *Inventario*, *Tablero* y *Unidades*.
- [ ] El *Tablero* muestra los totales y *Herramientas › Buscador CNIS* encuentra una clave cargada.
- [ ] En una visita de validación de prueba se sube una foto (comprueba la carpeta `validacion`).
- [ ] Con el teléfono en modo avión, en esa visita marcar un equipo (queda *Por enviar*); al quitar el modo avión se envía solo.
- [ ] Desactivar al usuario de prueba: ya no puede entrar.
- [ ] *Actions › Respaldo diario › Run workflow* termina en verde y el `.7z` abre con la `RESPALDO_CLAVE` (`docs/respaldos.md`).
- [ ] Recorrer la lista de `docs/seguridad/protocolos-seguridad.md` (sección 10) antes de abrir a todas las unidades.

### Más adelante: GoDaddy

Cuando se autorice el dominio y hosting: `deploy/godaddy/LEEME.md` (subir `app/` + `.htaccess`, cambiar las
direcciones en Supabase y en `APP_URL`). La base de datos no se mueve.

## Pruebas (desarrollo)

Corren en Linux o en WSL de Windows. Requisitos: PostgreSQL 16 con pgTAP (`apt install postgresql-16-pgtap`),
Node 20+ y Python 3 con openpyxl.

```bash
npm install
PGPASSWORD=postgres npm run test:db              # 259 pruebas de la base (permisos, 2FA, usuarios, bitácora, catálogos, tablero, Herramientas)
npm run test:app                                # 33 pruebas de la app con backend simulado
python3 -m unittest discover -s scripts/carga   # 3 pruebas del procesamiento de la carga inicial
```

## Versión

La versión se cambia en un solo lugar, `app/js/version.js` (y la misma en `package.json`; una prueba revisa que
coincidan). Se ve en el inicio de sesión y en el encabezado; en GitHub Pages se le agrega el código del cambio
publicado (p. ej. `v1.0.0 · fb19728`). Antes de la 1.0 las versiones fueron `0.x-beta`. Desde la 1.0: arreglos = `1.0.x`,
funciones nuevas que no cambian lo existente = `1.x.0`, cambios que obligan a recapacitar o migrar datos = `2.0.0`.

## Cambios por versión

- **v1.18.0**: **mensajes de ayuda** (punto 8 de la lista de Daniel; sin migración). Al dejar el mouse un momento sobre un botón,
  campo, columna o etiqueta sale una explicación corta; con teclado sale al llegar con Tab y Esc la quita. En el teléfono, el
  botón **Ayuda** del encabezado (y **?** en cada ventana) hace que un toque explique la opción sin ejecutarla. Los textos están
  en `app/js/ayuda_textos.js` y se buscan por el nombre que se ve en pantalla: al agregar o renombrar un botón hay que poner
  o cambiar su texto (`tests/e2e/ayuda.spec.js` avisa si alguno queda sin dueño).
- **v1.17.0**: **reportes de falla por departamento** (puntos 4 y 7 de la lista de Daniel). La unidad reporta cualquier equipo médico,
  también desde el menú *Más* del Inventario; su región revisa primero; en la Coordinación, Supervisión turna a Servicios
  Generales o Proyectos y Subdirección solo consulta; al resolver, el servicio queda en el expediente y la unidad confirma.
  Todos ven todos los reportes y cada departamento recibe avisos solo de lo suyo. Atrasos e *Informe de la semana* por área (PDF
  y Excel). Migraciones 0035 y 0036: primero `npx supabase db push --remote` y después publicar la app. Al publicar, asignar el
  departamento de cada cuenta en *Administración › Usuarios*.
- **v1.16.0**: pestaña **Ratificación** (punto 5 de la lista de Daniel). La Coordinación abre un periodo con fecha límite; cada
  unidad revisa su inventario **área por área** (corrige estado o área, marca *No está*, reporta lo que falta) y al terminar
  se emite la **constancia** con folio RI- y copia fija de cada equipo. La región consulta el avance y la Coordinación
  resuelve los no localizados y los faltantes. Solo ratifica un usuario de la unidad, así que cada una necesita al menos
  uno. Reglas en `docs/ratificacion.md`. Migración 0034: primero `npx supabase db push --remote` y después publicar la app.
- **v1.15.1**: **fechas en hora de San Luis Potosí**. La base usaba la hora universal: los préstamos, devoluciones, vales,
  servicios, contratos, visitas y alertas capturados sin fecha después de las 6 p. m. quedaban con el día siguiente, y el
  filtro por día de la bitácora cortaba a esa hora. Migración 0033: primero la base y luego la app. No cambia registros.
- **v1.15.0**: **buscador CNIS completo** (pedido de Daniel, 22 dic 2026; sin migración). *Herramientas › Buscador
  CNIS* trae las nueve categorías del compendio 2025 que tenía el buscador de la plataforma de fallas del Soledad, con la
  ficha completa de cada clave. Las categorías que no son equipo médico son archivos de consulta (`app/datos/cnis`, se
  rehacen con `scripts/carga/cnis_completo.py`): no entran a `cat_cnis`, así que inventario, costos, importación y
  *Pendientes* no cambian. En equipo médico, las claves que aún no están en el catálogo del inventario salen marcadas
  *Solo en el compendio*. El costo de referencia sigue siendo solo para Coordinación y administrador.
- **v1.14.0**: pestaña **Necesidades** (puntos 1 y 2 de la lista de Daniel). La unidad pide la *sustitución*
  de un equipo (se toman sus datos y se inicia su dictamen de baja, o se enlaza el que ya exista), la *ampliación* de un
  servicio o equipo de *nueva tecnología*. Flujo: la unidad pide, su oficina regional revisa y Coordinación
  decide y la pone en un proyecto. **Seguimiento de sustituciones**: cada equipo con su petición, su dictamen, su proyecto
  y lo que falta. También se pide desde el menú *Más* del Inventario y desde *Bajas*. Migraciones 0031 y 0032: primero
  `npx supabase db push --remote` y después publicar la app (al revés, *Bajas*, *Proyectos* y *Expediente* fallan).
- **v1.13.0**: **tabla de Inventario compacta** (pedido de Daniel, 22 dic 2026; sin migración). Los nombres con toda la
  especificación estiraban la tabla a varias pantallas. Ahora cabe a lo ancho en una laptop: marca y modelo van bajo el
  nombre, el inventario bajo la serie y la criticidad bajo el nivel; lo largo se recorta (completo en el globo de ayuda y
  en el expediente). Las acciones, salvo *Expediente*, están en el botón **Más** del renglón. En teléfono cada equipo es
  una ficha. *Pendientes* usa el mismo formato, con **Ver completo**.
- **v1.11.0**: **equipos por verificar** (migración 0029). Regla de Daniel (21 dic 2026): el inventario entra lo más
  completo posible y las unidades corrigen y mantienen al día datos y estados. Al importar, un equipo sin estado entra
  como *Por verificar*. La unidad lo encuentra con el filtro de estado y le pone su estado (ya no puede regresarlo a
  Por verificar). El tablero lo cuenta aparte y no lo suma a Funcionando. Los críticos por verificar salen en la lista
  de críticos sin funcionar, y no suman puntos de no funcional en la prioridad de sustitución. Una serie que ya existe
  en la unidad solo se rechaza si es el mismo equipo: mismo inventario (sin contar espacios, guiones ni ceros a la
  izquierda), o sin inventario en ambos y mismo nombre. La importación ya no guarda el texto "undefined" en las
  columnas que el archivo no trae; la migración limpia los 561 equipos de Rioverde que lo tenían.
- **v1.10.1**: **arreglos de pantalla**. Las ventanas ya no se cortan a la derecha cuando una lista o una tabla trae textos
  largos (*Contrato y propiedad*, *Reportar falla*, contratos y proyectos, dictamen en el teléfono). En el teléfono el menú de
  pestañas pasa a otro renglón en vez de ensanchar toda la página, y las tablas anchas se deslizan dentro de su recuadro. El
  aviso de abajo a la derecha ya no tapa botones cuando desaparece. Las fechas que la app propone (visita de validación,
  nombres de archivos, fecha de solicitudes) usan la hora local: después de las 6 de la tarde salían con el día siguiente.
  Al imprimir, un título ya no se queda solo al final de la hoja, separado de su tabla. Al importar un inventario, el
  formulario ya no borra lo que se empezó a capturar de la siguiente unidad y un doble clic no importa dos veces.
  Sin migración: basta publicar la app.
- **v1.10.0**: **propiedad del equipo al importar**. El archivo de carga, la plantilla de Excel para las unidades y
  `procesar_carga.py` traen la columna *propiedad* (`propio`, `comodato` o `arrendamiento`). Regla: si no se especifica que
  es de comodato o arrendamiento, el equipo es **propio**. La migración `0028` deja como propios los equipos que no tenían
  dato y la propiedad ya no puede quedar vacía; en el *Expediente* la opción «Sin dato» desaparece. Para actualizar desde la
  v1.9: aplicar la migración 0028 en Supabase y publicar la app.
- **v1.9.0**: **reporte de la visita de validación**. En *Herramientas › Validación*, al abrir una visita hay dos botones:
  **Reporte en PDF** (con membrete, por la impresión del navegador) y **Reporte en Excel** (hojas *Resumen*, *Muestra* y
  *No inventariados*). Trae la unidad, la fecha, quién planeó y quién validó, cómo se definió la muestra, cuántos equipos
  coincidieron, cuáles se encontraron con diferencias y en qué (estado o área), los no localizados, los equipos que no
  estaban en el inventario, las observaciones y espacio para firmas. Si la visita sigue en curso sale marcado como
  *preliminar*. No necesita migración: para actualizar desde la v1.8 basta con publicar la app.
- **v1.8.0**: el resto de las ideas aprobadas, todo dentro de la plataforma (nada sale por correo):
  **tiquete de orden de servicio** en PDF desde el historial del *Expediente* (con tiempo del servicio en horas y firmas);
  **vales de equipo** (salida a reparación, préstamo, resguardo) en *Préstamos*, con PDF para firmar y registro de regreso;
  **garantía** por equipo y **vencimientos** de contratos y garantías (60 días) en *Avisos*, en *Contratos* y en el resumen;
  pestaña *Mantenimiento* con sub-pestañas **Indicadores** (fallas, tiempo de reparación, tiempo entre fallas, días fuera de
  servicio, % funcionando, cumplimiento de preventivo, por unidad), **Prioridad de sustitución** (puntaje 0–100 por
  antigüedad, criticidad, fallas, días fuera de servicio y estado), **Insumos** (catálogo por clave CNIS con consumo anual;
  necesidad = equipos que funcionan × consumo) y **Alertas sanitarias** (Coordinación las registra por marca y modelo, la
  plataforma ubica los equipos y avisa a cada unidad, que registra su atención); **resumen semanal** en el *Tablero*
  (imprimible). Las reglas de puntaje, consumo y plazos son propuestas para revisar en la reunión. Para actualizar desde
  la v1.7: **primero** `npx supabase db push --remote` (aplica la 0027) y **después** publicar la app.
- **v1.7.0**: **riesgo automático** en los reportes de falla: *alto* si el equipo queda fuera de servicio y es de soporte
  de vida (criticidad 1) o está en un **área crítica**; *medio* si queda fuera de servicio, o si es de soporte de vida
  y sigue operando; *bajo* lo demás. Coordinación puede ajustarlo con nota y marcar las áreas críticas (se proponen
  solas por nombre: urgencias, terapia, quirófano, tococirugía…). Una falla de riesgo alto crea un **aviso dentro de la
  plataforma** (botón *Avisos* de la barra, con los no leídos) para la oficina regional y Coordinación; no sale por
  correo ni Telegram. Pestaña **Mantenimiento**: calendario de preventivos con frecuencia en meses por clave CNIS (o
  propia del equipo), último preventivo registrado en el Expediente, próximo, situación (vencido, próximos 30 días, al
  corriente, sin registro, sin frecuencia), conteo de los próximos 12 meses y Excel. Para actualizar desde la v1.6:
  **primero** `npx supabase db push --remote` (aplica la 0026; la app v1.6 sigue funcionando con ella) y **después**
  publicar la app.
- **v1.6.0**: en *Bajas*, botón **Comenzar proceso de baja** para todos los niveles (también en cada renglón del
  Inventario): se busca el equipo (cada quien encuentra solo lo suyo), se ven sus datos para confirmar que son correctos
  y, con el motivo, el equipo entra a la lista de equipos en proceso de baja. En cada equipo: **Ver estado** (historial
  de pasos), **Crear dictamen (formato B)** con formulario (identificación y antecedentes de 24 meses automáticos;
  diagnóstico, análisis de reparación con % contra equipo nuevo, impacto, dictamen y fundamento, recomendación de
  sustitución, hasta 4 fotos y firmas) con **PDF del dictamen**; o **Subir dictamen** expedido por un proveedor (PDF o
  imagen, hasta 10 MB, en la carpeta privada `bajas`); **Enviar a revisión**; y **Pedir cancelación** (la unidad) o
  **Cancelar proceso** (regional o Coordinación, que confirman lo que pidió la unidad). Ahora la unidad dueña también
  elabora el dictamen. Solo Coordinación autoriza, rechaza o regresa. Para actualizar desde la v1.5: **primero**
  `npx supabase db push --remote` (aplica la 0025; la app v1.5 sigue funcionando con ella) y **después** publicar la app
  (al revés, la pestaña *Bajas* falla porque pide columnas nuevas).
- **v1.5.1**: "baja" queda solo para el proceso con dictamen (pestaña *Bajas*); quitar un equipo del inventario ahora
  se llama **Eliminar** (y **Restaurar**), también en filtros, mensajes y bitácora. Las tablas anchas tienen un recuadro
  con alto fijo para que la barra de desplazamiento horizontal siempre se vea. Sin migraciones: solo publicar la app.
- **v1.5.0**: pestaña **Expediente**: se busca un equipo (o se abre con el botón *Expediente* del Inventario) y se ve su
  ficha, propiedad (propio, comodato o arrendamiento), contrato vigente y anteriores, y un historial con fallas y sus
  notas, servicios, préstamos y solicitudes de baja; botón **Descargar PDF** (la impresión del navegador, "Guardar como
  PDF"). La unidad dueña, su regional o Coordinación **registran servicios** (preventivo, correctivo, calibración…): quién
  lo dio, proveedor, contrato, orden de servicio, falla que atiende, diagnóstico, acciones, refacciones y estado final.
  Sub-pestaña **Contratos**: Coordinación los da de alta y les asigna equipos por folio; un contrato nuevo del mismo
  tipo pasa el anterior a "anteriores". Para actualizar desde la v1.4: `npx supabase db push --remote` (aplica la 0024)
  y después publicar la app.
- **v1.4.0**: la **oficina regional presta** equipo de sus unidades a cualquier unidad y registra la devolución.
  Pestaña **Bajas**: la unidad, su regional o Coordinación piden la baja (el equipo pasa a *En espera de baja*); la
  regional o Coordinación capturan el dictamen y lo envían a revisión; Coordinación autoriza (el equipo sale del
  inventario), dice que no procede o lo regresa; cancelar o "no procede" devuelven el equipo a su estado anterior.
  Cada paso queda con fecha y responsable. El dictamen se guarda como objeto porque el **formato único aún se define**
  (propuestas A, B y C); al elegirlo cambia la pantalla y se agrega el PDF, sin migración. Pestaña **Proyectos**:
  Coordinación crea proyectos de sustitución (ejercicio, fuente de financiamiento, estado) y les agrega equipos (por
  folio o desde Bajas); un equipo está en un solo proyecto vigente; la unidad y la región ven los proyectos con equipo
  suyo, sin costos. Para actualizar desde la v1.3: primero `npx supabase db push --remote` (aplica la 0023; la app
  v1.3 sigue funcionando con ella) y después publicar la app (al revés, las pestañas nuevas fallan hasta aplicarla).
- **v1.3.0**: la cuenta de administrador queda oculta para todos los demás. Coordinación ya no la ve en
  *Administración › Usuarios* (ni en el filtro de nivel); lo que registra el administrador (reportes de falla, notas,
  visitas, sobrantes) aparece a nombre de "Coordinación", también lo que ya existía; la base ya no entrega a la app
  los identificadores de quién hizo cada cosa; los mensajes de error no nombran al administrador. La bitácora
  conserva quién fue. La guía de capacitación ya no menciona al administrador; su parte pasó a
  `docs/v1/guia-administrador.md` (no se reparte). Para actualizar desde la v1.2: `npx supabase db push --remote`
  (aplica la 0022), `npx supabase functions deploy gestionar-usuario` (cambia un mensaje) y publicar.
- **v1.2.0**: respaldo automático diario fuera de Supabase, cifrado y comprobado (`docs/respaldos.md`; se configura
  una vez con dos secretos en GitHub). El administrador consulta la bitácora desde la app, con filtros y descarga a Excel.
  Para actualizar desde la v1.1: `npx supabase db push --remote` (aplica la 0021) y publicar.
  Las **visitas de validación funcionan sin señal**: al abrir una visita en curso se guarda en el teléfono; lo
  capturado (resultado, foto, nota, equipos no inventariados) queda *Por enviar* y se envía solo al volver la conexión,
  y la app abre sin internet con las visitas guardadas (`app/sw.js`; cerrar la visita sigue necesitando conexión).
  Esta parte no usa migraciones.
- **v1.1.0**: al descargar el Excel del inventario se pregunta si se quiere todo o solo lo que deja el filtro, y
  regiones, Coordinación y administrador pueden elegir varias unidades. En Validación de inventarios la muestra puede
  ser aleatoria o definida por área, tipo de equipo (CNIS), nivel tecnológico, clasificación del catálogo CNIS o
  criticidad. Para actualizar desde la v1.0: `npx supabase db push --remote` (aplica solo la 0019) y publicar.
- **v1.0.0**: primera versión estable (inventario, solicitudes, préstamos, directorios, tablero, catálogos y Herramientas).

## Reglas que la base garantiza

- Unidad y oficina regional nunca ven costos; cada unidad ve solo su CLUES (y lo que tenga en préstamo).
- La unidad cambia directo solo área y estado; serie, marca, modelo, inventario y año van por solicitud.
- Solo Coordinación y administrador autorizan solicitudes, eliminan equipos del inventario (directo o al autorizar una baja con dictamen), reasignan y habilitan altas.
- Préstamos y solicitudes de baja: los hacen la unidad dueña, su oficina regional y Coordinación; dictaminan la regional y Coordinación.
- Necesidades de equipo: las piden la unidad, su oficina regional y Coordinación; las revisa la regional y solo Coordinación las aprueba. Aprobarlas no autoriza la baja.
- Proyectos de sustitución: solo Coordinación y administrador los crean y les agregan o quitan equipos.
- Contratos y propiedad del equipo: solo Coordinación y administrador; los servicios los registran la unidad dueña, su regional y Coordinación (no se editan ni se borran).
- Nada se borra: los equipos se dan de baja y la bitácora no se puede editar ni borrar. Solo el administrador consulta la bitácora.
- La cuenta de administrador solo la ve el propio administrador; ante los demás, lo que hace figura como "Coordinación".
- Usuarios: solo administrador y Coordinación dan de alta y de baja (Coordinación no toca administradores; nadie
  se gestiona a sí mismo). La regional solo consulta los usuarios de sus unidades. Un usuario desactivado pierde
  el acceso de inmediato.
- Departamentos de la Coordinación (0035): todos ven todos los reportes de falla; cada cuenta recibe avisos solo de lo suyo. Cada
  departamento **recibe** (uno solo, Supervisión), **atiende** (Proyectos, Servicios Generales) o **solo consulta** (Subdirección).
  Si el que recibe no tiene cuentas activas, los avisos llegan a toda la Coordinación; una cuenta sin departamento los recibe todos.
- Reportes de falla (0036): la unidad reporta cualquier equipo médico; su región revisa primero (atiende, envía o devuelve); el
  departamento que recibe turna; al resolver, el servicio queda en el expediente y la unidad confirma. Si no conviene repararlo, pasa
  a baja o a un proyecto. Riesgo alto avisa a la vez a la región y a quien recibe. Atrasado: 3 días sin movimiento en riesgo alto,
  10 en los demás; los que esperan refacción no cuentan. Publicar primero la 0035 y la 0036, y después la app.
- Oficina regional, Coordinación y administrador sin verificación en dos pasos no ven ningún dato.
- Directorios de personal y proveedores: los consultan y cargan oficina regional (sus unidades), Coordinación y administrador.
- Herramientas: las visitas de validación las crean Coordinación y administrador; la unidad y
  su región ven el resultado y las fotos solo al cerrarse la visita.
