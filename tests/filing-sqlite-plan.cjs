'use strict';
// Standalone Node 22.13+ SQLite check of the actual native DDL and SQL.
// Keep the same six synthetic rows as the projection comparison.
const assert=require('node:assert/strict'),fs=require('node:fs'),{DatabaseSync}=require('node:sqlite');
const rows=require('./filing-sqlite-comparison.cjs');
const source=fs.readFileSync(require.resolve('../packaging/NativeFilingSQLite.swift'),'utf8');
const schema=source.match(/"(PRAGMA temp_store=MEMORY;[^"]+)"/)[1];
const insert=source.match(/"(INSERT INTO idx[^"]+)"/)[1];
const queries=Array.from(source.matchAll(/"(SELECT id FROM idx[^"]+)"/g),m=>m[1]);
const metadata=queries.find(s=>s.includes('instr(title,?)'));
const number=queries.find(s=>s.includes('WHERE number=?'));
const empty=queries.find(s=>!s.includes('?'));
assert(empty,'empty metadata needs only the ordered primary key');
const db=new DatabaseSync(':memory:');
try{
 db.exec(schema);
 const statement=db.prepare(insert);
 for(const r of rows)statement.run(r.id,r.title,r.number,r.project,r.recipient,r.issuer,r.date);
 const ids=(sql,...values)=>db.prepare(sql).all(...values).map(r=>r.id);
 assert.deepEqual(ids(empty),ids(metadata,...Array(6).fill('')));
 assert.deepEqual(ids(empty),rows.map(r=>r.id).sort());
 assert.deepEqual(ids(metadata,...Array(6).fill('复核')),[rows[1].id,rows[0].id]);
 assert.deepEqual(ids(number,'026'),[rows[2].id,rows[1].id]);
 const plan=db.prepare('EXPLAIN QUERY PLAN '+empty).all().map(r=>r.detail).join(' ');
 assert.match(plan,/COVERING INDEX/);
 assert.doesNotMatch(plan,/TEMP B-TREE/);
 console.log({rows:rows.length,plan});
}finally{db.close()}
