'use strict';
// Test-only dependency. Use the actual immutable LA-02 handoff or an
// integrated checkout; no downloaded packages or embedded fallback bridge.
const path=require('node:path'),fs=require('node:fs'),{createHash}=require('node:crypto');
const adapter=process.env.LA05_STORE_ADAPTER||path.resolve(__dirname,'../../packaging/StorePersonalSession.js');
if(!path.isAbsolute(adapter)||!fs.existsSync(adapter))throw Error('需提供 LA-02 的 StorePersonalSession.js 绝对路径（LA05_STORE_ADAPTER）');
const expected='942cef08560f4dbab28f2821df4b8b7742447a252e9cfd18a5785c2d97bd113f';
const file=fs.realpathSync(adapter);
if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)throw Error('LA-02 适配器版本不同，请核对契约后再更新验收基线。');
module.exports=require(file);
