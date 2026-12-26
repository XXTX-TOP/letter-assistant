"""Check the native single-file entry and independent new-letter action offline."""
import configparser
from pathlib import Path
import xml.etree.ElementTree as ET


def check(root):
    app = 'io.github.XXTX_TOP.LetterDraft'
    types = [('.xml', 'application/x-letter-assistant-draft', '*.ladraft'),
             ('.letter.xml', 'application/x-letter-assistant-letter', '*.laletter')]
    folder = root / 'integration'
    config = configparser.ConfigParser(interpolation=None, delimiters=('=',))
    config.optionxform = str
    config.read_string((folder / (app + '.desktop')).read_text(encoding='utf-8'))
    assert config.sections() == ['Desktop Entry', 'Desktop Action NewLetter'] and not config.defaults()
    entry = config['Desktop Entry']
    assert entry['Type'] == 'Application' and entry['Terminal'] == 'false'
    assert entry['TryExec'] == 'letter-dtk-editor'
    assert entry['Exec'] == 'letter-dtk-editor %f'
    assert entry['MimeType'] == ''.join(mime+';' for _, mime, _ in types)
    assert entry['Icon'] == 'accessories-text-editor'
    assert entry['Name[zh_CN]'] == '工作联系函助手（DTK 原生预览版）'
    assert '工作联系函' in entry['Comment[zh_CN]']
    assert entry['Actions'] == 'NewLetter;'
    action = config['Desktop Action NewLetter']
    assert action['Name[zh_CN]'] == '新建工作联系函'
    assert action['Exec'] == 'letter-dtk-editor --letter'
    ns = '{http://www.freedesktop.org/standards/shared-mime-info}'
    for suffix, mime, glob in types:
        doc = ET.parse(folder / (app + suffix)).getroot()
        assert doc.tag == ns + 'mime-info' and len(doc) == 1
        item = doc[0]
        assert item.tag == ns + 'mime-type' and item.attrib == {'type': mime}
        rules = [(ns + 'glob', {'pattern': glob, 'case-sensitive': 'true'})]
        if suffix == '.xml':
            rules.insert(0, (ns + 'sub-class-of', {'type': 'application/json'}))
        assert [(n.tag, n.attrib) for n in item if n.tag != ns + 'comment'] == rules

    source = (root / 'main.cpp').read_text(encoding='utf-8')
    assert f'app.setDesktopFileName(QStringLiteral("{app}"))' in source
    assert "argc == 2 && argv[1][0] == '/'" in source and 'window.openLocalDraft(initial)' in source
    assert 'path.endsWith(QStringLiteral(".ladraft"))' in source
    assert 'std::strcmp(argv[1], "--letter") == 0' in source
    assert 'ContactLetter::accepts(path)' in source and 'ContactLetter::launch(initial)' in source
    assert 'path.endsWith(QStringLiteral(".laletter"))' in (root / 'letter-form.h').read_text(encoding='utf-8')


if __name__ == '__main__':
    check(Path(__file__).resolve().parents[2] / 'packaging/linux/dtk/editor')
    print('PASS single local file, .ladraft / .laletter MIME and NewLetter action')
