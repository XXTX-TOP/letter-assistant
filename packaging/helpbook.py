"""Build a self-contained macOS Help Book after the app identity is set, before signing."""
from hashlib import sha256
from html import escape
import json
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

import handbook


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
BOOK = "LetterAssistant.help"
LOCALE = "zh-Hans"
INDEX = {"lsm": "LetterAssistant.helpindex", "corespotlight": "LetterAssistant.cshelpindex"}

# Anchors survive reordering. The prose and platform filter both belong to handbook.py.
CHAPTERS = {
    "新建与编辑": [
        ("start", "从模板开始", "新建 模板 模板库 文种 搜索 空白表单 保存 项目 收文单位"),
        ("templates", "我的模板与原稿填写项", "制作模板 识别填写项 自定义模板 复用 DOTX Word DOCX"),
        ("import", "导入 Word 和另存修订稿", "打开原稿 DOCX WPS 拖入 替换 只改选中内容 局部修订 图片"),
        ("format", "标红、加粗和下划线", "标红 加粗 下划线 颜色 格式栏 选中文字 清除格式 符号"),
        ("drafts", "草稿、历史和恢复", "恢复 草稿 历史 最近草稿 打开草稿 保存草稿 JSON 恢复编辑 找回 存储空间"),
    ],
    "函件与业务表单": [
        ("letter", "工作联系函与编号", "联系函 编号 文号 流水号 发文日期 主送 主题 结语 落款 跨页"),
        ("notice", "通知、公告和业主群消息", "业主通知 群发 消息 电梯 消杀 会议通知 会议纪要 页眉 标识 LOGO 自定义图片"),
        ("daily", "整改通知与户内日报", "整改 日报 整改告知书 整改通知书 户内整改日报 加急户明细 分专业整改 销项 销项率 房号"),
        ("rates", "从问题台账汇总与加急销户率", "问题台账 粘贴汇总 闭户率 销项率 已售 未售 加急 施工单位 工种"),
        ("interview", "约谈记录表与复查", "提纲 责任人 期限 签署 复核 约谈"),
        ("staff", "员工考核与警告通知书", "考核单 警告通知书 存根 回执 双联 JL-RS-50"),
        ("forms", "人员分工、维保和工程表单", "工作日报 电梯 报事单 验收 材料确认 质保金 退款"),
        ("contracts", "请示和项目合同", "请示 合同 采购 安装 清掏 集水井 水泵 金额 税率"),
    ],
    "核对、交付与协作": [
        ("proof", "精准排版校验", "排版 校验 检查排版 精准校验 分页 页码 落款 试排 Word WPS PDF 加载项 校验报告"),
        ("fonts", "Word 文件大小和字体", "Word 大小 压缩 字体 嵌字 完整嵌字 精简嵌字 不嵌字 缺字体 原稿字体 安装字体 字库"),
        ("archive", "导出存档与发文台账", "导出 Word PDF 台账 发文台账 存档 留档 签收 回复 撤回 跟进"),
        ("backup", "备份、换机与 iCloud", "备份 同步 换机 备份与同步 iCloud Drive 迁移 letterpack 加密 口令 密钥 冲突"),
        ("collaboration", "同网协作与修改记录", "局域网 同网协作 共享 邀请 合写 冲突 离线 重连 修改记录"),
    ],
    "快捷操作与版本": [
        ("shortcuts", "快捷键与帮助", "键盘 命令 快捷键 工具栏 边栏 反馈"),
        ("upgrade", "Mac 更新", "检查更新 升级 安装包 下载 版本 验证"),
        ("updates", "更新日志", "版本记录 版本历史 新功能 更新内容"),
    ],
}

# Copy only reviewed screenshots. Never bundle the whole image directory.
SHOTS = {
    "start": "从模板库选择文种，填写时对照右侧预览。",
    "notice": "展开“页眉标识”，按左右位置更换图片。右侧实时预览显示当前文稿的标识。",
    "proof": "在后台核对总页数或逐页正文。检查字体和实际打印效果可选择已有 PDF。",
    "fonts": "根据文稿用途选择 Word 的嵌字方式。",
    "import": "导入已有 Word，修订后另存一份。",
    "archive": "在发文台账中查找已留档的成品。",
}
RELATED = {
    "start": ("letter", "templates", "import"),
    "letter": ("format", "proof", "archive"),
    "proof": ("fonts", "archive"),
    "fonts": ("proof", "import"),
    "import": ("templates", "fonts", "proof"),
    "daily": ("rates", "archive"),
    "rates": ("daily", "drafts"),
    "archive": ("drafts", "backup"),
    "backup": ("archive", "collaboration"),
    "collaboration": ("backup", "drafts"),
    "updates": ("upgrade", "fonts", "proof"),
}


def filename(anchor):
    return ("index" if anchor == "home" else anchor) + ".html"


def chapters():
    remaining = {title: body for title, *body in handbook.articles("mac")}
    for section, items in CHAPTERS.items():
        for anchor, title, words in items:
            if title in remaining:
                body = remaining.pop(title)
                # Esc dismisses the app's overlay, not macOS Help Viewer.
                if anchor == "shortcuts":
                    body = [line.replace("按 Esc 关闭手册。", "") for line in body]
                yield anchor, (section, title, words, body)
    # A new article is searchable immediately, even before its curated keywords land.
    for title, body in remaining.items():
        anchor = "topic-" + sha256(title.encode()).hexdigest()[:12]
        yield anchor, ("其他用法", title, "", body)


def copyright_page(resources):
    license_text = (ROOT / "LICENSE").read_text(encoding="utf-8").strip()
    title, version, *body = license_text.splitlines()
    content = [f"<h2>{escape(title)} · {escape(version)}</h2>"]
    for line in body:
        if line:
            tag = "h3" if re.match("^[一二三四五六七八九十]+、", line) else "p"
            content.append(f"<{tag}>{escape(line)}</{tag}>")
    content.append("<h2>第三方材料与许可</h2>")
    notices = [
        ("备用字体来源与修改说明", ROOT / "fonts/Font-notice.txt"),
        ("Letter Fang · SIL Open Font License", ROOT / "fonts/Zhuque-OFL.txt"),
        ("Letter Song · SIL Open Font License", ROOT / "fonts/Noto-OFL.txt"),
        ("HarfBuzz", ROOT / "src/vendor/harfbuzz-LICENSE.txt"),
        ("harfbuzzjs", ROOT / "src/vendor/harfbuzzjs-LICENSE.txt"),
        ("fflate", ROOT / "src/vendor/fflate-LICENSE.txt"),
        ("SHA-256", ROOT / "src/vendor/sha256-LICENSE.txt"),
    ]
    if (resources / "Go-LICENSE.txt").is_file():
        notices.append(("Go", resources / "Go-LICENSE.txt"))
    for label, path in notices:
        text = escape(path.read_text(encoding="utf-8").strip())
        content.append(f'<details><summary>{escape(label)}</summary><pre>{text}</pre></details>')
    return "\n".join(content)


def article(anchor, paragraphs, directory):
    content = []
    for i, line in enumerate(paragraphs):
        entry = re.match(r"^(\d+\.\d+\.\d+)　(.+)$", line) if anchor == "updates" else None
        if entry:
            content.append(f"<h2>{entry[1]}</h2>")
            line = entry[2]
        content.append(f"<p>{escape(line)}</p>")
        if i or anchor not in SHOTS:
            continue
        image = HERE / "help/images" / (("start" if anchor == "notice" else anchor) + ".png")
        if image.is_file() and not image.is_symlink():
            data = image.read_bytes()
            if not data.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"):
                raise ValueError("无效的帮助截图 " + image.name)
            (directory / "images" / image.name).write_bytes(data)
            caption = escape(SHOTS[anchor])
            content.append(f'<figure><input type="checkbox" id="zoom" /><label for="zoom">放大截图</label>'
                           f'<div class="shot" tabindex="0" role="region" aria-label="操作截图">'
                           f'<img src="images/{image.name}" alt="{caption}" /></div>'
                           f'<figcaption>{caption}</figcaption></figure>')
    return "\n".join(content)


def write_pages(directory, resources, info, book_id, title):
    version = info["CFBundleShortVersionString"]
    home = ("", title, "使用手册 帮助 目录 入门", ["按用途查找操作步骤，也可以从 Mac 的“帮助”菜单搜索关键词。"])
    rights = ("快捷操作与版本", "版权声明", "版权 许可 作者 邮箱 插件 字体 第三方材料",
              ["查看项目许可全文、作者信息和随附字体及软件的许可。", info.get("NSHumanReadableCopyright", "")])
    topics = {"home": home, **dict(chapters()), "copyright": rights}
    if not {"start", "updates"} <= topics.keys():
        raise ValueError("使用手册缺少入门或更新日志")
    catalog = []

    def link(key, label=None):
        return f'<a href="{filename(key)}#{key}">{escape(label or topics[key][1])}</a>'

    def contents():
        sections = {}
        for key, (section, *_) in topics.items():
            if key not in ("home", "start"):
                sections.setdefault(section, []).append(f"<li>{link(key)}</li>")
        return "".join(f'<section><h2>{escape(section)}</h2><ul>{"".join(rows)}</ul></section>'
                       for section, rows in sections.items())

    for key, (section, heading, words, body) in topics.items():
        label = escape(heading)
        description = re.split("(?<=。)", body[0], maxsplit=1)[0]
        keywords = [heading, *words.split()]
        if key == "updates":
            keywords.extend(line.split("　")[0] for line in body if re.match(r"^\d+\.\d+\.\d+　", line))
        catalog.append(dict(title=heading, anchor=key, keywords=" ".join([*keywords, *body])))
        extra = ""
        if key == "home":
            extra = (f'<meta name="AppleTitle" content="{escape(book_id)}" />\n'
                     '<meta name="AppleIcon" content="../shrd/AppleIcon.png" />')
            main = f"""<header class="intro">
<img width="68" height="68" src="../shrd/AppleIcon.png" alt="" />
<div><p class="eyebrow">Mac · {escape(version)}</p><h1>{label}</h1></div>
</header>
<p class="lead">{escape(description)}</p>
<p class="first">{link("start")}<span aria-hidden="true"> ›</span></p>
<nav class="contents" aria-label="手册目录">{contents()}</nav>"""
        else:
            text = copyright_page(resources) if key == "copyright" else article(key, body, directory)
            related = "".join(f"<li>{link(other)}</li>" for other in RELATED.get(key, ()) if other in topics)
            if related:
                text += f'<nav class="related" aria-label="相关章节"><h2>相关章节</h2><ul>{related}</ul></nav>'
            main = f"""<nav class="crumbs" aria-label="当前位置">{link("home", "手册首页")}<span aria-hidden="true">›</span>{escape(section)}</nav>
<article><h1>{label}</h1>
{text}</article>
<footer>{link("home", "返回手册目录")}<span>Mac · {escape(version)}</span></footer>"""
        page = f"""<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-Hans" xml:lang="zh-Hans">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
<title>{label}</title>
{extra}
<meta name="description" content="{escape(description)}" />
<meta name="keywords" content="{escape(','.join(keywords))}" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<link rel="stylesheet" href="../shrd/help.css" />
</head>
<body><a name="{key}" id="{key}"></a>
<main>{main}</main>
</body></html>
"""
        (directory / filename(key)).write_text(page, encoding="utf-8")
    return catalog


def make_indexes(directory, catalog):
    for kind, name in INDEX.items():
        subprocess.run(["/usr/bin/hiutil", "-I", kind, "-C", "-a", "-m", "1", "-l", "zh_CN", "-f", name, "."],
                       cwd=directory, check=True, timeout=60)
        if not (directory / name).stat().st_size:
            raise ValueError("帮助索引内容为空 " + name)
    # The current hiutil can only inspect Core Spotlight indexes.
    result = subprocess.check_output(["/usr/bin/hiutil", "-I", "corespotlight", "-D", "-f", INDEX["corespotlight"]],
                                     cwd=directory, timeout=30)
    anchors = plistlib.loads(result)
    for topic in catalog:
        key = topic["anchor"]
        if [s.lstrip("/") for s in anchors.get(key, [])] != [filename(key) + "#" + key]:
            raise ValueError("帮助索引未定位到指定章节 " + key)


def install(app):
    info_path = app / "Contents/Info.plist"
    info = plistlib.loads(info_path.read_bytes())
    resources = app / "Contents/Resources"
    book_id = info["CFBundleIdentifier"] + ".help"
    title = (info.get("CFBundleDisplayName") or info.get("CFBundleName") or "工作联系函助手") + "使用手册"
    book_info = dict(
        CFBundleDevelopmentRegion=LOCALE, CFBundleIdentifier=book_id, CFBundleInfoDictionaryVersion="6.0",
        CFBundleName="LetterAssistant", CFBundlePackageType="BNDL", CFBundleSignature="hbwr",
        CFBundleShortVersionString=info["CFBundleShortVersionString"], CFBundleVersion=info["CFBundleVersion"],
        HPDBookType="3", HPDBookAccessPath="index.html", HPDBookTitle=title, HPDBookIconPath="shrd/AppleIcon.png",
        HPDBookIndexPath=INDEX["lsm"], HPDBookCSIndexPath=INDEX["corespotlight"],
    )
    if "NSHumanReadableCopyright" in info:
        book_info["NSHumanReadableCopyright"] = info["NSHumanReadableCopyright"]
    # Build in isolation. A failed index must never leave a half-written book in the app.
    resources.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix=".make-help-", dir=resources) as tmp:
        staging = Path(tmp)
        bundle = staging / BOOK / "Contents"
        shared = bundle / "Resources/shrd"
        directory = bundle / "Resources" / (LOCALE + ".lproj")
        shared.mkdir(parents=True)
        (directory / "images").mkdir(parents=True)
        shutil.copyfile(HERE / "brand.png", shared / "AppleIcon.png")
        shutil.copyfile(HERE / "help/help.css", shared / "help.css")
        (bundle / "Info.plist").write_bytes(plistlib.dumps(book_info))
        strings = '"HPDBookTitle" = ' + json.dumps(title, ensure_ascii=False) + ';\n'
        (directory / "InfoPlist.strings").write_text(strings, encoding="utf-8")
        catalog = write_pages(directory, resources, info, book_id, title)
        make_indexes(directory, catalog)
        index = staging / "HelpTopics.json"
        index.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        info.update(CFBundleHelpBookFolder=BOOK, CFBundleHelpBookName=book_id)
        (staging / "Info.plist").write_bytes(plistlib.dumps(info, sort_keys=False))
        for entry in staging.rglob("*"):
            entry.chmod(0o755 if entry.is_dir() else 0o644)
        target = resources / BOOK
        if target.exists():
            target.rename(staging / "previous.help")
        (staging / BOOK).rename(target)
        index.replace(resources / index.name)
        (staging / "Info.plist").replace(info_path)
    print(f"{book_id} · {len(catalog)} 个中文帮助主题")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit('用法 python3 -B packaging/helpbook.py "$APP"')
    install(Path(sys.argv[1]).resolve())
