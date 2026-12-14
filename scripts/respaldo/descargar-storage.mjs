// Descarga todos los archivos de los buckets de Storage (fotos de validación) a una carpeta local.
// Uso (lo corre el respaldo automático): SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node descargar-storage.mjs <carpeta> [bucket ...]
import { createClient } from '@supabase/supabase-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const [destino, ...buckets] = process.argv.slice(2);
if (!destino) { console.error('Falta la carpeta de destino'); process.exit(1); }
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

async function listar(bucket, prefijo = '') {
  const archivos = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefijo, { limit: 1000, offset: desde, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`${bucket}/${prefijo}: ${error.message}`);
    for (const e of data) {
      const ruta = prefijo ? `${prefijo}/${e.name}` : e.name;
      if (e.id === null) archivos.push(...await listar(bucket, ruta)); else archivos.push(ruta);
    }
    if (data.length < 1000) return archivos;
  }
}

let total = 0;
for (const bucket of buckets.length ? buckets : ['validacion']) {
  for (const ruta of await listar(bucket)) {
    const { data, error } = await sb.storage.from(bucket).download(ruta);
    if (error) throw new Error(`${bucket}/${ruta}: ${error.message}`);
    const archivo = join(destino, bucket, ruta);
    await mkdir(dirname(archivo), { recursive: true });
    await writeFile(archivo, Buffer.from(await data.arrayBuffer()));
    total++;
  }
}
console.log(`Archivos de Storage respaldados: ${total}`);
