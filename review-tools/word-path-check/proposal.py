"""Render a patch to stdout without ever creating a workflow. Takes no inputs."""
import difflib
import hashlib
from pathlib import Path
import sys
import subprocess

ROOT = Path(__file__).resolve().parent
WORKFLOW = '.github/workflows/cloud.yml'
GUARD = 'script/check_word_pages.py'
BASE = '9da86b561cf80c822c66a35523dc911bf845fef82d0ae361d260326867adec37'

OLD = '''          cd published
          test -z "$(git ls-files | grep -vE '^([.]nojekyll|word/)' || :)"
          test -z "$(find word -type l -print -quit)"
          rsync -a --delete "$RUNNER_TEMP/public/word/" word/
          git add -A -- word
'''
NEW = '''          [[ -d published && ! -L published ]]
          cd published
          guard=(python3 -IB ../script/check_word_pages.py "$RUNNER_TEMP/public")
          plan=$("${guard[@]}" before)
          rsync -ac --delete "$RUNNER_TEMP/public/word/" word/
          git add -A -- word/
          "${guard[@]}" staged "$plan"
'''


def content():
    data = subprocess.check_output(['git','--no-replace-objects','-C',ROOT,'show','3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9:'+WORKFLOW])
    text = data.decode()
    if hashlib.sha256(data).hexdigest() != BASE or text.count(OLD) != 1:
        raise ValueError('unreviewed base')
    return text, text.replace(OLD, NEW)


def patch():
    text, proposal = content()
    old, new = 'a/'+WORKFLOW, 'b/'+WORKFLOW
    change = ''.join(difflib.unified_diff(text.splitlines(True), proposal.splitlines(True), old, new))
    header = f'diff --git a/{GUARD} b/{GUARD}\nnew file mode 100644\n'
    source = (ROOT/'check_word_pages.py').read_text(encoding='utf-8')
    helper = ''.join(difflib.unified_diff([], source.splitlines(True), '/dev/null', 'b/'+GUARD))
    return f'diff --git {old} {new}\n'+change+header+helper


if __name__ == '__main__':
    sys.stdout.write(patch())
