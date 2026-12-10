"""Builds 'SHLC Scribe Training Packet.docx': staff quick guide, supervisor checklist,
training agenda + competency check, and SOP acknowledgment. Run: python3 build_training_packet.py"""
import os
from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

HERE = os.path.dirname(os.path.abspath(__file__))
BRAND = os.path.join(HERE, '..', '..', 'scribe', 'public', 'brand')
GREEN, DARK, TEAL, NAVY, CREAM = '2E5118', '294C11', '0F766E', '2A2C33', 'F6F8ED'
RED = 'B42318'

doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Inches(8.5), Inches(11)
for side in ('left_margin', 'right_margin'):
    setattr(sec, side, Inches(0.7))
sec.top_margin, sec.bottom_margin = Inches(0.6), Inches(0.6)

st = doc.styles['Normal']
st.font.name, st.font.size = 'Calibri', Pt(10.5)
st.font.color.rgb = RGBColor.from_string(NAVY)
st.paragraph_format.space_after = Pt(3)
for name, size in (('Heading 1', 18), ('Heading 2', 13)):
    h = doc.styles[name]
    h.font.name, h.font.size, h.font.bold = 'Georgia', Pt(size), True
    h.font.color.rgb = RGBColor.from_string(GREEN)
    h.paragraph_format.space_before = Pt(10 if size == 13 else 0)
    h.paragraph_format.space_after = Pt(4)

# Footer on every page
fp = sec.footer.paragraphs[0]
fp.text = 'Serenity Hills Life Center · SHLC Scribe Pilot · Internal training material · v1.0 December 2026'
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
fp.runs[0].font.size, fp.runs[0].font.color.rgb = Pt(8), RGBColor.from_string('475569')


def shade(cell, hex_):
    tcPr = cell._tc.get_or_add_tcPr()
    s = OxmlElement('w:shd'); s.set(qn('w:val'), 'clear'); s.set(qn('w:color'), 'auto'); s.set(qn('w:fill'), hex_)
    tcPr.append(s)


def borders(table, color='D9CEC0'):
    tblPr = table._tbl.tblPr
    b = OxmlElement('w:tblBorders')
    for edge in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'):
        e = OxmlElement(f'w:{edge}'); e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), '4'); e.set(qn('w:color'), color)
        b.append(e)
    tblPr.append(b)


def table(headers, rows, widths, head_fill=GREEN, font=9.5):
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t)
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]; shade(c, head_fill)
        r = c.paragraphs[0].add_run(h); r.bold = True; r.font.size = Pt(font); r.font.color.rgb = RGBColor(255, 255, 255)
    for ri, row in enumerate(rows):
        cells = t.add_row().cells
        for i, v in enumerate(row):
            p = cells[i].paragraphs[0]
            bold = isinstance(v, tuple)
            r = p.add_run(v[0] if bold else v); r.bold = bold; r.font.size = Pt(font)
            if ri % 2: shade(cells[i], CREAM)
    t.autofit = False
    grid = t._tbl.tblGrid
    for i, gc in enumerate(grid.findall(qn('w:gridCol'))):
        gc.set(qn('w:w'), str(int(widths[i] * 1440)))
    for row in t.rows:
        for i, w in enumerate(widths):
            row.cells[i].width = Inches(w)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t


def callout(text, fill='FDECEC', color=RED, bold_lead=None):
    t = doc.add_table(rows=1, cols=1); borders(t, color)
    c = t.rows[0].cells[0]; shade(c, fill)
    p = c.paragraphs[0]
    if bold_lead:
        r = p.add_run(bold_lead + ' '); r.bold = True; r.font.color.rgb = RGBColor.from_string(color); r.font.size = Pt(10)
    r = p.add_run(text); r.font.size = Pt(10)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def header(title, subtitle):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture(os.path.join(BRAND, 'wordmark.png'), width=Inches(1.7))
    h = doc.add_heading(title, 1); h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s = doc.add_paragraph(subtitle); s.alignment = WD_ALIGN_PARAGRAPH.CENTER
    s.runs[0].italic = True; s.runs[0].font.color.rgb = RGBColor.from_string(TEAL)


def bullets(items, size=10):
    for it in items:
        p = doc.add_paragraph(style='List Bullet')
        if isinstance(it, tuple):
            r = p.add_run(it[0]); r.bold = True; r.font.size = Pt(size)
            r = p.add_run(it[1]); r.font.size = Pt(size)
        else:
            p.add_run(it).font.size = Pt(size)
        p.paragraph_format.space_after = Pt(1)


def page_break():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def line(label, width=40):
    p = doc.add_paragraph(f'{label} ' + '_' * width); p.paragraph_format.space_after = Pt(8)


# ---------------- 1. Staff quick guide ----------------
header('SHLC Scribe: Staff Quick Guide', 'Record the session. Review the draft. Sign the note. You own every word.')
callout('Never record without consent. Never type a full name. Act on every risk flag before anything else. '
        'The AI drafts; you are responsible for what you sign.', bold_lead='The 4 rules:')
doc.add_heading('10 steps, every session', 2)
table(['#', 'Step', 'Check'], [
    ['1', 'Open Scribe → New session', 'Use your SHLC sign-in only'],
    ['2', 'Resident ID or initials, session type, date, start time', 'No full names. Ever.'],
    ['3', 'Payer and residential level of care', 'WV Medicaid residential: pick ASAM 3.1 / 3.5 / 3.7'],
    ['4', 'Copy the service plan goal and ICD-10 codes from the chart', 'Scribe never assigns a diagnosis'],
    ['5', 'Ask consent; tick the consent box', 'No consent → "Type notes instead"'],
    ['6', 'Start recording; phone face-up, screen on', 'Pause if someone without consent joins'],
    ['7', 'Stop and draft note; wait about a minute', 'Do not close the screen while uploading'],
    ['8', 'Risk flags first: follow safety protocol, tell supervisor', 'No flag does not mean no risk'],
    ['9', 'Fix times, codes, Z codes, ASAM; edit every section', 'Clear every red item on the checklist'],
    ['10', 'Tick the review statement → Save and sign; copy into the EHR', 'Sign the same shift'],
], [0.3, 3.6, 3.1])
doc.add_heading('Write it so the payer pays', 2)
table(['Instead of', 'Write'], [
    ['"Chatted about her week"', '"Peer specialist used shared lived experience to explore weekend triggers tied to Goal 2."'],
    ['"Doing good"', '"Resident engaged, identified 2 coping skills, rated craving 3/10 (down from 6). Progressing."'],
    ['"Provided coaching, modeling, and mentoring"', 'Name the activity and topic: "Modeled a refusal script for a peer offering pills; resident rehearsed it twice."'],
    ['"Continue services"', 'Medical necessity: diagnosis, functioning, stability (cravings, mood, risk), supports, and why this level of care is still needed.'],
], [2.3, 4.7])
doc.add_heading('Units and billing (WV Medicaid)', 2)
bullets([
    ('Residential: ', 'all session codes are bundled in the H2036 daily rate. Your minutes count toward the resident\'s weekly clinical hours.'),
    ('Outpatient/community: ', 'whole 15-minute units only. 22 minutes = 1 unit; 14 minutes = 0. No 8-minute rule.'),
    ('Group peer support: ', 'not covered by WV Medicaid outpatient. Scribe will block it.'),
    ('Mistake after signing? ', 'Add an addendum. Signed notes cannot be changed.'),
])
p = doc.add_paragraph(); r = p.add_run('Problems? Your supervisor first, then the Compliance Officer. Privacy concern or recording without consent: report immediately.')
r.bold = True; r.font.color.rgb = RGBColor.from_string(DARK); r.font.size = Pt(10)

# ---------------- 2. Supervisor checklist ----------------
page_break()
header('SHLC Scribe: Supervisor Checklist', 'Daily, weekly and monthly. Initial each box when done.')
doc.add_heading('Daily', 2)
table(['✓', 'Task', 'Where in Scribe', 'Standard'], [
    ['☐', 'Every risk flag has a documented response', 'Review → Risk flags', 'Same shift'],
    ['☐', 'Follow up on notes unsigned > 24 hours', 'Review → Unsigned', 'Signed by next shift'],
    ['☐', 'Spot-check 1 signed note against what you know of the session', 'Review → Signed, not reviewed', 'Comment, then Mark reviewed'],
], [0.3, 3.0, 2.0, 1.7])
doc.add_heading('Weekly (by Friday)', 2)
table(['✓', 'Task', 'Where in Scribe', 'Standard'], [
    ['☐', 'Every WV Medicaid residential resident meets the weekly clinical hours minimum', 'Weekly hours', '3.1: 9–19 · 3.5: 20 · 3.7: 22 hrs'],
    ['☐', 'Peer hours within the 25% cap; schedule clinical services for anyone below', 'Weekly hours', 'No resident "Below"'],
    ['☐', 'Weekly Service Plan Review Summary written and signed for each resident', 'New session → Weekly service plan review (team)', 'Individualized; team named with credentials'],
    ['☐', 'Review a sample of signed notes for payer wording and accuracy', 'Review → Signed, not reviewed', 'At least 5 per staff member'],
    ['☐', 'Coach staff on any boilerplate, vague wording or missed goals', 'In person', 'Document coaching'],
], [0.3, 3.0, 2.0, 1.7])
doc.add_heading('Monthly (Compliance Officer)', 2)
table(['✓', 'Task', 'Where', 'Standard'], [
    ['☐', 'Download and review the audit log', 'Admin → Download audit log', 'No unexplained views, discards or integrity alerts'],
    ['☐', 'Audit a 10% sample of notes for accuracy and claim readiness', 'Review → All', 'Use the Pilot Scorecard'],
    ['☐', 'Deactivate staff who have left', 'Admin → Staff', 'Same day as separation'],
    ['☐', 'Confirm backups are running and kept 5+ years', 'Azure portal', 'BMS Ch. 504.23'],
], [0.3, 3.0, 2.0, 1.7])
callout('Integrity alert on a signed note, a recording made without consent, or a full name in a note: stop, secure the record and notify the Compliance Officer the same day.',
        bold_lead='Escalate immediately:')
line('Supervisor', 30); line('Week of', 20)

# ---------------- 3. Training agenda + competency ----------------
page_break()
header('SHLC Scribe: Pilot Training Session', '75 minutes · 2–3 staff and 1 supervisor · role-play only, no real residents')
table(['Time', 'Topic', 'Method'], [
    ['10 min', 'Why Scribe; the 4 rules; HIPAA and 42 CFR Part 2 basics', 'Talk-through'],
    ['10 min', 'Consent: what to say, what to do if refused or someone joins', 'Demonstrate the script'],
    ['15 min', 'Walk-through: new session → record → draft → review → sign → copy to EHR', 'Live demo on a phone'],
    ['15 min', 'Payer wording, medical necessity (5 factors), units and residential bundling', 'Before/after examples'],
    ['15 min', 'Role-play: each staff records a mock session and signs a note', 'Hands-on, supervisor observes'],
    ['10 min', 'Competency check and SOP acknowledgment', 'Checklist below; sign the next page'],
], [0.8, 4.4, 1.8])
doc.add_heading('Consent script', 2)
callout('"I\'d like to record our session on this phone so I can write an accurate note. The recording is turned into text, '
        'used only to draft your note, and deleted. Only treatment staff see the note. You can say no or ask me to stop at any time, '
        'and it won\'t affect your care. Is that okay?"', fill=CREAM, color=GREEN, bold_lead='Say:')
doc.add_heading('Competency check (supervisor completes)', 2)
comp = ['Obtains and documents consent correctly; uses "Type notes instead" when refused',
        'Uses resident ID/initials only; no names in the note',
        'Selects the correct payer and level of care',
        'Responds to a risk flag per the SHLC safety protocol',
        'Edits the draft so it is accurate, individualized and tied to the plan goal',
        'Writes medical necessity covering all 5 factors',
        'Explains WV Medicaid whole-unit rule and residential bundling',
        'Clears the checklist, signs, copies to the EHR, and knows how to add an addendum']
rows = [[it, '☐', '☐'] for it in comp]
table(['Skill', 'Met', 'Retrain'], rows, [5.4, 0.8, 0.8])
table(['Staff name', 'Credentials', 'Result (Pass / Retrain)', 'Supervisor initials'], [['', '', '', ''] for _ in range(4)], [2.2, 1.4, 2.0, 1.4])

# ---------------- 4. SOP acknowledgment ----------------
page_break()
header('SHLC Scribe: SOP Acknowledgment', 'One per staff member. Original to the personnel file; copy to the Compliance Officer.')
doc.add_paragraph('I have received training on the SHLC Scribe AI Documentation SOP and understand that:')
ack = [
    'I will record a session only after the resident and everyone present agree, and I will stop if anyone withdraws consent.',
    'I will never enter a resident\'s full name or other unnecessary identifiers.',
    'The AI draft is a starting point. I am responsible for reviewing, correcting and signing every note, and my signature attests the note is accurate.',
    'I will document only what happened in the session and will not overstate symptoms, time or services to support billing.',
    'I will act on every risk flag according to the SHLC safety protocol and notify my supervisor.',
    'I will sign notes the same shift whenever possible, and correct signed notes only by addendum.',
    'I will use Scribe only on SHLC-approved devices with my own sign-in, and I will not share my sign-in.',
    'Resident records are protected by HIPAA and 42 CFR Part 2. Misuse may result in corrective action up to termination and may be reportable.',
    'I will report any privacy concern, recording without consent, or suspected error to my supervisor or the Compliance Officer immediately.',
]
for i, a in enumerate(ack, 1):
    p = doc.add_paragraph(f'{i}.  {a}'); p.paragraph_format.left_indent = Inches(0.2); p.paragraph_format.space_after = Pt(4)
doc.add_paragraph()
for lbl in ('Staff name (print)', 'Credentials', 'Staff signature', 'Date', 'Trainer / supervisor signature', 'Date'):
    line(lbl, 45)
p = doc.add_paragraph('Compliance Officer use: received ____ / ____ / ______   initials ______')
p.runs[0].font.size = Pt(9); p.runs[0].italic = True

out = os.path.join(HERE, 'SHLC Scribe Training Packet.docx')
doc.save(out)
print(out)
