'use strict';
const assert=require('node:assert/strict');
require('../../src/document-center/strings.js');
const strings = globalThis.letterCenterStrings;
const supported = ['zh-Hans-CN','zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO'];
const keys = ('app center recent history favorites all newDocument openFile resume settings clearHistory clearTitle ' +
 'clearMessage clearConfirm cancel chooseTemplate blank searchTemplates allGroups search sort byAccessed byModified ' +
 'byTitle list grid filters project kind date format any today week month reset title accessed modified addFavorite ' +
 'removeFavorite missing unknown untitled emptyRecent emptyHistory emptyFavorites emptyAll noMatches noTemplates busy ' +
 'documents count close open preview storeWarning openFailed unsupported missingFile restoreFailed notSaved returnCenter ' +
 'savedDraft emptyDraft editorFailed language preferenceFailed auto theme system light dark savedAt unknownTime recovery manual version').split(' ');
const back=supported.map(tag=>strings.back(tag));
for (const tag of supported) {
 assert.equal(back[supported.indexOf(tag)],strings(tag).returnCenter,tag+' before opening the centre');
 const table = strings(tag);
 for (const key of keys) assert.equal(typeof table[key], 'string', tag + ' ' + key);
 assert.ok(Object.isFrozen(table));
 for (const value of Object.values(table)) assert.ok(value.trim());
 assert.equal(table.count.match(/\{count\}/g).length,1);
 assert.notEqual(table.savedAt,table.accessed);
}
assert.equal(strings('en-US').favorites,'Favorites');
assert.equal(strings('en-SG').favorites,'Favourites');
assert.equal(strings('zh-HK'),strings('zh-Hant-HK'));
assert.equal(strings('zh-TW'),strings('zh-Hant-TW'));
assert.equal(strings('pt').openFile,'Abrir ficheiro');
assert.equal(strings('xx-YY').center,strings('zh-Hans-CN').center);
console.log('Document centre vocabulary checked for 8 locale tags and the default fallback.');
