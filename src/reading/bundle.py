"""Keep optional document tools as cold functions inside the original editor script."""
from pathlib import Path


def embed(html: str, src: Path) -> str:
    # The values are static source names, never document, user or network data.
    # No code generation in the browser and no second script or HTTP origin.
    groups = (
        ('letterFormatSource letterFormatDetect', 'smart-format', 'source detect'),
        ('letterSmartFormat letterFormatDialog letterStyles letterProfiles letterPageCopy', 'smart-format',
         'plan engine dialog reading/page-copy reading/styles reading/profiles'),
        ('letterBatchWorkbook', 'batch', 'sheet-writer'),
        ('letterBatchUI letterBatchCatalog letterBatchFlow', 'batch',
         'sheet-reader catalog resident dispatch reports assessment interview contract '
         'samples-forms samples-resident samples-special records render ledger pipeline labels dialog'),
        ('letterTabs', 'reading', 'tabs'),
        ('letterOutline', 'reading', 'outline'),
        ('letterWordBatch', 'reading', 'word-batch'),
        ('letterClean letterChecks', 'reading', 'clean checks'),
    )
    token = '/*LETTER_TOOL_GROUPS*/'
    if html.count(token) != 1:
        raise ValueError('Missing workbench registration')
    code = []
    seen = set()
    for public, folder, parts in groups:
        names = public.split()
        if seen.intersection(names):
            raise ValueError('Repeated document tool')
        seen.update(names)
        code.append(" register('" + public + "',function(){")
        for name in parts.split():
            path = src / ((name if '/' in name else folder + '/' + name) + '.js')
            source = path.read_text(encoding='utf-8')
            if '</script' in source.lower() or token in source:
                raise ValueError(f'Unsafe delimiter in {name}')
            code.extend((source, ';'))
        if 'letterFormatDialog' in names:
            code.append('globalThis.letterFormatDialog=letterFormatDialog;')
        code.append(' });')
    return html.replace(token, '\n'.join(code))
