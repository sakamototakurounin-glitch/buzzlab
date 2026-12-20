const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('vocab/index.html','utf8');
const source=html.slice(html.indexOf('/* 単語帳リストの1冊'),html.indexOf('/* import */'));
const list={name:'Unit 1',words:[{en:'apple',jp:'りんご',example:'a\tb\nc',star:0},{en:'pear',jp:'なし',star:2}]};
const original=JSON.stringify(list);let blob,link={},clicked=0,alerts=0;
const ctx={viewMode:'list',currentList:()=>list,currentFile:()=>({name:'My/File'}),Blob,URL:{createObjectURL(b){blob=b;return 'blob:test'},revokeObjectURL(){}},document:{createElement:()=>Object.assign(link,{click(){clicked++},remove(){}}),body:{appendChild(){}}},setTimeout:f=>f(),alert:()=>alerts++};
ctx.wordsForView=()=>ctx.viewMode==='listStar2'?list.words.filter(w=>w.star===2):list.words;
vm.createContext(ctx);vm.runInContext(source,ctx);
(async()=>{
  ctx.exportCurrentList();
  assert.equal(await blob.text(),'apple\tりんご\ta b c\npear\tなし\t');assert.equal(link.download,'My_File_Unit 1.tsv');
  ctx.viewMode='listStar2';ctx.exportCurrentList();
  assert.equal(await blob.text(),'pear\tなし\t');assert.equal(link.download,'My_File_Unit 1_star2.tsv');
  list.words.forEach(w=>w.star=0);ctx.exportCurrentList();assert.equal(alerts,1);assert.equal(clicked,2);
  list.words[1].star=2;assert.equal(JSON.stringify(list),original);
  console.log('PASS: current list export, filter suffix, TSV escaping, empty view, no data changes');
})().catch(e=>{console.error(e);process.exitCode=1});
