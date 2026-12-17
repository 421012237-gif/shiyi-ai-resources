'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const styleUses = {
  wife_white_style: '白头纱原版规定脸部的漫画画法、五官归纳、肤色和线条。',
  male_white_style: '白衣摊手原版规定肩颈比例、手部造型和衣料画法。',
  male_white_action_style: '白衣呼唤原版规定神态、动作和字幕与人物的关系。',
  owner_face_master: '发箍原版补充面部神态的漫画化处理。'
};
const positions = ['左上', '右上', '左下', '右下'];
const directions = {
  new: '为本次照片中的人物绘制一张无字幕的单帧母版。保留这个人的年龄、五官关系、体态和衣饰。',
  restyle: '为同一人物绘制换装后的单帧母版。脸部身份沿用图1，造型细节按图2及本次明确要求调整。',
  action: '从图1这张固定母版创作本次动作，保持人物面貌、服装和配饰。每款都从同一母版开始。按本款指定的字幕原文、语气和角色动作设计文字，不照搬参考图的装饰。明确要求无字时画面不加文字或替代符号。'
};

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function imageInput(filename, role, instruction) {
  const filenameAbs = fs.realpathSync(filename);
  if (!fs.statSync(filenameAbs).isFile()) throw new Error('图片路径不是文件：' + filename);
  const bytes = fs.readFileSync(filenameAbs);
  const metadata = await sharp(bytes).metadata();
  if (!metadata.width || !metadata.height) throw new Error('无法识别图片尺寸：' + filename);
  return { role, path: filenameAbs, sha256: digest(bytes), instruction };
}

// Publish a fully written inode, without replacing a concurrent output or following a destination symlink.
function saveBoard(filename, bytes) {
  if (path.extname(filename).toLowerCase() !== '.png') throw new Error('--compact 应指定 PNG 路径。');
  const target = path.resolve(filename);
  const scratch = fs.mkdtempSync(path.join(path.dirname(target), '.shiyi-style-'));
  const tmp = path.join(scratch, 'board.png');
  try {
    fs.writeFileSync(tmp, bytes, { flag: 'wx' });
    try {
      fs.linkSync(tmp, target);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (!fs.lstatSync(target).isFile() || !fs.readFileSync(target).equals(bytes)) {
        throw new Error('风格板目标已有其他内容，请另选 PNG 路径：' + target);
      }
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return fs.realpathSync(target);
}

async function styleBoard(sources, filename) {
  const size = 768;
  const gap = 12;
  const background = '#ebe9e7';
  const tiles = await Promise.all(sources.map(async (source, index) => {
    const input = await sharp(source.path)
      .rotate().resize(size, size, { fit: 'contain', background })
      .flatten({ background }).png().toBuffer();
    return { input, left: (index % 2) * (size + gap), top: Math.floor(index / 2) * (size + gap) };
  }));
  const side = 2 * size + gap;
  const bytes = await sharp({ create: { width: side, height: side, channels: 3, background } })
    .composite(tiles).png().toBuffer();
  const regions = sources.map((source, index) => ({ ...source, region: positions[index] }));
  return {
    role: 'style_board', path: saveBoard(filename, bytes), sha256: digest(bytes), regions,
    instruction: '这是一张仅供参考画法的四格板。' + regions.map(r => r.region + '：' + r.instruction).join('')
  };
}

async function planInputs(style, { mode, photo, master, compact }) {
  if (!Object.hasOwn(directions, mode)) throw new Error('--mode 请选择 new、restyle 或 action。');
  if (mode === 'new' && (!photo || master)) throw new Error('new 只用 --photo 指定本次照片。');
  if (mode === 'action' && (!master || photo)) throw new Error('action 只用 --master 指定本套固定人物母版。');
  if (mode === 'restyle' && (!master || !photo || !compact)) {
    throw new Error('restyle 需要 --master、--photo 以及 --compact 输出板.png。');
  }

  const subjectInputs = [];
  if (master) {
    const instruction = mode === 'action'
      ? '本套固定人物母版，是本次动作唯一的人物、服装和饰物依据。'
      : '同一人物的既有人物母版，沿用其可辨识的面貌和人物特征。';
    subjectInputs.push(await imageInput(master, 'character_master', instruction));
  }
  if (photo) {
    const instruction = mode === 'new'
      ? '本次人物的真实照片，按它确定人物身份、年龄、穿搭及可见配饰。'
      : '本次同一人物的实拍造型参考，用于指定的服装、发型或配饰调整。';
    subjectInputs.push(await imageInput(photo, 'subject_photo', instruction));
  }
  const styleSources = [...style.generationReferences, style.generationFaceSupplement]
    .map(ref => ({ role: ref.role, path: ref.path, sha256: ref.sha256, instruction: styleUses[ref.role] }));
  const drawingInputs = compact ? [await styleBoard(styleSources, compact)] : styleSources;
  const orderedInputs = mode === 'new'
    ? [...drawingInputs, ...subjectInputs]
    : [...subjectInputs, ...drawingInputs];
  const attachments = orderedInputs.map((ref, i) => ({ position: i + 1, ...ref }));
  return {
    mode, styleId: style.styleId, attachments, styleSources,
    referenced_image_paths: attachments.map(ref => ref.path),
    prompt: [
      ...attachments.map(ref => '图' + ref.position + '：' + ref.instruction),
      '四张画法参考只提供绘制方式。保留本次人物独有的脸型、眼形、发型与年龄；参考人物的脸、头纱、发箍、墨镜、姿势和服饰均不移植。',
      directions[mode]
    ].join('\n')
  };
}

module.exports = { planInputs };
