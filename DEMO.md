# ManaVoice AI — 2-Minute Demo Script

Live app: **https://client-five-gules-56.vercel.app**  
Backend API: **https://manavoice-ai.onrender.com**

> Note: All feeder IDs (`MOCK-FDR-*`), wards (`MOCK-WARD-*`), water zones (`MOCK-WZ-*`), and ETAs are clearly labelled **mock** data for demonstration.

## Before recording (30 seconds prep)
1. Optional: reset demo data cleanly:
   ```powershell
   npm --prefix server run seed:reset -- --confirm
   ```
   (If your database name does not include `demo`, `test` or `dev`, add `--force` at the end. On a protected backend, enter the `ADMIN_KEY` in the Dashboard's **Admin key** box.)
2. Open two browser tabs side by side:
   - Tab 1: `https://client-five-gules-56.vercel.app/#caller`
   - Tab 2: `https://client-five-gules-56.vercel.app/#dashboard` (confirm green **Live** pill)
3. Verify both **Server: OK** and **Database: OK** pills are green (first request on Render free tier may take ~30s to wake up).

## Script (2:00 total)

### 0:00 – 0:20 | Problem & Setup
- Show both tabs side by side.
- Explain: "ManaVoice AI is a Telugu/Tenglish civic utility triage assistant for Visakhapatnam — turning spoken or typed reports into prioritized, deduplicated, multi-department dispatch tickets."

### 0:20 – 0:45 | Safety Interception (Deterministic, LLM-independent)
- In **Caller**, click **New caller** and send (or speak via **Push to talk**):
  `wire spark avutundi`
- Point out the immediate fixed Telugu safety warning (tells caller to stay away and call 112) — runs in pure code before Gemini.

### 0:45 – 1:15 | Landmark Confirmation & Live Dispatch
- Send: `Duvvada railway gate pakkana live wire water lo padindi`
- Show it **repeats `"Duvvada Railway Gate"`** and creates **nothing** until confirmed.
- Reply: `avunu`
- Point to **Dashboard** (no refresh!): the critical incident appears at the top with its 3-step parent-child ticket sequence:
  1. `energy` — Isolate feeder (`ready`)
  2. `water` — Drain water and shut valve (`locked`)
  3. `energy` — Restore transformer (`locked`)

### 1:15 – 1:35 | Deduplication & Mock ETA
- Click **New caller** and report the same area/issue (`Gajuwaka lo current ledu` → `avunu`, repeat with a 3rd caller).
- Highlight that all callers merge into one incident (`households` increments, 3+ raises priority to `high`, Mock ETA updates from `90 min` → `45 min`).

### 1:35 – 2:00 | Ticket Sequence & Verification Loop
- On **Dashboard**, complete tickets **1 → 2 → 3** in order (locked steps stay disabled).
- Status turns **`awaiting verification`** and **Mark Fixed** unlocks.
- Click **Mark Fixed**:
  - Click **Quick: Silence** → stays `awaiting verification` (silence never verifies).
  - Send `Ledu, inka raledu` → **`reopened`**, priority raises one level, tickets reset so step 1 is `ready`.
  - Complete tickets again and click **Quick: Yes** → **`verified`**.
