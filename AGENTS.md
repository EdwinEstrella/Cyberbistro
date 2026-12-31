# Cloudix (cyberbistro)

Restaurant POS: React + TypeScript + Vite, packaged for desktop with Electron. The backend is a self-hosted **Supabase** (PostgreSQL, Auth, Storage, Realtime, Edge Functions).

## Backend

- Use `@supabase/supabase-js` through the shared client in `src/shared/lib/supabase.ts`; never create another client.
- The app needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Never put a secret or `service_role` key in the client bundle.
- Calls return `{ data, error }`. Always check `error`: an unsaved dish or invoice must never look saved.
- Every business table is scoped by `tenant_id` and protected by RLS. Keep the tenant filter in queries too.
- Schema changes go in `supabase/migrations/`; Edge Functions in `supabase/functions/`.
- The Supabase MCP server is connected to **production**. Read freely, but change data or schema only when the user asks.
- Check the current Supabase documentation before writing integration code.

## Online mode

- Computers work online: the server is the only source of data. Local SQLite and its sync are transitional, kept only until a computer has uploaded everything (`electron/dataMode.ts`).
- Tables that screens follow live must be in the `supabase_realtime` publication.

## Styles

- Tailwind CSS 4 through `@tailwindcss/vite`.

## Checks

- `npm run typecheck`
- `npm test`
- `npm run test:sql` (migrations, needs Docker)
