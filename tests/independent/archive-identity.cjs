'use strict';

// Round-trip a genuinely absent property and challenge the archive/draft link.
// Every restore, including an erroneously accepted one, is in a throwaway context.
const assert = require('node:assert/strict');
const { runEditor } = require('./headless.cjs');

async function probe(page) {
  return page.evaluate(async () => {
    const doc = projectDocs.blank('整改通知书');
    doc.issuer = '示例收件组';
    doc.title = '合成归档校验';
    doc.rect.room = '8栋2单元负二层108室';
    const origin = await filing.message('合成归档校验', doc)();
    const { file } = await archivePack.pack([origin.id]);

    async function split(input) {
      const header = new DataView(await input.slice(0, 76).arrayBuffer());
      const size = header.getUint32(8, true);
      const json = input.slice(76, 76 + size);
      if (await input.slice(12, 76).text() !== await filing.digest(json)) {
        throw Error('Unexpected archive digest');
      }
      return { manifest: JSON.parse(await json.text()), data: input.slice(76 + size) };
    }

    const { manifest, data } = await split(file);
    const fixture = manifest.histories[0][0];
    if (fixture.original.room !== doc.rect.room) throw Error('Fixture lost its room identifier');
    function entry(id, project, room = doc.rect.room) {
      const copy = structuredClone(fixture);
      const key = id.toString(16).padStart(32, '0');
      copy.item = copy.original.family = copy.original.id = key;
      copy.original.room = room;
      if (project === undefined) delete copy.original.project;
      else copy.original.project = project;
      return [copy];
    }

    async function reindex(histories) {
      const block = new Blob([JSON.stringify({ ...manifest, histories })]);
      const length = new DataView(new ArrayBuffer(4));
      length.setUint32(0, block.size, true);
      return new Blob([file.slice(0, 8), length, await filing.digest(block), block, data]);
    }
    const legacy = entry(11);
    const id = legacy[0].item;
    const oldPlan = await archivePack.parse(await reindex([legacy]));
    const oldRestore = await oldPlan.restore();
    const stored = await filing.read('rows', id);
    const history = await filing.history(id);
    const secondPack = (await archivePack.pack([id])).file;
    const exported = (await split(secondPack)).manifest.histories[0][0].original;
    const roundTrip = {
      restoredOnce: oldRestore.added === 1,
      absent: [stored, history[0].original, exported].every(row => !Object.hasOwn(row, 'project')),
      roomPreserved: exported.room === doc.rect.room,
      duplicate: (await archivePack.parse(secondPack)).preview.duplicate === 1
    };
    const results = [];
    async function expectRejection(name, entries, expected) {
      const before = JSON.stringify(await filing.summary());
      const blob = await reindex(entries);
      let plan;
      try {
        plan = await archivePack.parse(blob);
      } catch (err) {
        if (!expected.test(err.message)) throw err;
        const untouched = before === JSON.stringify(await filing.summary());
        results.push({ name, rejected: true, untouched });
        return;
      }
      const restored = await plan.restore();
      const row = await filing.read('rows', entries[0][0].item);
      const saved = row && await filing.draft(await filing.original(row.id));
      results.push({ name, rejected: false, added: restored.added,
        recorded: row?.room, editable: saved?.rect?.room });
    }
    await expectRejection('null project', [entry(12, null)], /备份格式/);
    await expectRejection('legacy gap', [
      entry(13, '示例甲'), entry(14), entry(15, '示例乙')
    ], /首次归档项目不符/);
    await expectRejection('opposite floors', [entry(16, undefined, '8栋2单元2层108室')], /首次归档/);
    await expectRejection('different units with an incomplete room', [
      entry(17, undefined, '8栋3单元待核')
    ], /首次归档/);
    return { roundTrip, results };
  });
}

runEditor(process.argv[2], process.argv[3], probe).then(report => {
  console.log(JSON.stringify(report, null, 2));
  assert.ok(Object.values(report.result.roundTrip).every(Boolean), 'Incomplete legacy round-trip');
  assert.ok(report.result.results.every(r => r.rejected && r.untouched), 'Archive identity check failed');
}).catch(error => { console.error(error.message); process.exitCode = 1; });
