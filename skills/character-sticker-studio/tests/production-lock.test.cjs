'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {lockProject,checkProjectLock,checkSourceBinding,ticket,bindSource}=require('../scripts/production-lock.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'shiyi-lock-test-'));
 fs.mkdirSync(path.join(root,'references'));fs.mkdirSync(path.join(root,'source'));
 fs.writeFileSync(path.join(root,'references/master.png'),'synthetic identity bytes, not artwork');
 fs.writeFileSync(path.join(root,'source/01.png'),'synthetic source bytes, not artwork');
 const c={schema:1,target:'personal',production:{expected_count:1,quantity_confirmed:true,meanings_confirmed:true,style_id:'shiyi-original24-v1',master:{source:'references/master.png',sha256:hash(fs.readFileSync(path.join(root,'references/master.png'))),status:'confirmed'},caption_style:{id:'shiyi-wine-semantic-v1',source:'skill_default'}},items:[{id:'01',revision:'v1',meaning:'嗯嗯',caption:'嗯嗯',source:'source/01.png',motion_plan:'Synthetic fixture only'}]};
 fs.writeFileSync(path.join(root,'project.json'),JSON.stringify(c));return {root,c};
}
test('locking preserves identical meaning/caption, exact punctuation and freezes confirmed fields',()=>{
 const {root,c}=fixture();try{
  c.items[0].meaning='呸呸呸！';c.items[0].caption='呸呸呸！';lockProject(root,c,'Synthetic user-confirmation fixture');
  assert.deepEqual(checkProjectLock(root,c),[]);assert.equal(c.items[0].meaning,c.items[0].caption);
  c.items[0].caption='呸呸呸';assert.match(checkProjectLock(root,c).join(),/Confirmed text/);
  assert.throws(()=>lockProject(root,c,'Do not overwrite'),/Confirmed text/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('a locked quantity or master cannot drift and a missing lock cannot silently fall back',()=>{
 const {root,c}=fixture();try{
  lockProject(root,c,'Synthetic fixture');c.production.expected_count=24;assert.match(checkProjectLock(root,c).join(),/quantity/);c.production.expected_count=1;
  fs.appendFileSync(path.join(root,'references/master.png'),'changed');assert.match(checkProjectLock(root,c).join(),/master/);
  fs.unlinkSync(path.join(root,'production-lock.json'));assert.match(checkProjectLock(root,c).join(),/missing/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('wrong asynchronous caption is rejected before binding; exact caption and source hash pass',()=>{
 const {root,c}=fixture();try{
  lockProject(root,c,'Synthetic fixture');const job=ticket(root,c,'01');
  assert.match(checkSourceBinding(root,c,c.items[0]).join(),/source binding/);
  assert.throws(()=>bindSource(root,c,job,'别的编号字幕'),/Observed caption/);
  assert.equal(fs.existsSync(path.join(root,'source-bindings')),false);
  bindSource(root,c,job,'嗯嗯');assert.deepEqual(checkSourceBinding(root,c,c.items[0]),[]);
  fs.appendFileSync(path.join(root,'source/01.png'),'changed');assert.match(checkSourceBinding(root,c,c.items[0]).join(),/stale/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('stale revision tickets and project-escaping source paths are rejected',()=>{
 const {root,c}=fixture();try{
  lockProject(root,c,'Synthetic fixture');const job=ticket(root,c,'01');c.items[0].revision='v2';
  assert.throws(()=>bindSource(root,c,job,'嗯嗯'),/another item, revision/);
  c.items[0].source='../outside.png';assert.throws(()=>bindSource(root,c,ticket(root,c,'01'),'嗯嗯'),/leaves project/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('unconfirmed work cannot be frozen or adopted as if reviewed',()=>{
 const {root,c}=fixture();try{
  c.production.meanings_confirmed=false;assert.throws(()=>lockProject(root,c,'Synthetic fixture'),/must be confirmed/);
  c.production.meanings_confirmed=true;assert.throws(()=>lockProject(root,c,'Synthetic fixture',{adoptReviewed:true}));
  assert.equal(fs.existsSync(path.join(root,'production-lock.json')),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('legacy projects without a lock remain readable, and checks never invent a visual approval',()=>{
 const {root,c}=fixture();try{assert.deepEqual(checkProjectLock(root,c),[]);assert.deepEqual(checkSourceBinding(root,c,c.items[0]),[]);assert.equal(c.items[0].visual_review,undefined);assert.throws(()=>ticket(root,c,'01'),/Freeze confirmed/);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
