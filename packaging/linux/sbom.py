"""CycloneDX inventory of the preview's direct inputs and Debian requirements."""
from runtime import PLATFORMS, digest, url_for

# The two fonts are derivatives. Do not assign their upstream versions to them.
VENDORED = [
    ('fflate', '0.8.4', 'src/vendor/inflate.js', 'src/vendor/fflate-LICENSE.txt', 'MIT'),
    ('js-sha256', '1.1.0', 'src/vendor/sha256.min.js', 'src/vendor/sha256-LICENSE.txt', 'MIT'),
    ('harfbuzzjs', '1.6.4', 'src/vendor/harfbuzz-subset.wasm', 'src/vendor/harfbuzzjs-LICENSE.txt', 'MIT'),
    ('Letter Fang', '', 'fonts/LetterFang.ttf', 'fonts/Zhuque-OFL.txt', 'OFL-1.1'),
    ('Letter Song', '', 'fonts/Song.ttf', 'fonts/Noto-OFL.txt', 'OFL-1.1'),
    ('THUOCL-derived-terms', 'a30ce79d895d01ab5132a5c74c29703ff7efb4cc', 'data/general-office-lexicon/catalog.json', 'data/general-office-lexicon/LICENSE-THUOCL.txt', 'MIT'),
    ('Standards-derived-terms', '4c264df48ed5f2164f0acdbb57ba68e1895669e7', 'data/general-office-lexicon/catalog.json', 'data/general-office-lexicon/LICENSE-Standards.txt', 'MIT'),
]


def props(**values):
    return [{'name':'letter:'+k, 'value':v} for k,v in values.items()]


def hashes(file):
    return [{'alg':'SHA-256','content':digest(file)}]


def inventory(root, install, meta, depends, name):
    app = {'type':'application', 'name':name, 'version':meta['version'], 'bom-ref':'preview',
           'licenses':[{'license':{'name':'工作联系函助手非商业使用与插件开发许可 1.0'}}],
           'properties':props(commit=meta['commit'], arch=meta['arch'], editorSHA256=meta['editor'])}
    runtime = {'type':'framework','name':'Electron','version':meta['runtime'],'bom-ref':'electron',
               'hashes':hashes(install/'electron'), 'licenses':[{'license':{'id':'MIT'}}],
               'properties':props(upstream=url_for(meta['arch']), zipSHA256=PLATFORMS[meta['arch']][3],
                                  chromiumNoticesSHA256=digest(install/'LICENSES.chromium.html'),
                                  licenseSHA256=digest(install/'LICENSE'))}
    components = [runtime]
    for key, version, file, notice, license_id in VENDORED:
        entry = {'type':'file' if file.startswith(('fonts/','data/')) else 'library', 'name':key, 'bom-ref':key,
                 'hashes':hashes(root/file), 'licenses':[{'license':{'id':license_id}}],
                 'properties':props(source=file, notice=notice, licenseSHA256=digest(root/notice))}
        if version:
            entry['version'] = version
        components.append(entry)
    components.append({'type':'library','name':'HarfBuzz','bom-ref':'harfbuzz',
                       'version':'35f656a1a2bab548ea7f54a6dd3fba2b09680d14',
                       'licenses':[{'license':{'name':'HarfBuzz Old MIT and bundled notices'}}],
                       'properties':props(notice='src/vendor/harfbuzz-LICENSE.txt',
                                          licenseSHA256=digest(root/'src/vendor/harfbuzz-LICENSE.txt'))})
    components.append({'type':'file','name':'brand.png','bom-ref':'icon',
                       'hashes':hashes(install/'resources/app/icon.png'),
                       'properties':props(source='packaging/brand.png',
                                          sourceCommit='16f1be21bdeec481abfb27aa2360c1687bc6d50d',
                                          notice='LICENSE',licenseSHA256=digest(root/'LICENSE'),
                                          rights='application icon only; no separate trademark rights')})
    # Host libraries vary with the target distribution. Never attribute the
    # builder's installed versions or licenses to an offline destination.
    for requirement in depends.split(', '):
        package = requirement.split()[0]
        components.append({'type':'library','bom-ref':'deb:'+package,'name':package,
                           'properties':props(providedBy='host', requirement=requirement)})
    return {'bomFormat':'CycloneDX','specVersion':'1.5','version':1,'metadata':{'component':app},
            'components':components,
            'dependencies':[{'ref':'preview','dependsOn':[c['bom-ref'] for c in components if c['bom-ref']!='harfbuzz']},
                            {'ref':'harfbuzzjs','dependsOn':['harfbuzz']}]}
