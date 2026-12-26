#pragma once

#include "draft-file.h"
#include <algorithm>
#include <cstdint>
#include <map>
#include <string_view>
#include <utility>
#include <vector>

// A letter uses only text, a native table and live footer fields. Never read
// a template, a font, an external image or any paths supplied in field values.
namespace LetterDocx {
namespace detail {
using std::string;
using std::string_view;
using std::to_string;
using Fields = std::map<string, string>;
inline constexpr int width = 11906 - 2 * 1247; // legacy / both / standard

// UTF-8 comes from validated QStrings. Count scalars for the signing block,
// UTF-16 units for the editor limits and half-em units for short final lines.
inline int units(string_view s, bool halfEm = false) {
    int n = 0;
    for (unsigned char c : s)
        if ((c & 192) != 128) n += halfEm ? (c < 128 ? 1 : 2) : 1;
    return n;
}
inline int utf16Length(string_view s) {
    return units(s) + int(std::count_if(s.begin(), s.end(), [](unsigned char c){ return c >= 240; }));
}
inline bool space(string_view c) {
    return c == " " || c == "\t" || c == "　" || c == "\u00a0" || c == "\ufeff" ||
           c == "\u1680" || (c >= "\u2000" && c <= "\u200a") || c == "\u2028" ||
           c == "\u2029" || c == "\u202f" || c == "\u205f";
}
inline string trim(string_view s) {
    std::size_t start = s.size(), last = 0;
    for (std::size_t i = 0; i < s.size();) {
        const auto pos = i++;
        while (i < s.size() && (s[i] & 192) == 128) ++i;
        if (!space(s.substr(pos, i - pos))) {
            start = std::min(start, pos);
            last = i;
        }
    }
    return last ? string(s.substr(start, last - start)) : string();
}
inline std::vector<string> lines(const string &s) {
    std::vector<string> list;
    for (std::size_t i = 0; i < s.size();) {
        const auto end = s.find_first_of("\r\n", i);
        auto line = trim(string_view(s).substr(i, end - i));
        if (!line.empty()) list.push_back(std::move(line));
        if (end == string::npos) break;
        i = end + 1;
    }
    return list;
}
inline void strip(string &s, const string &label) {
    if (s.compare(0, label.size(), label)) return;
    auto tail = trim(string_view(s).substr(label.size()));
    if (!tail.compare(0, 1, ":")) s = trim(tail.substr(1));
    else if (!tail.compare(0, 3, "：")) s = trim(tail.substr(3));
}
inline bool heading(const string &s) {
    if (s.size() > 126 || utf16Length(s) > 42) return false;
    constexpr string_view numerals = "一二三四五六七八九十百";
    std::size_t i = 0;
    while (i + 3 <= s.size() && numerals.find(string_view(s).substr(i, 3)) != string_view::npos) i += 3;
    return i && i < s.size() && (s[i] == '.' || !s.compare(i, 3, "、") || !s.compare(i, 3, "．"));
}
inline string escape(const string &s) {
    string out;
    for (char c : s) {
        switch (c) {
        case '&': out += "&amp;"; break;
        case '<': out += "&lt;"; break;
        case '>': out += "&gt;"; break;
        case '"': out += "&quot;"; break;
        case '\'': out += "&apos;"; break;
        case '\t': out += "</w:t><w:tab/><w:t xml:space='preserve'>"; break;
        default: out += c;
        }
    }
    return out;
}
inline string run(const string &text, const string &face = "仿宋_GB2312", int size = 28, bool subject = false) {
    const string latin = size == 18 ? "Calibri" : face;
    return "<w:r><w:rPr><w:rFonts w:ascii='" + latin + "' w:hAnsi='" + latin + "' w:eastAsia='" + face +
           "'/>" + (subject ? "<w:b/>" : "") + "<w:sz w:val='" + to_string(size) + "'/>" +
           (subject ? "<w:u w:val='single'/>" : "") + "</w:rPr><w:t xml:space='preserve'>" +
           escape(text) + "</w:t></w:r>";
}
inline string para(const string &runs, int line, const string &align, bool keep = false, bool together = false,
                   int first = 0, int before = 0, int after = 0, int left = 0, const string &extra = {}) {
    return string("<w:p><w:pPr>") + (keep ? "<w:keepNext/>" : "") + (together ? "<w:keepLines/>" : "") +
           "<w:widowControl/>" + extra +
           "<w:kinsoku/><w:wordWrap/><w:overflowPunct w:val='0'/><w:topLinePunct w:val='0'/>"
           "<w:autoSpaceDE w:val='0'/><w:autoSpaceDN w:val='0'/><w:snapToGrid w:val='0'/>"
           "<w:spacing w:before='" + to_string(before) + "' w:after='" + to_string(after) +
           "' w:line='" + to_string(line) + "' w:lineRule='exact'/><w:ind w:left='" + to_string(left) +
           "' w:firstLine='" + to_string(first) + "'/><w:jc w:val='" + align + "'/></w:pPr>" + runs + "</w:p>";
}
inline string table(const Fields &f) {
    constexpr int cols[] = {1199,3196,990,1278,993,1700};
    const string rows[2][6] = {
        {"发文部门", f.at("org"), "经办人", f.at("agent"), "签发", ""},
        {"收文部门", f.at("to"), "经办人", f.at("receiver"), "签收", ""}
    };
    string xml = "<w:tbl><w:tblPr><w:tblW w:w='9356' w:type='dxa'/><w:jc w:val='center'/><w:tblBorders>";
    for (auto side : {"top","left","bottom","right","insideH","insideV"})
        xml += string("<w:") + side + " w:val='single' w:sz='4' w:space='0' w:color='000000'/>";
    xml += "</w:tblBorders><w:tblLayout w:type='fixed'/><w:tblCellMar>"
           "<w:top w:w='30' w:type='dxa'/><w:left w:w='60' w:type='dxa'/>"
           "<w:bottom w:w='30' w:type='dxa'/><w:right w:w='60' w:type='dxa'/></w:tblCellMar></w:tblPr><w:tblGrid>";
    for (int col : cols) xml += "<w:gridCol w:w='" + to_string(col) + "'/>";
    xml += "</w:tblGrid>";
    for (int i = 0; i < 2; ++i) {
        xml += "<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val='813' w:hRule='atLeast'/></w:trPr>";
        for (int j = 0; j < 6; ++j) {
            xml += "<w:tc><w:tcPr><w:tcW w:w='" + to_string(cols[j]) +
                   "' w:type='dxa'/><w:vAlign w:val='center'/></w:tcPr>";
            xml += para(run(rows[i][j], "宋体", 21), 340, "center");
            if (i == 0 && j == 1 && !f.at("branch").empty())
                xml += para(run(f.at("branch"), "宋体", 21), 340, "center");
            xml += "</w:tc>";
        }
        xml += "</w:tr>";
    }
    return xml + "</w:tbl>";
}

inline constexpr auto ns = "xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main' "
                           "xmlns:r='http://schemas.openxmlformats.org/officeDocument/2006/relationships'";
inline string footer() {
    const auto field = [](const string &name) {
        return "<w:fldSimple w:instr=' " + name + " ' w:dirty='true'>" + run("1", "宋体", 18) + "</w:fldSimple>";
    };
    const auto line = run("第 ", "宋体", 18) + field("PAGE") + run(" 页 共 ", "宋体", 18) +
                      field("NUMPAGES") + run(" 页", "宋体", 18);
    return string("<w:ftr ") + ns + ">" + para(line, 300, "center") + "</w:ftr>";
}

// Only fixed part names reach this classic single-disk ZIP writer. STORE keeps
// the package readable without linking private Qt ZIP APIs or another library.
class Package {
    string bytes, directory;
    unsigned count = 0;
    static void put(string &s, std::uint32_t x, int n = 2) {
        for (int i = 0; i < n; ++i, x >>= 8) s += static_cast<char>(x & 255);
    }
    static std::uint32_t crc(const string &s) {
        std::uint32_t value = 0xffffffffu;
        for (unsigned char c : s) {
            value ^= c;
            for (int j = 0; j < 8; ++j) value = (value >> 1) ^ ((value & 1) ? 0xedb88320u : 0);
        }
        return ~value;
    }
public:
    void add(const string &name, const string &data) {
        string header;
        put(header, 20); put(header, 0); put(header, 0); put(header, 0); put(header, 33);
        put(header, crc(data), 4); put(header, data.size(), 4); put(header, data.size(), 4);
        put(header, name.size()); put(header, 0);
        put(directory, 0x02014b50, 4); put(directory, 20); directory += header;
        directory.append(10, '\0'); put(directory, bytes.size(), 4); directory += name;
        put(bytes, 0x04034b50, 4); bytes += header; bytes += name; bytes += data;
        ++count;
    }
    string finish() {
        const auto offset = bytes.size();
        bytes += directory;
        put(bytes, 0x06054b50, 4); put(bytes, 0); put(bytes, 0); put(bytes, count); put(bytes, count);
        put(bytes, directory.size(), 4); put(bytes, offset, 4); put(bytes, 0);
        return std::move(bytes);
    }
};

inline string package(const string &document) {
    Package zip;
    zip.add("[Content_Types].xml",
        "<Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'>"
        "<Default Extension='rels' ContentType='application/vnd.openxmlformats-package.relationships+xml'/>"
        "<Default Extension='xml' ContentType='application/xml'/>"
        "<Override PartName='/word/document.xml' ContentType='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'/>"
        "<Override PartName='/word/footer1.xml' ContentType='application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml'/>"
        "<Override PartName='/word/settings.xml' ContentType='application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml'/>"
        "</Types>");
    const string rels = "<Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'>";
    const string type = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
    zip.add("_rels/.rels", rels + "<Relationship Id='rId1' Type='" + type +
            "officeDocument' Target='word/document.xml'/></Relationships>");
    zip.add("word/_rels/document.xml.rels", rels +
            "<Relationship Id='rId1' Type='" + type + "settings' Target='settings.xml'/>"
            "<Relationship Id='rId2' Type='" + type + "footer' Target='footer1.xml'/></Relationships>");
    zip.add("word/settings.xml", string("<w:settings ") + ns +
            "><w:characterSpacingControl w:val='doNotCompress'/><w:compat><w:compatSetting w:name='compatibilityMode' "
            "w:uri='http://schemas.microsoft.com/office/word' w:val='15'/></w:compat></w:settings>");
    zip.add("word/footer1.xml", footer());
    zip.add("word/document.xml", document);
    return zip.finish();
}

inline bool dateOK(const string &s) {
    if (s.size() != 10 || s[4] != '-' || s[7] != '-') return false;
    const string digits = s.substr(0,4) + s.substr(5,2) + s.substr(8);
    if (digits.find_first_not_of("0123456789") != string::npos) return false;
    const int y = std::stoi(s.substr(0,4)), m = std::stoi(s.substr(5,2)), d = std::stoi(s.substr(8));
    const int days[] = {0,31,28,31,30,31,30,31,31,30,31,30,31};
    const bool leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    return y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= days[m] + (m == 2 && leap);
}

// Mirror src/letter.js exactly for the legacy two-row form. Work only on a
// private copy: no number allocation, no draft edits and no clock fallback.
inline string build(Fields f, string &error) {
    const std::map<string, int> limits{
        {"subject",180},{"to",90},{"org",70},{"branch",50},{"agent",20},{"receiver",20},
        {"level",2},{"stem",12},{"seq",3},{"date",10},{"body",50000},{"closing",300},{"attachment",50000}
    };
    error = "联系函字段缺失、过长或含无效字符。";
    if (f.size() != limits.size()) return {};
    for (auto &[key,s] : f) {
        const auto it = limits.find(key);
        if (it == limits.end() || s.size() > 3u * it->second ||
            utf16Length(s) > it->second)
            return {};
        const bool multi = key == "body" || key == "attachment";
        for (unsigned char c : s)
            if (c < 32 && c != '\t' && !(multi && (c == '\r' || c == '\n'))) return {};
        if (s.find("\xef\xbf\xbe") != string::npos || s.find("\xef\xbf\xbf") != string::npos) return {};
        if (!multi && key != "level" && key != "seq" && key != "date") {
            s.erase(std::unique(s.begin(), s.end(), [](char a, char b) {
                return a == '\t' && b == '\t';
            }), s.end());
            std::replace(s.begin(), s.end(), '\t', ' ');
            s = trim(s);
        }
    }
    const auto &date = f.at("date"), &seq = f.at("seq"), &level = f.at("level");
    error = "请核对发文日期、紧急程度和流水号。";
    if (!dateOK(date) || seq.find_first_not_of("0123456789") != string::npos ||
        (level != "普通" && level != "加急" && level != "紧急")) return {};
    auto &stem = f.at("stem"), &to = f.at("to");
    while (!stem.empty() && stem.back() == '-') stem.pop_back();
    strip(f.at("subject"), "主题");
    strip(to, "致");
    if (!to.empty() && to.back() == ':') to.pop_back();
    else if (to.size() >= 3 && to.compare(to.size()-3,3,"：") == 0) to.resize(to.size()-3);
    to = trim(to);
    const auto body = lines(f.at("body"));
    auto attachments = lines(f.at("attachment"));
    error = "请填写主题、收文单位、发文单位、编号前缀和正文。";
    if (stem.empty() || to.empty() || f.at("org").empty() || f.at("subject").empty() || body.empty()) return {};
    const string year = date.substr(0,4), month = to_string(std::stoi(date.substr(5,2))), day = to_string(std::stoi(date.substr(8)));
    const auto serial = stem + "-" + date.substr(0,7) + "-" + (seq.empty() ? "___" : string(3-seq.size(),'0') + seq);
    const string tab = "<w:r><w:tab/></w:r>", br = "<w:r><w:br/></w:r>";
    string meta = run("文件编号:", "宋体", 21) + run(serial, "宋体", 20) + tab + run("紧急程度：", "宋体", 21);
    for (const char *item : {"加急","紧急","普通"})
        meta += run(item == level ? "☑" : "□", "Segoe UI Symbol", 21) + run(string(item) + " ", "宋体", 21);
    meta += tab + run("发文时间" + year + "." + month + "." + day, "宋体", 21);
    string xml = string("<w:document ") + ns + "><w:body>";
    xml += para(run("工作联系函", "宋体", 44), 700, "center", true, false, 0, 160, 0, 0,
                "<w:pBdr><w:top w:val='single' w:sz='6' w:space='6' w:color='000000'/></w:pBdr>");
    xml += para(meta, 460, "left", true, false, 0, 0, 0, 0,
                "<w:tabs><w:tab w:val='center' w:pos='4706'/><w:tab w:val='right' w:pos='9412'/></w:tabs>");
    xml += table(f);
    xml += para(run("主题：" + f.at("subject"), "宋体", 28, true), 520, "left", true, true, 0, 100, 60);
    xml += para(run(to + "："), 520, "left", true, true);
    auto paragraph = [&](const string &text, bool keep) {
        const bool head = heading(text);
        xml += para(run(text), 520, "both", keep || head, head, head ? 0 : 560);
    };
    for (std::size_t i = 0; i < body.size(); ++i)
        paragraph(body[i], i + 1 == body.size() && units(body[i], true) * 140 <= 5 * width - 560);
    if (!f.at("closing").empty() && f.at("closing") != body.back()) paragraph(f.at("closing"), true);
    for (std::size_t i = 0; i < attachments.size(); ++i) {
        auto &s = attachments[i];
        strip(s, "附件");
        string label = i == 0 ? "附件：" : "";
        if (attachments.size() > 1) {
            const auto n = s.find_first_not_of("0123456789");
            if (n && n != string::npos) {
                if (s[n] == '.') s = trim(s.substr(n+1));
                else if (!s.compare(n,3,"、") || !s.compare(n,3,"．")) s = trim(s.substr(n+3));
            }
            label += to_string(i+1) + "、";
        }
        paragraph(label + s, true);
    }
    string sign = run(f.at("org"));
    if (!f.at("branch").empty()) sign += br + run(f.at("branch"));
    sign += br + run(year + "年" + month + "月" + day + "日");
    const int signWidth = std::min(31 * 280, std::max(10, units(f.at("org"))) * 280 + 70);
    xml += para(sign, 480, "center", false, true, 0, 520, 0, width - signWidth);
    xml += "<w:sectPr><w:footerReference w:type='default' r:id='rId2'/><w:pgSz w:w='11906' w:h='16838'/>"
           "<w:pgMar w:top='851' w:right='1247' w:bottom='709' w:left='1247' w:header='720' w:footer='510' w:gutter='0'/>"
           "<w:docGrid w:type='default'/></w:sectPr></w:body></w:document>";
    error.clear();
    return package(xml);
}

// openParent validates its .ladraft suffix but opens only directory FDs.
// Pass a temporary leaf suffix, then restore the exact requested leaf before
// the first file operation. publish() fsyncs a private sibling and uses
// linkat without replacement, including when another writer wins the race.
inline int publishNew(const string &path, const string &temp, const string &data) {
    LetterDraft::detail::Target target;
    const auto pos = path.rfind('/');
    const auto leaf = path.substr(pos == string::npos ? 0 : pos + 1);
    if (leaf.size() <= 5 || leaf.compare(leaf.size() - 5, 5, ".docx") ||
        !target.openParent(path + ".ladraft")) return EINVAL;
    target.leaf = leaf;
    return LetterDraft::detail::publish(target, temp.c_str(), data.data(), data.size());
}
} // namespace detail

inline bool saveNew(const QString &path, const QJsonObject &fields, QString &error) {
    if (path.isEmpty()) { error.clear(); return false; }
    if (!LetterDraft::detail::valid(path)) {
        error = QStringLiteral("请选择有效的 .docx 文件名。");
        return false;
    }
    detail::Fields values;
    if (fields.size() != 13) {
        error = QStringLiteral("请核对工作联系函的 13 个字段。");
        return false;
    }
    for (auto it = fields.constBegin(); it != fields.constEnd(); ++it) {
        const auto value = it.value();
        if (!value.isString() || it.key().size() > 10 || !it.key().isValidUtf16() ||
            value.toString().size() > 50000 || !value.toString().isValidUtf16()) {
            error = QStringLiteral("联系函字段应为有效文本，请核对内容和长度。");
            return false;
        }
        values.emplace(it.key().toStdString(), value.toString().toStdString());
    }
    std::string message;
    const auto data = detail::build(std::move(values), message);
    if (data.empty()) {
        error = QString::fromUtf8(message.data(), static_cast<qsizetype>(message.size()));
        return false;
    }
    const auto temp = ".la-" + QUuid::createUuid().toString(QUuid::Id128).toStdString();
    const int rc = detail::publishNew(path.toStdString(), temp, data);
    if (rc) {
        error = rc == EEXIST ? QStringLiteral("文件已存在，请另选新文件名。")
                             : QStringLiteral("无法新建 Word 文件。请检查 .docx 后缀、目录权限、符号链接或磁盘空间。");
        return false;
    }
    error.clear();
    return true;
}
} // namespace LetterDocx
