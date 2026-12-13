# Plataforma de Inventario Estatal de Equipo Médico — SLP (etapa 1)

Base de datos estatal del equipo médico de IMSS-Bienestar San Luis Potosí, con permisos por jerarquía
(unidad, oficina regional, Coordinación, administrador), bitácora inmutable, solicitudes de cambio,
altas habilitables por unidad, préstamos entre unidades e importación del inventario.

- Diseño: `docs/diseno-etapa1.md` · Plan: `docs/plan-etapa1.md` · Formato de carga: `docs/formato_carga.md`
- Seguridad: `docs/seguridad/protocolos-seguridad.md` (revisión, respaldos, contraseñas, datos personales, incidentes)
- Base de datos: `supabase/migrations/` (PostgreSQL en Supabase). Toda la seguridad vive aquí.
- App web: `app/` (página estática, sin compilación).

## Estructura

```
supabase/migrations/   0001 catálogos · 0002 perfiles · 0003 equipos · 0004 bitácora · 0005 permisos
                       0006 solicitudes · 0007 altas y bajas · 0008 préstamos · 0009 importación
                       0010 endurecimiento (permisos explícitos, bitácora completa)
                       0011 unidades por región · 0012 directorios y bitácora solo admin · 0013 usuarios y 2FA
                       0014 revisión de seguridad (datos de auditoría inmutables) · 0015 2FA para regionales
supabase/functions/    gestionar-usuario (invitar, desactivar, reactivar, reiniciar 2FA)
supabase/seed.sql      datos de prueba (NO se sube a producción)
supabase/tests/        pruebas de la base (pgTAP) + emulación mínima de Supabase para correrlas
app/                   index.html, css, js (api.js es lo único que habla con Supabase), vendor
tests/e2e/             pruebas de la app (Playwright, con un backend simulado)
```

## Pruebas

Requisitos: PostgreSQL 16 con pgTAP (`apt install postgresql-16-pgtap`) y Node 20+.

```bash
npm install
PGPASSWORD=postgres npm run test:db      # 184 pruebas de permisos, 2FA, usuarios, bitácora, solicitudes, préstamos, importación
npm run test:app                        # 22 pruebas de la app (incluye cierre por inactividad y CSP) (backend simulado)
```

## Publicar (lo hace Daniel con su cuenta)

1. **Crear el proyecto** en https://supabase.com (plan Pro recomendado para producción: no se pausa y tiene respaldos diarios).
   Región sugerida: la más cercana a México. Guardar la contraseña de la base en un lugar seguro.
2. **Subir la base** desde esta carpeta:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ID_DEL_PROYECTO>
   npx supabase db push          # aplica supabase/migrations; NO sube seed.sql
   ```
3. **Cargar catálogos** (oficinas regionales, CAT_CNIS, costos de referencia, áreas estándar).
   Claude puede preparar el SQL a partir de CAT_CNIS del formato INV2026; se pega en *SQL Editor*.
   Las unidades no se cargan aquí: cada una se registra con su región en *Administración › Importar inventario
   de una unidad* (con o sin archivo). El usuario de una unidad se crea después de registrar su unidad.
4. **Seguridad de acceso** (en el panel de Supabase):
   - *Authentication › Sign In / Providers*: desactivar **"Allow new users to sign up"** (nadie se registra solo).
   - *Authentication › Sign In / Providers › Email*: contraseña mínima de **12** caracteres con dígitos, minúsculas y mayúsculas, y activar
     "Prevent use of leaked passwords" (plan Pro). Ver el resto de la configuración en `docs/seguridad/protocolos-seguridad.md`.
   - *Authentication › Multi-Factor*: dejar habilitado **TOTP** (app de autenticación).
   - *Authentication › Emails › SMTP Settings*: configurar un **servidor de correo propio** (correo institucional o un
     servicio como Brevo). El de Supabase solo manda 2 correos por hora y solo al equipo del proyecto; sin esto
     no llegan invitaciones ni recuperaciones. Traducir al español las plantillas "Invite user" y "Reset password".
   - *Authentication › URL Configuration*: *Site URL* = dirección pública de la app y en *Redirect URLs* la misma
     terminada en `**`. Beta en GitHub Pages: `https://<usuario>.github.io/<repositorio>/` y
     `https://<usuario>.github.io/<repositorio>/**`.
5. **Función de usuarios** (invita, desactiva, reinicia 2FA; usa la llave de servicio, que nunca va en la app):
   ```bash
   npx supabase secrets set APP_URL=https://<usuario>.github.io/<repositorio>/   # beta; varias separadas por comas
   npx supabase functions deploy gestionar-usuario
   ```
6. **Primer administrador** (una sola vez; después todo se hace desde la app): en *Authentication › Users › Add user*
   crear la cuenta de Daniel (correo + contraseña, "Auto confirm") y en *SQL Editor*:
   ```sql
   insert into perfiles(user_id, nombre, nivel, correo)
   select id, 'Daniel ...', 'admin', email from auth.users where email = 'correo@dominio';
   ```
   Al entrar, la app le pide activar la verificación en dos pasos. Desde *Administración › Usuarios* se invita a
   los demás; el usuario de una unidad se invita después de registrar su unidad.
7. **Publicar la beta en GitHub Pages** (sandbox, mientras se autoriza el dominio y hosting de GoDaddy):
   - Subir este repositorio a GitHub. Con la cuenta gratuita, Pages solo publica repositorios **públicos**: el código
     y los documentos quedan a la vista (los datos no, viven en Supabase). Para que sea privado hace falta GitHub Pro.
   - *Settings › Secrets and variables › Actions › Variables*: crear `SUPABASE_URL` (*Project URL*) y
     `SUPABASE_ANON_KEY` (*anon / publishable key*). Son públicas por diseño; lo que protege los datos son los
     permisos de la base. La llave de servicio **nunca** va en GitHub: el flujo de publicación la rechaza.
   - *Settings › Pages › Source*: **GitHub Actions**. Cada cambio en `app/` en la rama `main` publica solo
     (`.github/workflows/pages.yml`); también se puede lanzar a mano en *Actions*.
   - Dirección: `https://<usuario>.github.io/<repositorio>/`. Es la que va en Supabase (paso 4) y en `APP_URL` (paso 5).
   - Limitaciones de GitHub Pages: no permite encabezados de seguridad (la app lleva su política de contenido en
     `index.html` y se niega a mostrarse dentro de otra página), y GitHub pide no usar Pages para manejar
     contraseñas: úsese como beta con usuarios de prueba.
8. **Migrar a GoDaddy** cuando se autorice: ver `deploy/godaddy/LEEME.md` (subir `app/` + `.htaccess`, cambiar
   direcciones en Supabase y `APP_URL`). La base de datos no se mueve.
9. **Importar inventarios**: el administrador entra a *Administración › Importar inventario* con el archivo de carga
   (ver `docs/formato_carga.md`).

## Versión

La versión se cambia en un solo lugar, `app/js/version.js` (y la misma en `package.json`; una prueba revisa que
coincidan). Se ve en el inicio de sesión y en el encabezado; en GitHub Pages se le agrega el código del cambio
publicado (p. ej. `v0.9.0-beta · fb19728`). Antes de la 1.0 las versiones son `0.x-beta`.

## Reglas que la base garantiza

- Unidad y oficina regional nunca ven costos; cada unidad ve solo su CLUES (y lo que tenga en préstamo).
- La unidad cambia directo solo área y estado; serie, marca, modelo, inventario y año van por solicitud.
- Solo Coordinación y administrador autorizan solicitudes, dan bajas, reasignan y habilitan altas.
- Nada se borra: los equipos se dan de baja y la bitácora no se puede editar ni borrar. Solo el administrador consulta la bitácora.
- Usuarios: solo administrador y Coordinación dan de alta y de baja (Coordinación no toca administradores; nadie
  se gestiona a sí mismo). La regional solo consulta los usuarios de sus unidades. Un usuario desactivado pierde
  el acceso de inmediato.
- Oficina regional, Coordinación y administrador sin verificación en dos pasos no ven ningún dato.
- Directorios de personal y proveedores: los consultan y cargan oficina regional (sus unidades), Coordinación y administrador.
