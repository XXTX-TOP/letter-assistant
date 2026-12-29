// Integration check against the shared browser resolver. No application or user files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const root = path.join(__dirname, '..');
const core = path.resolve(process.argv[2] || path.join(root, 'src/locale'));
const labels = {...require('../src/locale/content/messages.json'), ...require('../src/locale/content/supplement.json')};
const profiles = require(path.join(core, 'profiles.json'));
const bundle = JSON.parse(execFileSync('python3', ['-B', 'tools/locale_content.py', '--bundle', '--core', core],
  {cwd: root, encoding: 'utf8'}));
const ui = vm.runInNewContext(fs.readFileSync(path.join(core, 'index.js'), 'utf8') + '\nletterLocale',
  {Intl, letterLocaleResources: {profiles, ...bundle}});
const tags = ['zh-Hans-CN','zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO'];
const center={};
vm.runInNewContext(fs.readFileSync(path.join(root,'src/document-center/strings.js'),'utf8'),center);
for(const tag of tags)assert.equal(ui.text(tag,'center.back'),center.letterCenterStrings(tag).returnCenter,tag);
assert.equal(ui.normalize('zh-Hans'), 'zh-Hans-CN');
assert.equal(ui.text('fr', 'menu.save'), '保存草稿');
assert.equal(ui.text('pt-MO', 'missing.test'), 'missing.test');
let calls = 0;
for (const tag of tags) {
  assert.ok(ui.supported.includes(tag));
  const column = profiles.columns.indexOf(profiles.locales[tag].ui);
  assert.ok(column >= 0);
  for (const [id, values] of Object.entries(labels)) {
    const name = /^(template|category)\./.test(id);
    const group = name ? 'catalog' : 'messages';
    const key = name ? values[0] : id;
    const got = name ? ui.templateName(key, tag) : ui.text(tag, key);
    const expected = bundle.variants[tag]?.[group]?.[key] ?? bundle[group][key][column];
    assert.ok(got && got === expected, tag + ' ' + id);
    calls++;
  }
  for (const [key, vars] of [['msg.templateCount', {shown: 17, total: 148}],
                             ['msg.textStats', {chars: 2099, paragraphs: 31}]]) {
    const text = ui.text(tag, key, vars);
    assert.doesNotMatch(text, /[{}]/);
    for (const number of Object.values(vars)) assert.ok(text.includes(String(number)));
  }
  const field = '檢查🌱e\u0301'.repeat(160) + '$&{field}';
  assert.equal(ui.text(tag,'msg.oneLine',{field}), ui.text(tag,'msg.oneLine').replace('{field}', () => field));
  assert.equal(ui.templateName(field, tag), field);
}
console.log(JSON.stringify({locales: tags.length, calls, review: bundle.review.length,
  catalog: Object.keys(bundle.catalog).length, messages: Object.keys(bundle.messages).length}));
