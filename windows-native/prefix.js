'use strict';
// A fixed, offline set of business rules. There is no DOM or URL loader.
// The native host passes user input only as typed parameters, never JS source.
class TextEncoder {encode(s){return new Uint8Array(__encode(s))}}
const binaryResource=n=>new Uint8Array(__resource(n));
Uint8Array.fromBase64=s=>s[0]==='@'?binaryResource(Number(s.slice(1))):new Uint8Array(__decode(s));
