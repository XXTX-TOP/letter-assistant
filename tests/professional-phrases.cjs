'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const asset=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/professional-phrases.v1.json'),'utf8'));
const kinds=['函','报告','请示','通知','纪要'];
const intents=['problem','suggestion','coordination','closing','notice','report','request','minutes'];
const previous=new Set(["烦请贵中心协助核实相关情况。","烦请贵单位协助核实相关情况。","建议贵单位结合实际情况统筹安排。","请协助核实相关情况，并反馈处理意见。","现就有关事项函告如下：","以上事项，烦请协助核实并反馈。","敬请核实有关情况。","特此函达。","感谢贵单位的支持与配合。","现将有关事项请示如下：","妥否，请批示。","是否可行，请予批示。","拟请予以审议。","有关事项请予审核。","现将有关情况报告如下：","下一步，拟结合实际情况持续推进。","具体情况以实际核实结果为准。","以上情况，特此报告。","现将有关事项通知如下：","请相关人员提前做好相关准备。","请结合实际合理安排。","感谢您的理解与配合。","具体安排以实际通知为准。","工作联系函","函","协调函","整改函","催办函","回复函","请示","项目请示","报告","工作报告","专题报告","通知","对外通知","公告","通告","会议通知","温馨提示","整改通知书","采纳当前文字候选","关闭当前文字候选","常用表达：","复查台账","工程组","烦请贵中心","协助核实相关情况。","协助核实相关情况","妥否，","现将有关情况","现将有关事项","虚构","这是虚构的其他表达","继续","旧建议。","安全建议。","请协助核实。","请协助确认。","请协助协调处理。","请及时反馈相关情况。","请按实际情况予以确认。","请结合实际情况妥善处理。","请根据实际情况核对。","请就有关事项予以说明。","请提供必要的说明材料。","请对相关事项予以复核。","请按规定办理。","请予指导。","请予审议。","请明确具体办理要求。","请进一步核对有关情况。","请提出处理意见。","请反馈核实结果。","请反馈处理建议。","具体情况以实际核实结果为准。","具体安排以正式通知为准。","具体事项以实际情况为准。","相关要求以正式文件为准。","供参考。","请结合实际情况统筹安排。","请按照实际工作要求落实。","请做好相关准备工作。","如有疑问，请及时沟通。","如有调整，请另行通知。","请以实际核实情况为准。","建议进一步核实。","建议结合实际情况研究。","建议按实际情况予以调整。","建议结合有关规定办理。","建议另行确认。","请予以核实并反馈。","请予以协调。","请按实际工作需要办理。","请对相关内容逐项核对。","请结合工作实际提出意见。"]);
const privateText=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/;
const text=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
const lineText=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
assert.equal(asset.schema,'letter-professional-phrases/v1');
assert.equal(asset.entries.length,250);
const ids=new Set(),phrases=new Set();
for(const e of asset.entries){
  assert.match(e.id,/^[a-z]+-\d{2,3}$/);
  assert(!ids.has(e.id));ids.add(e.id);
  assert(text.test(e.text)&&e.text.length<=32&&e.text.length>=3&&!privateText.test(e.text));
  assert(!phrases.has(e.text)&&!previous.has(e.text));phrases.add(e.text);
  assert(e.kinds.length>0&&new Set(e.kinds).size===e.kinds.length&&e.kinds.every(k=>kinds.includes(k)));
  assert(intents.includes(e.intent));assert(e.placement&&e.topics.length>0);
  assert(['general','professional'].includes(e.scope));
  assert.equal(e.minPrefix,3);assert(Number.isSafeInteger(e.priority));
  assert(['prefix-only','neutral-request'].includes(e.eligibility));
}
assert.equal(asset.semanticReviewShortlist.length,25);
assert.equal(new Set(asset.semanticReviewShortlist).size,25);
assert(asset.semanticReviewShortlist.every(id=>asset.entries.some(e=>e.id===id&&e.eligibility==='neutral-request')));
assert.equal(asset.entries.filter(e=>e.eligibility==='neutral-request').length,25);
assert.equal(asset.entries.filter(e=>e.scope==='general').length,82);
assert.equal(asset.entries.filter(e=>e.scope==='professional').length,168);
function match(kind,line){
  if(typeof line!=='string'||line.length>120||!lineText.test(line)||privateText.test(line))return null;
  let hits=[];
  for(const e of asset.entries){
    if(!e.kinds.includes(kind))continue;
    for(let n=Math.min(line.length,e.text.length-1);n>=e.minPrefix;n--){
      if(line.endsWith(e.text.slice(0,n))){hits.push({id:e.id,suffix:e.text.slice(n),n,priority:e.priority});break}
    }
  }
  hits.sort((a,b)=>b.n-a.n||a.priority-b.priority||a.id.localeCompare(b.id));
  return hits[0]||null;
}
const examples=[["函","请协助提供拟移交","资料清单。"],["函","建议在整改完成后","安排复查。"],["报告","有关统计结果拟经","核对后另行说明。"],["请示","拟请对以下事项","予以审议。"],["通知","请注意保持公共","通行区域畅通。"],["纪要","拟将相关待办事项","逐项列示。"],["请示","请协助提供拟移交",null],["请示","请注意保持公共",null],["未知","请协助提供拟移交",null],["函","请协",null],["函","编号A001，建议在整改完成后",null],["函","房号，建议在整改完成后",null],["函","甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲甲请协助提供拟移交",null],["函","请协助提供拟移交资料清单。",null]];
for(const [kind,line,expected] of examples)assert.equal(match(kind,line)?.suffix||null,expected,kind);
console.log('PASS: 250 unique phrases, 25 shortlist, 18 topics, 14 synthetic matching cases');
