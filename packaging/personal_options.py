"""Assemble the private preview's standalone preference script. No user data."""
from pathlib import Path
import sys


def bundled_options():
    here = Path(__file__).resolve().parent
    template = (here / 'personal-options.js').read_bytes()
    marker = b'/* PERSONAL_LEARNING_FACTORY */'
    if template.count(marker) != 1:
        raise ValueError('Expected one preferences factory')
    # Use the same public IDs and validated storage as the editor. The modules
    # take their DOM-free path only when Settings opens before the first edit.
    core = [(here.parent / 'src' / name).read_bytes() for name in
            ('professional-word-candidates.js', 'adaptive-completion.js')]
    factory = b'\n'.join([b'const document=undefined,module=undefined;', *core,
                           b'return {key:letterAdaptiveCompletion.KEY,',
                           b' prefs:letterAdaptiveCompletion.createPreferences(',
                           b' letterProfessionalWordCandidates.learningIds,storage)};'])
    return template.replace(marker, factory)


if __name__ == '__main__':
    sys.stdout.buffer.write(bundled_options())
