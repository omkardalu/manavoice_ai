# AGENTS.md: ManaVoice AI build instructions

You are the coding agent building ManaVoice AI. `README.md` describes the product. This file says how to build it. The user (Omkar) works alone, so give him exact, simple instructions.

## Working rules

1. Do stages in order, and substages in order. Never skip or start ahead.
2. At the start of every session, read `PROGRESS.md` and continue from the first unchecked substage. Create it in 0.1.
3. Before using any external SDK or API (Sarvam, Gemini, MongoDB, Render, Vercel), read its current official docs. Do not guess endpoints, parameters or model names. If you cannot open the docs, STOP and ask for the relevant page.
4. Write a failing test first for all backend logic, then the code. Run the tests after each substage.
5. Never print, log, commit or hard-code a secret. Secrets live in `server/.env`, which is gitignored. Never ask the user to paste a key into chat.
6. Never call something done until you have run it and seen it work. Never replace a failing real service with a fake one without telling the user.
7. After each substage, tick it in `PROGRESS.md`. After each stage, commit (`stage N: <name>`), push, and STOP.
8. If the same error survives 3 different fixes, STOP and explain it.
9. In PROGRESS.md, give every stage an "AI check" and a "My check".
   Tick "AI check" only after running the tests, and record the command
   and result. Never tick "My check" yourself. After each stage, tell me
   exactly what to try and what I should see, then STOP. Tick it only
   when I confirm it worked. Don't start the next stage before that.
   After each later stage, rerun all earlier tests and untick anything
   that broke.

## STOP format

When you need the user, end your turn with exactly this and do nothing else until he replies:

```
STOP: <what is needed>
Why: <one line>
Steps:
1. <exact click or command>
Put it in: <file and variable name, if any>
Reply with: "done"
How I will check: <command you will run>
```

After "done", run the check. If it fails, show the error and STOP again.

## Stack and layout

Node.js (LTS, ES modules), Express, Socket.IO, Mongoose, Vitest, Supertest, mongodb-memory-server for tests. React, Vite, Tailwind. Sarvam for speech. Gemini for function calling.

```
server/src/{index.js, app.js, config.js, db.js}
server/src/models/{Landmark,Incident,Ticket,Session}.js
server/src/services/{safety,landmarks,dedup,dispatch,agent,speech,verification}.js
server/src/routes/{turn,incidents,tickets,voice}.js
server/src/seed.js
server/tests/
client/src/{pages/Caller.jsx, pages/Dashboard.jsx, api.js}
```

`server/.env.example` lists `PORT`, `MONGODB_URI`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `SARVAM_API_KEY`, `CLIENT_URL`.

## Data model

- **Landmark:** name, aliases[], feederId, ward, waterZone
- **Incident:** type (`live_wire_water`, `fallen_pole`, `power_outage`, `water_leak`, `blocked_drain`), landmarkId, feederId, ward, waterZone, reporters[] (caller IDs), households, priority (`normal`, `high`, `critical`), status (`open`, `awaiting_verification`, `verified`, `reopened`), etaMinutes, timestamps
- **Ticket:** incidentId, department (`energy`, `water`, `municipal`), step, action, dependsOn (ticket ID or null), status (`locked`, `ready`, `done`)
- **Session:** callerId, messages[], draft (type, landmarkId), safetyWarned, incidentId

## Stage 0: Setup

- **0.1** Create the layout, `.gitignore` (`node_modules`, `.env`, `dist`) and `PROGRESS.md` listing every substage here as a checkbox.
- **0.2** Express app with `GET /api/health`. Vite React app with Tailwind that displays the health result.
- **0.3** STOP for MongoDB: create a free Atlas cluster, a database user, allow his IP under Network Access, copy the Node connection string into `MONGODB_URI`.
- **0.4** Connect in `db.js`; health reports database status.
- **0.5** STOP for GitHub: ask him to run `gh auth login`. Then create the public repo `manavoice-ai` (or add it as remote if it exists). Confirm `.env` is not tracked before the first push.

Done when the page shows server and database both OK.

## Stage 1: Text triage

- **1.1** STOP for Gemini: create a key at aistudio.google.com, set `GEMINI_API_KEY`. Check the docs for a current model with function calling and set `GEMINI_MODEL`.
- **1.2** Models and `POST /api/turn` `{callerId, text}` returning `{reply, incidentId, safety}`.
- **1.3** `agent.js`: system prompt says reply briefly in the caller's language (Telugu or Tenglish), ask one question at a time, never ask for pin codes or feeder IDs, never invent an ETA or status. Tool: `createIncident(type, landmarkText)`. Validate all tool arguments in code.
- **1.4** Caller page with a chat box.

Done when "Gajuwaka lo current ledu" creates a `power_outage` incident. Tests mock the LLM.

## Stage 2: Safety interception

- **2.1** `safety.js`: `detectHazard(text) -> boolean`, pure code, runs before the LLM. Cover spark, live wire, current wire, shock, fire, nippu, స్పార్క్, కరెంట్ తీగ, షాక్, మంట, and pole or wire together with water or neellu.
- **2.2** On the first hazard in a session, return this fixed text, set priority `critical`, and skip intake for that turn:
  `ప్రమాదం! ఆ వైర్, స్తంభం, నీటికి దూరంగా ఉండండి. షాక్ తగిలిన వారిని ముట్టుకోకండి. వెంటనే 112కి కాల్ చేయండి. ఎవరికైనా గాయం అయ్యిందా?`
- **2.3** STOP and ask Omkar to confirm the Telugu reads naturally.

Tests: "wire spark avutundi" triggers; "current ledu" does not. The warning still works if the LLM is down.

## Stage 3: Landmarks

- **3.1** STOP and ask for 10 to 15 real local landmarks with the ways people say them. If he says to choose, use Visakhapatnam places such as Duvvada railway gate, Auto Nagar signal and Gajuwaka junction.
- **3.2** `seed.js` with clearly mock feeder, ward and water zone IDs.
- **3.3** `resolveLandmark(text)`: normalise and alias match. Return none or several matches rather than guessing.
- **3.4** Agent repeats the location and creates nothing until the caller confirms.

Done when "Duvvada railway gate pakkana" fills all three IDs, and an unknown place gets a clarifying question.

## Stage 4: Deduplication

- **4.1** `findActiveIncident(type, feederId)`: same type and feeder, not `verified`, created in the last 6 hours.
- **4.2** Merge: add callerId; households = unique reporters. 3 or more means at least `high`. Never lower a priority.
- **4.3** Mock ETA by priority (critical 20, high 45, normal 90 minutes), labelled as mock.

Tests: second caller merges; same caller twice does not raise the count; different type creates a new incident; a merged caller still gets the safety warning.

## Stage 5: Parent-child dispatch

- **5.1** Ticket templates per type. `live_wire_water`: (1) energy isolates feeder, (2) water or municipal drains and shuts valve, (3) energy restores transformer. Single-department types get one ticket.
- **5.2** Only step 1 starts `ready`. `POST /api/tickets/:id/done` rejects locked tickets and unlocks the next.
- **5.3** When all are done, incident becomes `awaiting_verification`.

Tests cover the locked rejection and the full sequence.

## Stage 6: Dashboard

- **6.1** `GET /api/incidents` returns incidents with tickets.
- **6.2** Dashboard: critical first; show landmark, households, priority, status, ticket sequence, done buttons.
- **6.3** Socket.IO event `incident:updated` on every change; refetch on reconnect.

Done when a report from one tab appears in another without refresh.

## Stage 7: Voice

- **7.1** STOP for Sarvam: create a key on the Sarvam dashboard, set `SARVAM_API_KEY`.
- **7.2** Read docs.sarvam.ai for speech-to-text and text-to-speech, including audio formats and length limits.
- **7.3** `speech.js`, then `POST /api/voice/turn` (audio and callerId) reusing the text turn logic.
- **7.4** Push-to-talk button, playback, transcript on screen, text box kept as fallback, readable errors.
- **7.5** STOP and ask him to test 10 spoken phrases, including noisy ones, and report the failures.

## Stage 8: Verification

- **8.1** Add a "Mark Fixed" button, enabled when status is `awaiting_verification`. It shows an in-browser callback for each reporter.
- **8.2** `POST /api/incidents/:id/verify` `{callerId, answer}`. Classify yes, no or unclear.
- **8.3** Any "no" sets `reopened`, raises priority one level and resets tickets so step 1 is `ready`. `verified` needs a "yes" and no "no". Unclear or no answer stays `awaiting_verification`.

Tests: "Ledu, inka raledu" reopens; silence never verifies.

## Stage 9: Deploy

- **9.1** `npm run seed:reset` restores demo data. It must refuse to run unless `--confirm` is passed.
- **9.2** STOP for Render (backend): connect the repo, root `server`, add env variables in Render's settings.
- **9.3** STOP for Vercel (frontend): root `client`, set `VITE_API_URL`; then set `CLIENT_URL` on Render.
- **9.4** Test the public link, including the microphone on a phone.
- **9.5** Write `DEMO.md` (2-minute script) and update README checkboxes. STOP and ask him to record a backup video.

## Stage 10: Extensions

STOP and ask before starting. Options: real phone calls (needs a telephony account and may cost money), streaming audio.