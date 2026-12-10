# WV Medicaid (BMS) Billing Rules: Impact on SHLC Scribe

Research date: December 9, 2026. Verify against current manuals before relying on this.

Sources:
- BMS Provider Manual Chapter 504, Substance Use Disorder Services (effective 3/1/2026): https://bms.wv.gov/media/41108
- BMS Provider Manual Chapter 503, Licensed Behavioral Health Centers (effective 7/15/2018): https://bms.wv.gov/media/39995
- OHFLAC Behavioral Health Centers Licensure rule, 64CSR11: https://apps.sos.wv.gov/adlaw/csr/rule.aspx?rule=64-11

## 1. Licensure and accreditation
| Requirement | Source |
|---|---|
| Residential SUD facility must hold OHFLAC behavioral health center licensure (64CSR11) | Ch. 504.3.1 |
| Accreditation by CARF, Joint Commission or DNV within one year (effective 1/1/2026) | Ch. 504.3.1 |
| Written policy on sharing PHI per OHFLAC, HIPAA and 42 CFR Part 2 | Ch. 504.18 |

## 2. Residential Adult Services (RAS) billing
| Item | Rule |
|---|---|
| Codes | H2036U1HF (ASAM 3.1), H2036U5HF (3.5), H2036U7HF (3.7) |
| Unit | 24-hour per diem, one per calendar day, prior authorization required |
| Days billed | Day of admission (if before midnight) through the day before discharge |
| Bundled services | H0038, H0004/H0004HQ/HO, T1017, H2011, H2014, 90832/90834/90837/90853, 90846/90847, H0031, H0032, H2010, H2019, G9008, drug screens. **Cannot be billed outside the per diem.** |
| Minimum clinical hours | 3.1: 9–19 documented clinically-directed hours per week. 3.5: at least 20 hours per week |
| Peer hours | Peer recovery support counts toward no more than 25% of the weekly hours |
| Not counted | AA/NA meetings and services that do not support service plan goals |

## 3. Documentation required for RAS
- Physician/extender order specifying level of care within 24 hours of admission (verbal orders signed within 72 hours)
- Medical clearance before admission; SUD diagnosis documented within the last 12 months
- Comprehensive ASAM assessment within one business day of admission, documenting medical necessity and why outpatient is not appropriate
- Physical exam: within 72 hours (3.5) or 24 hours (3.7)
- **Weekly multidisciplinary service plan review summary:** individualized, names case manager and team with credentials, progress on goals, new issues, plan updates, discharge planning, signed and dated by supervising clinician. Boilerplate is not acceptable. Continued stay depends on it.
- Sign-in/sign-out sheet with actual times and reason
- Discharge must meet one of four criteria: goals met, unable to complete goals, unmanageable medical/psychiatric issues, or refusal to engage

## 4. Medical necessity (Ch. 504.2)
Five factors, guided by ASAM and re-evaluated at each service plan update: diagnosis, level of functioning, clinical stability, support system, appropriate level of care.

## 5. Progress note elements (Ch. 504.15.1, 504.23)
- Member name, date, location, start and stop time
- Staff signature and credentials
- Service plan goal and how the service supports it
- Specific activity provided and member response
- Boilerplate such as "Provided coaching, modeling, and mentoring" is rejected
- Records kept at least 5 years

## 6. Unit counting (Ch. 503.27)
- **Only whole units may be billed.**
- Rounding is allowed only for H0032, H0032AH, G9008, 90887, H2010, H2011, H2019HO, H2019: total the month's minutes, divide by unit length, round to the nearest whole unit.
- All other timed codes (including H0038, H0004, T1017) bill full units only. **The 8-minute rule does not apply to WV Medicaid.**

## 7. Community (non-residential) peer support, for reference
- H0038, 15-minute units, 12 units per day maximum, prior authorization required, WVCBAPP-certified staff
- Group peer support is not covered in the PRSS-ED version

## Required changes to SHLC Scribe
| # | Change | Why |
|---|---|---|
| 1 | Replace the 8-minute rule with whole units for Medicaid; round only listed codes | Overbilling risk |
| 2 | Add payer setting per resident: WV Medicaid RAS / commercial / other | Bundled codes cannot go on Medicaid RAS claims |
| 3 | For Medicaid RAS: show "Bundled in H2036 per diem" instead of a billable code; count clinical hours toward the weekly minimum, cap peer hours at 25% | Ch. 504.18 |
| 4 | Add a "Weekly Service Plan Review Summary" note type | Required for continued stay |
| 5 | Rebuild the medical necessity section around the five BMS factors | Ch. 504.2 |
| 6 | Flag group peer support for Medicaid | Not covered |
| 7 | Set record retention to at least 5 years | Ch. 504.23 |
