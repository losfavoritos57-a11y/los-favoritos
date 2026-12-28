# Los Favoritos

App instalable (PWA) de la pichanga: plantel, partidos, goles, notas, ranking y lista de la próxima pichanga.

- **Datos:** Supabase (plan gratis). Todo pasa por funciones que revisan las claves en el servidor (`supabase.sql`).
- **Publicación:** Netlify (plan gratis), configurado en `netlify.toml`. Una vez al día GitHub Actions corre `scripts/keepalive.mjs` para que Supabase no pause el proyecto.
- **Entrada:** clave del grupo para todos, PIN de 4 números por jugador y clave de administrador para Diego.

## Puesta en marcha

1. **Supabase:** crear un proyecto nuevo (región São Paulo). En *SQL Editor*, pegar todo `supabase.sql` y apretar *Run*.
2. **config.js:** copiar desde *Project Settings > API* la URL del proyecto y la clave pública (*publishable* o *anon*). Nunca la *secret* ni la *service_role*.
3. **Netlify:** importar este repositorio desde GitHub, sin cambiar nada (lee `netlify.toml`).
4. Abrir la app: la primera vez pide crear la clave del grupo y la de administrador.

## Cambios

- Íconos: `npm run icons` vuelve a dibujarlos en `icons/`.
- El SQL se puede volver a correr completo sin perder datos.
- Si cambias archivos de la app, sube el número de `CACHE` en `sw.js` para que los celulares bajen la versión nueva.

## Avisos al celular

- La base de datos revisa cada minuto (`priv.push_tick`, con pg_cron) si hay algo que avisar y se lo pasa a `netlify/functions/avisos.mjs`, que lo envía.
- Las llaves se crean solas la primera vez y quedan solo en la base de datos. No hay que copiar nada.
- Si cambia o se borra el sitio de Netlify, hay que cambiar la dirección de inmediato (ahí se mandan las llaves) en `priv.push_tick`.
