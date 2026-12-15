// Runs inside an offline, throwaway headless process with the product scripts.
const lab=(()=>{
 const ok=(condition,step)=>{if(!condition)throw Error(step)};
 const same=(actual,expected,step)=>ok(JSON.stringify(actual)===JSON.stringify(expected),step);
 async function refused(call,code,step){
  try{await call()}catch(e){if(e.code===code)return;throw e}
  throw Error(step);
 }
 const decode=s=>Uint8Array.from(atob(s.split(',').pop()),c=>c.charCodeAt(0));
 const photoSource=url=>new Blob([decode(url)],{type:url.slice(5,url.indexOf(';'))});
 const store=personalJournal.open(filing);
 function open(scope,overrides={}){
  return personalSync.open({scope,store,filing,templates:templatePreset,photoSource,...overrides});
 }
 function wire(scope){
  return {
   scope,list:()=>fixtureStore(scope,'list'),
   async read(token,index){
    const bytes=await fixtureStore(scope,'read',token,index);
    if(bytes===null)throw Object.assign(Error('等待本地模拟目录补齐'),{waiting:true});
    return new Blob([decode(bytes)]);
   },
   async put(key,blob,index){return fixtureStore(scope,'put',key,index,(await filing.url(blob)).split(',')[1])}
  };
 }
 function result(r,values={},stage='同步'){
  for(const [key,value] of Object.entries({received:0,written:0,missing:0,waiting:0,conflicts:0,pending:0,issues:[],...values}))
   same(r[key],value,stage+' / '+key+' 预期 '+value+' 实际 '+r[key]);
 }
 async function single(api,id){
  const entries=await api.list();
  ok(entries.length===1&&entries[0].id===id,'资料库被混入其他记录');
  return entries[0];
 }
 return {ok,same,refused,open,wire,store,result,single,photoSource,decode};
})();
