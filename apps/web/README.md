# Web App

Nuxt 3 frontend for the online judge platform.

## Design source

- Uses the production Nuxt implementation in `apps/web/app`.
- Keeps the top navigation, table-heavy information layout, and monochrome visual system.

## Runtime config

- Browser API base: `NUXT_PUBLIC_API_BASE_URL`
- Server-side API base: `API_BASE_URL`

This split allows SSR inside Docker to call `http://api:4000` while the browser uses `http://localhost:4000`.
