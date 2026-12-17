'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const {STYLE_REFERENCES,STYLE_GATE_CHECKS}=require('../scripts/style-standard.cjs');
const crypto=require('node:crypto');
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shiyi-style-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, '买家解压 目录');
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.cpSync(path.join(__dirname, '..', 'assets', 'style'), path.join(root, 'assets', 'style'), { recursive: true });
  for(const f of ['resolve-style.cjs','style-standard.cjs'])fs.copyFileSync(path.join(__dirname, '..', 'scripts',f), path.join(root, 'scripts',f));
  return root;
}
function run(root) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'resolve-style.cjs')], {
    cwd: os.tmpdir(), encoding: 'utf8'
  });
}
test('relocated package resolves bundled references without original workspace or local index', (t) => {
  const root = fixture(t);
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.ready, true);
  assert.equal(data.customerSuppliesStyleImage, false);
  assert.deepEqual(data.generationReferences.map((r) => r.role), STYLE_REFERENCES.map(r=>r.role));
  assert.deepEqual(data.styleGate.required_reference_files, STYLE_REFERENCES.map(r=>r.file));
  assert.match(data.styleGate.first_master, /caption-free/);
  assert.deepEqual(data.styleGate.required_review_checks, STYLE_GATE_CHECKS);
  assert.ok(data.styleGate.composition_warnings.length >= 3);
  assert.ok(data.styleGate.hard_failures.length >= 4);
  for (const ref of [...data.generationReferences, ...data.reviewReferences]) {
    assert.ok(ref.path.startsWith(fs.realpathSync(root) + path.sep));
    assert.ok(fs.existsSync(ref.path));
  }
});
test('missing hard style gate blocks preparation', (t) => {
  const root = fixture(t);
  const file = path.join(root, 'assets', 'style', 'style-lock.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete manifest.style_gate;
  fs.writeFileSync(file, JSON.stringify(manifest));
  const result = run(root);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /画风记录格式不支持/);
});
test('missing style image blocks preparation instead of silently falling back to text', (t) => {
  const root = fixture(t);
  fs.unlinkSync(path.join(root, 'assets', 'style', 'approved-detail.png'));
  const result = run(root);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /无法使用内置画风样片/);
});
test('modified style image is rejected before drawing', (t) => {
  const root = fixture(t);
  fs.appendFileSync(path.join(root, 'assets', 'style', 'approved-male-white-shrug.png'), 'changed');
  const result = run(root);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /样片内容与记录不符/);
});

test('both male-white examples are mandatory, not optional',t=>{
 const root=fixture(t);fs.unlinkSync(path.join(root,'assets/style/approved-male-white-call.png'));
 assert.equal(run(root).status,2);
});
test('rewriting manifest hashes cannot promote an unapproved replacement',t=>{
 const root=fixture(t),asset=path.join(root,'assets/style/approved-detail.png'),file=path.join(root,'assets/style/style-lock.json');
 fs.writeFileSync(asset,Buffer.from('synthetic unapproved replacement'));
 const m=JSON.parse(fs.readFileSync(file,'utf8'));m.references[0].sha256=crypto.createHash('sha256').update(fs.readFileSync(asset)).digest('hex');fs.writeFileSync(file,JSON.stringify(m));
 const result=run(root);assert.equal(result.status,2);assert.match(result.stderr,/不可替换用户指定/);
});
test('legacy green-shirt asset is not an active style reference',t=>{
 const root=fixture(t);fs.appendFileSync(path.join(root,'assets/style/original24-greeting.png'),'inactive historical asset');
 const result=run(root);assert.equal(result.status,0,result.stderr);
 assert.ok(JSON.parse(result.stdout).generationReferences.every(r=>!r.path.includes('original24-greeting')));
});
test('face references remain separate from identity and the three original standards',t=>{
 const root=fixture(t),result=run(root);assert.equal(result.status,0,result.stderr);
 const data=JSON.parse(result.stdout);assert.equal(data.generationReferences.length,3);
 assert.equal(data.primaryFacialReference.role,'wife_white_style');
 assert.equal(data.faceTreatmentReferences.length,4);
 assert.equal(data.generationFaceSupplement.role,'owner_face_master');
 for(const ref of data.faceTreatmentReferences)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(ref.path)).digest('hex'),ref.sha256);
 assert.match(data.generationFaceSupplement.use,/do not inherit/);
});
test('missing face supplement cannot silently fall back to descriptive words',t=>{
 const root=fixture(t);fs.unlinkSync(path.join(root,'assets/style/face-examples/owner-face-master.png'));
 assert.equal(run(root).status,2);
});
test('changed face asset is rejected even if a manifest digest is rewritten',t=>{
 const root=fixture(t),asset=path.join(root,'assets/style/face-examples/owner-face-master.png'),file=path.join(root,'assets/style/style-lock.json');
 fs.appendFileSync(asset,'changed');let result=run(root);assert.equal(result.status,2);assert.match(result.stderr,/脸部原版内容/);
 const m=JSON.parse(fs.readFileSync(file,'utf8'));m.owner_face_examples[0].sha256=crypto.createHash('sha256').update(fs.readFileSync(asset)).digest('hex');fs.writeFileSync(file,JSON.stringify(m));
 result=run(root);assert.equal(result.status,2);assert.match(result.stderr,/脸部原版记录/);
});
