"""Check optional desktop-file handoff without installing or launching anything."""
import configparser
from pathlib import Path
import xml.etree.ElementTree as ET


def check(root):
    app = 'io.github.XXTX_TOP.LetterDraft'
    mime = 'application/x-letter-assistant-draft'
    folder = root / 'integration'
    config = configparser.ConfigParser(interpolation=None, delimiters=('=',))
    config.optionxform = str
    config.read_string((folder / (app + '.desktop')).read_text(encoding='utf-8'))
    assert config.sections() == ['Desktop Entry'] and not config.defaults()
    entry = config['Desktop Entry']
    assert entry['Type'] == 'Application' and entry['Terminal'] == 'false'
    assert entry['TryExec'] == 'letter-dtk-editor'
    assert entry['Exec'] == 'letter-dtk-editor %f'
    assert entry['MimeType'] == mime + ';'
    assert entry['Icon'] == 'accessories-text-editor'
    assert entry['Name[zh_CN]'] == '工作联系函助手 · 草稿'
    ns = '{http://www.freedesktop.org/standards/shared-mime-info}'
    doc = ET.parse(folder / (app + '.xml')).getroot()
    assert doc.tag == ns + 'mime-info' and len(doc) == 1
    item = doc[0]
    assert item.tag == ns + 'mime-type' and item.attrib == {'type': mime}
    assert [(n.tag, n.attrib) for n in item if n.tag != ns + 'comment'] == [
        (ns + 'sub-class-of', {'type': 'application/json'}),
        (ns + 'glob', {'pattern': '*.ladraft', 'case-sensitive': 'true'})]
    source = (root / 'main.cpp').read_text(encoding='utf-8')
    assert f'app.setDesktopFileName(QStringLiteral("{app}"))' in source
    assert 'argc == 2' in source and 'window.openLocalDraft(initial)' in source
    assert 'path.endsWith(QStringLiteral(".ladraft"))' in source


if __name__ == '__main__':
    check(Path(__file__).resolve().parents[2] / 'packaging/linux/dtk/editor')
    print('PASS optional desktop ID, single local file launch and dedicated .ladraft MIME metadata')
