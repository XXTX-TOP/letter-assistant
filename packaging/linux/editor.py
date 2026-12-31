"""Use the desktop editor and the existing neutral templates for Linux previews."""
import json
import re
from pathlib import Path

from rc2 import neutral_assets


def source(name, text):
    if name == 'preflight.js':
        text = neutral_assets.section(text, '  const q=d.sheet,unit=', "   add('署名和正文涉及不同项目", """  const q=d.sheet;
  const site=letterTools.projectKey(d.request?.project||d.daily?.project||d.projectName);
  const issuer=letterTools.projectKey(q?.issuer||d.issuer||d.org);
  if(site&&issuer&&/(?:客户|物业)服务中心$/.test(issuer)&&!issuer.includes(site)){
""")
    result = neutral_assets.source(name, text)
    if name == 'header.html':
        result = result.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-layout-fonts="bundled">')
        result = result.replace('connect-src letterfont:;', "connect-src 'none';")
        result = result.replace('<title>工作联系函助手</title>', '<title>工作联系函助手 · Linux 测试版</title>')
        result = result.replace('<span>打印 / PDF</span>', '<span>导出 PDF</span>')
    if name == 'filing.js':
        # Use the existing pending/saved queue just for requests with a receipt.
        original = " function capture(file,name,request,p){\n  if(!p)return request;\n  if(!nativeSave()){"
        if result.count(original) != 1:
            raise ValueError('Check Linux pending archive binding')
        result = result.replace(original, " function capture(file,name,request,p,waitForDisk=false){\n"
                                "  if(!p)return request;\n  if(!nativeSave()&&!waitForDisk){")
    if name == 'editor.js':
        # Keep the shared web download for standalone HTML. A packaged editor
        # with a missing preload must fail closed instead of taking that path.
        original = "  download(blob,name,'',filing.prepare(draft,m,name,'Word'));"
        if result.count(original) != 1:
            raise ValueError('Check Linux Word export binding')
        result = result.replace(original, "  if(location.protocol==='letterapp:'){remember();"
                                "return await saveLetterWordFile(blob,name,m,snapshot,draft,current)}\n" + original)
        result += '\n' + Path(__file__).with_name('word-renderer.js').read_text(encoding='utf-8')
    if name == 'project-editor.js':
        # Replace only the host dispatch. Preserve the shared error/cleanup path.
        legacy = ' }catch(_){filing.finishPDF(false);'
        traced = ' }catch(_){log?.fail();filing.finishPDF(false);'
        if result.count(legacy) + result.count(traced) != 1:
            raise ValueError('Check Linux PDF export binding')
        call = '  await saveA4Preview(version,stamp);\n'
        if traced in result:
            call = ("  const outcome=await saveA4Preview(version,stamp);\n"
                    "  if(outcome==='saved')log?.ok();\n"
                    "  else if(outcome==='changed'||outcome==='canceled')log?.cancel();\n"
                    "  else log?.fail();\n")
        result = neutral_assets.section(result, '  const bridge=window.webkit?.messageHandlers?.printDoc;',
                                        traced if traced in result else legacy, call)
        result = result.replace('  await songReady;if(!await personalFonts.ready(true,', """  await songReady;
  const faces=await Promise.all(['Letter Fang','Letter Song'].map(f=>document.fonts.load('16px "'+f+'"','公文')));
  if(faces.some(list=>!list.length))return notify('随包字体未能加载，请先检查安装包。');
  if(!await personalFonts.ready(true,""")
        result = result.replace('无法准备打印，请检查预览中的图片，或在导出 Word 后再打印。','无法生成 PDF，请检查预览中的图片和字体后重试。')
        result += '\n' + Path(__file__).with_name('pdf-renderer.js').read_text(encoding='utf-8')
    if name == 'word-letter.js':
        result = result.replace('embed:letterTools.embedDefault', 'embed:false')
    if name == 'notice-brand.js':
        # Never write over imported logos. A named built-in is not an uploaded image.
        result = result.replace('  enable.checked=base.checked;', """  const missing=['left','right'].filter(side=>['north','key'].includes(logos[side]));
  if(missing.length)tip.textContent='旧稿使用此版本未提供的内置标识（'+missing.map(side=>side==='left'?'左':'右').join('、')+'）。请重新选择本地图片，或明确选择不显示。';
  enable.checked=base.checked;""")
    return result


def neutral_messages(data):
    """Replace examples from the enterprise edition before lookup tables are built."""
    if data['profiles']['columns'] != ['cn', 'hk', 'tw', 'en', 'pt']:
        raise ValueError('Review Linux language mapping')
    rows = {
        'guide.search': [
            '在模板库中按用途或文种搜索。选定模板后，请核对收文单位、落款和联系人。',
            '在範本庫按用途或文種搜尋。選好範本後，請核對收文單位、署名和聯絡人。',
            '在範本庫依用途或文別搜尋。選定範本後，請核對受文者、署名及聯絡人。',
            'Find a template by purpose or document type. Check the recipient, signatory and contact.',
            'Pesquise por finalidade ou tipo de documento. Confira o destinatário, a assinatura e o contacto.'],
        'guide.notices1': [
            '通知未预置企业图案。可选用本地页眉图片，重开旧稿后请核对左右位置。',
            '通知沒有預設機構標誌。可選取本機頁首圖片，重開舊稿後請核對左右位置。',
            '通知沒有預設機構標誌。可選用本機頁首圖片，重開舊稿後請確認左右位置。',
            'Notices have no preset logos. Choose local header images and check their positions when reopening a draft.',
            'Os avisos não incluem logótipos predefinidos. Escolha imagens locais e confira a posição ao reabrir o rascunho.'],
        'guide.rectify14': [
            '未销项数为累计数减去已销项数。每项只按当前状态统计一次。未知数据留空，确认没有时填 0。',
            '待完成數目為累計數目減去已完成數目。各項只按目前狀態計算一次。未確定時留空，確認沒有時填 0。',
            '待完成數為累計數減去已完成數。每項只按目前狀態計算一次。未知資料留白，確認沒有時填 0。',
            'Subtract closed items from the total. Count each item once by current status. Leave unknown figures blank. Use 0 only when confirmed.',
            'Subtraia os itens concluídos ao total. Conte cada item uma vez, pelo estado actual. Deixe os valores desconhecidos em branco. Use 0 apenas se confirmado.'],
        'guide.appraisal2': [
            '考核事项应写明事实和依据。打印前检查签名和审批栏的手写空间。请按实际签收情况登记。',
            '考核事項須列明事實和依據。列印前請檢查簽署與批核欄的空間。請按實際簽收情況登記。',
            '考核事項應列明事實與依據。列印前請確認簽名及核准欄的空間，並依實際簽收情形登記。',
            'State the facts and basis for review. Check space for signatures and approval before printing. Record receipt only once confirmed.',
            'Indique os factos e fundamentos. Antes de imprimir, verifique o espaço para a assinatura e a aprovação. Registe apenas a recepção confirmada.'],
        'panel.marks': ['使用自定义页眉图片', '使用自訂頁首圖片', '使用自訂頁首圖片',
                        'Use custom header images', 'Usar imagens de cabeçalho personalizadas'],
    }
    for key, row in rows.items():
        if key not in data['messages'] or len(row) != 5:
            raise ValueError('Review neutral message ' + key)
        data['messages'][key] = row
        data['baseLabels'][key] = row[0]
        for variant in data['variants'].values():
            variant.get('messages', {}).pop(key, None)


def guide(version):
    # Keep a literal, pinned entry for the Linux pair generator. During an
    # unbound development build the previous release must not label this one.
    sections = [
        ['更新日志', '1.6.18 工作联系函导出 Word 后核对保存内容和实际文件名。取消保存不登记文号，保存失败时保留原稿并提示重试。保留印发通知模板、x86_64、ARM64 和龙芯新旧世界安装包。仅供非商业测试，请先阅读随包说明。'],
        ['Linux 测试版', '请用非涉密副本试用。草稿和台账保存在当前用户的独立目录。卸载应用不会删除文稿。',
         '在文书列表选择模板，填写当前单位、标题和正文。右栏显示 A4 预览。导出前请核对落款、页码和附件。'],
        ['旧稿与图片', '导入 DOCX 后可在原稿模式局部修改并另存。转为表单后文字会重新排版，请保留原文件。',
         '未预置企业图案。通知等模板可上传本地标识，旧稿如有内置标识，请核对左右位置并重新选择。'],
        ['离线用字', '随包仅提供开放许可的备用字体。需要原字库时请在字体面板导入有权使用的本地文件。',
         '精确导出会核对用字和嵌入条件。替代版需在收件端核对分页。'],
        ['导出 PDF', '在填写区下方点“导出 PDF”或按 Ctrl+P，另存为新的本机文件。取消不会覆盖旧文件。请核对分页、图片、字体和落款。',
         '支持 A4 文书。专用纸型请另存 Word，原稿模式请使用原编辑软件。PDF 不包含电子签章。'],
        ['备份与迁移', '卸载、换机或清理配置前，请先另存草稿并核对图片和图注。'],
        ['版权声明', '应用许可和第三方声明随安装包提供。']
    ]
    if not sections[0][1].startswith(version + ' '):
        sections[0][1] = version + ' 可从文档中心新建或打开文稿。工作联系函导出 Word 后请核对保存内容和文件名。取消保存不登记文号，保存失败时保留原稿并提示重试。仅供非商业测试，请先阅读随包说明。'
    return json.dumps(sections, ensure_ascii=False)


def verify(html):
    if html.count('data-layout-fonts="bundled"') != 1:
        raise ValueError('Missing deterministic preview font policy')
    # FIELDS is filled per document when writing the footer, not at build time.
    if "connect-src 'none';" not in html[:768] or set(re.findall(r'%%[A-Z_]+%%', html))-{'%%FIELDS%%'}:
        raise ValueError('Invalid offline editor or unresolved asset')
    if 'else window.print();' in html or 'window.savePreviewPDF()' not in html or 'if(faces.some(list=>' not in html:
        raise ValueError('Missing Linux PDF binding or bundled font check')
    for token in (*neutral_assets.FORBIDDEN, '北方物業', '金鑰匙', 'North Property', 'Golden Key', 'bfwy.'):
        if token in html:
            raise ValueError('Unexpected non-neutral content '+token)
    if re.search(r'data:image/[^,\s"\']+,[a-zA-Z0-9+/]{30}|<script[^>]+type="image/svg\+xml"', html, re.I):
        raise ValueError('Unexpected embedded image')
    if 'SIL OPEN FONT LICENSE' not in html or 'officeFontSong' not in html or 'officeFontFang' not in html:
        raise ValueError('Missing open font or attribution')
