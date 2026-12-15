'use strict';

// One selected regression per invocation. Use the exported, self-contained build.
const assert = require('node:assert/strict');
const { runEditor, makeLetter } = require('./headless.cjs');

async function archive(page) {
  const letter = await page.evaluate(makeLetter, {});
  const result = await page.evaluate(async source => {
    // Two immutable registration entries deliberately share one stored draft.
    const first = await filing.message('合成登记甲', source)();
    const second = await filing.message('合成登记乙', source)();
    if (first.draft !== second.draft || first.photos.length !== 4 || second.photos.length !== 4) {
      throw Error('The fixture must share one draft and four photos');
    }
    const { file } = await archivePack.pack([first.id, second.id]);
    const good = await archivePack.parse(file);
    const n = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0, true);
    const manifest = JSON.parse(await file.slice(76, n + 76).text());
    const payload = file.slice(76 + n);
    async function checkRecipient(recipient, index) {
      const data = structuredClone(manifest);
      data.histories[index][0].original.recipient = recipient;
      // Recompute the normal container digest: rejection must come from the pairing check.
      const json = new Blob([JSON.stringify(data)]);
      const count = new Uint8Array(4);
      new DataView(count.buffer).setUint32(0, json.size, true);
      const input = new Blob([file.slice(0, 8), count, await filing.digest(json), json, payload]);
      try {
        const parsed = await archivePack.parse(input);
        return { accepted: true, conflicts: parsed.preview.conflicts?.length || 0 };
      } catch (error) {
        if (!/首次归档.*收文方/.test(error.message)) throw error;
        return { accepted: false };
      }
    }
    const before = JSON.stringify(await filing.summary());
    const mismatches = [
      await checkRecipient('－２层合成接收乙组', 1),
      await checkRecipient('-2层合成接收乙组', 0),
      await checkRecipient('合成其他接收方-', 1)
    ];
    const incomplete = await checkRecipient('待确认', 1);
    const reopened = await filing.draft(await filing.original(first.id));
    return {
      duplicates: good.preview.duplicate, mismatches, incomplete,
      unchanged: before === JSON.stringify(await filing.summary()) &&
        reopened.to === source.to && JSON.stringify(reopened.blocks) === JSON.stringify(source.blocks),
      sent: !!first.sent || !!second.sent
    };
  }, letter);
  assert.equal(result.duplicates, 2);
  assert.equal(result.unchanged, true);
  assert.equal(result.sent, false);
  assert.deepEqual(result.mismatches, Array.from({ length: 3 }, () => ({ accepted: false })));
  // A legacy, incomplete name may reach preview, but it cannot silently overwrite a record.
  assert.deepEqual(result.incomplete, { accepted: true, conflicts: 1 });
  return result;
}

async function handoff(page) {
  const source = await page.evaluate(makeLetter, { large: true });
  const replacement = await page.evaluate(makeLetter, { large: true, offset: 51 });
  const target = structuredClone(source);
  target.subject = '合成回退乙';
  target.body = '合成目标乙';
  [target.blocks[0], target.blocks[1]] = [target.blocks[1], target.blocks[0]];
  target.blocks[3].caption = '合成替换图注5';
  target.blocks[3].pics = replacement.blocks[0].pics;
  const trial = await page.evaluate(async ({ source, target }) => {
    async function photos(draft) {
      return Promise.all(draft.blocks.map(async block => {
        const url = block.pics[0].url;
        const bytes = Uint8Array.from(atob(url.split(',')[1]), v => v.charCodeAt(0));
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const sha = Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
        return { caption: block.caption, sha, bytes: bytes.length, chars: url.length };
      }));
    }
    async function load(draft) {
      const file = new File([JSON.stringify(draft)], '合成四图.草稿.json', { type: 'application/json' });
      await document.getElementById('load').onchange({ target: { files: [file], value: '' } });
      await photoDrafts.flush();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    await load(source);
    if (revision !== savedRevision || !photoDrafts.large(getDraft())) throw Error('Initial save failed');
    const pointer = photoDrafts.active('工作联系函');
    const events = [];
    // Abort only the next photo transaction. Revert the hook even on a failed assertion.
    const original = IDBDatabase.prototype.transaction;
    let pendingAbort = true;
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = original.apply(this, args);
      if (this.name === 'bfwy.photo-drafts.1' && tx.mode === 'readwrite') {
        tx.addEventListener('complete', () => events.push('commit'));
        tx.addEventListener('abort', () => events.push('abort'));
        if (pendingAbort) {
          pendingAbort = false;
          queueMicrotask(() => tx.abort());
        }
      }
      return tx;
    };
    let blocked;
    try {
      const body = document.getElementById('body');
      body.value += '／最后一字甲';
      body.dispatchEvent(new Event('input', { bubbles: true }));
      const rev = revision;
      await load(target);
      blocked = {
        bodyHeld: body.value === source.body + '／最后一字甲',
        dirty: revision !== savedRevision && revision === rev,
        photosHeld: JSON.stringify(await photos(getDraft())) === JSON.stringify(await photos(source)),
        unchangedPointer: pointer === photoDrafts.active('工作联系函')
      };
      await load(target);
    } finally {
      IDBDatabase.prototype.transaction = original;
    }
    const rows = await photoDrafts.list();
    const prior = rows.find(v => v.previous);
    const work = rows.find(v => !v.pinned);
    if (!prior || !work) throw Error('A working or previous version is missing');
    const a = await photoDrafts.read(prior.id, prior.revision);
    const b = await photoDrafts.read(work.id, work.revision);
    return {
      events, blocked,
      committed: photoDrafts.active('工作联系函') === work.revision && revision === savedRevision,
      previous: await photos(source), wanted: await photos(target),
      storedPrevious: await photos(a), storedActive: await photos(b)
    };
  }, { source, target });
  assert.deepEqual(trial.events, ['abort', 'commit', 'commit']);
  assert.ok(trial.committed && Object.values(trial.blocked).every(Boolean));
  assert.equal(new Set([...trial.previous, ...trial.wanted].map(v => v.sha)).size, 5);
  for (const input of [trial.previous, trial.wanted]) {
    // The application counts URL characters. Also check real photo bytes independently.
    for (const key of ['chars', 'bytes']) {
      assert.ok(input.every(p => p[key] > 384 * 1024));
    }
  }
  assert.deepEqual(trial.storedPrevious, trial.previous);
  assert.deepEqual(trial.storedActive, trial.wanted);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(value => document.getElementById('body').value === value, target.body);
  const reopened = await page.evaluate(async () => {
    const rows = await photoDrafts.list();
    const prior = rows.find(v => v.previous);
    const work = rows.find(v => !v.pinned);
    const old = await photoDrafts.read(prior.id, prior.revision);
    return {
      priorBody: old.body, priorPhotos: prior.photos, currentPhotos: work.photos,
      priorCaptions: old.blocks.map(v => v.caption),
      currentCaptions: getDraft().blocks.map(v => v.caption)
    };
  });
  assert.equal(reopened.priorBody, source.body + '／最后一字甲');
  for (const [key, pictures] of [['prior', trial.previous], ['current', trial.wanted]]) {
    assert.deepEqual(reopened[key + 'Photos'], pictures.map(v => v.sha));
    assert.deepEqual(reopened[key + 'Captions'], pictures.map(v => v.caption));
  }
  return { events: trial.events, blocked: trial.blocked, originalBytes: trial.previous.map(p => p.bytes), reopened: true };
}

const checks = { archive, handoff };
const [kind, editor, digest] = process.argv.slice(2);
assert.ok(Object.hasOwn(checks, kind), 'Usage: draft-storage.cjs archive|handoff EDITOR SHA256');
runEditor(editor, digest, checks[kind]).then(result => {
  console.log(JSON.stringify({ kind, ...result }, null, 2));
}).catch(error => { console.error(error.message); process.exitCode = 1; });
