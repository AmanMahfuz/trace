# Trace Development Guide

## Prerequisites
- Node.js 20+ and npm (or pnpm).
- `.env.local` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GOOGLE_GENERATIVE_AI_API_KEY`.

## Commands
- `npm run dev` — Start Next.js dev server (`http://localhost:3000`)
- `npx tsc --noEmit` — TypeScript check across all apps and packages
- `npm run lint` — ESLint check
- `npm test` — Run Vitest suite
- `npm run build` — Build `@trace/engine` bundle + Next.js production build
