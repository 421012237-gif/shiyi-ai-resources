# 本地工具用法

## 能力与环境
Node.js >=20.9，sharp 0.35.4。图像生成由宿主工具提供，脚本不调用 API、不联网。依赖缺失时先说明用途与安装影响，优先使用宿主已提供的依赖；确需安装可在 Skill 目录运行 npm install --omit=dev。不要安装到全局。安装的精确磁盘占用依系统而定，应实际检查，不预先编造。

优先使用当前宿主提供的运行时。Codex 桌面若有工作区依赖定位工具，可使用其返回的 Node 可执行文件及 NODE_PATH；其他宿主不要调用不存在的Codex工具。这些路径只用于当次运行，不写回 Skill 或客户模板。

先在实际执行器中运行 `node scripts/runtime-check.cjs`，它仅用内存中的合成图检查Node、sharp和GIF编码，无网络、无客户文件读写。退出码0表示当前导出运行时通过；2表示缺依赖、版本不符或编码失败；1表示参数／内部错误。检查通过不等于绘图、视觉检查、写文件和手机交付已通过。详见 [运行环境](runtime.md)。

## 初始化与设置
在 Skill 目录执行：
```sh
node scripts/sticker-kit.cjs init --project /path/to/customer-project
```
「十一和二舅」系列表情包初始化用 `node scripts/sticker-kit.cjs init --project /path/to/erjiu-project --account erjiu`。它只为本系列载入[用户已确认的字幕样式](../assets/erjiu-caption.json)。下文酒红和纯白的通用示例不适用于本系列。已有项目无需重新初始化。

路径也可为 Windows 路径，含空格须按所用终端引用。初始化只接受空目录，不生成示例人物。

填写角色规范、准备原始帧并编辑 project.json。target 可为 personal 或 wechat_album。首版工具固定导出240×240、500KB以内的GIF；personal仅在工具校验层面解除专辑数量、配套和官方核验记录要求，不改变导出规格，也不免除固定三文件交付所需的投稿配套和教程。默认 personal 是为了不把未核验平台要求当成已通过。真正微信专辑交付前切为 wechat_album，核验官方规则并填写 platform.reviewed_on 和 source。

每款示例配置：
```json
{
  "id": "01",
  "meaning": "你好",
  "caption": "你好",
  "motion_plan": "抬手打招呼后放下，末字随挥手方向略抬，留白让开手掌。",
  "revision": "v1",
  "source": "source/01.png",
  "grid": [2, 2],
  "order": [1, 2, 3, 4],
  "delays_ms": [350, 200, 200, 350],
  "anchor": "head",
  "cleanup_min_pixels": 0,
  "allow_edge_touch": false,
  "visual_review": {"status": "pending", "gif_sha256": "", "notes": []}
}
```

- source 是透明序列图，grid 为“列数、行数”，按从左到右、从上到下编号。也可以用 frames: ["source/f1.png","source/f2.png",...] 代替 source/grid。
- order 使用 **从1开始** 的源帧编号，允许重复，但最终必须有真实不同画面。示例 [1,2,4,2] 会排除第3帧。
- delays_ms 长度与 order 一致，40～10000ms、10ms的整数倍。根据实际循环调整，不统一机械套速度。
- head 根据主体上部估算头部锚点，适合半身人像；canvas 保留各格原始位置。主动上下跳跃不宜被 head 对齐抵消。
- 可用 anchors: [[x,y],...] 指定每张源帧的锚点，长度等于原始帧数，坐标是该帧／格内像素。
- cleanup_min_pixels 默认0，不删除独立小图案；若确认小碎点是噪声，可设如60或80，然后检查星星、眼泪等是否被误删。
- allow_edge_touch 仅用于已确认的有意裁切；不能用它掩盖被格边切断的肩膀或头发。
- 路径限定项目内部，拒绝绝对路径和逃逸到外部的链接。新客户先复制其所需参考至自己的项目，不共用私人文件目录。

## 连续导出（不进行中途验收）
```sh
node scripts/sticker-kit.cjs export --project /path/to/customer-project --id 01
```

输出 renders/01/v1/ 下的逐帧PNG、sticker.gif、preview.png 和 render-report.json。已存在 revision 拒绝覆盖；返修修改为 v2 再导出。

导出只记录编码元数据、源摘要和pending，technical_pass为null，不逐款解码验收。真实帧变化、透明、边缘及大小由最后finalize合并检查；同一次人工最终验收完成后填写视觉和播放记录。validate只保留为可选诊断命令（阻塞返回2），不是制作必经步骤；编码或参数错误返回1。

## 微信配套配置
先制作并缩放到正确尺寸，再放到项目source/，例如：
```json
{
  "cover": {
    "source": "source/cover.png",
    "visual_review": {"status": "pending", "file_sha256": "", "notes": []}
  },
  "icon": {
    "source": "source/icon.png",
    "visual_review": {"status": "pending", "file_sha256": "", "notes": []}
  },
  "banner": {
    "source": "source/banner.jpg",
    "visual_review": {"status": "pending", "file_sha256": "", "notes": []}
  }
}
```
放入 project.json 的 support。创建时记录摘要，最终同一次看图后填写对应记录，不另跑一轮validate。脚本不会自动认定“无白描边”“有故事感”或“肖像已授权”。

## 打包（项目内部中间包）
```sh
node scripts/sticker-kit.cjs package --project /path/to/customer-project
```
所有技术与视觉记录通过后，输出 delivery/v1/ 与 delivery/v1.zip；v1 来自 project.json 的 release，已存在则换新版本。
- stickers/：主GIF。
- static/：静态备份。
- assets/：微信三项配套（工具在personal模式允许缺省，不代表最终客户交付可省略）。
- meanings.csv、preview.html、overview.jpg、checks.json、使用说明.md。个人版说明直接指导微信添加；仅wechat_album另附上传说明.md。

ZIP由本地工具生成，无额外压缩软件依赖；HTML自带图片，可离线打开。打包不上传任何内容。它不是账号登录、版权核验或平台审核。

上述旧中间包仅供明确需要时使用，不是默认步骤。v0.6.2连续创建、仅末端一次验收后直接finalize；不逐款ticket/bind，不串行validate→package→finalize。编号及参考按[配置与记录](production-lock.md)管理；新导出保持pending，不沿用旧结果。

## 最终三文件交付（v0.6.2）

```sh
node scripts/sticker-kit.cjs finalize --project /path/to/customer-project
```

只读取已完成项目，不绘图、不上传、不自动确认。输出`delivery/<release>-final/`恰好三个文件，验收报告在外层`delivery/<release>-final-check.json`。同版已有输出时拒绝覆盖。缺项时先列阻塞，不留下最终目录。

初始化已生成以下字段，由Agent按实际证据填写；旧项目只补缺失记录，不重画、不因升级批量把pending改passed。

```json
{
  "production": {
    "workflow": {"review_timing": "final_only", "intermediate_reviews": false, "default_sample_approval": false},
    "style_id": "shiyi-approved-white-couple-v1",
    "style_gate": {
      "status": "passed",
      "style_id": "shiyi-approved-white-couple-v1",
      "references": {
        "wife_white_sha256": "711268af11a441540d4f1c12d292d7807886b0142eb47fb01cc1b87978b6c86c",
        "male_white_shrug_sha256": "35396a39b1b2b7b044013f9eb110b5d31f995a98b49a6582dacfb34f15ecc9f4",
        "male_white_call_sha256": "109a744b016469f06b741fc6b7ee79ea50170cc1aedfe9ea1b7ded74a1b62e76"
      },
      "master_sha256": "与下方master.sha256一致",
      "checks": {
        "no_caption_single_frame": true,
        "wife_white_compared": true,
        "male_white_shrug_compared": true,
        "male_white_call_compared": true,
        "source_clothing_preserved": true,
        "natural_head_body_ratio": true,
        "meaningful_bust_depth": true,
        "natural_neck_shoulder_relation": true,
        "balanced_head_shoulder_scale": true,
        "abstraction_level_matched": true,
        "single_rendering_world": true,
        "illustrated_rendering": true,
        "thumbnail_readability": true,
        "rejected_candidates_excluded": true
      },
      "comparison_notes": ["实际并排观察：比例、肩胸深度、手绘语言与240缩略图的具体结论"]
    },
    "caption_style": {
      "id": "shiyi-caption-context-v2",
      "status": "default",
      "source": "skill_default",
      "confirmation": "表情与字幕逐款一起设计，按原句、角色动作和账号风格用色与收笔。圆润手写、单层细白边。不预设装饰，通用回退色为深酒红。"
    },
    "ai_assisted": true,
    "expected_count": 24,
    "quantity_confirmed": true,
    "meanings_confirmed": true,
    "master": {
      "source": "references/character-master.png",
      "sha256": "本项目生产母版的实际SHA256",
      "status": "production_reference",
      "confirmation": "实际身份来源、参考输入及日期，不表示用户已认可"
    }
  }
}
```

创建时按[字幕视觉规范](caption-style.md)写本套颜色与来源、每款 `motion_plan` 和确切 `caption`。用户明确要无字才填空字符串。初始化示例不预填图案。仅在最后集中看图和实播后填写 `visual_review` 与 `playback_review`，示例如下。

```json
{
  "caption": "耶",
  "caption_decoration": {
    "basis_caption": "耶",
    "motifs": ["小星点"],
    "placement": "随抬起的 V 手势落在末字上方，避开脸和手",
    "intensity": "subtle",
    "status": "locked"
  },
  "motion_plan": "笑容加深，双眼闭合后睁开，手势自然返回",
  "visual_review": {
    "status": "passed",
    "gif_sha256": "本次最终GIF实际SHA256",
    "checks": {
      "style": "passed",
      "details": "passed",
      "spatial": "passed",
      "meaning_caption": "passed",
      "caption_visual": "passed",
      "transparency_edges": "passed",
      "motion": "passed"
    },
    "notes": ["实际对照样片、母版和各帧的具体依据或项目内证据索引"]
  },
  "playback_review": {
    "status": "passed",
    "gif_sha256": "同一最终GIF实际SHA256",
    "player": "本次实际使用的播放器",
    "light_background": true,
    "dark_background": true,
    "cycles": 1,
    "last_first_checked": true,
    "notes": ["实际播放观察与证据；分组播放写该文件对应的分组索引"]
  }
}
```

以上passed示意不构成实际检查；未看过保持pending。有字款 `meaning_caption` 和 `caption_visual` 都必须实际复核并记录passed。finalize检查两项记录，拒绝字幕字段缺失或仅含空白的项目。无字款仍核对 `meaning_caption`。`caption_style`、`caption_decoration` 不按填写模板判断成品好坏，但一经纳入确认锁定清单不可静默更改。`style_gate.master_sha256`与当前生产母版摘要一致，两套原版的三张参考和画风维度在同一次最终验收记录，不是制作前门槛；已有母版保留confirmed，新建参考无需先获认可。support必须完整包含cover/icon/banner，source在项目内部，visual_review绑定file_sha256及具体看图依据。即使target=personal，finalize仍要求三项配套、默认1—4汉字含义词及其余确认／实播记录；明确的个人原文例外留项目级，不自动放宽正式投稿规则。target=wechat_album须通过原有官方规范核验门槛，不能伪造日期。

两ZIP会重新核对实际条目、CRC和源文件摘要；教程自动代入本套名称、数量、横幅格式和核验状态，保留完整原始网址。详见[交付标准](delivery-standard.md)。最终脚本只识别记录和技术数据，不能自动判断脸像不像或字幕错字。

## 常见故障
缺少 sharp → 先找宿主依赖；否则按安装说明安装本目录依赖。
无 alpha／背景不透明 → 用绘图工具重新生成或编辑透明背景，不能把白底简单标成“透明”。
源帧碰边 → 修复分格和轮廓，或经复核后记录有意裁切。
视觉记录过期 → 查看新输出，再绑定新摘要；不批量复制旧记录。
动画只有单帧 → 检查源图是否真的有不同画面与帧序。
超过500KB → 减少冗余帧／调整动画设计或编码，再复核，不降低到已不能识别人脸却宣称通过。
导出头部跳动 → 检查锚点估算，使用手动锚点或 canvas，不要只拉长帧时长。

## 内置画风样片

无参 `node scripts/resolve-style.cjs` 用于读取画风资产索引。实际绘图调用带 `--mode new`、`--mode action` 或 `--mode restyle`，把返回的 `referenced_image_paths` 与 `prompt` 一起传给绘图工具；`attachments` 可核对图序及用途。具体参数与合并参考板的用法见[参考输入流程](generation-recipe.md)。缺少必要文件或摘要不符时查看错误信息，补回对应原件。
