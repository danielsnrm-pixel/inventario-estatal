# Respaldos automáticos

Supabase gratuito no guarda respaldos que se puedan descargar. Por eso GitHub saca una copia de la base
**todos los días a las 3:00 a. m.** (hora del centro de México), la cifra con contraseña y la guarda 35 días.
Lo hace el flujo `.github/workflows/respaldo.yml`; no hay que tener ninguna computadora encendida.

Cada respaldo es un archivo `respaldo-inventario-AAAA-MM-DD_HHMM.7z` con:

| Archivo | Qué contiene |
|---|---|
| `roles.sql` | Roles de la base |
| `schema.sql` | Estructura: tablas, permisos, funciones y reglas |
| `data.sql` | Todos los datos: inventario, bitácora, usuarios y su acceso (correo y contraseña cifrada) |
| `storage/` | Fotos de las visitas de validación (solo si se configuró la llave de servicio) |

Además, cada noche GitHub **prueba que el respaldo se pueda restaurar** en una base vacía y anota cuántos equipos
y movimientos de bitácora tenía. Si algo falla, GitHub le manda un correo.

## Configurar (una sola vez, 10 minutos)

En GitHub: repositorio › **Settings › Secrets and variables › Actions › Secrets › New repository secret**.

1. **`SUPABASE_DB_URL`**: en Supabase, botón **Connect** (arriba) › pestaña *Connection string* › método
   **Session pooler**. Copie la cadena (`postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`)
   y cambie `[YOUR-PASSWORD]` por la contraseña de la base. La conexión "Direct" **no** funciona desde GitHub.
   Si no recuerda la contraseña: *Project Settings › Database › Reset database password* (la app no se ve afectada).
2. **`RESPALDO_CLAVE`**: invente una contraseña larga (12 caracteres o más) para abrir los respaldos.
   **Anótela fuera de la computadora** (por ejemplo, en papel en un lugar seguro): sin ella los respaldos no se pueden abrir,
   y nadie, ni GitHub, puede recuperarla.
3. *(Opcional, para respaldar también las fotos)* **`SUPABASE_SERVICE_KEY`**: Supabase › *Project Settings › API Keys*,
   llave secreta (`sb_secret_…` o `service_role`). Es la llave con acceso total: solo se pone aquí, como secreto.
   La variable `SUPABASE_URL` que ya usa la publicación de la app sirve también para esto.

Para probar: pestaña **Actions › Respaldo diario › Run workflow**. En unos 5 minutos debe quedar en verde.

## Descargar un respaldo

1. GitHub › **Actions › Respaldo diario** › clic en la corrida del día que quiera.
2. Abajo, en *Artifacts*, descargue `respaldo-inventario-…`. Llega como `.zip` con el `.7z` adentro.
3. Ábralo con **7-Zip** (gratuito, 7-zip.org) y la `RESPALDO_CLAVE`.

**Recomendación:** una vez por semana descargue el último y guárdelo en una carpeta de OneDrive o en un disco externo.
Así hay una copia que no depende ni de Supabase ni de GitHub y se conserva más de 35 días.

> GitHub suspende los flujos programados si el repositorio pasa 60 días sin cambios; le avisa por correo y se
> reactiva con un clic en *Actions*.

## Restaurar

Se restaura en un **proyecto nuevo de Supabase** (nunca encima del que está en uso). Hace falta `psql`, que viene
con el instalador de PostgreSQL para Windows (basta marcar *Command Line Tools*).

1. Cree el proyecto nuevo en Supabase y copie su cadena **Session pooler** (como en el paso 1 de arriba).
2. Abra el `.7z` y extraiga los archivos a una carpeta. En PowerShell, dentro de esa carpeta:

   ```powershell
   $URL = "postgresql://postgres.xxxx:CONTRASEÑA@aws-…pooler.supabase.com:5432/postgres"
   psql -v ON_ERROR_STOP=1 --single-transaction -f roles.sql -f schema.sql `
     -c "set session_replication_role = replica" -f data.sql --dbname $URL
   ```

3. Suba las fotos (si el respaldo las tiene) a un bucket privado `validacion` con la misma estructura de carpetas.
4. En la app (`config.js` o las variables de GitHub Pages) cambie la URL y la llave pública por las del proyecto nuevo.
5. Pida a los usuarios que entren de nuevo; sus contraseñas y su verificación en dos pasos se conservan.

Si algo de esto no queda claro, pida ayuda antes de restaurar: es mejor ir paso a paso.
