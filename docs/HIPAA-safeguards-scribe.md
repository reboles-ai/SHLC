# SHLC Scribe — HIPAA and 42 CFR Part 2 Safeguards

How the app meets the HIPAA Security Rule technical safeguards (45 CFR 164.312) and the Part 2 rules for substance use records. The Compliance Officer reviews this map every year and whenever the app changes.

## Technical safeguards (164.312)

| Requirement | How Scribe meets it | Where |
|---|---|---|
| **Unique user identification** (a)(2)(i) | Each person signs in with their own SHLC Microsoft account. No shared logins | Azure Easy Auth, `src/auth.js` |
| **Emergency access procedure** (a)(2)(ii) | Admins (Compliance Officer) can open every note. Admin list is set in `ADMIN_EMAILS` | `src/auth.js` |
| **Automatic logoff** (a)(2)(iii) | Signs out after 15 minutes of no activity (`IDLE_MINUTES`). Paused while a recording runs | `public/idle.js` |
| **Encryption** (a)(2)(iv), (e)(2)(ii) | HTTPS only, TLS 1.2+. Database on Azure storage, encrypted at rest by Azure | Azure settings, `docs/scribe-deployment.md` |
| **Audit controls** (b) | Every create, transcribe, draft, edit, sign, view by someone other than the author, review, addendum, discard, export and staff change is logged with who and when. Full CSV export | `audit` table, Admin → Download audit log |
| **Integrity** (c)(1) | Signed notes are locked. Each signed note gets an integrity code (SHA-256). If stored content changes, the note shows a red warning and the event is logged | `src/checks.js` |
| **Person or entity authentication** (d) | Microsoft Entra ID, with multi-factor authentication enforced by SHLC's tenant policy | Entra ID |
| **Transmission security** (e)(1) | HTTPS to the app; HTTPS to Azure AI Speech and the Claude API | `src/transcribe.js`, `src/draft.js` |

## Minimum necessary and privacy

| Control | Detail |
|---|---|
| No names | Residents identified by ID or initials only. Full names are rejected. The AI is told to replace spoken names with roles |
| Role-based access | Staff see only their own notes. Supervisors and admins see all notes. Only admins manage staff and export the audit log |
| Audio never stored | Audio is held in memory, sent for transcription, then discarded. Nothing is saved on the phone or the server |
| Transcript deleted on signing | Unless `KEEP_TRANSCRIPT=1` is set (not recommended) |
| Abandoned sessions purged | Sessions created but never recorded or typed are deleted after 7 days, and the purge is logged |
| Consent before recording | A consent box is required before recording. Without consent, staff type notes instead |
| No caching | Every page is sent with `Cache-Control: no-store` |
| Microphone only | The browser is allowed the microphone for this site only; camera and location are blocked |

## 42 CFR Part 2

| Control | Detail |
|---|---|
| Redisclosure notice | Every signed note and every copied note carries: "42 CFR part 2 prohibits unauthorized use or disclosure of these records." |
| Footer notice | Every screen carries a confidentiality notice |
| Vendor agreements | Azure (Microsoft) and Anthropic must both sign agreements that cover Part 2 records before go-live (deployment gate 3) |

## Administrative items the app cannot do for you

| Item | Owner |
|---|---|
| BAAs with Microsoft and Anthropic (zero data retention) | Compliance Officer |
| Risk analysis entry for Scribe in the HIPAA risk assessment | Compliance Officer |
| Workforce training and signed SOP acknowledgment | Compliance Officer / supervisors |
| Device policy: SHLC-approved phones with screen lock and remote wipe | IT / Compliance Officer |
| Monthly audit log review | Compliance Officer |
| Prompt removal of departing staff (Admin → Deactivate, and disable Microsoft account) | HR / Compliance Officer |
| Annual review of the ICD-10 code list (new codes take effect each October 1) | Compliance Officer / billing |

## Record retention
Signed notes, addenda and the audit log cannot be deleted in the app. WV Medicaid requires at least 5 years (BMS Chapter 504.23); Azure backups must be kept for the same period.
