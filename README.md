# ManaVoice AI

Telugu and Tenglish civic utility triage assistant for reporting power, water, and drain issues, with deterministic safety interception, landmark confirmation, feeder-level deduplication, parent-child dispatch tickets, live dashboard updates, Sarvam voice STT/TTS, and caller verification callbacks.

## Live Links
- **Frontend (Vercel):** https://client-five-gules-56.vercel.app
- **Backend (Render):** https://manavoice-ai.onrender.com
- **Health check:** https://manavoice-ai.onrender.com/api/health

> All feeder IDs, ward IDs, water zone IDs, and ETAs (`critical`: 20 min, `high`: 45 min, `normal`: 90 min) are **mock data** for demo purposes.

## Feature Checklist
- [x] Stage 0: Express + MongoDB Atlas health check and Vite React + Tailwind setup
- [x] Stage 1: Gemini (`@google/genai`) text triage with validated `createIncident` tool calling
- [x] Stage 2: Deterministic Telugu safety interception (runs before LLM)
- [x] Stage 3: Visakhapatnam mock landmark seeding, alias normalization, and confirmation flow
- [x] Stage 4: Feeder/type 6-hour deduplication, unique household count, priority rules, and mock ETA
- [x] Stage 5: Parent-child multi-department dispatch ticket templates and sequential unlocking
- [x] Stage 6: Live Socket.IO Operations Dashboard (critical first, real-time updates)
- [x] Stage 7: Sarvam AI voice STT (`saaras:v4`) + TTS (`bulbul:v3`) with push-to-talk UI & text fallback
- [x] Stage 8: Caller verification callbacks (`yes`/`no`/`unclear`, reopen + priority escalation)
- [x] Stage 9: `seed:reset --confirm`, Render + Vercel deployment, and [DEMO.md](DEMO.md)

## Local Setup

1. Configure `server/.env` (see `server/.env.example`):
   - `PORT`, `MONGODB_URI`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `SARVAM_API_KEY`, `CLIENT_URL`
   - `ADMIN_KEY` (optional locally; required on the deployed backend). When set, the Dashboard, ticket-done and verify endpoints require this key via the **Admin key** box on the Dashboard page (`x-admin-key` header), and live Socket.IO updates require the same token.
   - `NOMINATIM_USER_AGENT` (optional): identifies this app to OpenStreetMap Nominatim when geocoding unknown places. Requests are limited to Visakhapatnam, throttled to at most 1 per second and cached in memory per the Nominatim usage policy.
2. Configure `client/.env` if pointing at a non-local backend (see `client/.env.example`):
   - `VITE_API_URL`
3. Install & run:
   ```powershell
   npm --prefix server install
   npm --prefix client install
   npm --prefix server start
   npm --prefix client run dev
   ```
4. Run tests:
   ```powershell
   npm --prefix server test
   ```
5. Seed or reset mock demo data (reset refuses without `--confirm`, and refuses databases whose name does not include `demo`, `test` or `dev` unless `--force` is added):
   ```powershell
   npm --prefix server run seed
   npm --prefix server run seed:reset -- --confirm
   ```

See [DEMO.md](DEMO.md) for the 2-minute demo walkthrough.
