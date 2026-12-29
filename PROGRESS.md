# ManaVoice AI — Progress

## Stage 0: Setup
- [x] 0.1 Create layout, `.gitignore`, and `PROGRESS.md`
- [x] 0.2 Express app with `GET /api/health` and Vite React app with Tailwind displaying health
- [x] 0.3 STOP for MongoDB Atlas connection string (`MONGODB_URI`)
- [x] 0.4 Connect in `db.js`; health reports database status
- [x] 0.5 STOP for GitHub (`gh auth login`), repo setup, confirm `.env` untracked (origin already configured and pushed; `.env` confirmed untracked; `gh` CLI not installed)

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 2 files, 5 tests passed; `npm --prefix client run build` -> succeeded; live `/api/health` -> `{"status":"ok","database":"connected"}`)
- [x] My check: opened the app page and saw server and database both OK

## Stage 1: Text triage
- [x] 1.1 STOP for Gemini API key (`GEMINI_API_KEY`) and current `GEMINI_MODEL` (verified `gemini-3.5-flash-lite` supports function calling)
- [x] 1.2 Models and `POST /api/turn` `{callerId, text}` returning `{reply, incidentId, safety}`
- [x] 1.3 `agent.js` system prompt and `createIncident(type, landmarkText)` tool with validated arguments
- [x] 1.4 Caller page with chat box

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 5 files, 17 tests passed; `npm --prefix client run build` -> succeeded; live `POST /api/turn` returned `incidentId` and Tenglish reply)
- [x] My check: typed "Gajuwaka lo current ledu" and saw a `power_outage` incident created

## Stage 2: Safety interception
- [x] 2.1 `safety.js`: `detectHazard(text) -> boolean`
- [x] 2.2 Fixed Telugu warning, priority `critical`, skip intake for that turn
- [x] 2.3 STOP to confirm Telugu warning reads naturally

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 6 files, 24 tests passed)
- [x] My check: typed "wire spark avutundi" and saw the warning first

## Stage 3: Landmarks
- [x] 3.1 STOP for 10 to 15 real local landmarks and aliases (Omkar chose Visakhapatnam defaults)
- [x] 3.2 `seed.js` with mock feeder, ward, and water zone IDs
- [x] 3.3 `resolveLandmark(text)` normalise and alias match
- [x] 3.4 Agent repeats location and waits for confirmation before creating incident

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 7 files, 33 tests passed; `node server/src/seed.js` -> seeded 12 mock Visakhapatnam landmarks into Atlas)
- [x] My check: "Duvvada railway gate pakkana" filled all three IDs and unknown place asked for clarification

## Stage 4: Deduplication
- [x] 4.1 `findActiveIncident(type, feederId)` within 6 hours, not `verified`
- [x] 4.2 Merge callers, unique `households`, 3+ sets at least `high`, never lower priority
- [x] 4.3 Mock ETA by priority (critical 20, high 45, normal 90 min), labelled as mock

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 8 files, 39 tests passed)
- [x] My check: confirmed deduplication and priority behavior

## Stage 5: Parent-child dispatch
- [x] 5.1 Ticket templates per incident type
- [x] 5.2 Step 1 starts `ready`; `POST /api/tickets/:id/done` rejects locked tickets and unlocks next
- [x] 5.3 All done sets incident to `awaiting_verification`

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 9 files, 43 tests passed)
- [x] My check: confirmed locked rejection and ticket sequence

## Stage 6: Dashboard
- [x] 6.1 `GET /api/incidents` returns incidents with tickets
- [x] 6.2 Dashboard sorted critical first with landmark, households, priority, status, ticket sequence, done buttons
- [x] 6.3 Socket.IO `incident:updated` on every change; refetch on reconnect

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 10 files, 45 tests passed; `npm --prefix client run build` -> succeeded)
- [x] My check: report from one tab appeared in another without refresh

## Stage 7: Voice
- [x] 7.1 STOP for Sarvam API key (`SARVAM_API_KEY`)
- [x] 7.2 Read `docs.sarvam.ai` for STT and TTS formats and limits (STT: `saaras:v4`, 30s limit; TTS: `bulbul:v3`, 2500 chars, WAV base64; live round-trip verified)
- [x] 7.3 `speech.js` and `POST /api/voice/turn` reusing text turn logic
- [x] 7.4 Push-to-talk button, playback, transcript, text fallback, readable errors
- [x] 7.5 STOP to test 10 spoken phrases including noisy ones

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 12 files, 52 tests passed; `npm --prefix client run build` -> succeeded; live Sarvam TTS->STT Telugu round-trip -> 200 OK)
- [x] My check: tested 10 spoken phrases and reported results

## Stage 8: Verification
- [x] 8.1 "Mark Fixed" button when `awaiting_verification` with in-browser callback per reporter
- [x] 8.2 `POST /api/incidents/:id/verify` `{callerId, answer}` classifying yes/no/unclear
- [x] 8.3 Any "no" reopens, raises priority, resets tickets; "yes" with no "no" verifies; unclear stays

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 13 files, 57 tests passed; `npm --prefix client run build` -> succeeded)
- [x] My check: confirmed "Ledu, inka raledu" reopens and silence never verifies

## Stage 9: Deploy
- [x] 9.1 `npm run seed:reset` refuses unless `--confirm` is passed
- [x] 9.2 STOP for Render backend deployment and env vars (`https://manavoice-ai.onrender.com` -> DB connected)
- [x] 9.3 STOP for Vercel frontend deployment (`VITE_API_URL`) and `CLIENT_URL` on Render (`https://client-five-gules-56.vercel.app`)
- [x] 9.4 Test public link including microphone on a phone
- [x] 9.5 Write `DEMO.md`, update README checkboxes, STOP for backup video

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 14 files, 59 tests passed; `npm --prefix client run build` -> succeeded; `npm --prefix server run seed:reset` exited 1 without `--confirm`)
- [x] My check: verified public deployment and recorded backup video

## Stage 10: Hardening (correctness, security, resilience)
- [x] 10.1 Atomic dedup: unique active-incident index and race-safe reporter merge
- [x] 10.2 Verification fixes: reporters-only, all-reporters rule, keep history, better classifier
- [x] 10.3 Access control: admin key on dashboard routes, strict CORS, rate limiting, input limits
- [x] 10.4 LLM robustness: timeout + retry, history trimming, deterministic fallback classifier
- [x] 10.5 Language consistency: localized hardcoded replies, session language, TTS language
- [x] 10.6 Seed safety: `seed:reset` refuses non-demo databases unless `--force`
- [x] 10.7 Dashboard polish: mock-data banner, reporters, verification history, admin key input

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 16 files, 82 tests passed; `npm --prefix client run build` -> succeeded)
- [ ] My check: pending

## Stage 11: Landmark recognition and coverage
- [x] 11.1 Resolver: attached suffix stripping (Gajuwakalo, గాజువాకలో) and fuzzy matching, ambiguity preserved
- [x] 11.2 Expand Visakhapatnam landmark seed list with English, Tenglish and Telugu aliases
- [x] 11.3 Agent robustness: retry landmark lookup on the full caller text and prompt guidance
- [x] 11.4 Unknown places: Nominatim geocoding (Visakhapatnam, rate-limited, cached), nearby-landmark retry, needs_review fallback, geocoded 200 m dedup, Gemini-interpreted corrections, dashboard landmark assignment
- [x] 11.5 Real triage conversation: per-type fact tracking, max 3 questions (non-danger), fixed reviewed safety advice (Telugu/Tenglish), danger tickets created as soon as location is known, new danger re-warns and raises priority, summary + single confirmation, answers saved on incident and shown on dashboard

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 19 files, 106 tests passed; `npm --prefix client run build` -> succeeded)
- [ ] My check: pending (awaiting review of safety text)

## Stage 12: Situation-aware triage and department dispatch
- [x] 12.1 Structured situation record (17 yes/no/unknown fields + notes) updated by Gemini each turn, validated in code, unknown electrical danger counts as yes
- [x] 12.2 Conversation: acknowledge + fixed safety advice + one question, Telugu/Tenglish, never re-ask answered facts, danger ticket as soon as location known, max 3 questions then summary + single confirm, new danger re-warns and raises priority, offline rule-based warning
- [x] 12.3 `server/src/data/departments.js` with 10 departments + needs_review, helplines, actions and sources (GVMC 1800-4250-0009 and LPG 1906 verified from official sites; other official sites unreachable on 2026-12-30 and marked verified: false for re-confirmation)
- [x] 12.4 Code-decided ticket planner: dependency array `dependsOn`, all-done unlocking, add-only sync without losing completed tickets, relock on new electrical danger, needs_review fallback ticket
- [x] 12.5 Hazard-overlap dedup at same landmark or within 200 m, new hazards add tickets, needs_review never merges, dashboard shows parent incident, tickets by department, waiting-for, situation record and department queues
- [x] 12.6 Honesty: replies say "report logged for the X team", never claim a department was contacted; life-danger helplines come first
- [x] 12.7 Tests: burst pipe + flood + live wire, tree on wires, power cut only, blocked drain only, gas leak, danger first mentioned on turn 3, vague opening; all old and new tests run
- [x] 12.8 Context-aware conversation and memory: per-complaint memory (situation, location, incident ID, asked questions, warnings, caller-words summary) saved every turn and sent to Gemini; Gemini picks the next still-unknown fact from a priority list and words the question naturally; corrections update memory and tickets; caller questions answered from stored data (no invented ETA); different problem/place starts a new complaint; session reload restores caller conversation and "New call" starts a fresh session
- [x] 12.9 Safety warning repeats fixed: prompt tells Gemini not to write warnings/advice/helplines; routing prepends the fixed warning only when `warningGiven` is false then sets it true; Gemini warning sentences are stripped in code; "ఎవరికైనా గాయం అయ్యిందా?" removed from SAFETY_WARNING_TE and Tenglish; "ఎవరికీ గాయం కాలేదు" sets injured = no and is not danger; new call resets the flag

- [x] AI check: tests pass (command and result: `npm --prefix server test` -> 22 files, 123 tests passed; `npm --prefix client run build` -> succeeded; pre-stage-12 tag created and pushed)
- [ ] My check: pending (awaiting review of safety text and test results)

## Stage 13: Extensions
- [ ] 13.1 STOP and ask before starting (real phone calls / streaming audio)

- [ ] AI check: N/A
- [ ] My check: confirmed whether to proceed
