"""Lightweight content QA. Run python3 -B tests/test_locale_content.py."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import locale_content as lc


class Content(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = lc.content()
        cls.overrides = {k: lc.load(lc.CONTENT / (k + '.json')) for k in lc.VARIANTS}

    def test_columns_and_variants(self):
        lc.check(self.data, self.overrides)
        for tag in lc.TAGS:
            for k in self.data:
                self.assertTrue(lc.resolve(self.data, self.overrides, tag, k, ''))

    def test_actual_names(self):
        command = """const c = require('./src/catalog.js');
        console.log(JSON.stringify([[...c.items.keys()],[...c.groups.keys()],
            require('./src/handbook.json').map(x=>x[0])]))"""
        live = json.loads(subprocess.check_output(['node','-e',command], cwd=lc.ROOT))
        for prefix, names in zip(('template.', 'category.', 'handbook.'), live):
            self.assertCountEqual(names, [row[0] for key,row in self.data.items() if key.startswith(prefix)])

    def test_negative_cases(self):
        for k in ('install.version','install.nativeWelcome','header.letterSample',
                  'office.markers','office.formats','office.offline','office.bounds',
                  'msg.templateCount','settings.history','check.year'):
            data = copy.deepcopy(self.data)
            data[k][3] = 'Missing variable or newline'
            with self.assertRaises(ValueError, msg=k):
                lc.check(data,self.overrides)
        for v in ('', '  ', '</script>', '\ufffd'):
            data = copy.deepcopy(self.data)
            data['menu.new'][1] = v
            with self.assertRaises(ValueError):
                lc.check(data,self.overrides)
        with self.assertRaises(ValueError):
            lc.unique([('k',1),('k',2)])
        with self.assertRaises(ValueError):
            lc.check(self.data, {'en-US':{'missing.key':'unknown'}})

    def test_terms_and_fallback(self):
        def read(tag,k):
            return lc.resolve(self.data,self.overrides,tag,k,'原稿字樣')
        self.assertIn('電梯',read('zh-Hant-TW','template.lift'))
        self.assertIn('升降機',read('zh-Hant-HK','template.lift'))
        self.assertIn('合同',read('zh-Hant-MO','template.contract'))
        self.assertIn('Elevator',read('en-US','template.lift'))
        self.assertIn('servicing',read('en-SG','template.lift'))
        self.assertIn('Lift',read('en-GB','template.lift'))
        self.assertEqual('原稿字樣',read('pt-MO','not.registered'))
        self.assertEqual('保存草稿',read('unknown','menu.save'))
        for tag in lc.TAGS:
            self.assertNotEqual(read(tag,'term.unitRate'),read(tag,'term.rate'))
            self.assertNotEqual(read(tag,'term.wait'),read(tag,'term.closed'))
            self.assertNotEqual(read(tag,'template.meetingMinutes'),read(tag,'template.meetingRecord'))

    def test_source_and_assembly(self):
        rows,missing = lc.inventory(self.data)
        self.assertEqual(missing, [])
        unbound = {r[4] for r in rows if r[0]=='src/header.html' and not r[3]}
        self.assertIn(lc.product_author(), unbound)
        self.assertTrue(all(s.startswith(('工作联系函助手 · ', '深圳市', '特此函达', '反馈邮箱：'))
                            or s == lc.product_author() for s in unbound))
        self.assertFalse(any(not r[3] for r in rows if r[0]=='src/workspace-nav.html'))
        for f in ('office/word/taskpane.html','office/wps/taskpane.html','office/offline.html',
                  'src/word-size.html','office/word/commands.html'):
            fields = [r for r in rows if r[0]==f and r[2] in ('text','placeholder','title','aria-label','alt')]
            self.assertTrue(fields, f)
            self.assertTrue(all(r[3] for r in fields), f)
        b=lc.bundle(self.data,self.overrides)
        self.assertEqual(b['catalog']['工作联系函'][0],'工作联系函')
        self.assertEqual(b['variants']['en-US']['catalog']['电梯保养通知'],'Elevator maintenance notice')
        self.assertFalse(b['review'])


if __name__ == '__main__':
    unittest.main()
