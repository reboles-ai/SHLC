# SHLC Scribe — Setup and Hosting

Scribe is a phone web app. Staff record a session (with consent), the app transcribes it, drafts a progress note, and the staff member edits and signs it.

**Status:** built and tested with test (mock) providers. Not yet run against the real transcription or AI services. Treat the first deployment as a pilot.

## Do these first — compliance gates

Real resident sessions must not go through the app until every item is done.

| # | Gate | Owner | Done |
|---|---|---|---|
| 1 | Microsoft BAA covers SHLC's Azure subscription (App Service + Azure AI Speech) | Compliance Officer | ☐ |
| 2 | Anthropic BAA signed for the Claude API, with zero data retention on the organization | Compliance Officer | ☐ |
| 3 | 42 CFR Part 2 review: SUD records need Part 2 language in the consent and in both vendor agreements | Compliance Officer / counsel | ☐ |
| 4 | Recording consent wording approved and added to admission paperwork | Compliance Officer | ☐ |
| 5 | Staff SOP (`docs/SOP-ai-scribe.md`) approved and staff trained | Compliance Officer | ☐ |
| 6 | Pilot with 2–3 staff for 2 weeks, compare AI drafts to the session, then go live | Compliance Officer + supervisor | ☐ |

## How data moves

| Data | Where it goes | How long it is kept |
|---|---|---|
| Audio | Phone memory → app server memory → Azure AI Speech | Never saved to disk by the app. Discarded after transcription |
| Transcript | App database → Claude API (to draft) | Deleted from the app when the note is signed |
| Signed note, addenda, audit log | App database | At least 5 years (WV Medicaid, BMS Chapter 504.23). The app has no way to delete a signed note; keep backups for the same period |

Names are never entered. Residents are identified by ID or initials only, and the AI is told to replace any names spoken aloud with roles.

## Steps

### 1. Web app
Same as the trip tracker (`docs/app-deployment.md`), with these changes:
- Name: `shlc-scribe`. Plan **Basic B1** or higher. Runtime **Node 22 LTS**, Linux.
- **Authentication → Microsoft**, single tenant, **Require authentication**.
- General settings: HTTPS Only **On**, Minimum TLS **1.2**, Always On **On**, Startup command `npm start`.
- Deployment Center: repository `reboles-ai/SHLC`, app folder `scribe/`.

### 2. Azure AI Speech
1. **Create a resource** → **Speech** → same region as the web app (e.g. East US). Pricing **Standard S0**.
2. Copy **Key 1** and the **Region**.

### 3. Claude API
1. In the Claude Console (console.anthropic.com), use the SHLC organization covered by the BAA.
2. Create an API key for this app only.

### 4. Environment variables (web app → Environment variables)

| Name | Value |
|---|---|
| `ADMIN_EMAILS` | `compliance@serenityhillslifecenter.org` |
| `DATA_DIR` | `/home/data` |
| `TZ` | `America/New_York` |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` |
| `AZURE_SPEECH_KEY` | Key 1 from step 2 |
| `AZURE_SPEECH_REGION` | e.g. `eastus` |
| `ANTHROPIC_API_KEY` | Key from step 3 |

Optional: `RAS_LEVEL` (default residential level of care on new sessions: 3.1, 3.5 or 3.7), `IDLE_MINUTES` (automatic logoff, default 15), `CLAUDE_MODEL` (default `claude-opus-5-5`), `MAX_SPEAKERS` (default 6), `KEEP_TRANSCRIPT=1` to keep transcripts after signing (not recommended).

### 5. First sign-in
1. Sign in as the compliance account → **Admin** → add supervisors and staff with their credentials (shown on the signature line).
2. Each staff member opens the address on their phone, signs in, and uses **Add to Home Screen**.
3. Backups: web app → **Backups** → daily (covers `/home/data`).

## Run it locally (test mode, no real services)
```
cd scribe && npm ci && npm run dev    # http://localhost:3001
npm test
```

## Costs (estimate, 1-hour session)
| Item | Approx. cost |
|---|---|
| Azure AI Speech fast transcription | about $0.36–$1.00 per audio hour |
| Claude note draft | a few cents per note |
| App Service B1 | about $13/month |
Confirm current pricing before budgeting.

## Billing setup to confirm with your biller
- Service codes and units are **suggestions**. Confirm each code, modifier (e.g. HQ for group) and unit rule against West Virginia Medicaid (BMS) and each commercial payer before go-live, and edit `scribe/src/templates.js` and `scribe/src/codes.js` to match.
- The ICD-10 list is in `scribe/src/codes.js`. Add any codes your residents commonly carry. Review it every October 1.

HIPAA control map: `docs/HIPAA-safeguards-scribe.md`.

## Known limits (v1)
- Upload happens after the session. Keep the screen on; iPhones may pause recording if the screen locks or another app takes the mic.
- No direct EHR integration. Staff use **Copy note for EHR** and paste.
- Speaker labels are guessed by the transcription service; the AI works out who is staff from context.
