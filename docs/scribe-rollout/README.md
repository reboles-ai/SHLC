# Scribe Rollout Kit

| File | Use | Send to |
|---|---|---|
| `consent-recording-DRAFT.md` | Recording consent form, with notes for counsel at the bottom | Counsel, then add to the admission packet |
| `email-biller.md` | Request to confirm service codes, units and payer rules | Samantha Groh, biller (attach the scorecard workbook) |
| `email-m365-admin.md` | Azure setup steps | Microsoft 365 admin, after the Microsoft BAA is confirmed |
| `SHLC Scribe Pilot Scorecard.xlsx` | Pilot note reviews, automatic go/no-go summary, and the code list for the biller | Pilot supervisor and biller |

Rebuild the workbook after code changes:
```
node -e "const c=require('./scribe/src/codes');const t=require('./scribe/src/templates');console.log(JSON.stringify({icd:c.ICD10,svc:c.SERVICES,types:t.SESSION_TYPES}))" > /tmp/codes.json
python3 docs/scribe-rollout/build_pilot_workbook.py /tmp/codes.json
```
