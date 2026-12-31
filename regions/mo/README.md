# 澳門雙語文書草稿 · Minutas bilingues de Macau

這是供擬稿和核對位置的離線工具。五種文書皆可改寫，在欄內一行輸入一段，用同樣的段數填寫另一語文。可切換左欄語文和字型組合，切換文種時各份草稿分開保留在當頁記憶體。關閉或重新整理會清空，請先匯出 Word。列印請選 A4、實際大小、無額外邊距並關閉瀏覽器頁眉頁尾。多段修訂請在填寫頁完成後重新匯出，Word 的定位表格直接加長文字可能被裁切。

## 模組介面

統籌可將 build.cjs 輸出的 HTML 設為獨立地區頁。開發 8 可取 macau.js 的 kinds、labels、sample(kind)、layout(draft, platform, locale) 和 missing(platform, available)。固定雙語陣列順序為 zh-MO、pt-MO，介面順序只改呈現。開發 2 的香港配置不共用澳門邊距、標識或字型表。平台鍵為 mac、windows、linux。word.js 生成 OOXML 部件，以主程式 makeDocx({},{}).packParts 封裝。內地規則沒有用於版面計算。沒有改公共註冊、主程式、工作流或版本。

|識別碼|中文|Português|首頁|
|---|---|---|---|
|oficio|公函|Ofício|附件二|
|carta|信件|Carta|附件二|
|informacao|報告書|Informação|附件三|
|proposta|建議書|Proposta|附件三|
|parecer|意見書|Parecer|附件三|

## 原始依據與邊界

- [澳門公共服務印件標準化說明](https://www.gov.mo/zh-hant/apm-info-page/funcionamento-e-procedimento-administrativos/normalizacao-administrativa/normalizacao-de-impressos/)僅作索引。核對[法令中文](https://bo.dsaj.gov.mo/bo/I/98/05/declei05_cn.asp?printer=1)、[葡文](https://bo.dsaj.gov.mo/bo/I/98/05/declei05.asp?printer=1)及[搜法易法規沿革](https://search.bo.dsaj.gov.mo/zh-mo/legismac/type/DL/number/5/98/M)。第 5/98/M 號法令有部分條文失效。按第 27/2024 號法律適應化的文本，第五條第一款和第三十一、三十二條不作依據。合併文本另標示第 20/2026 號行政法規廢止第二十、二十一條。這些變更不取代附件二三的紙張規格。
- [第 3/98 號更正，第 191–193 頁](https://images.bo.dsaj.gov.mo/bo/i/98/09/rectif-1-9-1-98.pdf)取尺寸、記號和相對位置。圖中的歷史徽號和舊政府名稱不沿用。附件二第 2.2 款「發函編號」與更正圖的「本函編號」有別，本工具取條文。中文字網頁後段顯示不全時以葡文條款及雙語更正圖交叉核對。
- **適用範圍**。第一條適用於澳門的公共部門、公共機構和其他公法人。企業文件不自動適用。第三條涉及簽署權限、職務及回覆須註明的卷宗資料。第五條涉及通訊資料與獲核准的識別標誌。第六條規定預印字樣中葡同等地位，沒有據此強制所有正文都逐段對譯。第七條容許按已公布的核准另有規格。第八至十一條涵蓋白紙黑墨及例外、左下部門及內部格式號、右下紙張代號及印刷年月、用紙 60–70 g/m² 及 A4。印刷年月和簽發日期分開。
- **信箋限制**。附件二 2.1 及附件三 2.1(a) 的正式天頭須有區徽或依法獲核准的標誌、澳門特別行政區政府（Governo da Região Administrativa Especial de Macau）及部門名稱。更正圖示標記居上、名稱在下，字樣距左邊至少 25 mm。另見[區旗及區徽的使用及保護](https://bo.dsaj.gov.mo/bo/i/1999/01/lei06_cn.asp)。本頁固定標明非官方草稿，保留位置，不提供政府名義、徽號圖、套印、印章或簽名。正式印件須由有權部門使用核准信箋並核對現行專用要求。

### A4 位置核對

單位 mm，原點為紙面左上角，紙寬 210，高 297。兩套天頭高 45。續頁右上資料區 x=162，寬 40，高不超過 30，區分 OF. 及 Inf.，其餘正文使用原側邊和下白邊。印件資料置最下方 10 內。

|部位|附件二|附件三|
|---|---|---|
|左、右、下白邊|30.6、8、30|25、8、20|
|首頁上部|地址 x=102、y=45、90×40，右留 18，左側留批註空白|左意見 x=25、87×160，右批示 x=112、90×160，均自 y=45 起|
|編號與事由|y=85 高 19.5，四欄起點 30.6、71.4、112.2、153。事由 y=104.5，高最多 15|y=205，177×30|
|正文|按事由高度 15 計，119.5 至 267|235 至 277，177×42|
|記號|M1 x=62，M2 x=15、y=148.5，M3 y=210，M4 y=257，M5 y=105、右記號 x=202|M1 x=15、y=148.5，M2 y=272|

**軟件預設**。正文雙欄、11 磅、6 mm 行高、中葡段落配對、非官方標識、字型和虛構內容均為本工具選擇。資料不足或篇幅超過固定欄位時停止產檔。日期用數字或葡文小寫月份，保留重音和澳門繁體。沒有自動翻譯或語義校對。mac 採 Songti TC 和 Times New Roman，windows 採 MingLiU 和 Times New Roman，linux 採 Noto Serif CJK TC 和 Liberation Serif。只引用已安裝字型，不提供字庫。瀏覽器以測量初篩，不保證所有罕見字都有字形，正式輸出須另核 PDF。

## 最小復驗

從專案根目錄執行。建頁只需 Node 22 或以上，產生的單檔可離線開啟。測試需要現有 LibreOffice、Python 3、PyMuPDF 和可選的無介面 Playwright。缺少依賴時保留待驗狀態。只用合成樣稿，不可把真件放入測試目錄。

```sh
out=$(mktemp -d)
node regions/mo/build.cjs "$out/macau.html"
node regions/mo/test.cjs "$out" mac
# macOS 後台轉檔若缺系統補充字型，只對該次轉檔指定目錄
printf '<fontconfig><dir>/System/Library/Fonts/Supplemental</dir><cachedir>%s/cache</cachedir></fontconfig>' "$out" > "$out/fonts.conf"
FONTCONFIG_FILE="$out/fonts.conf" soffice "-env:UserInstallation=file://$out/profile" --headless --norestore --convert-to pdf --outdir "$out" "$out/oficio.docx" "$out/proposta.docx"
python3 regions/mo/check.py "$out" "$out"
node regions/mo/panel-test.cjs "$out"
```

在 Windows 和 Linux 分別指定 windows、linux，移除 Mac 的臨時字型目錄設定。程式會拒絕誤用字型、缺字、漏行、錯頁和位置偏移的樣稿。不同轉檔器的字型內部名稱或記號表達可能不同，須核實後處理。未測的宿主不得沿用上述結果。
