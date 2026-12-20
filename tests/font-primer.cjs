'use strict';
// One synthetic raw-DEFLATE block, never an installed or a bundled typeface.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {deflateRawSync}=require('node:zlib');
const {createHash,webcrypto}=require('node:crypto');
const {DecompressionStream}=require('node:stream/web');
const sample=Buffer.from('可回退的字体预读测试'.repeat(50));
const limits=new Uint8Array(32);
limits.set(Buffer.from('FDF1'));
new DataView(limits.buffer).setUint32(4,sample.length,true);
const packed=Buffer.concat([limits,deflateRawSync(sample)]);
const hash=b=>createHash('sha256').update(b).digest('hex');
const node=b=>({textContent:b.toString('base64')});
const src=fs.readFileSync(require.resolve('../src/font-primer.js'),'utf8');
class Bytes extends Uint8Array{
 static fromBase64(s){return new this(Buffer.from(s,'base64'))}
}
function setup(stream){
 const ctx={module:{},Blob,Uint8Array:Bytes,DecompressionStream:stream,crypto:webcrypto};
 vm.runInNewContext(src,ctx);
 return ctx.module.exports;
}
(async()=>{
 const primer=setup(DecompressionStream);
 const a=node(packed);
 await primer.start(a,hash(packed));
 const ready=primer.take(a);
 assert.deepEqual(Buffer.from(ready.raw),sample);
 assert.deepEqual(Buffer.from(ready.data),packed);
 assert.equal(primer.take(a),undefined);
 const b=node(packed);
 const done=primer.start(b,hash(packed));
 assert.equal(primer.take(b).raw,undefined);
 await done;assert.equal(primer.take(b),undefined);
 const changed=node(packed);
 await primer.start(changed,hash(packed));
 changed.textContent='invalid';
 assert.equal(primer.take(changed),undefined);
 const bad=node(packed);
 await primer.start(bad,'0'.repeat(64));
 assert.equal(primer.take(bad).raw,undefined);
 for(const count of [sample.length-1,sample.length+1,20000001]){
  const changed=Buffer.from(packed);changed.writeUInt32LE(count,4);
  const c=node(changed);await primer.start(c,hash(changed));
  assert.equal(primer.take(c)?.raw,undefined);
 }
 const unavailable=setup(undefined);
 await unavailable.start(a,hash(packed));assert.equal(unavailable.take(a),undefined);
 console.log('PASS offline primer bound to source, one-time use, late, changed, digest, lengths and fallback');
})().catch(e=>{console.error(e);process.exitCode=1});
