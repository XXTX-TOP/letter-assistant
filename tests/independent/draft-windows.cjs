'use strict';

// One local editor, two pages in a fresh context. A stale editor must not
// acknowledge a write or destroy a head whose startup marker failed to commit.
const assert = require('node:assert/strict');
const { runEditor, makeLetter, sha256 } = require('./headless.cjs');

async function probe(first) {
  const source = await first.evaluate(makeLetter, { large: true });
  const images = source.blocks.map(block => Buffer.from(block.pics[0].url.split(',')[1], 'base64'));
  const hashes = images.map(sha256);
  const captions = source.blocks.map(block => block.caption);
  assert.ok(images.every(buf => buf.length > 384 * 1024));
  assert.equal(new Set(hashes).size, 4);
  const baseline = await first.evaluate(async doc => {
    const data = new File([JSON.stringify(doc)], '合成.草稿.json', { type: 'application/json' });
    await document.getElementById('load').onchange({ target: { files: [data], value: '' } });
    await photoDrafts.flush();
    const active = photoDrafts.active('工作联系函');
    if (!active || savedRevision !== revision) throw Error('Cannot establish a saved baseline');
    return active;
  }, source);
  const second = await first.context().newPage();
  await second.goto(first.url(), { waitUntil: 'load' });
  const ready = async (p, rev) => p.waitForFunction(hash =>
    typeof photoDrafts === 'object' && !pending &&
    photoDrafts.active('工作联系函') === hash && getDraft().blocks.length === 4, rev);
  await ready(second, baseline);

  function write(page, body, blockMarker = false) {
    return page.evaluate(async ({ body, blockMarker }) => {
      const kind = '工作联系函';
      let faults = 0;
      const set = Storage.prototype.setItem;
      try {
        if (blockMarker) Storage.prototype.setItem = function (key, value) {
          if (key === 'bfwy.photo-drafts.1.active.' + kind && this === localStorage) {
            faults++;
            throw new DOMException('synthetic marker failure', 'QuotaExceededError');
          }
          return set.call(this, key, value);
        };
        if (body !== null) {
          const input = document.getElementById('body');
          input.value = body;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const exit = await window.letterFinishWrites();
        const head = (await photoDrafts.list()).find(h => h.id === photoDrafts.working(kind));
        const disk = await photoDrafts.read(head.id, head.revision);
        return {
          faults, exitBlocked: Boolean(exit), dirty: savedRevision !== revision,
          editor: getDraft().body, disk: disk.body, head: head.revision,
          pointer: photoDrafts.active(kind), photos: head.photos, captions: disk.blocks.map(b => b.caption)
        };
      } finally {
        Storage.prototype.setItem = set;
      }
    }, { body, blockMarker });
  }

  const a = '甲窗已更改';
  const b = '乙窗独立更改';
  const fault = await write(first, a, true);
  const stale = await write(second, b);
  const retry = await write(first, null);
  const after = await write(second, b + '后续');
  const trace = { fault, stale, retry, after };
  for (const sample of Object.values(trace)) {
    assert.deepEqual(sample.photos, hashes);
    assert.deepEqual(sample.captions, captions);
    assert.equal(sample.disk, a);
    assert.equal(sample.head, fault.head);
  }
  assert.equal(fault.faults, 1);
  assert.notEqual(fault.head, baseline);
  assert.equal(fault.pointer, baseline);
  assert.equal(stale.pointer, baseline);
  assert.equal(stale.editor, b);
  assert.equal(after.editor, b + '后续');
  assert.ok([fault, stale, after].every(s => s.dirty && s.exitBlocked));
  assert.ok(!retry.dirty && !retry.exitBlocked);
  assert.equal(retry.pointer, fault.head);
  assert.equal(after.pointer, fault.head);
  await first.reload({ waitUntil: 'load' });
  await ready(first, fault.head);
  const reopened = await first.evaluate(() => {
    const d = getDraft();
    return { body: d.body, captions: d.blocks.map(bl => bl.caption),
      pixels: d.blocks.map(bl => bl.pics[0].url.split(',')[1]) };
  });
  assert.equal(reopened.body, a);
  assert.deepEqual(reopened.captions, captions);
  assert.deepEqual(reopened.pixels.map(s => sha256(Buffer.from(s, 'base64'))), hashes);
  const compact = Object.fromEntries(Object.entries(trace).map(([k, v]) => [k, {
    markerErrors: v.faults, dirty: v.dirty, exitBlocked: v.exitBlocked, pointerCurrent: v.pointer === v.head
  }]));
  return { imageBytes: images.map(img => img.length), hashes, windows: 2, trace: compact, reopened: true };
}

runEditor(process.argv[2], process.argv[3], probe).then(r => {
  console.log(JSON.stringify(r, null, 2));
}).catch(error => { console.error(error.message); process.exitCode = 1; });
