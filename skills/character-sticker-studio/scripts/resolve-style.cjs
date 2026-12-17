#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {STYLE_ID,STYLE_REFERENCES,STYLE_GATE_CHECKS,OWNER_FACE_REFERENCES}=require('./style-standard.cjs');

function resolveStyle() {
  const root = fs.realpathSync(path.join(__dirname, '..', 'assets', 'style'));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'style-lock.json'), 'utf8'));
  if (manifest.schema_version !== 1 || !Array.isArray(manifest.references) ||
      !Array.isArray(manifest.default_generation_roles) || !manifest.style_gate) {
    throw new Error('画风记录格式不支持，请重新安装完整 Skill。');
  }
  if(manifest.style_id!==STYLE_ID)throw new Error('当前画风必须是用户指定的白头纱与本人白衣标准。');
  const allowedRoles = new Set(STYLE_REFERENCES.map(r=>r.role));
  if(manifest.references.length!==STYLE_REFERENCES.length)throw new Error('只允许已确认的两套白色标准原图。');
  const references = manifest.references.map((ref) => {
    if (!ref || typeof ref.file !== 'string' || path.isAbsolute(ref.file) ||
        !allowedRoles.has(ref.role) || !/^[a-f0-9]{64}$/.test(ref.sha256 || '')) {
      throw new Error('画风记录含无效文件或角色。');
    }
    const standard=STYLE_REFERENCES.find(r=>r.role===ref.role);
    if(!standard||ref.file!==standard.file||ref.sha256!==standard.sha256)throw new Error('不可替换用户指定的原版画风样片：'+ref.file);
    const file = fs.realpathSync(path.resolve(root, ref.file));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile()) {
      throw new Error('样片必须位于 Skill 的画风资源目录内。');
    }
    const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (digest !== ref.sha256) throw new Error('样片内容与记录不符：' + ref.file);
    return { role: ref.role, path: file, sha256: digest, use: ref.use || '' };
  });
  const requiredRoles = STYLE_REFERENCES.map(r=>r.role);
  if (JSON.stringify(manifest.default_generation_roles) !== JSON.stringify(requiredRoles)) {
    throw new Error('生成参考必须同时绑定白头纱及本人白衣两套标准的三张原图。');
  }
  const generationReferences = requiredRoles.map((role) => {
    const matches = references.filter((ref) => ref.role === role);
    if (matches.length !== 1) throw new Error('必须有且仅有一张 ' + role + ' 样片。');
    return matches[0];
  });
  const requiredFiles = manifest.style_gate.required_reference_files;
  if(JSON.stringify(manifest.owner_face_examples)!==JSON.stringify(OWNER_FACE_REFERENCES))throw new Error('用户指定的脸部原版记录缺失或被替换。');
  const faceTreatmentReferences=OWNER_FACE_REFERENCES.map(ref=>{
    const file=fs.realpathSync(path.resolve(root,ref.file));
    if(!file.startsWith(root+path.sep)||!fs.statSync(file).isFile())throw new Error('脸部原版必须在画风资源目录内。');
    const digest=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if(digest!==ref.sha256)throw new Error('脸部原版内容与记录不符：'+ref.file);
    return {...ref,path:file,use:'Drawing-language supplement only; do not inherit this person, bow, or outfit into other identities.'};
  });
  const requiredChecks = STYLE_GATE_CHECKS;
  if (!Array.isArray(requiredFiles) || JSON.stringify(requiredFiles)!==JSON.stringify(STYLE_REFERENCES.map(r=>r.file)) ||
      typeof manifest.style_gate.first_master !== 'string' ||
      typeof manifest.style_gate.comparison !== 'string' ||
      JSON.stringify(manifest.style_gate.required_review_checks) !== JSON.stringify(requiredChecks) ||
      !Array.isArray(manifest.style_gate.composition_warnings) ||
      !Array.isArray(manifest.style_gate.hard_failures)) {
    throw new Error('画风硬门槛记录不完整。');
  }
  return {
    ready: true,
    styleId: manifest.style_id,
    generationReferences,
    reviewReferences: references,
    primaryFacialReference: references.find(r=>r.role==='wife_white_style'),
    faceTreatmentReferences,
    generationFaceSupplement: faceTreatmentReferences[0],
    styleGate: manifest.style_gate,
    customerSuppliesStyleImage: false,
    identityInput: 'Use the current customer photo separately; never inherit the example identity or accessories.',
    limitation: 'Asset integrity only, never visual approval. Use all three exact originals from the two approved white sets. Reuse an already approved identity/outfit unchanged. Visual acceptance occurs once before final delivery.'
  };
}
async function resolveGenerationInputs(options) {
  const { planInputs } = require('./generation-inputs.cjs');
  return planInputs(resolveStyle(), options);
}

async function main(args) {
  if (!args.length) return resolveStyle();
  const { parseArgs } = require('node:util');
  const { values, tokens } = parseArgs({
    args, strict: true, tokens: true,
    options: {
      mode: { type: 'string' }, photo: { type: 'string' },
      master: { type: 'string' }, compact: { type: 'string' }
    }
  });
  if (new Set(tokens.map(token => token.name)).size !== tokens.length) {
    throw new Error('同一参数只能指定一次。');
  }
  return resolveGenerationInputs(values);
}

if (require.main === module) {
  main(process.argv.slice(2)).then(result => {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  }).catch(error => {
    process.stderr.write('无法使用内置画风样片或准备绘图参考：' + error.message + '\n');
    process.exitCode = 2;
  });
}
module.exports = { resolveStyle, resolveGenerationInputs };
