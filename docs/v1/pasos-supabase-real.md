# Pasos para poner la v1.0 en Supabase real (lo hace Daniel)

Lista para pasar de la beta con datos de prueba a una base real con correo. Cada paso dice dónde se hace.
Los detalles técnicos están en el `README.md` (sección *Publicar*) y la seguridad en `docs/seguridad/protocolos-seguridad.md`.

Tiempo estimado: una mañana para los pasos 1 a 8, y lo que tarde el correo institucional (paso 3) si hay que pedirlo.

## Antes de empezar

- [ ] Una computadora con **Node 20 o más reciente** (para la consola de Supabase) y **Python 3 con openpyxl** (para preparar archivos).
- [ ] Una cuenta de **GitHub** (beta) y una de **Supabase** con el correo institucional o uno del área, no personal.
- [ ] Una app de autenticación en el celular (Google Authenticator, Microsoft Authenticator u otra): la pide la verificación en dos pasos.
- [ ] Decidir quién será el **segundo administrador o respaldo** (si Daniel no está, nadie más puede reiniciar su 2FA).

## 1. Crear el proyecto de Supabase — supabase.com

- [ ] *New project*. Nombre: `inventario-estatal-slp`. Región: la más cercana a México (us-east o us-west).
- [ ] Guardar la contraseña de la base en un lugar seguro (no en el repositorio, no en un correo).
- [ ] Plan: para la beta basta el gratuito; para producción, **Pro** (no se pausa por inactividad y tiene respaldos diarios).
      Ojo: el plan gratuito pausa el proyecto tras una semana sin uso.

## 2. Subir la base de datos — consola, en la carpeta del proyecto

```bash
npm install
npx supabase login
npx supabase link --project-ref <ID_DEL_PROYECTO>
npx supabase db push --remote   # aplica las migraciones al proyecto ligado; no sube los datos de prueba (sin --remote, la consola v3 intenta una base local y falla)
```

- [ ] Revisar en *Table Editor* que existan las tablas `equipos`, `unidades`, `cat_cnis`, `cat_clues` y la vista `tablero_totales`.

## 3. Correo (sin esto no llegan invitaciones ni recuperaciones) — Supabase › Authentication › Emails

- [ ] *SMTP Settings*: activar **Custom SMTP** con un correo del área (servidor, puerto, usuario y contraseña que da
      Sistemas) o un servicio de envío como Brevo. El correo de Supabase solo manda 2 por hora y solo al equipo del proyecto.
- [ ] *Templates*: traducir al español **Invite user** y **Reset password** (asunto y texto).
- [ ] Mandarse una recuperación de contraseña de prueba y confirmar que llega (revisar también *spam*).

## 4. Seguridad de acceso — Supabase › Authentication

- [ ] *Sign In / Providers*: desactivar **Allow new users to sign up** (nadie se registra solo).
- [ ] *Email*: contraseña mínima de **12** caracteres con minúsculas, mayúsculas y dígitos; en Pro, activar
      *Prevent use of leaked passwords*.
- [ ] *Multi-Factor*: **TOTP** habilitado.
- [ ] *URL Configuration*: *Site URL* = dirección de la app; en *Redirect URLs* la misma terminada en `**`.
      Beta: `https://<usuario>.github.io/<repositorio>/` y `https://<usuario>.github.io/<repositorio>/**`.

## 5. Función de usuarios — consola

```bash
npx supabase secrets set APP_URL=https://<usuario>.github.io/<repositorio>/
npx supabase functions deploy gestionar-usuario
```

- [ ] La llave de servicio (*service_role* / *secret*) **nunca** se copia a la app ni a GitHub.

## 6. Publicar la beta — GitHub

- [ ] Subir el repositorio. Con cuenta gratuita, Pages solo publica repositorios **públicos** (se ve el código, no los datos).
- [ ] *Settings › Secrets and variables › Actions › Variables*: `SUPABASE_URL` y `SUPABASE_ANON_KEY` (la *anon* o *publishable*).
- [ ] *Settings › Pages › Source*: **GitHub Actions**. Esperar a que termine la acción y abrir la dirección.
- [ ] Confirmar que abajo del inicio de sesión dice **v1.0.0**.

## 7. Primer administrador — Supabase › Authentication › Users y SQL Editor

- [ ] *Add user*: correo y contraseña de Daniel, con *Auto confirm*.
- [ ] En *SQL Editor*:
  ```sql
  insert into perfiles(user_id, nombre, nivel, correo)
  select id, 'Daniel …', 'admin', email from auth.users where email = 'correo@dominio';
  ```
- [ ] Entrar a la app y registrar la verificación en dos pasos con el celular. Guardar el código de respaldo que muestre la app de autenticación.

## 8. Cargar los catálogos — en la app, Administración › Catálogos

Los archivos ya preparados están en la carpeta `carga-inicial/catalogos` (se rehacen con
`python3 scripts/carga/catalogos_desde_inv2026.py INV2026_Formato_Inventario_Estatal_v2.xlsx salida`).

- [ ] **Oficinas regionales**: llenar `plantilla_regiones.xlsx` (nombre de cada oficina y, si se sabe, cuántos centros
      de salud y hospitales supervisa) y cargarla **primero**.
- [ ] **Claves CNIS**: revisar `catalogo_cnis.xlsx`. La columna **criticidad** va vacía: el equipo copia la
      *criticidad_sugerida* donde esté de acuerdo (1 soporte de vida, 2 diagnóstico o tratamiento, 3 apoyo) y carga.
      Se puede cargar sin criticidad y completarla después: volver a cargar el archivo solo actualiza, no borra.
      El nivel **MYB** (contrato de mediana y baja) se guarda como "Mediana/baja" hasta que se precise.
- [ ] **CLUES**: `catalogo_clues.xlsx` (312 unidades del libro INV2026; 28 renglones venían sin CLUES y quedaron fuera).
      La columna *region* puede llenarse antes de cargar; si no, la región se elige al registrar cada unidad.
- [ ] Revisar el mensaje de cada carga: dice cuántos registros entraron y el renglón y motivo de los rechazados.

## 9. Usuarios del piloto — en la app, Administración › Usuarios

- [ ] Invitar a Coordinación y a las oficinas regionales del piloto. Les llega un correo para definir su contraseña y
      registrar la verificación en dos pasos.
- [ ] Registrar las unidades del piloto (*Importar inventario de una unidad*, con o sin archivo) e invitar a su usuario.

## 10. Carga inicial de inventarios

- [ ] Mandar a las unidades la **plantilla** (*Administración › Plantilla de Excel para las unidades*). Si prefieren
      mandar su propio Excel de activo fijo, también sirve.
- [ ] Procesar los archivos recibidos:
  ```bash
  python3 scripts/carga/procesar_carga.py --cnis catalogo_cnis.xlsx --salida procesados  carpeta_de_archivos_recibidos
  ```
  Por cada unidad sale `carga_<CLUES>.xlsx` con la hoja **Carga** (para importar) y la hoja **Revision** (renglones en
  amarillo = revisar: estado no reconocido, serie repetida, costo ilegible, clave CNIS por asignar con 3 sugerencias).
  `resumen_procesamiento.xlsx` dice cuántos equipos y avisos tiene cada archivo.
- [ ] Corregir en la hoja Carga lo que haga falta y, opcional, anotar en un `equivalencias.xlsx` (columnas *nombre*,
      *cnis_clave*) los nombres que se asignaron a mano: la siguiente unidad sale mejor (`--equivalencias equivalencias.xlsx`).
- [ ] Importar cada archivo en *Administración › Importar inventario de una unidad*. Desde la v1.11.0 los renglones sin estado entran como Por verificar. Los renglones con
      la misma serie y el mismo inventario se rechazan y la pantalla dice cuáles.

## 11. Antes de abrirla a todas las unidades

- [ ] Recorrer la lista de verificación de `docs/seguridad/protocolos-seguridad.md` (sección 10).
- [ ] Probar con un usuario de cada nivel que solo ve lo que le toca (ver la guía de capacitación).
- [ ] Al autorizarse el dominio y hosting de GoDaddy: `deploy/godaddy/LEEME.md`. La base no se mueve.
