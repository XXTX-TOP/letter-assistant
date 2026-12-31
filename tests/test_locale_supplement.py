"""No Office process, UI, network, package upload or user profile required."""
from collections import Counter
from pathlib import Path
import sys
import unittest
from xml.etree import ElementTree as ET

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from tools import locale_audit as audit, locale_manifest as word
from tools import locale_content as lc


class Supplement(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data,cls.variants=audit.packages()

    def test_surface(self):
        rows=audit.audit(self.data)
        self.assertEqual(Counter(r['role'] for r in rows),dict(ui=561+79+1,runtime=4,fixed=4,identifier=6))
        # Compact formatting buttons keep a translated accessible name when
        # the visible label is hidden. Account for those two attributes only.
        fields={'menu.font':('fontToggle', ['aria-label','text']),
                'menu.red':('formatRed', ['aria-label','text','title'])}
        lines=(lc.ROOT/'src/header.html').read_text(encoding='utf-8').splitlines()
        added=set()
        for key,(button,expected) in fields.items():
            entry,=[r for r in rows if key in r['keys']]
            self.assertEqual(entry['role'],'ui')
            self.assertEqual(sorted(k for _,_,k in entry['locations']),expected)
            for path,line,kind in entry['locations']:
                self.assertEqual(path,'src/header.html')
                self.assertIn('id="'+button+'"',lines[line-1])
                if kind=='aria-label':
                    added.add((path,line,kind))
        self.assertEqual(len(added),2)
        workbench={'src/batch/dialog.html':50,'src/smart-format/dialog.html':40+1}
        footer,=[r for r in rows if 'panel.sfFooter' in r['keys']]
        self.assertEqual(footer['role'],'ui')
        (source,line,kind),=footer['locations']
        self.assertEqual((source,kind),('src/smart-format/dialog.html','text'))
        row=(lc.ROOT/source).read_text(encoding='utf-8').splitlines()[line-1]
        self.assertIn('id="sfFooter"',row)
        self.assertIn('id="sfFooterLabel">'+self.data['panel.sfFooter'][0]+'</span>',row)
        with self.assertRaises(ValueError):
            audit.audit({k:v for k,v in self.data.items() if k!='panel.sfFooter'})
        self.assertEqual(Counter(p for r in rows for p,_,_ in r['locations'] if p in workbench),workbench)
        launches={'menu.smartFormat': {'src/header.html':{'formatLaunch','formatProject'},
                                      'src/word-panel.html':{'formatOriginal'}},
                  'menu.batchGenerate': {'src/header.html':{'batchLaunch'}}}
        buttons=set()
        for key,paths in launches.items():
            entry,=[r for r in rows if key in r['keys']]
            self.assertEqual(entry['role'],'ui')
            for path,required in paths.items():
                source=(lc.ROOT/path).read_text(encoding='utf-8').splitlines()
                found=set()
                for p,line,kind in entry['locations']:
                    if p!=path:
                        continue
                    self.assertEqual(kind,'text')
                    found.update(i for i in required if 'id="'+i+'"' in source[line-1])
                    buttons.add((p,line,kind))
                self.assertEqual(found,required)
        self.assertEqual(len(buttons),4)
        self.assertEqual(sum(len(r['locations']) for r in rows),
                         665+len(added)+len(buttons)+sum(workbench.values()))
        back=[r for r in rows if 'center.back' in r['keys']]
        self.assertEqual(len(back),1)
        self.assertEqual(sorted((f,k) for f,_,k in back[0]['locations']),
                         [('src/header.html','aria-label'),('src/header.html','title')])
        rows=[r for r in rows if 'center.back' not in r['keys']]
        # Keep the original static inventory and require each new visible entry.
        examples={'src/hk-correspondence/shell.html','src/regions/en-GB/index.html',
                  'src/app-locale/actions.html','src/app-locale/settings.html'}
        original=[[s for s in r['locations'] if s[0] not in examples and s[0] not in workbench
                   and tuple(s) not in added and not (tuple(s) in buttons and launches.keys() & set(r['keys']))]
                  for r in rows]
        self.assertEqual(sum(map(len,original)),641)
        self.assertEqual(sum(bool(x) for x in original),555)
        for entry in rows:
            for key in entry['keys']:
                for tag in lc.TAGS:
                    self.assertTrue(lc.resolve(self.data,self.variants,tag,key,None))
        with self.assertRaises(ValueError):
            audit.audit({k:v for k,v in self.data.items() if k!='panel.changes'})

    def test_handbook(self):
        original=lc.load(lc.ROOT/'src/handbook.json')
        self.assertEqual(original,audit.handbook('zh-Hans-CN',self.data,self.variants))
        for tag in lc.TAGS:
            book=audit.handbook(tag,self.data,self.variants)
            self.assertEqual(len(book),21)
            self.assertEqual(sum(len(s)-1 for s in book),156)
            self.assertEqual(sum(text.startswith('1.6.19 ') for _,text in book[-1][1:]),5)
            for section,source in zip(book,original):
                self.assertEqual([r[0] for r in section[1:]],[r[0] for r in source[1:]])
                for (_,text),(_,z) in zip(section[1:],source[1:]):
                    self.assertEqual(audit.EMAIL.findall(text),audit.EMAIL.findall(z))
                    self.assertTrue(text.strip())
                    if tag.startswith(('en','pt')):
                        self.assertNotEqual(z,text)
        bad={**self.data,'guide.start3':self.data['guide.start3'].copy()}
        bad['guide.start3'][3]=bad['guide.start3'][3].replace('Ctrl+0','Ctrl+9')
        with self.assertRaises(ValueError):
            audit.handbook('en-GB',bad,self.variants)

    def test_ribbon(self):
        result=word.generate()
        root=ET.fromstring(result)
        self.assertEqual(len(word.elements(root)),141)
        for group,n in [('ShortStrings',72),('LongStrings',67)]:
            self.assertEqual(len(root.find('.//'+word.BT+group)),n)
        for node in word.elements(root):
            self.assertEqual(len(node),7)
            self.assertEqual(set(x.get('Locale') for x in node),set(word.TAGS.values())-{'zh-CN'})
        labels={n.get('id'):n for n in root.iter(word.BT+'String')}
        def translated(key,tag):
            return next(x.get('Value') for x in labels[key] if x.get('Locale')==tag)
        self.assertEqual(translated('Label.color','en-US'),'Color')
        self.assertEqual(translated('Label.color','en-GB'),'Colour')
        self.assertEqual(translated('Label.choice.face0','pt-MO'),'仿宋_GB2312')
        self.assertEqual(translated('Label.choice.size6','pt-MO'),'10,5 pt')
        self.assertEqual(translated('Tab.Label','pt-MO'),'Assistente de documentos')
        self.assertEqual(translated('Label.choice.templates','en-SG'),'All templates…')

    def test_negative(self):
        get=word.vocabulary()
        with self.assertRaises(ValueError):
            get('new unregistered command','en-US')
        src=word.package.base_manifest(word.package.DEFAULT)
        word.validate(src,word.generate(),get)
        self.assertEqual(word.package.manifest(word.package.DEFAULT),
                         word.generate(core=lc.ROOT / 'src/locale'))
        for defect in ['missing','duplicate','altered','wrongNamespace','url']:
            root=ET.fromstring(word.generate())
            node=word.elements(root)[0]
            if defect=='missing': node.remove(node[0])
            if defect=='duplicate': node[0].set('Locale',node[1].get('Locale'))
            if defect=='altered': node[0].set('Value','X')
            if defect=='wrongNamespace': node[0].tag=word.BT+'Override'
            if defect=='url': root.find('.//'+word.APP+'SourceLocation').set('DefaultValue','invalid')
            with self.assertRaises(ValueError,msg=defect):
                word.validate(src,ET.tostring(root),get)


if __name__=='__main__':
    unittest.main()
