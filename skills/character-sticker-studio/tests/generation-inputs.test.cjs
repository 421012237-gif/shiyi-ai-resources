'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const sharp = require('sharp');
const { resolveGenerationInputs, resolveStyle } = require('../scripts/resolve-style.cjs');

const resolver = path.join(__dirname, '../scripts/resolve-style.cjs');
const styleRoles = ['wife_white_style', 'male_white_style', 'male_white_action_style', 'owner_face_master'];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function images(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '十一绘图实参 '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const photo = path.join(dir, '造型照片.jpg');
  const master = path.join(dir, '本套母版.png');
  await sharp({ create: { width: 41, height: 57, channels: 3, background: '#129908' } }).jpeg().toFile(photo);
  await sharp({ create: { width: 81, height: 40, channels: 4, background: '#e92041' } }).png().toFile(master);
  return { dir, photo, master, compact: path.join(dir, '仅画法.png') };
}

function checkBindings(plan, roles) {
  assert.deepEqual(plan.attachments.map(a => a.role), roles);
  assert.deepEqual(plan.referenced_image_paths, plan.attachments.map(a => a.path));
  for (const [index, attachment] of plan.attachments.entries()) {
    assert.equal(attachment.position, index + 1);
    assert.equal(hash(attachment.path), attachment.sha256);
    assert.ok(plan.prompt.includes('图' + attachment.position + '：' + attachment.instruction));
  }
  assert.deepEqual(plan.styleSources.map(r => r.role), styleRoles);
}

test('new puts drawing references first and photo last; action keeps the character master first', async t => {
  const { photo, master, dir } = await images(t);
  const plan = JSON.parse(execFileSync(process.execPath, [resolver, '--mode', 'new', '--photo', path.basename(photo)], {
    cwd: dir, encoding: 'utf8'
  }));
  checkBindings(plan, [...styleRoles, 'subject_photo']);
  assert.equal(plan.attachments[4].path, fs.realpathSync(photo));
  assert.equal(plan.attachments[3].path, resolveStyle().generationFaceSupplement.path);
  const action = await resolveGenerationInputs({ mode: 'action', master });
  checkBindings(action, ['character_master', ...styleRoles]);
  assert.equal(action.attachments[0].path, fs.realpathSync(master));
  assert.deepEqual(fs.readdirSync(dir).sort(), [path.basename(master), path.basename(photo)].sort());
});

test('restyle keeps a separate master and outfit photo and only puts the four drawing originals in the board', async t => {
  const { dir, photo, master, compact } = await images(t);
  const args = { mode: 'restyle', photo, master, compact };
  const [first, second] = await Promise.all([resolveGenerationInputs(args), resolveGenerationInputs(args)]);
  assert.deepEqual(first, second);
  checkBindings(first, ['character_master', 'subject_photo', 'style_board']);
  assert.deepEqual(first.referenced_image_paths, [master, photo, compact].map(f => fs.realpathSync(f)));
  const board = first.attachments[2];
  assert.deepEqual(board.regions.map(r => r.region), ['左上', '右上', '左下', '右下']);
  assert.deepEqual(board.regions.map(r => r.path), first.styleSources.map(r => r.path));
  const metadata = await sharp(compact).metadata();
  assert.equal(metadata.format, 'png');
  assert.equal(metadata.width, metadata.height);
  const tileSize = 768;
  for (const [i, ref] of board.regions.entries()) {
    const actual = await sharp(compact).extract({
      left: i % 2 * (tileSize + 12), top: Math.floor(i / 2) * (tileSize + 12), width: tileSize, height: tileSize
    }).removeAlpha().raw().toBuffer();
    const original = await sharp(ref.path).rotate().resize(tileSize, tileSize, {
      fit: 'contain', background: '#ebe9e7'
    }).flatten({ background: '#ebe9e7' }).removeAlpha().raw().toBuffer();
    assert.ok(actual.equals(original), 'tile should match ' + ref.role);
  }
  const ino = fs.statSync(compact).ino;
  const compactNew = await resolveGenerationInputs({ mode: 'new', photo, compact });
  checkBindings(compactNew, ['style_board', 'subject_photo']);
  const compactAction = await resolveGenerationInputs({ mode: 'action', master, compact });
  checkBindings(compactAction, ['character_master', 'style_board']);
  assert.equal(compactAction.attachments[1].sha256, board.sha256);
  assert.equal(fs.statSync(compact).ino, ino);
  assert.equal(fs.readdirSync(dir).length, 3);
});

test('cli rejects invalid modes and contradictory or duplicate input flags before emitting a plan', async t => {
  const { photo, master, compact } = await images(t);
  for (const args of [
    ['--mode', 'restyle', '--master', master, '--photo', photo],
    ['--mode', 'action', '--master', master, '--photo', photo],
    ['--mode', 'new', '--photo', photo, '--master', master],
    ['--mode', 'new', '--photo', photo, '--photo', photo],
    ['--mode', 'other'], ['--photo', photo], ['--mode', 'action'], ['--unknown', '1']
  ]) {
    const result = spawnSync(process.execPath, [resolver, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2, String(args));
    assert.equal(result.stdout, '');
  }
  assert.equal(fs.existsSync(compact), false);
});

test('invalid image, conflicting file or symlink cannot overwrite a board or a subject', async t => {
  const { dir, photo, compact } = await images(t);
  const oldPhoto = hash(photo);
  const text = path.join(dir, '原件.png');
  fs.writeFileSync(text, 'preserve this file');
  await assert.rejects(resolveGenerationInputs({ mode: 'new', photo: text, compact }));
  assert.ok(!fs.existsSync(compact));
  await assert.rejects(resolveGenerationInputs({ mode: 'new', photo, compact: text }), /已有其他内容/);
  assert.equal(fs.readFileSync(text, 'utf8'), 'preserve this file');
  fs.symlinkSync(photo, compact);
  await assert.rejects(resolveGenerationInputs({ mode: 'new', photo, compact }), /已有其他内容/);
  assert.equal(hash(photo), oldPhoto);
  assert.ok(fs.lstatSync(compact).isSymbolicLink());
  assert.equal(fs.readdirSync(dir).filter(n => n.startsWith('.shiyi-style-')).length, 0);
});
