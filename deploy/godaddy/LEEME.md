# Mover la app de GitHub Pages a GoDaddy

La base de datos no se mueve: sigue en Supabase. Solo cambia dónde se publican los archivos de `app/`.

1. **Dominio y SSL**: en GoDaddy, apuntar el dominio (o subdominio, p. ej. `inventario.<dominio>`) al hosting y
   activar el certificado SSL (HTTPS). Sin HTTPS no se puede usar la app.
2. **Archivos**: llenar `app/js/config.js` con la *Project URL* y la *anon public key* (nunca la llave de servicio).
   Subir todo el contenido de `app/` más este `.htaccess` a la carpeta del sitio (`public_html/` o la del
   subdominio) con el Administrador de archivos de cPanel o por FTP/SFTP.
3. **Supabase › Authentication › URL Configuration**: cambiar *Site URL* a `https://<dominio>/` y agregar
   `https://<dominio>/**` a *Redirect URLs*. Mientras convivan ambos sitios, dejar también la de GitHub Pages.
4. **Función de usuarios**: poner primero el nuevo dominio (a él llegan las invitaciones):
   ```bash
   npx supabase secrets set APP_URL=https://<dominio>/,https://<usuario>.github.io/<repositorio>/
   ```
   (no hace falta volver a desplegar la función).
5. **Probar**: entrar con cada nivel, invitar un usuario de prueba, recuperar contraseña, revisar en
   https://securityheaders.com que aparezcan los encabezados.
6. **Cerrar la beta**: quitar la dirección de GitHub Pages de *Redirect URLs* y de `APP_URL`, y desactivar Pages
   (*Settings › Pages*) o hacer privado el repositorio. Avisar a los usuarios la nueva dirección: sus cuentas y
   contraseñas no cambian, pero deben volver a entrar.

Las sesiones se guardan por dirección: al cambiar de dominio todos vuelven a iniciar sesión (y a poner su código 2FA).
