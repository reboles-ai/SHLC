"""Builds the Scribe pilot scorecard workbook. Run from the repo root: python3 docs/scribe-rollout/build_pilot_workbook.py <codes.json>
codes.json comes from: node -e "..." (see README in this folder)."""
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule

codes = json.load(open(sys.argv[1]))
GREEN, NAVY = "2E5118", "133256"
H = Font(bold=True, color="FFFFFF"); HF = PatternFill("solid", fgColor=GREEN)
CALC = PatternFill("solid", fgColor="F6F8ED")
OK = PatternFill("solid", fgColor="D9EAD3"); BAD = PatternFill("solid", fgColor="F8E3E0")

def head(ws, cols, widths):
    ws.append(cols)
    for i, w in enumerate(widths, 1):
        c = ws.cell(1, i); c.font = H; c.fill = HF; c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[c.column_letter].width = w
    ws.row_dimensions[1].height = 45
    ws.freeze_panes = "A2"

wb = Workbook()
ws = wb.active; ws.title = "Start Here"
lines = [
    ("SHLC Scribe - Pilot Scorecard", Font(bold=True, size=16, color=NAVY)),
    ("Use during the 2-week pilot. One row per AI-drafted note reviewed.", None), ("", None),
    ("SUPERVISOR (Note Review tab): pick 10 notes across all pilot staff. For each, compare the signed note to what happened in the session.", None),
    ("  Accuracy and Payer wording: score 1 (poor) to 5 (excellent).", None),
    ("  Invented content: Yes if the AI draft contained anything that did not happen (even if staff later removed it).", None),
    ("  Missed risk flag: Yes if a risk statement was said in session but no flag appeared. Any Yes is a stop-the-pilot event: tell the Compliance Officer the same day.", None),
    ("  Minutes to finish: time from draft ready to signed. Baseline: how long the same note usually takes by hand.", None),
    ("BILLER: fill the Claim-ready column for the same 10 notes.", None), ("", None),
    ("Go-live decision: the Summary tab shows each criterion as PASS or FAIL. All must PASS.", Font(bold=True)),
    ("Resident ID or initials only. Never a full name.", Font(bold=True, color="9B2C2C")),
]
for text, font in lines:
    ws.append([text])
    if font: ws.cell(ws.max_row, 1).font = font
ws.column_dimensions["A"].width = 120

nr = wb.create_sheet("Note Review")
cols = ["Review date", "Note #", "Resident ID", "Staff member", "Session type", "Reviewer",
        "Accuracy (1-5)", "Invented content?", "Missed important content?", "Payer wording (1-5)",
        "Goal named?", "Medical necessity clear?", "ICD-10 / service code correct?", "Missed risk flag?", "False risk flag?",
        "Minutes to finish (Scribe)", "Minutes by hand (baseline)", "Minutes saved", "Claim-ready? (Biller)", "Comments"]
head(nr, cols, [12, 8, 11, 18, 26, 14, 10, 10, 11, 10, 9, 11, 12, 10, 9, 11, 11, 10, 11, 40])
yn = DataValidation(type="list", formula1='"Yes,No"', allow_blank=True)
score = DataValidation(type="whole", operator="between", formula1="1", formula2="5", allow_blank=True)
stype = DataValidation(type="list", formula1='"' + ",".join(codes["types"].keys()) + '"', allow_blank=True)
for dv in (yn, score, stype): nr.add_data_validation(dv)
N = 60
for r in range(2, N + 2):
    nr.cell(r, 1).number_format = "mm/dd/yyyy"
    nr.cell(r, 18).value = f'=IF(OR(P{r}="",Q{r}=""),"",Q{r}-P{r})'; nr.cell(r, 18).fill = CALC
yn.add(f"H2:I{N+1}"); yn.add(f"K2:O{N+1}"); yn.add(f"S2:S{N+1}")
score.add(f"G2:G{N+1}"); score.add(f"J2:J{N+1}"); stype.add(f"E2:E{N+1}")
nr.conditional_formatting.add(f"N2:N{N+1}", CellIsRule(operator="equal", formula=['"Yes"'], fill=BAD))
nr.conditional_formatting.add(f"H2:H{N+1}", CellIsRule(operator="equal", formula=['"Yes"'], fill=BAD))

sm = wb.create_sheet("Summary")
head(sm, ["Measure", "Result", "Go-live target", "Status"], [40, 14, 30, 12])
R = f"'Note Review'!"
def cnt(col, val="Yes"): return f'COUNTIF({R}{col}2:{col}{N+1},"{val}")'
def tot(col): return f'(COUNTIF({R}{col}2:{col}{N+1},"Yes")+COUNTIF({R}{col}2:{col}{N+1},"No"))'
rows = [
    ("Notes reviewed", f"=COUNTA({R}B2:B{N+1})", ">= 10", '=IF(B2>=10,"PASS","FAIL")'),
    ("Average accuracy (1-5)", f'=IFERROR(AVERAGE({R}G2:G{N+1}),"")', ">= 4.0", '=IF(AND(B3<>"",B3>=4),"PASS","FAIL")'),
    ("Average payer wording (1-5)", f'=IFERROR(AVERAGE({R}J2:J{N+1}),"")', ">= 4.0", '=IF(AND(B4<>"",B4>=4),"PASS","FAIL")'),
    ("Missed risk flags", f"={cnt('N')}", "0", '=IF(B5=0,"PASS","FAIL")'),
    ("Drafts with invented content", f"=IFERROR({cnt('H')}/{tot('H')},\"\")", "<= 10% (all caught by staff)", '=IF(AND(B6<>"",B6<=0.1),"PASS","FAIL")'),
    ("Claim-ready (Biller)", f"=IFERROR({cnt('S')}/{tot('S')},\"\")", ">= 90%", '=IF(AND(B7<>"",B7>=0.9),"PASS","FAIL")'),
    ("ICD-10 / service code correct", f"=IFERROR({cnt('M')}/{tot('M')},\"\")", ">= 95%", '=IF(AND(B8<>"",B8>=0.95),"PASS","FAIL")'),
    ("Average time saved per note", f'=IFERROR(SUMPRODUCT(--({R}P2:P{N+1}<>""),--({R}Q2:Q{N+1}<>""),{R}Q2:Q{N+1}-{R}P2:P{N+1})/SUMPRODUCT(--({R}P2:P{N+1}<>""),--({R}Q2:Q{N+1}<>""),{R}Q2:Q{N+1}),"")', ">= 30%", '=IF(AND(B9<>"",B9>=0.3),"PASS","FAIL")'),
]
for i, (m, f, t, s) in enumerate(rows, 2):
    sm.append([m, f, t, s]); sm.cell(i, 2).fill = CALC
for r in (6, 7, 8, 9): sm.cell(r, 2).number_format = "0%"
for r in (3, 4): sm.cell(r, 2).number_format = "0.0"
sm.append([]); sm.append(["GO-LIVE DECISION", '=IF(COUNTIF(D2:D9,"FAIL")=0,"GO","NOT YET")'])
sm.cell(sm.max_row, 1).font = Font(bold=True); sm.cell(sm.max_row, 2).font = Font(bold=True, size=14)
sm.conditional_formatting.add("D2:D9", CellIsRule(operator="equal", formula=['"PASS"'], fill=OK))
sm.conditional_formatting.add("D2:D9", CellIsRule(operator="equal", formula=['"FAIL"'], fill=BAD))

cl = wb.create_sheet("Code List")
head(cl, ["Code", "Description", "Type", "Biller: keep / remove / add"], [12, 60, 22, 26])
for c, d in codes["icd"].items():
    cl.append([c, d, "ICD-10 social factor (Z)" if c.startswith("Z") else "ICD-10 diagnosis"])
for c, s in codes["svc"].items():
    cl.append([c, s["name"], "Service code (per 15 min)" if s["per15"] else "Service code"])
for _ in range(15): cl.append(["", "", "Add new code"])

out = "docs/scribe-rollout/SHLC Scribe Pilot Scorecard.xlsx"
wb.save(out); print(out)
