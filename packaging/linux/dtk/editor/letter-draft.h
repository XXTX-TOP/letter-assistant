#pragma once

#include <QtCore/QByteArray>
#include <QtCore/QDate>
#include <QtCore/QJsonDocument>
#include <QtCore/QJsonObject>
#include <QtCore/QString>
#include <QtCore/QUuid>
#include <cerrno>
#include <cstring>
#include <string>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

// Linux DTK letter form only. V1 implies legacy/both/standard and a signature
// dated the day of issue. Opening or saving a draft never reserves a number.
namespace LetterDraftFile {
namespace detail {
inline const QString format = QStringLiteral("letter-assistant.dtk.letter");
inline constexpr int version = 1;

struct Field { const char *key; qsizetype limit; bool multiline = false; };
inline constexpr Field schema[] = {
    {"subject",180}, {"to",90}, {"org",70}, {"branch",50}, {"agent",20}, {"receiver",20},
    {"level",2}, {"stem",12}, {"seq",3}, {"date",10}, {"body",50000,true},
    {"closing",300}, {"attachment",50000,true}
};

inline bool valid(const QJsonObject &fields) {
    if (fields.size() != 13) return false;
    for (const auto &field : schema) {
        const auto value = fields.value(QString::fromLatin1(field.key));
        if (!value.isString()) return false;
        const auto s = value.toString();
        if (s.size() > field.limit || !s.isValidUtf16()) return false;
        for (QChar c : s) {
            if (c == u'\t') continue;
            if (c == u'\n' || c == u'\r' || c == QChar::LineSeparator || c == QChar::ParagraphSeparator) {
                if (!field.multiline) return false;
            } else if (c.category() == QChar::Other_Control || c == u'\ufffe' || c == u'\uffff') {
                return false;
            }
        }
    }
    const auto level = fields.value(QStringLiteral("level")).toString();
    if (level != QStringLiteral("普通") && level != QStringLiteral("加急") && level != QStringLiteral("紧急"))
        return false;
    const auto seq = fields.value(QStringLiteral("seq")).toString();
    for (QChar c : seq) if (c < u'0' || c > u'9') return false;
    const auto text = fields.value(QStringLiteral("date")).toString();
    const auto date = QDate::fromString(text, Qt::ISODate);
    return date.isValid() && date.year() >= 1900 && date.toString(Qt::ISODate) == text;
}

// The Qt parser collapses duplicate keys and accepts some unknown escapes.
// In addition to the decoded schema require exactly 3 + 13 raw members.
// The version is the only unquoted number. Reject rounded or ambiguous versions.
inline bool exactEncoding(const std::string &bytes) {
    if (bytes.find('\0') != std::string::npos) return false;
    int members = 0, numbers = 0;
    bool quoted = false, escape = false;
    for (unsigned char c : bytes) {
        if (escape) {
            if (!std::strchr("\"\\/bfnrtu", c)) return false;
            escape = false;
        } else if (c == '"') quoted = !quoted;
        else if (quoted) {
            if (c < 0x20) return false;
            escape = c == '\\';
        } else if (c == ':') ++members;
        else if (c == '1') ++numbers;
        else if (!std::strchr(" \t\r\n{},", c)) return false;
    }
    return !quoted && !escape && members == 16 && numbers == 1;
}

inline constexpr int maxBytes = 4 * 1024 * 1024;

struct File {
    int fd = -1;
    File() = default;
    File(const File &) = delete;
    File &operator=(const File &) = delete;
    ~File() { if (fd >= 0) ::close(fd); }
};

// Resolve once relative to pinned directories. No canonicalization through an
// alias, parent traversal, user-directory search or automatic extension change.
struct Target {
    File dir;
    std::string name;
    bool openParent(const std::string &path) {
        if (path.empty() || path.size() > 4096 || path.find('\0') != std::string::npos) return false;
        const auto last = path.rfind('/');
        name = last == std::string::npos ? path : path.substr(last + 1);
        if (name.size() <= 9 || name.compare(name.size() - 9, 9, ".laletter") != 0) return false;
        constexpr int flags = O_DIRECTORY | O_RDONLY | O_CLOEXEC | O_NOFOLLOW;
        dir.fd = ::open(path.front() == '/' ? "/" : ".", flags);
        if (dir.fd < 0) return false;
        std::size_t start = 0, slash;
        while ((slash = path.find('/', start)) != std::string::npos) {
            const auto part = path.substr(start, slash - start);
            start = slash + 1;
            if (part.empty() || part == ".") continue;
            if (part == "..") return false;
            const int next = ::openat(dir.fd, part.c_str(), flags);
            if (next < 0) return false;
            ::close(dir.fd);
            dir.fd = next;
        }
        return true;
    }
};

inline bool read(const Target &target, std::string &data) {
    File file;
    file.fd = ::openat(target.dir.fd, target.name.c_str(),
                       O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK | O_NOCTTY);
    struct stat info{};
    if (file.fd < 0 || ::fstat(file.fd, &info) || !S_ISREG(info.st_mode) || info.st_nlink != 1
        || info.st_size <= 0 || info.st_size > maxBytes) return false;
    data.resize(info.st_size + 1);
    std::size_t used = 0;
    while (used < data.size()) {
        const auto n = ::read(file.fd, data.data() + used, data.size() - used);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) return false;
        if (!n) break;
        used += n;
    }
    if (used != static_cast<std::size_t>(info.st_size)) return false;
    data.resize(used);
    return true;
}

inline int publish(const Target &target, const char *temp, const char *data, std::size_t size) {
    const int dir = target.dir.fd;
    const int fd = ::openat(dir, temp, O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd < 0) return errno;
    int failure = 0;
    std::size_t used = 0;
    while (used < size) {
        const auto n = ::write(fd, data + used, size - used);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) { failure = n < 0 ? errno : EIO; break; }
        used += n;
    }
    if (!failure && ::fsync(fd)) failure = errno;
    if (::close(fd) && !failure) failure = errno;
    // linkat publishes only a new name. Neither a concurrent writer nor a
    // dangling destination symlink can be overwritten. No copy fallback.
    if (!failure && ::linkat(dir, temp, dir, target.name.c_str(), 0)) failure = errno;
    ::unlinkat(dir, temp, 0);
    return failure;
}
} // namespace detail

inline bool saveNew(const QString &path, const QJsonObject &fields, QString &error) {
    if (!detail::valid(fields)) {
        error = QStringLiteral("请核对联系函字段、日期、紧急程度及流水号，草稿未保存。");
        return false;
    }
    detail::Target target;
    if (!path.isValidUtf16() || !target.openParent(path.toUtf8().toStdString())) {
        error = QStringLiteral("请选择不含链接的 .laletter 新文件路径。");
        return false;
    }
    const QJsonObject envelope{{QStringLiteral("format"), detail::format},
                               {QStringLiteral("version"), detail::version},
                               {QStringLiteral("fields"), fields}};
    const auto data = QJsonDocument(envelope).toJson(QJsonDocument::Compact);
    if (data.isEmpty() || data.size() > detail::maxBytes) {
        error = QStringLiteral("联系函草稿超过 4 MiB 或无法编码。");
        return false;
    }
    const auto temp = QByteArray(".laletter-") + QUuid::createUuid().toString(QUuid::Id128).toLatin1();
    const int rc = detail::publish(target, temp.constData(), data.constData(), data.size());
    if (rc) {
        error = rc == EEXIST ? QStringLiteral("同名文件已保留，请换名另存。")
                             : QStringLiteral("无法安全新建联系函草稿，请检查目录权限、空间或更换目录。");
        return false;
    }
    error.clear();
    return true;
}

inline bool load(const QString &path, QJsonObject &out, QString &error) {
    detail::Target target;
    std::string data;
    if (!path.isValidUtf16() || !target.openParent(path.toUtf8().toStdString()) || !detail::read(target, data)) {
        error = QStringLiteral("请选择不超过 4 MiB 的普通 .laletter 文件，不能使用链接。");
        return false;
    }
    const auto bytes = QByteArray::fromRawData(data.data(), static_cast<qsizetype>(data.size()));
    const auto doc = bytes.isValidUtf8() && detail::exactEncoding(data)
        ? QJsonDocument::fromJson(bytes) : QJsonDocument();
    const auto obj = doc.object();
    const auto fields = obj.value(QStringLiteral("fields")).toObject();
    if (!doc.isObject() || obj.size() != 3
        || obj.value(QStringLiteral("format")).toString() != detail::format
        || obj.value(QStringLiteral("version")).toInt(-1) != detail::version || !detail::valid(fields)) {
        error = QStringLiteral("联系函草稿损坏、字段不符或版本不受支持。已保留当前内容。");
        return false;
    }
    out = fields;
    error.clear();
    return true;
}
} // namespace LetterDraftFile
