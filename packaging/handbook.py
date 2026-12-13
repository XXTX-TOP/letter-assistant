"""Compile platform-specific help from one reviewed source, outside the runtime."""
from pathlib import Path
import json

source = Path(__file__).resolve().parent.parent / 'src' / 'handbook.json'
targets = {'mac': {'all', 'full', 'mac', 'desktop'}, 'web': {'all', 'full', 'web'},
           'win': {'all', 'desktop', 'win'}}


def articles(platform):
    include = targets[platform]
    allowed = set.union(*targets.values())
    result = []
    for title, *rows in json.loads(source.read_text(encoding='utf-8')):
        if not title.strip() or any(k not in allowed or not v.strip() for k, v in rows):
            raise ValueError(title)
        lines = [v for k, v in rows if k in include]
        if lines:
            if platform == 'web':
                title = title.replace('与 iCloud', '')
            if platform == 'win':
                title = title.replace('与发文台账', '与迁移').replace('和业主群消息', '和会议')
            if any(any(ord(c) < 32 for c in v) for v in [title, *lines]):
                raise ValueError('Unexpected control character in '+title)
            result.append([title, *lines])
    if not result or len({a[0] for a in result}) != len(result):
        raise ValueError('Empty or duplicated guide')
    return result


def browser(mac):
    data = json.dumps(articles('mac' if mac else 'web'), ensure_ascii=False, separators=(',', ':'))
    return data.replace('<', r'\u003c')


def windows():
    return '\f'.join(title + '\n' + '\r\n\r\n'.join(lines)
                     for title, *lines in articles('win')).encode('utf-8')
