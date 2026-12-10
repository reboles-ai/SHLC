# SHLC Scribe: Test It Yourself

Test mode runs on your own computer. It uses no real AI or transcription and sends nothing to the internet.
The AI draft is placeholder text marked "[Test draft]", so you are testing the workflow, screens and rules, not note quality.
**Use made-up residents only.**

## One-time setup (10 minutes)
| # | Step |
|---|---|
| 1 | Install **Node.js LTS** from nodejs.org (accept the defaults) |
| 2 | On GitHub, open the repository reboles-ai/SHLC, switch the branch to `claude/pensive-mendel-8y29e6`, then **Code → Download ZIP**. Unzip it to your Desktop |
| 3 | Open the `scribe` folder inside it. Windows: click the address bar, type `cmd`, press Enter. Mac: right-click the folder → **New Terminal at Folder** |
| 4 | Type `npm install` and press Enter (one time only; takes 1-2 minutes) |

## Start it
| # | Step |
|---|---|
| 1 | In that same window, type `npm run dev` and press Enter |
| 2 | Open **http://localhost:3001** in Chrome or Edge. Allow the microphone when asked |
| 3 | The yellow bar at the top switches test users: Admin, Supervisor, Peer Specialist, Counselor |
| 4 | To stop, press **Ctrl+C** in the window. To start over with no data, delete the `data-test` folder |

## Test script (check each box)
| ✓ | As | Do this | Expect |
|---|---|---|---|
| ☐ | Peer Specialist | New session → type a full name in Resident ID | Refused: "Never a full name" |
| ☐ | Peer Specialist | New session, untick consent | Refused until consent is ticked |
| ☐ | Peer Specialist | New session (WV Medicaid residential, ASAM 3.5) → Start recording → talk 1 min → Stop | Draft appears with a risk flag box if you said "relapsed" or similar in typed notes |
| ☐ | Peer Specialist | Try to sign right away | Blocked: checklist shows red items |
| ☐ | Peer Specialist | Set end time, pick an ICD-10 code, replace every "[Test draft]" section, tick review → Sign | Signed; Billing shows "Billed under H2036U5HF residential per diem" |
| ☐ | Peer Specialist | Open the signed note → Add an addendum | Note text locked; addendum shows below |
| ☐ | Counselor | New session, **WV Medicaid outpatient**, Individual counseling, 9:00-9:22 | Units = **1** (whole units, no 8-minute rule) |
| ☐ | Counselor | Same, but Peer recovery support - group + WV Medicaid outpatient | Blocked: group peer support not covered |
| ☐ | Counselor | Type notes instead: "She said she wants to kill herself" | Red risk flag box |
| ☐ | Counselor | Try to open the Peer Specialist's note (change the number in the address bar) | "Not found" |
| ☐ | Supervisor | Review → Unsigned / Risk flags / Signed, not reviewed → Mark reviewed | Works; cannot review own notes |
| ☐ | Supervisor | Weekly hours | Shows each residential resident's hours vs. 20-hour minimum |
| ☐ | Supervisor | New session → Weekly service plan review (team) | Available to supervisor only (not to staff) |
| ☐ | Admin | Admin → add a staff member; Download audit log | Every action above is in the log |
| ☐ | Any | Leave the page idle 15 minutes | Signed out for inactivity |

## Write down
- Anything confusing, slow or wrong, with the screen and the test user.
- Wording you want changed on any screen.
- Send me the list and I'll fix it.
