"""Static checks on the generated add-in XML, without activating Office or running the site packager."""
import argparse
import hashlib
import json
import sys
from copy import deepcopy
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from office import package, ribbon

APP = '{http://schemas.microsoft.com/office/appforoffice/1.1}'
BT = '{http://schemas.microsoft.com/office/officeappbasictypes/1.0}'
VER = '{http://schemas.microsoft.com/office/taskpaneappversionoverrides}'
DEFAULT = 'zh-CN'
TAGS = ('zh-HK', 'zh-MO', 'zh-TW', 'en-GB', 'en-US', 'en-SG', 'pt-MO')
GROUPS = {'Images': ('Image', 2048), 'Urls': ('Url', 2048), 'ShortStrings': ('String', 125),
          'LongStrings': ('String', 250)}
SLOTS = {'Image': 'Images', 'Runtime': 'Urls', 'FunctionFile': 'Urls',
         'Label': 'ShortStrings', 'Title': 'ShortStrings', 'Description': 'LongStrings'}


def check(value, reason):
    if not value:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read(raw):
    check(b'<!DOCTYPE' not in raw and b'<!ENTITY' not in raw and b'%%' not in raw, 'unresolved input')
    return ET.fromstring(raw)


def normalized(node):
    # Ignore only translated children. Changing command IDs, targets or default strings must fail.
    return (node.tag, sorted(node.attrib.items()), (node.text or '').strip(),
            [normalized(n) for n in node if n.tag not in {APP+'Override', BT+'Override'}])


def resources(root, localized=True):
    check(root.tag == APP+'OfficeApp' and root.findtext(APP+'DefaultLocale') == DEFAULT, 'default locale')
    check(root.findtext(APP+'Permissions') == 'ReadWriteDocument', 'permissions')
    ids = [e.get('id') for e in root.iter() if 'id' in e.attrib]
    check(len(ids) == len(set(ids)) and all(0 < len(key) <= 32 for key in ids), 'duplicate or invalid id')
    store = root.find(VER+'VersionOverrides/'+VER+'Resources')
    check(store is not None, 'no command resources')
    strings, types, consumed = {}, {}, set()
    for group, (element, limit) in GROUPS.items():
        nodes = store.findall(BT+group+'/'+BT+element)
        check(nodes, 'no '+group)
        for item in nodes:
            key = item.get('id')
            check(key and key not in types, 'invalid '+group)
            types[key] = group
            if element == 'String':
                strings[key] = (item, limit, BT)
            else:
                url = item.get('DefaultValue', '')
                check(url.startswith('https://') and len(url) <= limit and not len(item), 'unexpected URL '+key)
    for key in ('DisplayName', 'Description'):
        nodes = root.findall(APP+key)
        check(len(nodes) == 1 and key not in strings, 'missing '+key)
        strings[key] = (nodes[0], 125 if key == 'DisplayName' else 250, APP)
    refs = []
    for item in root.iter():
        if 'resid' not in item.attrib:
            continue
        key, kind = item.get('resid'), item.tag.split('}')[-1]
        check(key in types and types[key] == SLOTS.get(kind), 'wrong reference '+key)
        refs.append(key)
    check(set(refs) == set(types), 'orphan resources')
    cmds = [f.text for f in root.iter(VER+'FunctionName')]
    check(len(cmds) == len(set(cmds)) and set(cmds) == set(ribbon.COMMANDS), 'command dispatch')
    matrix = {}
    for key, (item, limit, namespace) in strings.items():
        row = {DEFAULT: item.get('DefaultValue')}
        for child in item:
            check(child.tag == namespace+'Override' and set(child.attrib) == {'Locale', 'Value'}
                  and not len(child) and not (child.text or '').strip(),
                  'invalid override '+key)
            tag = child.get('Locale')
            check(tag in TAGS and tag not in row, 'duplicate or unexpected language '+key)
            row[tag] = child.get('Value')
            consumed.add(child)
        for tag, value in row.items():
            check(value and value.strip() == value and '\ufffd' not in value and
                  len(value.encode('utf-16-le')) // 2 <= limit, 'invalid string '+key+'/'+tag)
        if localized:
            check(set(row) == {DEFAULT, *TAGS}, 'missing localization '+key)
        matrix[key] = row
    check(sum(n.tag.endswith('}Override') for n in root.iter()) == len(consumed), 'unscoped override')
    check(matrix['Tab.Label'] == matrix['DisplayName'], 'tab and name disagree')
    return matrix, {'defaultLocale': DEFAULT, 'version': root.findtext(APP+'Version'), 'ids': len(ids),
                    'resources': len(types), 'references': len(refs), 'commands': len(cmds),
                    'short': sum(g == 'ShortStrings' for g in types.values()),
                    'long': sum(g == 'LongStrings' for g in types.values()),
                    'rows': len(matrix), 'overrides': len(consumed)}


def compare(root, original, matrix):
    rows, report = resources(root)
    check(normalized(root) == normalized(original), 'a non-localization change was detected')
    if matrix is not None:
        check(rows == matrix, 'different from the reviewed translation matrix')
    return rows, report


def negatives(root, original, matrix):
    tests = {}
    def reject(case, change):
        sample = deepcopy(root)
        change(sample)
        try:
            compare(sample, original, matrix)
        except ValueError as err:
            tests[case] = str(err)
        else:
            raise AssertionError('undetected '+case)
    def tab(node):
        return node.find('.//'+BT+'String[@id="Tab.Label"]')
    def cut(node):
        tab(node).remove(tab(node)[0])
    reject('absentOverride', cut)
    reject('blankHint', lambda n: n.find('.//'+BT+'String[@id="Tip.layout"]')[0].set('Value', ' '))
    reject('duplicateLocale', lambda n: tab(n).append(deepcopy(tab(n)[0])))
    reject('wrongNamespace', lambda n: setattr(n.find(APP+'DisplayName')[0], 'tag', BT+'Override'))
    reject('nestedElement', lambda n: ET.SubElement(tab(n)[0], BT+'String'))
    reject('missingDefaultName', lambda n: n.find(APP+'DisplayName').attrib.pop('DefaultValue'))
    reject('hostLanguageAsDefault', lambda n: setattr(n.find(APP+'DefaultLocale'), 'text', 'en-US'))
    reject('missingId', lambda n: n.find('.//'+VER+'Label').set('resid', 'missing'))
    reject('wrongResourceType', lambda n: n.find('.//'+VER+'Title').set('resid', 'Tip.layout'))
    reject('swappedLabel', lambda n: n.find('.//'+VER+'Label').set('resid', 'Label.edit'))
    reject('duplicateId', lambda n: tab(n).set('id', 'Label.edit'))
    reject('oversize', lambda n: tab(n)[0].set('Value', 'x'*126))
    reject('longName', lambda n: n.find(APP+'DisplayName')[0].set('Value', '𠮷' * 63))
    reject('longTip', lambda n: n.find('.//'+BT+'String[@id="Tip.layout"]')[0].set('Value', 'x'*251))
    reject('changedCommand', lambda n: setattr(n.find('.//'+VER+'FunctionName'), 'text', 'wrong'))
    reject('changedURL', lambda n: n.find('.//'+BT+'Url').set('DefaultValue', 'https://example.invalid/'))
    if matrix:
        reject('swappedTranslation', lambda n: n.find('.//'+BT+'String[@id="Label.edit"]')[0].set('Value', '新建'))
    return tests


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--candidate', type=Path, help='XML produced by the candidate generator')
    cli.add_argument('--reference', type=Path, help='Original default-only manifest for comparison')
    cli.add_argument('--matrix', type=Path, help='Independent expected translations, keyed by resource id')
    cli.add_argument('--out', type=Path, help='Write a fixture for the offline JS test')
    args = cli.parse_args()
    generated = package.manifest(package.DEFAULT)
    ref = args.reference.read_bytes() if args.reference else package.base_manifest(package.DEFAULT)
    raw = args.candidate.read_bytes() if args.candidate else generated
    baseline, candidate = read(ref), read(raw)
    expected = json.loads(args.matrix.read_text(encoding='utf-8')) if args.matrix else None
    initial, status = resources(baseline, localized=False)
    report = {'baseline': {**status, 'sha256': sha(ref)}, 'candidateHash': sha(raw),
              'sourceGeneratorHash': sha(generated), 'mode': 'static XML, no Office host'}
    if not status['overrides']:
        report['baseline']['localization'] = 'DEFAULT_ONLY'
    try:
        rows, stats = compare(candidate, baseline, expected)
    except ValueError as exc:
        report.update(status='FAIL', error=str(exc))
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 1
    # This is a static lookup, not the language negotiation of a particular Word build.
    fallback = {key: row.get('fr-CA', row[DEFAULT]) for key, row in rows.items()}
    check(all(v == initial[k][DEFAULT] for k, v in fallback.items()), 'unexpected fallback')
    # Loss of one override must fall back only for its resource. A release still requires full coverage.
    partial = deepcopy(candidate)
    tip = partial.find('.//'+BT+'String[@id="Tip.layout"]')
    tip.remove(tip.find(BT+'Override[@Locale="en-US"]'))
    reduced, _ = resources(partial, localized=False)
    affected = [k for k, row in reduced.items() if row.get('en-US', row[DEFAULT]) != rows[k]['en-US']]
    check(affected == ['Tip.layout'], 'unrelated resource fallback')
    report.update(candidate=stats, defaultValuesCompared=len(fallback), missingOverrideAffected=affected,
                  names=rows['DisplayName'], descriptions=rows['Description'],
                  matrixCompared=bool(expected), negativeCases=negatives(candidate, baseline, expected), status='PASS')
    if args.out:
        fixture = {'rows': rows, 'actions': ribbon.COMMANDS, 'sha256': sha(raw)}
        args.out.write_text(json.dumps(fixture, ensure_ascii=False), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
