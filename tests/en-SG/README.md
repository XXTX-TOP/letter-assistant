# Singapore English correspondence pack

The pack is independent of LetterSG. It does not connect to an issuing service, verify a certificate, sign, dispatch, grant permissions or assert endorsement. Its blank templates have no logos, signatures, identities or government letterhead. The examples use an invented organisation, contact and address. Do not mail them.

## Scope and evidence

Checked on 29 December 2026 (local workstation date). Public pages can change. Check the issuing organisation’s own policy before using the templates.

- [LetterSG overview](https://guide.letters.gov.sg/) describes a separate service for eligible officers. [Creating Letter Templates](https://guide.letters.gov.sg/for-agency-users/creating-letter-templates) gives letters, notifications and certificates as layout examples. This pack implements original, editable variants, limiting certificates to participation. It does not copy their designs or require an agency account.
- [Singapore Government Design System content guidance](https://designsystem.tech.gov.sg/get-started/content) concerns digital content. We apply its UK spelling, active voice, sentence case and day–month–year style to the examples and controls. Use en-SG for locale and en-GB for Word proofing. The editor never silently rewrites names or free text.
- [SingPost Mail Quality Guide, pp. 17–18](https://www.singpost.com/sites/default/files/2021-10/MailQualityGuide_V202012_RGB_%2024Dec20.pdf#page=17) describes standard postal addresses. The domestic letter requires a street and six digits, with Singapore on the final line before the code. This is a format check, not delivery verification. It does not apply to the other two layouts.
- [MCCY regulatory summary, State Crest](https://www.mccy.gov.sg/about-us/news-and-resources/press-statements/2023/jul/-/media/AE6929BF26944F0FB180EBF266DEF933.ashx#page=2) describes restricted uses and exceptions. No crest or facsimile is supplied. This reference is a summary, not a case-specific legal determination.
- A4, 22 mm margins, 12 pt body, 1.3 spacing, teal headings and font preferences are product defaults. The cited guides do not establish those dimensions as a universal government standard. Check actual fonts and wrapping on the target host. No fonts are distributed.

## Integration

Register locale en-SG only once. Load src/regions/en-SG/index.js before editor.js, then editor.css. Use letterEnSG.templates, schema(kind), compose(kind,values), docx(kind,values,packParts,font). Mount with mountEnSG(root,{packParts,save,print}) on a dedicated panel. Supply the existing makeDocx result’s packParts, an async save(Blob,filename) adapter and a print(article) adapter that isolates the article and sets A4 with 22 mm margins. Missing adapters disable export with a message. Standalone browser printing may need browser headers and footers turned off. The preview is reflowable and does not claim exact pagination. Read snapshot() before unmounting. Persist drafts under locale plus kind in the host. Template switching retains the fields only while mounted. There is no global registration or workflow change in this patch.

## Reproduce from the repository root

Use an empty output directory. Node 18+ builds a self-contained interactive page with no remote libraries. The optional verification commands need LibreOffice, Python with PyMuPDF, and for the browser smoke check the existing playwright-core and an isolated headless shell. Missing dependencies do not count as passes.

```sh
set -eu
out=$(mktemp -d)
node tests/en-SG/build.cjs "$out/en-SG.html"
node tests/en-SG/samples.cjs "$out"
profile=$(python3 -c 'import pathlib,sys;print(pathlib.Path(sys.argv[1]).resolve().as_uri())' "$out/profile")
"${SOFFICE:-soffice}" "-env:UserInstallation=$profile" --headless --norestore --convert-to pdf --outdir "$out" "$out"/{letter,notification,certificate,long}.docx
CHROMIUM="${CHROMIUM:?headless shell needed}" node tests/en-SG/ui.cjs "$out"
python3 tests/en-SG/check.py "$out"
```

Use Bash for the file list. The browser probe checks real controls offline, saves only the synthetic page, simulates unavailable font measurement and adapters, and exports the edited letter via print CSS without opening a system dialogue. The read-back checks XML paragraphs, PDF text after whitespace normalisation, paper size, visible word bounds, correct page counts, leading zeros, and the closing group. The probe reports actual PDF fonts separately. The long letter tests wrapping and continuation with punctuation and accented Latin characters. Other scripts, native system print panels, actual Microsoft Word/WPS and the cross-system font matrix still need host validation.
