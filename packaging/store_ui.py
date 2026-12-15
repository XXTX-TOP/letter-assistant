"""Offline Mac App Store UI. Only the built-in guide is rewritten."""
import json

# Keep the common editing instructions and replace channel-specific operations.
CHANNEL_HELP = {
    '精准排版校验': [
        '预览下方的“检查排版”提示填写问题和落款位置。预览不能保证与收件人的办公软件分页相同。',
        '需要核对实际页数时，先用目标办公软件保存 PDF。回到同一份文稿，选择“精准排版校验 → 核对 PDF”，选取刚保存的文件。逐页确认正文、落款与日期，再核对照片和页脚。',
        '已有逐页 JSON 报告时可选“导入校验报告”。导入的结果仅供当前比对。报告可能带有正文，请按文稿的保密要求保存。'
    ],
    '隐私与支持': [
        '从 Mac 顶部“帮助”菜单打开“隐私政策”“使用与支持”或“第三方声明”，无需联网。',
        '文稿与草稿由本机处理。只有你选中的文件和文件夹才会用于导入、导出或归档。选择共享目录前请先核对访问范围。'
    ],
    '更新日志': [
        '商店版通过 Mac App Store 获取更新。应用内不安装其他程序或 Word 加载项。',
        '默认不附带字库及企业标识。可使用本机字体，并在通知中上传获准使用的页眉图片。',
        '通过系统面板读写文稿。可用 PDF 或逐页报告核对版面。加密归档目录只在本次连接期间使用。'
    ]
}

def prepare(html):
    lang = '<html lang="zh-CN">'
    guide = '<script type="application/json" id="guideData">'
    if html.count(lang) != 1 or html.count(guide) != 1:
        raise ValueError('Store UI entry points changed')
    head, data = html.replace(lang, '<html lang="zh-CN" data-channel="app-store">').split(guide)
    raw, tail = data.split('</script>', 1)
    result = []
    for title, *lines in json.loads(raw):
        if title in ('同网协作与修改记录', 'Mac 更新'):
            continue
        if title in CHANNEL_HELP:
            lines = CHANNEL_HELP[title]
        elif title == '备份、换机与 iCloud':
            title = '备份与加密归档'
            lines = [lines[0],
                     '从发文台账选择你有权使用的归档文件夹，输入口令。密钥只用于当前连接，重新启动后需重新选择文件夹并输入口令。请妥善保存口令，遗失后无法恢复加密内容。',
                     '断开连接会保留原目录和台账。若使用云盘，传输由系统或云盘服务商管理。文件写入本地目录不等于已经上传，请在访达核对。']
        elif title == '导入 Word 和另存修订稿':
            lines = [s for s in lines if '加载项' not in s and '文书助手 →' not in s]
        result.append([title, *lines])
    result.append(['隐私与支持', *CHANNEL_HELP['隐私与支持']])
    data = json.dumps(result, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    if any(s in data for s in ('Word 后台核页', '同网协作', '安装或更新 Word', '自动检查更新', '钥匙串')):
        raise ValueError('The store guide still references a direct-distribution capability')
    return head + guide + data + '</script>' + tail
