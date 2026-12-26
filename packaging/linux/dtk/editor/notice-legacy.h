#pragma once

#include "draft-file.h"
#include <QJsonArray>
#include <QRegularExpression>

// Only the unformatted, neutral project-document/v1 profile. Inverse of
// src/project.js blank + normalize for the supported fields. Keep the two
// independent flags, never store an old body, path or global preferences.
namespace NoticeLegacy {
inline bool flagsOK(const QJsonObject &flags) {
    return flags.size() == 2 && flags["embed"].isBool() && flags["branding"].isBool();
}

inline QJsonObject project(const QJsonObject &f) {
    const auto flags = f["workbench"].toObject();
    QJsonObject p{{"format","project-document/v1"},{"standard","company"},{"layout","plain"},
                  {"kind",f.value("kind").toString("对外通知")},{"title",f["topic"]},
                  {"to",f["to"]},{"date",f["date"]},{"issuer",f["issuer"]},{"body",f["body"]},
                  {"showDate",true},{"weekday",true},{"box","none"},{"grid","tasks"},
                  {"branding",flags["branding"]},{"embed",flags["embed"]},{"rows",QJsonArray{}},
                  {"headers",QJsonArray{"工作事项","责任主体","完成时限"}},
                  {"pageStyle","none"},{"family","仿宋_GB2312"},{"size",14},{"leading",26},
                  {"indent",2},{"top",25},{"right",20},{"bottom",20},{"left",25},
                  {"noticeLogos",QJsonObject{{"left","none"},{"right","none"}}}};
    for (const auto key : {"number","dept","contact","closing","attachments","venue","clock",
            "host","recorder","attendees","excused","theme","recordCode","effective","tableTitle",
            "afterTable","confirmation","scope","period","masthead"}) p.insert(key,"");
    return p;
}

// QJsonDocument collapses repeated keys and can accept unknown escapes.
// The accepted tree has exactly 47 top-level and two logo members and
// only nonnegative small integer settings. Check the untouched input too.
inline bool exactShape(const QByteArray &bytes) {
    bool quoted = false, escape = false;
    int keys = 0, digits = 0;
    for (const char c : bytes) {
        if (escape) {
            if (!std::strchr("\"\\/bfnrtu",c)) return false;
            escape = false;
        } else if (quoted) {
            if (static_cast<unsigned char>(c) < 32) return false;
            if (c == '\\') escape = true;
            else if (c == '"') quoted = false;
        } else {
            if (c >= '0' && c <= '9') {
                if (++digits > 2) return false;
                continue;
            }
            digits = 0;
            if (c == '"') quoted = true;
            else if (c == ':') ++keys;
            else if (!std::strchr(" \r\n\t,{}[]truefals",c)) return false;
        }
    }
    return !quoted && !escape && keys == 49;
}

// These plain-text markers become styled runs, hidden Markdown syntax,
// numbered lists or headings in the full editor. Do not flatten them.
inline bool styledBody(const QString &body) {
    static const QRegularExpression marker(
        QStringLiteral(R"(^(?:#{1,3}\s+.|[0-9]{1,3}[、．.）)](?![0-9])|[（(][0-9]{1,3}[）)]|[•●]|[\x{3400}-\x{9fff}]{2,8}：\S))"));
    static const QRegularExpression heading(
        QStringLiteral(R"(^(?:[一二三四五六七八九十百]+[、．]|第.{1,6}[章节部分]|[（(][一二三四五六七八九十百]+[)）]))"));
    if (!marker.isValid() || !heading.isValid()) return true;
    for (const auto &part : body.split('\n')) {
        const auto line = part.trimmed();
        if (marker.match(line).hasMatch() ||
            (!line.isEmpty() && line.size() <= 65 && !QStringLiteral("，。；！？").contains(line.back())
             && heading.match(line).hasMatch())) return true;
    }
    return false;
}
}
