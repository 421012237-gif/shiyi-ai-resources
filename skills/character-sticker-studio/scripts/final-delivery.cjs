'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const URL='https://sticker.weixin.qq.com/cgi-bin/mmemoticon-bin/readtemplate?t=home/index';
const FINAL_NAMES=['01_GIF表情包.zip','02_投稿配套文件.zip','03_上传教程.txt'];
const CHECKS=['style','details','spatial','meaning_caption','caption_visual','transparency_edges','motion'];
const {STYLE_ID,STYLE_GATE_CHECKS,STYLE_REFERENCE_HASHES}=require('./style-standard.cjs');
function meaningAllowed(c,meaning){
 if(/^[\p{Script=Han}]{1,4}$/u.test(meaning))return true;
 const exception=c.production?.locked_meaning_punctuation_override;
 const hanCount=(meaning.match(/\p{Script=Han}/gu)||[]).length;
 return c.target==='personal'&&exception?.confirmed===true&&typeof exception.reason==='string'&&exception.reason.trim()&&Array.isArray(exception.values)&&exception.values.includes(meaning)&&hanCount>=1&&hanCount<=4&&/^[\p{Script=Han}!?！？～~…。，、]+$/u.test(meaning);
}
function renderTemplate(name,values){
 const source=fs.readFileSync(path.join(__dirname,'../assets/delivery',name),'utf8');
 const text=source.replace(/\{\{([A-Z_]+)\}\}/g,(_,key)=>{
  if(!(key in values))throw new Error('Unknown tutorial field: '+key);
  return String(values[key]);
 });
 if(/\{\{|\}\}/.test(text))throw new Error('Unresolved tutorial field');
 return text;
}
// Verify the actual uncompressed archives produced by zipStore, not just the source directory.
function verifyZip(file,expected,crc32){
 const data=fs.readFileSync(file),entries=new Map();let offset=0;
 while(offset+4<=data.length&&data.readUInt32LE(offset)===0x04034b50){
  if(offset+30>data.length)throw new Error('Truncated ZIP header');
  const flags=data.readUInt16LE(offset+6),method=data.readUInt16LE(offset+8),size=data.readUInt32LE(offset+18),original=data.readUInt32LE(offset+22),n=data.readUInt16LE(offset+26),extra=data.readUInt16LE(offset+28);
  if(flags!==0x800||method!==0||size!==original)throw new Error('Unexpected ZIP encoding');
  const start=offset+30+n+extra,end=start+size;
  if(end>data.length)throw new Error('Truncated ZIP data');
  const name=data.subarray(offset+30,offset+30+n).toString('utf8'),body=data.subarray(start,end);
  if(entries.has(name)||!Object.hasOwn(expected,name))throw new Error('Unexpected or duplicate ZIP member: '+name);
  if(crc32(body)!==data.readUInt32LE(offset+14)||sha(body)!==expected[name])throw new Error('ZIP member mismatch: '+name);
  entries.set(name,{sha256:sha(body),bytes:body.length});offset=end;
 }
 const centralOffset=offset;let centralCount=0;
 while(offset+4<=data.length&&data.readUInt32LE(offset)===0x02014b50){
  if(offset+46>data.length)throw new Error('Truncated central directory');
  const n=data.readUInt16LE(offset+28),extra=data.readUInt16LE(offset+30),comment=data.readUInt16LE(offset+32),local=data.readUInt32LE(offset+42);
  const name=data.subarray(offset+46,offset+46+n).toString('utf8');
  if(!entries.has(name)||local>=centralOffset||data.readUInt32LE(local)!==0x04034b50)throw new Error('Invalid central directory');
  centralCount++;offset+=46+n+extra+comment;
 }
 if(offset+22!==data.length||data.readUInt32LE(offset)!==0x06054b50||data.readUInt16LE(offset+20)!==0||data.readUInt16LE(offset+10)!==centralCount||data.readUInt32LE(offset+16)!==centralOffset||data.readUInt32LE(offset+12)!==offset-centralOffset||centralCount!==entries.size||entries.size!==Object.keys(expected).length)throw new Error('Invalid ZIP directory or entry count');
 return Object.fromEntries(entries);
}
async function finalizeProject(root,c,h){
 const report=await h.validate(root,c),blocking=[...report.blocking];
 const production=c.production||{},master=production.master||{};
 const styleGate=production.style_gate||{};
 if(!Number.isInteger(production.expected_count)||production.expected_count!==c.items.length||production.quantity_confirmed!==true)blocking.push('Confirmed quantity does not match the item count');
 if(production.meanings_confirmed!==true)blocking.push('Meaning list has not been confirmed');
 const finalOnly=production.workflow?.review_timing==='final_only';
 const recordedMaster=master.status==='confirmed'||(finalOnly&&master.status==='production_reference');
 if(!recordedMaster||typeof master.confirmation!=='string'||!master.confirmation.trim())blocking.push('Character master confirmation or production-reference provenance is missing');
 try{if(sha(fs.readFileSync(h.inside(root,master.source)))!==master.sha256)blocking.push('Character master digest is missing or stale');}catch(e){blocking.push('Character master: '+e.message);}
 if(styleGate.status!=='passed'||styleGate.style_id!==STYLE_ID||styleGate.master_sha256!==master.sha256||
    !styleGate.references||Object.entries(STYLE_REFERENCE_HASHES).some(([key,value])=>styleGate.references[key]!==value)||
    STYLE_GATE_CHECKS.some(key=>styleGate.checks?.[key]!==true)||
    !Array.isArray(styleGate.comparison_notes)||!styleGate.comparison_notes.some(note=>typeof note==='string'&&note.trim())) {
   blocking.push('Master style gate is missing or stale: compare with the exact wife-white and both male-white originals; preserve the approved identity and outfit');
 }
 for(const item of c.items){
  if(!meaningAllowed(c,item.meaning))blocking.push(item.id+': meaning must be 1–4 Chinese characters unless an exact, confirmed personal-only punctuation exception is recorded');
  if(typeof item.motion_plan!=='string'||!item.motion_plan.trim())blocking.push(item.id+': motion plan missing');
  if(typeof item.caption!=='string'||(item.caption!==''&&!item.caption.trim()))blocking.push(item.id+': exact caption required; use an empty string only for an explicit no-text request');
  for(const key of CHECKS)if((key!=='caption_visual'||item.caption!=='')&&item.visual_review?.checks?.[key]!=='passed')blocking.push(item.id+': visual check missing: '+key);
  const gif=report.items.find(x=>x.id===item.id)?.gif,p=item.playback_review;
  if(!gif||!h.reviewOK(p,gif.sha256,'gif_sha256')||typeof p.player!=='string'||!p.player.trim()||p.light_background!==true||p.dark_background!==true||!Number.isInteger(p.cycles)||p.cycles<1||p.last_first_checked!==true)blocking.push(item.id+': actual playback review missing or stale');
 }
 const support={};
 for(const key of ['cover','icon','banner']){
  try{const checked=report.support?.[key]||await h.supportCheck(root,key,c.support?.[key]);support[key]=checked;if(!h.reviewOK(c.support[key].visual_review,checked.sha256,'file_sha256'))blocking.push(key+': visual review missing or stale');}catch(e){blocking.push(e.message);}
 }
 if(blocking.length)throw new Error('Final delivery blocked:\n'+[...new Set(blocking)].join('\n'));
 const release=c.release||'v1';
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(release))throw new Error('Invalid release name');
 const dest=h.inside(root,'delivery/'+release+'-final',false),record=h.inside(root,'delivery/'+release+'-final-check.json',false);
 if(fs.existsSync(dest)||fs.existsSync(record))throw new Error('Final release already exists; choose a new release');
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 const staging=fs.mkdtempSync(path.join(path.dirname(dest),'.finalize-'));
 let published=false,recordCreated=false;
 try{
  const handoff=path.join(staging,'handoff'),gifs=path.join(staging,'gifs'),assets=path.join(staging,'support');
  for(const dir of [handoff,gifs,assets])fs.mkdirSync(dir);
  const expectedGIF={},expectedSupport={};
  for(const item of c.items){
   const name=item.id+'-'+item.meaning+'.gif',source=h.inside(root,'renders/'+item.id+'/'+item.revision+'/sticker.gif');
   const data=fs.readFileSync(source),expected=report.items.find(x=>x.id===item.id).gif.sha256;
   if(sha(data)!==expected)throw new Error('GIF changed during delivery: '+item.id);
   fs.writeFileSync(path.join(gifs,name),data);expectedGIF[name]=expected;
  }
  const supportNames={cover:'封面_240x240.png',icon:'图标_50x50.png',banner:'横幅_750x400.'+(support.banner.format==='jpeg'?'jpg':'png')};
  for(const [key,name] of Object.entries(supportNames)){
   const data=fs.readFileSync(h.inside(root,support[key].source));
   if(sha(data)!==support[key].sha256)throw new Error('Support changed during delivery: '+key);
   fs.writeFileSync(path.join(assets,name),data);expectedSupport[name]=sha(data);
  }
  let ruleReview=c.target==='wechat_album'?'项目记录 '+c.platform.reviewed_on+' 已核对官方来源：'+c.platform.source+'；提交前仍按当前后台检查。':'当前官方后台要求未实时核验；本包按本地规范快照制作，未登录、上传或提交，不保证审核通过。';
  const personalExceptions=c.items.filter(i=>!/^[\p{Script=Han}]{1,4}$/u.test(i.meaning)).map(i=>i.meaning);
  if(c.target==='personal'&&personalExceptions.length)ruleReview+=' 本包按本人明确要求保留含标点原文：'+personalExceptions.join('、')+'。这是私人制作例外，不表示正式投稿后台接受；若被拒绝，先保留报错并向本人确认，不擅改含义词或画面字幕。';
  const aiUse=production.ai_assisted===true?'本项目记录使用了AI辅助制作。':production.ai_assisted===false?'本项目记录未使用AI辅助制作，请本人核对这一记录。':'本项目未记录AI参与情况，请本人按真实制作过程核对。';
  const values={ALBUM_NAME:c.album?.name||'本套表情',COUNT:c.items.length,BANNER_FILE:supportNames.banner,RULE_REVIEW:ruleReview,AI_USE:aiUse};
  const info=values.ALBUM_NAME+'｜投稿信息与含义词\n\n专辑名称：'+values.ALBUM_NAME+'\n介绍：'+(c.album?.description||'未填写，请本人据实补齐')+'\n署名信息：'+(c.album?.creator||'未填写，请本人据实核对字段')+'\n\n署名、肖像人物与版权方不能自动等同；授权与AI申报按真实情况核对。\n\n编号\t含义词\tGIF文件\n'+c.items.map(i=>i.id+'\t'+i.meaning+'\t'+i.id+'-'+i.meaning+'.gif').join('\n')+'\n';
  const texts={'投稿信息与含义词.txt':info,'投稿前核对.txt':renderTemplate('submission-check.txt',values)};
  for(const [name,text] of Object.entries(texts)){const data=Buffer.from(text,'utf8');fs.writeFileSync(path.join(assets,name),data);expectedSupport[name]=sha(data);}
  const guide=renderTemplate('upload-guide.txt',values);
  if(!guide.includes(URL))throw new Error('Tutorial must contain the complete official URL');
  fs.writeFileSync(path.join(handoff,FINAL_NAMES[2]),guide,'utf8');
  h.zipStore(gifs,path.join(handoff,FINAL_NAMES[0]));h.zipStore(assets,path.join(handoff,FINAL_NAMES[1]));
  const gifEntries=verifyZip(path.join(handoff,FINAL_NAMES[0]),expectedGIF,h.crc32),supportEntries=verifyZip(path.join(handoff,FINAL_NAMES[1]),expectedSupport,h.crc32);
  const actual=fs.readdirSync(handoff).sort();
  if(JSON.stringify(actual)!==JSON.stringify([...FINAL_NAMES].sort()))throw new Error('Final directory must contain exactly three files');
  const files=FINAL_NAMES.map(name=>{const data=fs.readFileSync(path.join(handoff,name));return {name,bytes:data.length,sha256:sha(data)};});
  const evidence={schema:1,skill_version:require('../package.json').version,review_timing:'final_only',checked_at:new Date().toISOString(),folder:dest,files,gif_count:c.items.length,gif_entries:gifEntries,support_entries:supportEntries,crc_checked:true,source_hashes_match:true,guide_url:URL,final_directory_count:3,submitted:false,platform_acceptance:'not_guaranteed',visual_evidence:'Final delivery review supplied digest-bound visual and playback records. No intermediate acceptance stages are required; tools do not infer aesthetic correctness.'};
  // Reserve the record before publishing to avoid overwriting a concurrent release.
  fs.writeFileSync(record,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});recordCreated=true;
  if(fs.existsSync(dest))throw new Error('Final release appeared during delivery');
  fs.renameSync(handoff,dest);published=true;
  return {folder:dest,files,internal_report:record,submitted:false};
 }catch(e){if(recordCreated&&!published)fs.rmSync(record,{force:true});throw e;}
 finally{fs.rmSync(staging,{recursive:true,force:true});}
}
module.exports={finalizeProject,verifyZip,renderTemplate,meaningAllowed,FINAL_NAMES,CHECKS,STYLE_GATE_CHECKS,STYLE_REFERENCE_HASHES,URL};
