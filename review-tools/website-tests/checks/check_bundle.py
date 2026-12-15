"""Inspect a local Git bundle and simulate undo only inside a disposable bare Git repository."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from check_site import check, require, SOURCE, TARGET, WORD

ARCHIVE = '1eb129a6549718c8ca1a24eaca3471fa183e7c0ada95ac3df628c4e403075b03'

def run(original,bundle):
    require(original.is_dir() and bundle.is_file(),'local source and review bundle required')
    require(sha256(bundle.read_bytes()).hexdigest()==ARCHIVE,'bundle digest mismatch')
    with TemporaryDirectory(prefix='la07-check-') as directory:
        env={k:v for k,v in os.environ.items() if not k.startswith('GIT_')}
        env.update(GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL=os.devnull,
                   GIT_TERMINAL_PROMPT='0',GIT_ALLOW_PROTOCOL='file',
                   GIT_INDEX_FILE=str(Path(directory)/'test-only.index'))
        def git(*args,payload=None):
            return subprocess.run(['git','-C',directory,*args],env=env,check=True,
                                  input=payload,stdout=subprocess.PIPE,stderr=subprocess.PIPE).stdout
        def oid(name):
            return git('rev-parse','--verify',name).decode().strip()
        git('init','--quiet','--bare')
        git('fetch','--quiet','--no-tags','--update-shallow',str(original.resolve()),SOURCE+':refs/heads/approved-base')
        require(oid('refs/heads/approved-base')==SOURCE,'wrong prerequisite')
        git('bundle','verify',str(bundle.resolve()))
        git('fetch','--quiet','--no-tags',str(bundle.resolve()),'refs/heads/review/site-beta7:refs/heads/candidate')
        require(oid('refs/heads/candidate')==TARGET,'unexpected tip')
        checked=check(directory,SOURCE,TARGET,'initial')
        git('diff','--check',SOURCE,TARGET)
        patch=git('diff','--binary','--no-ext-diff','--no-textconv',SOURCE,TARGET)
        git('read-tree',TARGET)
        git('apply','--cached','--reverse','--check',payload=patch)
        git('apply','--cached','--reverse',payload=patch)
        tree=git('write-tree').decode().strip()
        require(tree==oid(SOURCE+'^{tree}') and oid(tree+':word')==WORD,'simulated rollback mismatch')
        summary={'bundleSHA256':ARCHIVE,'base':SOURCE,'candidate':TARGET,'candidateTree':checked['siteTree'],
                 'simulatedReversalTree':tree,'expectedBaseTree':oid(SOURCE+'^{tree}'),
                 'wordTreeBeforeAndAfter':WORD, 'prerequisiteMatched':True, 'reverseInTemporaryIndex':'pass',
                 'remoteMutation':False,'originalWorkingTreeWritten':False}
        # A later synthetic Word revision is represented by one placeholder blob
        # in the temporary Git index, never by edits to a live Word checkout.
        git('read-tree',TARGET)
        fake=git('hash-object','-w','--stdin',payload=b'{"version":"example-only"}\n').decode().strip()
        git('update-index','--add','--cacheinfo','100644,'+fake+',word/version.json')
        additive=git('write-tree').decode().strip()
        git('apply','--cached','--reverse',payload=patch)
        restored=git('write-tree').decode().strip()
        require(oid(restored+':word')==oid(additive+':word') and oid(restored+':word/version.json')==fake,
                'subsequent Word change was lost')
        require(git('diff','--name-only',SOURCE,restored)==b'word/version.json\n','unexpected rollback result')
        summary.update(subsequentSyntheticWordChangeKept=True)
        return summary

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('bundle',type=Path)
    args=parser.parse_args()
    print(json.dumps(run(args.source,args.bundle),indent=2))
