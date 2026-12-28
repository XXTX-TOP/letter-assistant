'use strict';
// Use the same in-memory build step as the Mac document without sharing
// any document state or starting an application.
module.exports=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_mac_words',
 'print(embed_mac_words(Path("src/context-completion.js").read_text(encoding="utf8"),Path(".")))'
].join('\n')],{cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8'});
