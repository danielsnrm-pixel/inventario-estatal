// Al publicar en GitHub Pages este archivo lo genera .github/workflows/pages.yml con las variables del
// repositorio. Para otro hosting (GoDaddy) se llena a mano: URL y llave pública (anon) de Supabase.
// Nunca poner aquí la llave de servicio.
export const SUPABASE_URL = window.__SUPABASE_URL__ || 'PEGAR_AQUI_LA_URL_DE_SUPABASE';
export const SUPABASE_ANON_KEY = window.__SUPABASE_ANON_KEY__ || 'PEGAR_AQUI_LA_ANON_KEY';
// Código del cambio publicado (lo llena el flujo de GitHub Pages; vacío en otros hostings).
export const BUILD = '';
