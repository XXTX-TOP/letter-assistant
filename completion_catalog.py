"""Embed identical validated word and phrase catalogues into any host."""
import json
import re
from phrase_catalog import compile_catalog
from general_lexicon_catalog import compile_general_catalog
from original_completion_catalog import compile_original

MAC_WORDS = '/* MAC_OFFICE_WORDS_V1 */ null'
MAC_MODULES = '/* MAC_CONTEXT_MODULES */'
MAC_CONTEXT_SOURCES = ('mac-title-continuation.js', 'mac-context-terms.js', 'mac-office-intent.js', 'mac-title-slots.js', 'mac-word-prediction.js', 'mac-collocations.js', 'mac-reference-continuation.js', 'mac-next-object.js', 'mac-predictive-experiment.js')


def writing_slots(root):
    """Bound the size and alphabet of the local word prediction tables."""
    rows = []
    seen = set()
    path = root / 'data' / 'mac-writing-slots.v1.tsv'
    for number, line in enumerate(path.read_text(encoding='utf8').splitlines(), 1):
        if not line or line.startswith('#'):
            continue
        columns = [c.split(' ') for c in line.split('\t')]
        if len(columns) != 3 or line in seen:
            raise ValueError(f'Invalid writing slot at {number}')
        for index, words in enumerate(columns):
            if index == 0 and words in (['*'], ['^'], ['+']):
                continue
            if (not 1 <= len(words) <= 24 or len(set(words)) != len(words)
                    or any(not re.fullmatch(r'[一-鿿]{2,14}', word) for word in words)):
                raise ValueError(f'Invalid writing slot column {index + 1} at {number}')
        if any(len(action) > 8 for action in columns[1]) or len(columns[2]) > 12:
            raise ValueError(f'Oversized writing slot at {number}')
        if any(re.search(r'密码|口令|身份证|银行卡|手机号|验证码|密钥|已经|验收通过|签字同意', word)
               for word in columns[2]):
            raise ValueError(f'Invalid writing slot output at {number}')
        seen.add(line)
        rows.append(columns)
    if not 1 <= len(rows) <= 512:
        raise ValueError('Invalid writing slot count')
    return rows



def collocations(root, name):
    """Validate the two Mac-only vocabulary sources before embedding."""
    if name not in ('activity-words', 'verb-objects'):
        raise ValueError('Unknown collocation table')
    activities = name == 'activity-words'
    limits = ((1, 8), (24, 10), (14, 10)) if activities else ((24, 5), (14, 10), (24, 10))
    path = root / 'data' / f'mac-{name}.v1.tsv'
    if path.stat().st_size > 120_000:
        raise ValueError(f'Oversized {name} table')
    rows, seen = [], set()
    for number, line in enumerate(path.read_text(encoding='utf8').splitlines(), 1):
        if not line or line.startswith('#'):
            continue
        columns = [column.split(' ') for column in line.split('\t')]
        key = columns[0][0] if activities else line
        if len(columns) != 3 or key in seen:
            raise ValueError(f'Invalid or duplicate {name} row at {number}')
        for i, (column, (count, size)) in enumerate(zip(columns, limits)):
            if not activities and i == 2 and column == ['*']:
                continue
            if (not 1 <= len(column) <= count or len(set(column)) != len(column)
                    or any(not 2 <= len(w) <= size or not re.fullmatch('[一-鿿]+', w) for w in column)):
                raise ValueError(f'Invalid {name} column {i + 1} at {number}')
        outputs = columns[2 if activities else 1]
        if any(re.search(r'密码|口令|身份证|银行卡|手机号|验证码|密钥|账号|姓名|已经|验收通过|签字同意', w)
               for w in outputs):
            raise ValueError(f'Invalid {name} output at {number}')
        rows.append(columns)
        seen.add(key)
    if not 1 <= len(rows) <= 400:
        raise ValueError(f'Invalid {name} count')
    return rows


def mac_words(root):
    """Only reviewed, static fragments enter the per-document ranking code."""
    result = {}
    for name in ('compounds', 'actions', 'links', 'relations'):
        rows = json.loads((root / 'data' / f'mac-office-{name}.v1.json').read_text(encoding='utf-8'))
        if not isinstance(rows, list) or not rows or len(rows) > 1500:
            raise ValueError(f'Invalid {name} count')
        seen = set()
        pattern = {'relations': r'[一-鿿]{2,8}(?:\|[一-鿿]{2,8}){0,3}',
                   'links': r'[一-鿿]{3,9}'}.get(name, r'[一-鿿]{2,8}')
        for row in rows:
            if not isinstance(row, list) or len(row) != 2:
                raise ValueError(f'Invalid {name} row')
            key, values = row
            if (not isinstance(key, str) or not re.fullmatch(pattern, key)
                    or len(set(key.split('|'))) != len(key.split('|')) or seen.intersection(key.split('|'))
                    or not isinstance(values, list) or not 1 <= len(values) <= 12
                    or not all(isinstance(v, str) and re.fullmatch(r'[一-鿿]{1,12}', v) for v in values)
                    or len(set(values)) != len(values)):
                raise ValueError(f'Invalid {name} term')
            seen.update(key.split('|'))
        result[name] = rows
    result['writingSlots'] = writing_slots(root)
    result['activityWords'] = collocations(root, 'activity-words')
    result['verbObjects'] = collocations(root, 'verb-objects')
    return result


def embed_completion(source,root):
    marker='/* PROFESSIONAL_PHRASES_V1 */ null'
    if source.count(marker) != 1: raise ValueError('Professional phrase marker missing or duplicate')
    phrase_data=compile_catalog(root/'data'/'professional-phrases.v1.json',root/'data'/'engineering-terms.v1.json')
    source=source.replace(marker,json.dumps(phrase_data,ensure_ascii=False,separators=(',',':')))
    general_marker='/* GENERAL_OFFICE_LEXICON_V1 */ null'
    if source.count(general_marker)!=1: raise ValueError('General office lexicon marker missing or duplicate')
    general_data=compile_general_catalog(root/'data'/'general-office-lexicon')
    source=source.replace(general_marker,json.dumps(general_data,ensure_ascii=False,separators=(',',':')))
    original_marker='/* ORIGINAL_COMPLETION_PACKED_V2 */ null'
    if source.count(original_marker)!=1: raise ValueError('Original completion marker missing or duplicate')
    original_data=compile_original(root/'data'/'original-completion.v1.json',general_data,phrase_data)
    source=source.replace(original_marker,json.dumps(original_data,ensure_ascii=False,separators=(',',':')))

    return embed_mac_words(source, root) if MAC_WORDS in source else source


def embed_mac_words(source, root):
    if source.count(MAC_WORDS) != 1:
        raise ValueError('Expected one Mac office word block')
    if source.count(MAC_MODULES) != 1:
        raise ValueError('Expected one Mac continuation module block')
    parts = [(root / 'src' / name).read_text(encoding='utf8') for name in MAC_CONTEXT_SOURCES]
    for part in parts:
        if not part.strip() or '</script' in part.lower() or MAC_MODULES in part or MAC_WORDS in part:
            raise ValueError('Invalid Mac continuation module')
    source = source.replace(MAC_MODULES, '\n'.join(parts))
    return source.replace(MAC_WORDS, json.dumps(mac_words(root), ensure_ascii=False, separators=(',', ':')))
