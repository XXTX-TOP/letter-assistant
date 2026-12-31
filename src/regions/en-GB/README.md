# United Kingdom · English (UK) · en-GB

Standalone regional editor for public-service correspondence. It does not issue official documents or determine rights. Use for enquiries, service changes and administrative decisions. The example service, postcodes and contacts are fictitious. No official stationery, logos, signatures or seals are supplied. An issuing organisation must approve its own content, authorisation, review rights, deadlines, postal layout and alternative formats. Do not send the examples.

## Scope and source check

Official guidance reviewed for this implementation at main 62ea83df. Check current service policy before use.

- [GOV.UK Service Manual](https://www.gov.uk/service-manual/design/writing-effective-letters) gives general recommendations. The subject and opening paragraph convey the result or change. Action, contact and a usable reference are explicit.
- [Home Office letter pattern](https://design.homeoffice.gov.uk/design-system/patterns/send-users/letter) is an agency design example. We use its plain language, reference guidance, sender identification, next steps and page numbering ideas. The single-column address block here favours reading order. No agency branding or specific envelope placement is implied.
- [DfT Word guidance](https://www.gov.uk/government/publications/how-to-produce-accessible-documents-for-the-department-for-transport/use-ms-word-to-create-an-accessible-document), updated 20 February 2025, addresses reports commissioned by DfT. The heading hierarchy and Word styles inform our defaults. A tagged PDF alone does not certify accessibility.
- [GOV.UK style guide](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/style-guides/a-to-z-style-guide/) informs UK spelling and dates. [Post Office addressing guidance](https://www.postoffice.co.uk/mail/how-to-address-mail) informs the separate town and postcode lines. The program does not verify deliverability.

A4 portrait, margins of 20 mm vertically and 22 mm horizontally, 12 pt minimum, left alignment, 1.2 line spacing and named salutations are product choices. They are not a statutory UK-wide letter template. The reference instruction and review section are required by this editor for relevant types. Enter verified wording yourself. Do not invent appeal rights or deadlines. User-entered prose is never automatically translated.

## Local editor

Run from the repository root with Node 20 or newer and a fresh output name.

    node src/regions/en-GB/build.cjs UK-letters.html

Open that single HTML file offline. Select the letter type. Either fill the form or select the fictional example before editing. English and Simplified Chinese interface labels are independent from letter language. Drafts are isolated by type for the lifetime of this page only. Save Word to keep an editable document. For PDF choose Print / Save PDF, use A4, disable the browser's own headers and footers and confirm pagination. Print support and margin counters vary by browser. The raw index.html omits the assembled Word engine.

## Shared layer hand-off

- Region GB, document locale en-GB, direction ltr. Register reply, notice and decision under this locale only. This patch does not change the shared template registry.
- Load letters.js as a classic script (letterGB) or require it from Node. templates[kind].title gives the two labels. fields(kind) returns ordered triples of key, English label and Chinese label. create(kind) returns an empty draft with a local calendar date. Use separate per-document state in the shared editor. Keep date in YYYY-MM-DD.
- blocks(draft,true) is for draft preview. blocks(draft) validates for export. styles entries hold size in points, space before, space after, bold, keep with next and optional zero-based outline level. parts(draft,font) returns OOXML entries for the existing writeLetter.packParts. Select a font via fontFor(installedFamilyNames). Prefer Arial, then Liberation Sans, Noto Sans, DejaVu Sans. The DOCX embeds no fonts. The receiving device may substitute missing fonts. No shared storage, file permissions, network calls or download receipts are added.
- The included page is an independent selection and export surface. Integrators should use the host's file saving and print paths and only record success on actual save. The shared language layer can map named fields rather than scraping UI strings.

## Focused checks

Use fresh output directories. The browser test needs playwright-core and a previously installed Chromium via CHROMIUM_PATH. PDF reading requires PyMuPDF. Word rendering requires LibreOffice headless with a private profile. In a Linux test environment lacking Arial, supply the same available family as the browser, for example 'Liberation Sans', as the second argument to sample.cjs.

    node tests/regions/en-GB/sample.cjs samples Arial
    soffice -env:UserInstallation=file://"$PWD"/gb-test-profile --headless --norestore --convert-to 'pdf:writer_pdf_Export:{"UseTaggedPDF":{"type":"boolean","value":"true"}}' --outdir samples samples/*.docx
    python3 tests/regions/en-GB/readback.py samples
    node tests/regions/en-GB/editor.cjs printed
    python3 tests/regions/en-GB/readback.py samples printed

Checks compare text order and punctuation against source blocks, verify named headings, language, minimum sizes, page dimensions, counters, last-page closing, font selection and page bounds. Use the screen reader and target applications for final checks. Do not infer visual parity or PDF/UA conformance from text extraction.
