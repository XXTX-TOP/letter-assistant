"""Make both the Office command declarations and JS dispatch map from one list."""
import json
from pathlib import Path
from xml.sax.saxutils import quoteattr

GROUPS = json.loads((Path(__file__).parent / 'word/ribbon.json').read_text(encoding='utf-8'))
SIZES = (16, 32, 80)
ICONS = [r[0] for _, _, records in GROUPS for r in records]


def render():
    images, groups, labels, hints = [], [], [], []
    actions = {}

    def label(key, value):
        labels.append(f'<bt:String id="{key}" DefaultValue={quoteattr(value)}/>')
        return f'<Label resid="{key}"/>'

    def icon(key):
        return '<Icon>' + ''.join(f'<bt:Image size="{n}" resid="I.{key}.{n}"/>' for n in SIZES) + '</Icon>'

    def tip(key, caption, hint, glyph):
        hints.append(f'<bt:String id="Tip.{key}" DefaultValue={quoteattr(hint)}/>')
        return (label('Label.' + key, caption) +
                f'<Supertip><Title resid="Label.{key}"/><Description resid="Tip.{key}"/></Supertip>' + icon(glyph))

    def action(key, op, argument):
        # Match pre-existing function names on Macs with an older cached manifest.
        name = {'bold': 'letterBold', 'underline': 'letterUnderline', 'red': 'letterRed'}.get(key, 'letter_' + key)
        if name in actions:
            raise ValueError('Repeated ribbon command')
        actions[name] = [op, argument]
        return f'<Action xsi:type="ExecuteFunction"><FunctionName>{name}</FunctionName></Action>'

    label('Tab.Label', '文书助手')
    for group, title, records in GROUPS:
        parts = [f'<Group id="LA.{group}">', label('Group.' + group, title), icon(records[0][0])]
        for key, name, hint, op, *choices in records:
            for n in SIZES:
                images.append(f'<bt:Image id="I.{key}.{n}" DefaultValue="%%ORIGIN%%/icons/{key}{n}.png?v=%%VERSION%%.2"/>')
            typ = 'Menu' if choices else 'Button'
            parts.append(f'<Control xsi:type="{typ}" id="LA.{key}">' + tip(key, name, hint, key))
            if choices:
                parts.append('<Items>')
                for i, option in enumerate(choices[0]):
                    name, value = option if isinstance(option, list) else (option, option)
                    item = key + str(i)
                    method = op
                    if name == '全部模板…':
                        item, method, value = 'templates', 'open', 'templates'
                    parts.append(f'<Item id="LA.choice.{item}">' + tip('choice.' + item, name, hint, key) +
                                 action(item, method, value) + '</Item>')
                parts.append('</Items>')
            else:
                parts.append(action(key, op, key))
            parts.append('</Control>')
        groups.append(''.join(parts) + '</Group>')
    resources = ('<bt:Images>' + ''.join(images) + '</bt:Images>' +
                 '<bt:Urls><bt:Url id="Pane.Url" DefaultValue="%%ORIGIN%%/taskpane.html?host=ribbon&amp;rev=%%VERSION%%.2"/></bt:Urls>' +
                 '<bt:ShortStrings>' + ''.join(labels) + '</bt:ShortStrings>' +
                 '<bt:LongStrings>' + ''.join(hints) + '</bt:LongStrings>')
    return '\n'.join(groups), resources, actions


XML, RESOURCES, COMMANDS = render()
