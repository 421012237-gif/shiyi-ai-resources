#!/usr/bin/env node
'use strict';
// Freeze confirmed decisions and bind asynchronous artwork to an explicit item.
// This checks provenance and text, not pixels, aesthetics or actual playback.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const digest=p=>hash(fs.readFileSync(p));
const encode=x=>JSON.stringify(x,null,2)+'\n';
function inside(root,rel){
 if(typeof rel!=='string'||!rel||path.isAbsolute(rel))throw Error('Expected a project-relative path');
 const file=path.resolve(root,rel),base=fs.realpathSync(root),prefix=base+path.sep;
 if(!file.startsWith(path.resolve(root)+path.sep))throw Error('Path leaves project');
 let ancestor=file;while(!fs.existsSync(ancestor))ancestor=path.dirname(ancestor);
 const real=fs.realpathSync(ancestor);if(real!==base&&!real.startsWith(prefix))throw Error('Symlink leaves project');
 return file;
}
function safe(s){if(typeof s!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(s))throw Error('Invalid id/revision');return s;}
function snapshot(c){
 const p=c.production||{};
 return {target:c.target,expected_count:p.expected_count,style_id:p.style_id,master:p.master?{source:p.master.source,sha256:p.master.sha256}:null,
  caption_style:p.caption_style?{id:p.caption_style.id,source:p.caption_style.source}:null,character_spec:p.character_spec?{source:p.character_spec.source,sha256:p.character_spec.sha256}:null,personal_meaning_exceptions:p.locked_meaning_punctuation_override||null,
  items:c.items.map(i=>({id:i.id,meaning:i.meaning,caption:typeof i.caption==='string'?i.caption:null}))};
}
function readLock(root,c){
 const rel=c.production?.lock?.source||'production-lock.json',file=inside(root,rel);
 if(!fs.existsSync(file)){if(c.production?.lock?.required)throw Error('Production lock is missing');return null;}
 const bytes=fs.readFileSync(file),sha256=hash(bytes),data=JSON.parse(bytes);
 if(data.schema!==1||!data.confirmation?.trim())throw Error('Invalid production lock');
 if(c.production?.lock?.sha256&&c.production.lock.sha256!==sha256)throw Error('Production lock digest changed');
 return {file,sha256,data};
}
function checkProjectLock(root,c){
 try{
  const lock=readLock(root,c);if(!lock)return [];
  if(JSON.stringify(snapshot(c))!==JSON.stringify(lock.data.frozen))throw Error('Confirmed text, quantity, identity or caption style changed; do not silently relock');
  for(const record of [lock.data.frozen.master,lock.data.frozen.character_spec].filter(Boolean))if(digest(inside(root,record.source))!==record.sha256)throw Error('Locked master or character specification changed');
  return [];
 }catch(e){return ['Production lock: '+e.message];}
}
function inputs(root,item){
 const refs=[...new Set([item.source,item.original_sheet,...(item.frames||[])].filter(Boolean))].sort();
 if(!refs.length)throw Error('No source artwork configured');
 return refs.map(source=>({source,sha256:digest(inside(root,source))}));
}
const bindingRel=i=>'source-bindings/'+safe(i.id)+'/'+safe(i.revision)+'.json';
function checkSourceBinding(root,c,item){
 try{
  const lock=readLock(root,c);if(!lock?.data.require_source_binding)return [];
  const receipt=JSON.parse(fs.readFileSync(inside(root,bindingRel(item)),'utf8'));
  if(receipt.id!==item.id||receipt.revision!==item.revision||receipt.caption!==item.caption||receipt.meaning!==item.meaning||receipt.lock_sha256!==lock.sha256||JSON.stringify(receipt.inputs)!==JSON.stringify(inputs(root,item)))throw Error('Source binding is stale or belongs to another item');
  return [];
 }catch(e){return [item.id+': source binding: '+e.message];}
}
function exclusive(file,data){
 if(fs.existsSync(file)){if(fs.readFileSync(file,'utf8')!==encode(data))throw Error('Existing record is immutable: '+file);return;}
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,encode(data),{flag:'wx'});
}
function assertLocked(root,c){const errors=checkProjectLock(root,c);if(errors.length)throw Error(errors.join('\n'));const lock=readLock(root,c);if(!lock)throw Error('Freeze confirmed decisions before batch work');return lock;}
function adoptReceipt(root,c,item,lockHash){
 const dir='renders/'+safe(item.id)+'/'+safe(item.revision),report=JSON.parse(fs.readFileSync(inside(root,dir+'/render-report.json'),'utf8')),sha=digest(inside(root,dir+'/sticker.gif'));
 if(report.gif?.sha256!==sha||item.visual_review?.status!=='passed'||item.visual_review.gif_sha256!==sha||item.visual_review.checks?.caption_visual!=='passed'||item.playback_review?.status!=='passed'||item.playback_review.gif_sha256!==sha)throw Error('Cannot adopt unreviewed or stale export: '+item.id);
 for(const r of report.sources||[])if(digest(inside(root,r.path))!==r.sha256)throw Error('Export source changed: '+item.id);
 return {schema:1,id:item.id,revision:item.revision,meaning:item.meaning,caption:item.caption,lock_sha256:lockHash,inputs:inputs(root,item),basis:'adopted_existing_digest_bound_visual_and_playback_records',reviewed_gif_sha256:sha};
}
function lockProject(root,c,confirmation,{adoptReviewed=false}={}){
 const p=c.production||{};
 if(!confirmation?.trim()||p.quantity_confirmed!==true||p.meanings_confirmed!==true||p.expected_count!==c.items.length||p.master?.status!=='confirmed')throw Error('Quantity, text and master must be confirmed before locking');
 for(const i of c.items)if(typeof i.caption!=='string')throw Error('Store exact caption separately, including an empty string for no text');
 for(const r of [p.master,p.character_spec].filter(Boolean))if(digest(inside(root,r.source))!==r.sha256)throw Error('Master or character specification digest is stale');
 const file=inside(root,'production-lock.json');if(fs.existsSync(file)){
  assertLocked(root,c);return {file,unchanged:true};
 }
 const data={schema:1,confirmation,require_source_binding:true,frozen:snapshot(c)},sha=hash(Buffer.from(encode(data)));
 const receipts=adoptReviewed?c.items.map(i=>[inside(root,bindingRel(i)),adoptReceipt(root,c,i,sha)]):[];
 // Validate every adoption before writing anything. No new visual approval is created.
 for(const [dest] of receipts)if(fs.existsSync(dest))throw Error('Existing binding would be overwritten');
 exclusive(file,data);for(const [dest,receipt] of receipts)exclusive(dest,receipt);
 p.lock={source:'production-lock.json',sha256:sha,required:true};c.production=p;
 fs.writeFileSync(path.join(root,'project.json'),encode(c));
 return {file,sha256:sha,adopted_existing_reviews:receipts.length};
}
function ticket(root,c,id){
 const lock=assertLocked(root,c),i=c.items.find(x=>x.id===id);if(!i)throw Error('Unknown id');
 return {schema:1,id:i.id,revision:i.revision,meaning:i.meaning,caption:i.caption,lock_sha256:lock.sha256,master:lock.data.frozen.master,character_spec:lock.data.frozen.character_spec,motion_plan:i.motion_plan};
}
function bindSource(root,c,job,observedCaption){
 const expected=ticket(root,c,job.id),i=c.items.find(x=>x.id===job.id);
 if(JSON.stringify(job)!==JSON.stringify(expected))throw Error('Generation ticket belongs to another item, revision or locked specification');
 if(typeof observedCaption!=='string'||observedCaption!==i.caption)throw Error('Observed caption does not match the exact locked caption');
 const receipt={schema:1,id:i.id,revision:i.revision,meaning:i.meaning,caption:i.caption,lock_sha256:expected.lock_sha256,inputs:inputs(root,i),basis:'operator_inspected_source_and_transcribed_caption'};
 const file=inside(root,bindingRel(i));exclusive(file,receipt);return {file,id:i.id,revision:i.revision,visual_review:'still_required'};
}
function main(){
 const [command,...rest]=process.argv.slice(2),a={};
 for(let n=0;n<rest.length;n++){const key=rest[n];if(key==='--adopt-reviewed'){a.adopt=true;continue;}if(!['--project','--id','--confirmation','--output','--ticket','--observed-caption'].includes(key)||n+1>=rest.length)throw Error('Unknown or incomplete option: '+key);a[key.slice(2)]=rest[++n];}
 if(!a.project)throw Error('Usage: production-lock.cjs lock|check|ticket|bind --project DIR');
 const root=path.resolve(a.project),c=JSON.parse(fs.readFileSync(path.join(root,'project.json'),'utf8'));let result;
 if(command==='lock')result=lockProject(root,c,a.confirmation,{adoptReviewed:a.adopt});
 else if(command==='check'){const blocking=[...checkProjectLock(root,c),...c.items.flatMap(i=>checkSourceBinding(root,c,i))];result={blocking,ready:blocking.length===0};if(blocking.length)process.exitCode=2;}
 else if(command==='ticket'){result=ticket(root,c,a.id);if(a.output){const out=inside(root,a.output);exclusive(out,result);result={file:out,id:result.id,revision:result.revision};}}
 else if(command==='bind'){if(!a.ticket)throw Error('--ticket is required');const job=JSON.parse(fs.readFileSync(inside(root,a.ticket),'utf8'));result=bindSource(root,c,job,a['observed-caption']);}
 else throw Error('Expected lock|check|ticket|bind');
 console.log(JSON.stringify(result,null,2));
}
if(require.main===module){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={snapshot,readLock,checkProjectLock,checkSourceBinding,lockProject,ticket,bindSource};
