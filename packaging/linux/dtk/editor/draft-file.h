#pragma once

#include <QtCore/QByteArray>
#include <QtCore/QJsonDocument>
#include <QtCore/QJsonObject>
#include <QtCore/QString>
#include <QtCore/QUuid>
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

// DTK text editor only. No directory search, recent list or full draft import.
namespace LetterDraft {
struct Draft { QString title; QString body; };

namespace detail {
inline constexpr std::size_t maxBytes = 4 * 1024 * 1024;

struct File {
    int fd = -1;
    File() = default;
    File(const File &) = delete;
    File &operator=(const File &) = delete;
    ~File() { if (fd >= 0) ::close(fd); }
};

// Pin the parent directory and refuse symlinks at every component, including
// paths selected through a directory alias. Never canonicalize through a link.
struct Target {
    File dir;
    std::string leaf;
    bool openParent(const std::string &path) {
        if (path.empty() || path.find('\0') != std::string::npos) return false;
        const auto last = path.rfind('/');
        leaf = last == std::string::npos ? path : path.substr(last + 1);
        if (leaf.size() <= 8 || leaf.compare(leaf.size() - 8, 8, ".ladraft") != 0) return false;
        constexpr int flags = O_DIRECTORY | O_RDONLY | O_NOFOLLOW | O_CLOEXEC;
        dir.fd = ::open(path.front() == '/' ? "/" : ".", flags);
        if (dir.fd < 0) return false;
        for (std::size_t pos = 0, end; (end = path.find('/', pos)) != std::string::npos; pos = end + 1) {
            const auto part = path.substr(pos, end - pos);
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

inline bool readAll(const Target &target, std::string &data) {
    File file;
    file.fd = ::openat(target.dir.fd, target.leaf.c_str(),
                       O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK | O_NOCTTY);
    struct stat st{};
    if (file.fd < 0 || ::fstat(file.fd, &st) != 0 || !S_ISREG(st.st_mode)
        || st.st_size <= 0 || st.st_size > static_cast<off_t>(maxBytes)) return false;
    // One extra byte detects growth. A premature EOF is never a usable prefix.
    const auto expected = static_cast<std::size_t>(st.st_size);
    data.resize(expected + 1);
    std::size_t used = 0;
    while (used < data.size()) {
        const auto n = ::read(file.fd, data.data() + used, data.size() - used);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) return false;
        if (!n) break;
        used += static_cast<std::size_t>(n);
    }
    data.resize(used);
    return used == expected && data.find('\0') == std::string::npos;
}

inline int publish(const Target &target, const char *temp, const char *data, std::size_t length) {
    const int dir = target.dir.fd;
    const int fd = ::openat(dir, temp, O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC | O_NOFOLLOW, 0600);
    if (fd < 0) return errno;
    int failure = 0;
    while (length) {
        const auto n = ::write(fd, data, length);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) { failure = n < 0 ? errno : EIO; break; }
        data += n;
        length -= static_cast<std::size_t>(n);
    }
    if (!failure && ::fsync(fd) != 0) failure = errno;
    if (::close(fd) != 0 && !failure) failure = errno;
    // The only publication step. Even a dangling symlink occupies the name.
    // No check-then-rename or copy fallback on filesystems without hard links.
    if (!failure && ::linkat(dir, temp, dir, target.leaf.c_str(), 0) != 0) failure = errno;
    ::unlinkat(dir, temp, 0);
    return failure;
}

// QJsonObject collapses duplicate keys. This flat format has exactly four
// member separators outside strings; a second version/title must not win.
inline bool fourMembers(const std::string &data) {
    int count = 0;
    bool quoted = false, escaped = false;
    for (unsigned char c : data) {
        if (quoted && c < 0x20) return false;
        if (escaped) {
            // Qt accepts some unknown escapes and drops their backslash.
            // Reject them before exposing a changed draft to the editor.
            if (!std::strchr("\"\\/bfnrtu", c)) return false;
            escaped = false;
        } else if (quoted && c == '\\') escaped = true;
        else if (c == '"') quoted = !quoted;
        else if (!quoted && c == ':' && ++count > 4) return false;
    }
    return !quoted && count == 4;
}

inline bool valid(const QString &s) {
    return s.size() <= static_cast<qsizetype>(maxBytes) && s.isValidUtf16() && !s.contains(QChar(u'\0'));
}
inline const QString format = QStringLiteral("letter-assistant.dtk.text");
inline constexpr int version = 1;
} // namespace detail

inline bool saveNew(const QString &path, const Draft &doc, QString &error) {
    detail::Target target;
    if (!detail::valid(path) || !target.openParent(path.toUtf8().toStdString())) {
        error = QStringLiteral("请选择不含符号链接的 .ladraft 文件路径。");
        return false;
    }
    if (!detail::valid(doc.title) || !detail::valid(doc.body)) {
        error = QStringLiteral("标题或正文过长，或含无效字符。");
        return false;
    }
    const QJsonObject obj{{QStringLiteral("format"), detail::format},
                          {QStringLiteral("version"), detail::version},
                          {QStringLiteral("title"), doc.title}, {QStringLiteral("body"), doc.body}};
    const auto bytes = QJsonDocument(obj).toJson(QJsonDocument::Compact);
    if (bytes.isEmpty() || bytes.size() > static_cast<qsizetype>(detail::maxBytes)) {
        error = QStringLiteral("文本草稿不能超过 4 MiB。");
        return false;
    }
    const auto temp = QByteArray(".la-") + QUuid::createUuid().toString(QUuid::Id128).toLatin1();
    const int rc = detail::publish(target, temp.constData(), bytes.constData(), bytes.size());
    if (rc) {
        error = rc == EEXIST ? QStringLiteral("文件已存在，请换一个文件名。")
                             : QStringLiteral("无法安全新建草稿，请检查目录权限、磁盘空间或更换目录。");
        return false;
    }
    error.clear();
    return true;
}

inline bool load(const QString &path, Draft &out, QString &error) {
    detail::Target target;
    std::string data;
    if (!detail::valid(path) || !target.openParent(path.toUtf8().toStdString())
        || !detail::readAll(target, data)) {
        error = QStringLiteral("无法读取草稿。请选择不超过 4 MiB 的普通 .ladraft 文件，不能使用符号链接。");
        return false;
    }
    const auto bytes = QByteArray::fromRawData(data.data(), static_cast<qsizetype>(data.size()));
    const auto json = QJsonDocument::fromJson(bytes);
    const auto obj = json.object();
    const auto title = obj.value(QStringLiteral("title")), body = obj.value(QStringLiteral("body"));
    if (!json.isObject() || obj.size() != 4 || !detail::fourMembers(data)
        || QString::fromUtf8(bytes).toUtf8() != bytes
        || obj.value(QStringLiteral("format")).toString() != detail::format
        || obj.value(QStringLiteral("version")).toInt(-1) != detail::version
        || !title.isString() || !body.isString()
        || !detail::valid(title.toString()) || !detail::valid(body.toString())) {
        error = QStringLiteral("草稿已损坏或格式、版本不受支持，请选择本编辑器保存的文本草稿。");
        return false;
    }
    out = Draft{title.toString(), body.toString()};
    error.clear();
    return true;
}
} // namespace LetterDraft
