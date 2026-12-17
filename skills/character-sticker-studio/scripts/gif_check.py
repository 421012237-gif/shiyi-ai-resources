#!/usr/bin/env python3
"""只读检查 GIF 容器。支持单文件、单目录，或两份同类输入的同名比对。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import struct
import sys
from contextlib import contextmanager, ExitStack

LIMITS = "仅核对容器、帧标记和文件字节，未解码像素，不能证明视觉透明度、残影或微信实发效果。"


def inspect_gif(fp):
    """Read block structure. A graphic control extension applies to ONE rendering block."""
    digest = hashlib.sha256()

    def take(n):
        b = fp.read(n)
        if len(b) != n:
            raise ValueError("数据块截断或缺少结尾")
        digest.update(b)
        return b

    def byte():
        return take(1)[0]

    def palette(flags):
        if flags & 128:
            count = 2 << (flags & 7)
            take(3 * count)
            return count
        return 0

    def subblocks():
        total = 0
        while True:
            size = byte()
            if not size:
                return total
            take(size)
            total += size

    if take(6) not in (b"GIF87a", b"GIF89a"):
        raise ValueError("无效 GIF 文件头")
    width, height, flags, _, _ = struct.unpack("<HHBBB", take(7))
    if not width or not height:
        raise ValueError("无效逻辑画布尺寸")
    global_colors = palette(flags)
    frames = marked = 0
    pending = None
    while True:
        block = byte()
        if block == 0x3B:
            if pending is not None or not frames or fp.read(1):
                raise ValueError("悬空控制块、没有图像帧或结尾有多余数据")
            break
        if block == 0x21:
            label = byte()
            if label == 0xF9:
                if pending is not None or byte() != 4:
                    raise ValueError("重复或异常的图形控制扩展")
                control, _, _, index = take(4)
                if byte() != 0:
                    raise ValueError("图形控制扩展无结束符")
                pending = (bool(control & 1), index)
            else:
                if label in (0x01, 0xFF):
                    if byte() != (12 if label == 0x01 else 11):
                        raise ValueError("扩展块头长度异常")
                    take(12 if label == 0x01 else 11)
                    if label == 0x01:  # Plain text consumes the pending GCE, unlike comments.
                        pending = None
                elif label != 0xFE:
                    raise ValueError("未支持的扩展类型 0x%02x" % label)
                subblocks()
            continue
        if block != 0x2C:
            raise ValueError("未知数据块 0x%02x" % block)
        x, y, w, h, flags = struct.unpack("<HHHHB", take(9))
        if not w or not h or x + w > width or y + h > height:
            raise ValueError("图像帧尺寸无效或超出画布")
        colors = palette(flags) or global_colors
        if not colors:
            raise ValueError("缺少独立 GIF 所需的颜色表")
        if pending and pending[0]:
            if pending[1] >= colors:
                raise ValueError("透明色索引超出有效色表")
            marked += 1
        pending = None
        if not 2 <= byte() <= 8 or not subblocks():
            raise ValueError("LZW 最小码长无效或图像数据为空")
        frames += 1
    return dict(width=width, height=height, frames=frames,
                transparent_flags=marked, sha256=digest.hexdigest())


@contextmanager
def open_path(path, parent=None):
    """Open each component relative to the previous descriptor without following links."""
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with ExitStack() as stack:
        parts = Path(path).parts or (".",)
        fd = parent
        for n, component in enumerate(parts):
            mode = flags if n == len(parts) - 1 else flags | os.O_DIRECTORY
            fd = os.open(component, mode, dir_fd=fd)
            stack.callback(os.close, fd)
        yield fd


@contextmanager
def source(path):
    with open_path(path) as fd:
        mode = os.fstat(fd).st_mode
        if stat.S_ISDIR(mode):
            names = {n for n in os.listdir(fd) if n.lower().endswith(".gif")}
            if not names:
                raise ValueError(f"{path} 中没有 GIF（仅查本层）")
            yield fd, names, True
        elif stat.S_ISREG(mode):
            yield fd, {Path(path).name}, False
        else:
            raise ValueError(f"{path} 必须是普通文件或目录")


def file_state(fp):
    s = os.fstat(fp.fileno())
    return s.st_size, s.st_mtime_ns, s.st_ctime_ns


def compare_bytes(a, b):
    a.seek(0)
    b.seek(0)
    while True:
        one, two = a.read(131072), b.read(131072)
        if one != two:
            return False
        if not one:
            return True


def inspect(paths):
    rows = []
    with ExitStack() as stack:
        inputs = [stack.enter_context(source(p)) for p in paths]
        if len({s[2] for s in inputs}) != 1:
            raise ValueError("请比较两个文件或两个目录")
        for name in sorted(set.union(*(s[1] for s in inputs))):
            with ExitStack() as files:
                opened = []
                row = {"file": name}
                for label, (fd, names, directory) in zip("AB", inputs):
                    if name not in names:
                        continue
                    try:
                        current = files.enter_context(open_path(name, fd)) if directory else fd
                        if not stat.S_ISREG(os.fstat(current).st_mode):
                            raise ValueError("非普通文件")
                        fp = files.enter_context(os.fdopen(current, "rb", closefd=False))
                        opened.append((fp, file_state(fp)))
                        row[label] = inspect_gif(fp)
                    except (ValueError, OSError) as exc:
                        raise ValueError(f"{label} {name!r} 读取失败，{exc}") from exc
                if len(inputs) == 2:
                    row["same"] = len(opened) == 2 and compare_bytes(opened[0][0], opened[1][0])
                if any(file_state(fp) != initial for fp, initial in opened):
                    raise ValueError(f"{name!r} 在检查时被改动，请重查")
                rows.append(row)
    result = {"files": rows, "limits": LIMITS}
    for key in "AB"[:len(paths)]:
        items = [r[key] for r in rows if key in r]
        result[key] = dict(count=len(items), frames=sum(i["frames"] for i in items),
                           transparent_flags=sum(i["transparent_flags"] for i in items))
    if len(inputs) == 2:
        result["identical"] = all(r["same"] for r in rows)
    return result


def describe(result):
    for k in "AB":
        if k in result:
            i = result[k]
            print(f"{k} 共 {i['count']} 张，{i['frames']} 帧，{i['transparent_flags']} 帧有透明标记。")
    if "identical" in result:
        print("文件名及逐文件字节全部一致。" if result["identical"] else "两份输入存在差异。")
    print("文件  逻辑画布  总帧数  透明标记帧数")
    for row in result["files"]:
        fields = []
        for k in "AB":
            if k in row:
                i = row[k]
                fields.append(f"{k} {i['width']}×{i['height']}  {i['frames']}  {i['transparent_flags']}")
            elif k in result:
                fields.append(k + " 缺失")
        if row.get("same"):
            fields = ["一致 " + fields[0][2:]]
        elif "A" in row and "B" in row:
            fields.append("字节不同")
        print(json.dumps(row["file"], ensure_ascii=False), "  ".join(fields))
    print(LIMITS)


def main():
    parser = argparse.ArgumentParser(description=__doc__ + " 退出码 0 成功，1 不一致，2 输入或结构错误。不递归，不跟随符号链接。")
    parser.add_argument("paths", nargs="+", metavar="路径")
    parser.add_argument("--json", action="store_true", help="输出含 SHA-256 的 JSON")
    args = parser.parse_args()
    if len(args.paths) > 2:
        parser.error("只接受一个或两个输入")
    try:
        result = inspect(args.paths)
    except (OSError, ValueError) as exc:
        print("核对失败，" + str(exc), file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        describe(result)
    return 0 if result.get("identical", True) else 1


if __name__ == "__main__":
    sys.exit(main())
