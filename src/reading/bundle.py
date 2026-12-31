"""Ship trusted optional tools in inert templates, like the editor and Home."""
from pathlib import Path


def embed(html: str, src: Path) -> str:
    # Only this fixed list of project sources is packaged. The UI imports
    # these nodes without text interpretation, code generation or HTTP.
    groups = (
        ('letterFormatSource letterFormatDetect', 'smart-format', 'source detect'),
        ('letterSmartFormat letterFormatDialog letterStyles letterProfiles letterPageCopy letterAcademicLibrary', 'smart-format',
         'plan engine dialog reading/page-copy reading/styles reading/academic-library reading/profiles'),
        ('letterBatchWorkbook', 'batch', 'sheet-writer'),
        ('letterBatchUI letterBatchCatalog letterBatchFlow', 'batch',
         'sheet-reader catalog resident dispatch reports assessment interview contract '
         'samples-forms samples-resident samples-special records custom-diff render ledger pipeline labels dialog'),
        ('letterBatchPreset', 'batch', 'preset'),
        ('letterBatchExternalAudit', 'batch', 'external-audit'),
        ('letterBatchRegional', 'batch', 'regional'),
        ('letterBatchMapping', 'batch', 'mapping'),
        ('letterTabs', 'reading', 'tabs'),
        ('letterOutline', 'reading', 'outline'),
        ('letterWordBatch', 'reading', 'word-batch'),
        ('letterClean letterChecks letterQuoteReview', 'reading', 'clean checks quotes'),
        ('letterLatinCopy', 'reading', 'latin-copy'),
        ('letterTableCopy', 'reading', 'table-copy'),
        ('letterQuoteCopy', 'reading', 'quote-copy'),
        ('letterGridCopy', 'reading', 'grid-copy'),
        ('letterFooterCopy', 'reading', 'footer-copy'),
        ('letterFormatHome letterWritingTools', 'reading', 'tools'),
        ('letterAcademicSupplement letterAcademicYunnan letterAcademicNefu', 'reading',
         'academic-supplement academic-yunnan academic-nefu'),
        ('letterWorkbenchLabels', 'reading', 'i18n'),
    )
    token = '/*LETTER_TOOL_GROUPS*/'
    modules = '%%READING_MODULES%%'
    if html.count(token) != 1 or html.count(modules) != 1:
        raise ValueError('Missing workbench registration')
    code, payload = [], []
    seen = set()
    for i, (public, folder, parts) in enumerate(groups):
        names = public.split()
        if seen.intersection(names):
            raise ValueError('Repeated document tool')
        seen.update(names)
        tag = f'laToolModule{i}'
        code.append(f" register('{public}','{tag}');")
        payload.append(f'<template id="{tag}"><script>\n;(()=>{{\n "use strict";')
        for name in parts.split():
            path = src / ((name if '/' in name else folder + '/' + name) + '.js')
            source = path.read_text(encoding='utf-8')
            if any(part in source.lower() for part in ('</script', '</template', '<!--')) or token in source:
                raise ValueError(f'Unsafe delimiter in {name}')
            payload.extend((source, ';'))
        if 'letterFormatDialog' in names:
            payload.append('globalThis.letterFormatDialog=letterFormatDialog;')
        payload.append('})();\n</script></template>')
    return html.replace(token, '\n'.join(code)).replace(modules, '\n'.join(payload))
