#pragma once

#include "letter-docx.h"
#include <QDate>
#include <QFileInfo>
#include <QStringList>

// Plain public notice. Separate schema: no conversion of full desktop JSON,
// .laletter or .ladraft. The same paragraphs drive preview and Word.
namespace PublicNotice {
// N1 wrote five fields with no kind. Only that exact schema is a notice.
// A typed draft must not be guessed from its title or the active window.
inline const QString notice = QStringLiteral("对外通知");
inline const QString announcement = QStringLiteral("公告");
inline const QString reminder = QStringLiteral("温馨提示");
inline QString kindOf(const QJsonObject &f) {
    return f.contains("kind") ? f["kind"].toString() : notice;
}
inline QJsonObject blank(const QString &kind = notice) {
    QJsonObject f{{"topic",""},{"to",""},{"body",""},{"issuer",""},
                  {"date",QDate::currentDate().toString(Qt::ISODate)}};
    if (kind != notice) f.insert("kind",kind);
    return f;
}

// src/project.js completeTitle. Reminders keep their full entered title.
inline QString title(QString topic, const QString &kind = notice) {
    topic = topic.trimmed();
    if (kind == reminder) return topic;
    if (kind != notice && kind != announcement) return {};
    const auto end = kind == notice ? QStringLiteral("的通知") : QStringLiteral("的公告");
    if (!topic.isEmpty() && QStringLiteral("：:。").contains(topic.back())) topic.chop(1);
    topic = topic.trimmed();
    if (topic.startsWith(QStringLiteral("关于"))) topic = topic.mid(2).trimmed();
    if (topic.endsWith(end)) {
        topic.chop(end.size());
        topic = topic.trimmed();
    }
    return topic.isEmpty() ? QString() : QStringLiteral("关于") + topic + end;
}

inline QString address(QString to) {
    to = to.trimmed();
    if (to.endsWith(':')) to.chop(1);
    if (!to.isEmpty() && !to.endsWith(QChar(u'：'))) to += QChar(u'：');
    return to;
}

inline QString dateLabel(const QString &iso) {
    const auto date = QDate::fromString(iso, Qt::ISODate);
    return date.isValid() && date.year() >= 1900 && date.toString(Qt::ISODate) == iso
        ? date.toString(QStringLiteral("yyyy年M月d日")) : QString();
}

inline QString problem(const QJsonObject &f, bool publishing) {
    const auto kind = kindOf(f);
    if (f.contains("kind") ? (f.size() != 6 || (kind != announcement && kind != reminder)) : f.size() != 5)
        return QStringLiteral("不支持此文种或扩展字段，当前草稿已保留。");
    for (const auto key : {"topic","to","issuer","date","body"}) {
        const auto value = f.value(key);
        const auto text = value.toString();
        const bool body = std::string_view(key) == "body";
        if (!value.isString() || !text.isValidUtf16() || text.size() > (body ? 50000 : 180))
            return QStringLiteral("正文最多 50000 字，单行最多 180 字。");
        for (const auto ch : text) {
            if ((ch.unicode() < 32 && !(body && (ch == '\n' || ch == '\t'))) ||
                ch.unicode() >= 0xfffe || ch == QChar::ParagraphSeparator ||
                (!body && ch == QChar::LineSeparator))
                return QStringLiteral("含不支持的字符或换行，原稿已保留。");
        }
        if (publishing && text.trimmed().isEmpty()) return QStringLiteral("请填全主题、称谓、正文、落款和日期。");
    }
    if (publishing && (title(f["topic"].toString(),kindOf(f)).isEmpty() ||
                       address(f["to"].toString()).size() < 2))
        return QStringLiteral("请补全标题和称谓。");
    if (publishing && dateLabel(f["date"].toString()).isEmpty())
        return QStringLiteral("请填写有效的发文日期，如 2026-12-01。");
    return {};
}

struct Content {
    QString heading, greeting, issuer, date;
    QStringList paragraphs;
    explicit Content(const QJsonObject &f)
        : heading(title(f["topic"].toString(),kindOf(f))), greeting(address(f["to"].toString())),
          issuer(f["issuer"].toString().trimmed()), date(dateLabel(f["date"].toString())) {
        QString body = f["body"].toString();
        body.replace(QChar::LineSeparator, '\n');
        for (const auto &line : body.split('\n', Qt::SkipEmptyParts))
            if (!line.trimmed().isEmpty()) paragraphs.append(line.trimmed());
    }
};

inline std::string word(const Content &c) {
    namespace w = LetterDocx::detail;
    // Unbranded company notice, matching the desktop A4 margins and sizes.
    std::string xml = std::string("<w:document ") + w::ns + "><w:body>";
    const auto head = "<w:r><w:rPr><w:rFonts w:ascii='宋体' w:hAnsi='宋体' w:eastAsia='宋体'/>"
                      "<w:b/><w:sz w:val='40'/></w:rPr><w:t>" +
                      w::escape(c.heading.toStdString()) + "</w:t></w:r>";
    xml += w::para(head,650,"center",true,true,0,80,340);
    xml += w::para(w::run(c.greeting.toStdString()),520,"both",true);
    for (qsizetype i = 0; i < c.paragraphs.size(); ++i)
        xml += w::para(w::run(c.paragraphs[i].toStdString()),520,"both",i+1 == c.paragraphs.size(),false,560);
    const auto issuer = c.issuer.toStdString(), date = c.date.toStdString();
    const int indent = std::max(0,9354 - 280 * std::max(w::units(issuer),w::units(date)));
    xml += w::para(w::run(issuer),480,"center",true,true,0,416,0,indent);
    xml += w::para(w::run(date),480,"center",false,true,0,0,0,indent);
    xml += "<w:sectPr><w:pgSz w:w='11906' w:h='16838'/>"
           "<w:pgMar w:top='1418' w:right='1134' w:bottom='1134' w:left='1418' "
           "w:header='720' w:footer='0' w:gutter='0'/></w:sectPr></w:body></w:document>";
    return w::package(xml);
}

inline QByteArray encode(const QJsonObject &f) {
    return QJsonDocument(QJsonObject{{"format","letter-assistant.dtk.notice"},{"version",f.contains("kind") ? 2 : 1},{"fields",f}})
            .toJson(QJsonDocument::Compact);
}

inline bool target(const QString &path, LetterDraft::detail::Target &out) {
    // Same pinned parent as the existing DOCX writer. No file is opened
    // until the original leaf has been restored.
    const auto name = QFileInfo(path).fileName();
    if (!LetterDraft::detail::valid(path) || name.size() <= 9 || !name.endsWith(".lanotice") ||
        !out.openParent(path.toStdString()+".ladraft")) return false;
    out.leaf = name.toStdString();
    return true;
}

inline bool load(const QString &path, QJsonObject &out) {
    LetterDraft::detail::Target file;
    std::string data;
    if (!target(path,file) || !LetterDraft::detail::readAll(file,data)) return false;
    const auto bytes = QByteArray::fromStdString(data);
    const auto fields = QJsonDocument::fromJson(bytes).object()["fields"].toObject();
    // The schema determines the version. Verify the entire canonical
    // envelope, including duplicate keys, unsupported escapes and field types.
    if (!problem(fields,false).isEmpty() || encode(fields) != bytes) return false;
    out = fields;
    return true;
}

inline QString write(const QString &path, const QJsonObject &fields, bool docx) {
    if (const auto why = problem(fields,docx); !why.isEmpty()) return why;
    const auto temp = ".la-notice-" + QUuid::createUuid().toString(QUuid::Id128).toStdString();
    int result = EINVAL;
    if (docx) {
        if (LetterDraft::detail::valid(path))
            result = LetterDocx::detail::publishNew(path.toStdString(),temp,word(Content(fields)));
    } else {
        LetterDraft::detail::Target file;
        if (target(path,file)) {
            const auto data = encode(fields);
            result = LetterDraft::detail::publish(file,temp.c_str(),data.constData(),data.size());
        }
    }
    if (!result) return {};
    return result == EEXIST ? QStringLiteral("文件已存在，请换名另存。")
        : QStringLiteral("未写入。请检查文件后缀、目录权限及磁盘空间，路径不能含符号链接。");
}
}
