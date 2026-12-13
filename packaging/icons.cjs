// Developer-only: node packaging/icons.cjs (sharp); macOS also supplies iconutil.
const sharp=require('sharp');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
(async()=>{
 process.chdir(__dirname);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'letter-icons-'));
 const set=path.join(dir,'Letter.iconset');fs.mkdirSync(set);
 const svg=fs.readFileSync('mark.svg','utf8');
 const sizes=[16,24,32,48,64,128,256];
 const buffers=new Map();
 for(const size of [...sizes,512,1024]){
  buffers.set(size,await sharp(Buffer.from(svg)).resize(size,size).png().toBuffer());
 }
 for(const n of [16,32,128,256,512])for(const factor of [1,2])
  fs.writeFileSync(path.join(set,'icon_'+n+'x'+n+(factor===1?'':'@2x')+'.png'),buffers.get(n*factor));
 fs.writeFileSync('brand.png',buffers.get(128));
 const table=Buffer.alloc(6+sizes.length*16);
 table.writeUInt16LE(1,2);table.writeUInt16LE(sizes.length,4);
 let offset=table.length;
 for(const [i,n] of sizes.entries()){
  const k=6+i*16;table[k]=table[k+1]=n%256;table.writeUInt16LE(1,k+4);table.writeUInt16LE(32,k+6);
  table.writeUInt32LE(buffers.get(n).length,k+8);table.writeUInt32LE(offset,k+12);offset+=buffers.get(n).length;
 }
 fs.writeFileSync('Letter.ico',Buffer.concat([table,...sizes.map(n=>buffers.get(n))]));
 if(process.platform==='darwin')execFileSync('iconutil',['-c','icns','-o','Letter.icns',set]);
 console.log(set);
})().catch(e=>{console.error(e);process.exitCode=1});
