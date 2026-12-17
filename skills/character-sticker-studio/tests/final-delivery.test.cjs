'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),crypto=require('node:crypto');
const sharp=require('sharp');
const cli=path.resolve(__dirname,'../scripts/sticker-kit.cjs');
const {zipStore,crc32}=require(cli);
const {verifyZip,URL,FINAL_NAMES,CHECKS,STYLE_GATE_CHECKS,STYLE_REFERENCE_HASHES}=require('../scripts/final-delivery.cjs');
const {STYLE_ID}=require('../scripts/style-standard.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const run=(root,command,extra=[])=>cp.spawnSync(process.execPath,[cli,command,'--project',root,...extra],{encoding:'utf8',env:process.env});
const load=root=>JSON.parse(fs.readFileSync(path.join(root,'project.json')));
const save=(root,c)=>fs.writeFileSync(path.join(root,'project.json'),JSON.stringify(c,null,2));
async function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'shiyi-finalize-test-'));
 assert.equal(run(root,'init').status,0);
 const frames=[];
 for(let n=0;n<4;n++){
  const data=Buffer.alloc(80*80*4);
  for(let y=18;y<65;y++)for(let x=22;x<58;x++){const at=(y*80+x)*4;data[at]=90+n*35;data[at+1]=140;data[at+2]=120;data[at+3]=255;}
  frames.push({input:await sharp(data,{raw:{width:80,height:80,channels:4}}).png().toBuffer(),left:n%2*80,top:Math.floor(n/2)*80});
 }
 await sharp({create:{width:160,height:160,channels:4,background:'#00000000'}}).composite(frames).png().toFile(path.join(root,'source/01.png'));
 const exported=run(root,'export',['--id','01']);assert.equal(exported.status,0,exported.stderr);
 const report=JSON.parse(exported.stdout),c=load(root);
 c.album.name='管线测试';c.album.creator='';
 const masterHash=hash(fs.readFileSync(path.join(root,'source/01.png')));
 c.production={style_id:STYLE_ID,style_gate:{status:'passed',style_id:STYLE_ID,references:{...STYLE_REFERENCE_HASHES},master_sha256:masterHash,checks:Object.fromEntries(STYLE_GATE_CHECKS.map(k=>[k,true])),comparison_notes:['Synthetic fixture exercises the gate only; it is not aesthetic approval.']},caption_style:{id:'shiyi-wine-semantic-v1',status:'locked',source:'skill_default',confirmation:'Synthetic fixture uses the default caption-style gate.'},expected_count:1,quantity_confirmed:true,meanings_confirmed:true,master:{source:'source/01.png',sha256:masterHash,status:'confirmed',confirmation:'Synthetic fixture only; not a real customer confirmation or visual approval.'}};
 const i=c.items[0];i.motion_plan='Synthetic color changes for pipeline testing only.';
 i.visual_review={status:'passed',gif_sha256:report.gif.sha256,checks:Object.fromEntries(CHECKS.map(k=>[k,'passed'])),notes:['Synthetic fixture for automated format/pipeline testing only.']};
 i.playback_review={status:'passed',gif_sha256:report.gif.sha256,player:'Synthetic fixture; no actual character visual review claimed.',light_background:true,dark_background:true,cycles:1,last_first_checked:true,notes:['Test-only record for gating behavior.']};
 for(const [key,w,h] of [['cover',240,240],['icon',50,50],['banner',750,400]]){
  const raw=Buffer.alloc(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const at=(y*w+x)*4;raw[at]=100;raw[at+1]=150;raw[at+2]=180;raw[at+3]=key==='banner'||(x>5&&x<w-6&&y>5&&y<h-6)?255:0;}
  const source='source/'+key+'.png';await sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toFile(path.join(root,source));
  c.support[key]={source,visual_review:{status:'passed',file_sha256:hash(fs.readFileSync(path.join(root,source))),notes:['Synthetic format fixture; not aesthetic approval.']}};
 }
 save(root,c);return root;
}
function noFinal(root){assert.equal(fs.existsSync(path.join(root,'delivery/v1-final')),false);assert.equal(fs.existsSync(path.join(root,'delivery/v1-final-check.json')),false);}
test('finalize emits exactly three customer files, checked archives and complete tutorial; input records stay unchanged',async()=>{
 const root=await fixture();try{
  const before=fs.readFileSync(path.join(root,'project.json'));
  const r=run(root,'finalize');assert.equal(r.status,0,r.stderr);const out=JSON.parse(r.stdout);
  assert.deepEqual(fs.readdirSync(out.folder).sort(),[...FINAL_NAMES].sort());
  assert.deepEqual(fs.readFileSync(path.join(root,'project.json')),before);
  const evidence=JSON.parse(fs.readFileSync(out.internal_report));
  assert.equal(evidence.gif_count,1);assert.equal(Object.keys(evidence.gif_entries).length,1);assert.equal(Object.keys(evidence.support_entries).length,5);assert.equal(evidence.crc_checked,true);
  assert.ok(evidence.gif_entries['01-你好.gif']);
  const guide=fs.readFileSync(path.join(out.folder,'03_上传教程.txt'),'utf8');
  assert.ok(guide.includes(URL));assert.match(guide,/共1个/);assert.match(guide,/横幅_750x400.png/);assert.doesNotMatch(guide,/\{\{|\}\}/);assert.match(guide,/未实时核验/);
  for(const f of evidence.files)assert.equal(hash(fs.readFileSync(path.join(out.folder,f.name))),f.sha256);
  const retry=run(root,'finalize');assert.notEqual(retry.status,0);assert.match(retry.stderr,/already exists/);
  for(const f of evidence.files)assert.equal(hash(fs.readFileSync(path.join(out.folder,f.name))),f.sha256);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('personal mode still blocks missing support and leaves no final release',async()=>{
 const root=await fixture();try{const c=load(root);delete c.support.banner;save(root,c);const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/Missing support asset: banner/);noFinal(root);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('a production reference needs no intermediate approval in final-only workflow and is not relabeled confirmed',async()=>{
 const root=await fixture();try{
  const c=load(root);c.production.master.status='production_reference';c.production.master.confirmation='Synthetic production-reference provenance, not customer approval.';delete c.production.workflow;save(root,c);
  const legacy=run(root,'finalize');assert.notEqual(legacy.status,0);assert.match(legacy.stderr,/production-reference provenance/);noFinal(root);
  c.production.workflow={review_timing:'final_only',intermediate_reviews:false,default_sample_approval:false};save(root,c);
  const result=run(root,'finalize');assert.equal(result.status,0,result.stderr);assert.equal(load(root).production.master.status,'production_reference');
  const out=JSON.parse(result.stdout),evidence=JSON.parse(fs.readFileSync(out.internal_report));assert.equal(evidence.review_timing,'final_only');assert.equal(evidence.skill_version,require('../package.json').version);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('stale playback digest, unobserved backgrounds and missing required visual criteria block final delivery',async()=>{
 const root=await fixture();try{
  const c=load(root);c.items[0].playback_review.gif_sha256='0'.repeat(64);c.items[0].playback_review.dark_background=false;delete c.items[0].visual_review.checks.spatial;save(root,c);
  const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/playback review missing or stale/);assert.match(r.stderr,/visual check missing: spatial/);noFinal(root);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('caption style and decoration metadata remain advisory when caption appearance has been reviewed',async()=>{
 const root=await fixture();try{
  const c=load(root);c.production.caption_style={id:'any-project-caption-style',status:'draft'};delete c.items[0].caption_decoration;save(root,c);
  const r=run(root,'finalize');assert.equal(r.status,0,r.stderr);assert.ok(fs.existsSync(path.join(root,'delivery/v1-final/01_GIF表情包.zip')));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('missing or whitespace-only caption fails even when review flags are present',async()=>{
 const root=await fixture();try{
  const c=load(root);
  for(const caption of [undefined,'   ','　',null]){
   c.items[0].caption=caption;save(root,c);
   const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/exact caption required/);noFinal(root);
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('missing actual caption visual review blocks a captioned final release, but no-text work is supported',async()=>{
 const root=await fixture();try{
  const c=load(root);delete c.items[0].visual_review.checks.caption_visual;save(root,c);
  const rejected=run(root,'finalize');assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/visual check missing: caption_visual/);noFinal(root);
  c.items[0].caption='';save(root,c);const noText=run(root,'finalize');assert.equal(noText.status,0,noText.stderr);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('missing or stale master style comparison blocks final delivery',async()=>{
 const root=await fixture();try{
  const c=load(root);c.production.style_gate.master_sha256='0'.repeat(64);c.production.style_gate.checks.meaningful_bust_depth=false;c.production.style_gate.comparison_notes=[];save(root,c);
  const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/Master style gate is missing or stale/);noFinal(root);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('single-frame replacement is rejected even if its export-report digest is forged',async()=>{
 const root=await fixture();try{
  const gif=path.join(root,'renders/01/v1/sticker.gif');await sharp(path.join(root,'renders/01/v1/preview.png')).gif().toFile(gif);
  const rp=path.join(root,'renders/01/v1/render-report.json'),report=JSON.parse(fs.readFileSync(rp));report.gif.sha256=hash(fs.readFileSync(gif));fs.writeFileSync(rp,JSON.stringify(report));
  const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/GIF format\/size\/loop validation failed/);noFinal(root);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('unconfirmed quantity, wrong word length, changed master and missing motion plan block delivery',async()=>{
 const root=await fixture();try{
  const c=load(root);c.production.expected_count=24;c.production.quantity_confirmed=false;c.production.meanings_confirmed=false;c.production.master.sha256='0'.repeat(64);c.items[0].meaning='超过四个汉字';c.items[0].motion_plan='';save(root,c);
  const r=run(root,'finalize');assert.notEqual(r.status,0);for(const pattern of [/quantity/,/Meaning list/,/master digest/,/1–4 Chinese/,/motion plan/])assert.match(r.stderr,pattern);noFinal(root);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('formal album mode retains current-rule review gate',async()=>{
 const root=await fixture();try{const c=load(root);c.target='wechat_album';save(root,c);const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/actual current official rule review/);noFinal(root);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('personal punctuation requires an exact confirmed exception and never relaxes formal album rules',async()=>{
 const root=await fixture();try{
  const c=load(root);c.items[0].meaning='真的吗？';save(root,c);assert.notEqual(run(root,'finalize').status,0);noFinal(root);
  c.production.locked_meaning_punctuation_override={confirmed:true,values:['真的吗？'],reason:'Synthetic fixture of an exact user instruction, not a real confirmation.'};save(root,c);
  const allowed=run(root,'finalize');assert.equal(allowed.status,0,allowed.stderr);const out=JSON.parse(allowed.stdout);assert.match(fs.readFileSync(path.join(out.folder,'03_上传教程.txt'),'utf8'),/私人制作例外/);
  const {meaningAllowed}=require('../scripts/final-delivery.cjs');assert.equal(Boolean(meaningAllowed({...c,target:'wechat_album'},'真的吗？')),false);assert.equal(Boolean(meaningAllowed(c,'老婆吖～')),false);assert.equal(Boolean(meaningAllowed(c,'../../外逃')),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('archive verification rejects changed contents and unexpected files',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'shiyi-archive-test-'));
 try{
  const dir=path.join(root,'files');fs.mkdirSync(dir);const body=Buffer.from('透明动态文件测试');fs.writeFileSync(path.join(dir,'01-测试.gif'),body);
  const archive=path.join(root,'test.zip');zipStore(dir,archive);const expected={'01-测试.gif':hash(body)};
  assert.equal(Object.keys(verifyZip(archive,expected,crc32)).length,1);
  assert.throws(()=>verifyZip(archive,{},crc32),/Unexpected/);
  const broken=fs.readFileSync(archive),start=30+broken.readUInt16LE(26)+broken.readUInt16LE(28);broken[start]^=1;fs.writeFileSync(archive,broken);
  assert.throws(()=>verifyZip(archive,expected,crc32),/mismatch/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('JPEG banner names match the actual asset, and AI declarations follow project evidence',async()=>{
 const root=await fixture();try{
  const c=load(root),source='source/banner.jpg';
  await sharp(path.join(root,c.support.banner.source)).flatten().jpeg().toFile(path.join(root,source));
  c.support.banner={source,visual_review:{status:'passed',file_sha256:hash(fs.readFileSync(path.join(root,source))),notes:['Synthetic JPEG fixture only.']}};
  c.production.ai_assisted=true;save(root,c);
  const r=run(root,'finalize');assert.equal(r.status,0,r.stderr);const out=JSON.parse(r.stdout),e=JSON.parse(fs.readFileSync(out.internal_report));
  assert.ok(e.support_entries['横幅_750x400.jpg']);assert.equal(e.support_entries['横幅_750x400.png'],undefined);
  assert.match(fs.readFileSync(path.join(out.folder,'03_上传教程.txt'),'utf8'),/横幅_750x400.jpg/);
  assert.ok(fs.readFileSync(path.join(out.folder,'02_投稿配套文件.zip')).includes(Buffer.from('本项目记录使用了AI辅助制作。')));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('empty transparent support placeholders are rejected even when their digest and review match',async()=>{
 const root=await fixture();try{
  const c=load(root),file=path.join(root,c.support.cover.source);
  await sharp({create:{width:240,height:240,channels:4,background:'#00000000'}}).png().toFile(file);
  c.support.cover.visual_review.file_sha256=hash(fs.readFileSync(file));save(root,c);
  const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/empty transparent placeholder/);noFinal(root);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('final delivery rejects missing male-white standard despite other approval fields',async()=>{
 const root=await fixture();try{const c=load(root);delete c.production.style_gate.references.male_white_shrug_sha256;save(root,c);const r=run(root,'finalize');assert.notEqual(r.status,0);assert.match(r.stderr,/Master style gate is missing or stale/);noFinal(root);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
