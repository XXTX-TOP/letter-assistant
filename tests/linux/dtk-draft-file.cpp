// c++ -std=c++17 -fPIC -pthread tests/linux/dtk-draft-file.cpp $(pkg-config --cflags --libs Qt6Core) -o /tmp/draft-test
#include "../../packaging/linux/dtk/editor/draft-file.h"
#include <QtCore/QDir>
#include <QtCore/QFile>
#include <QtCore/QTemporaryDir>
#include <cstdio>
#include <cstdlib>
#include <future>

#define CHECK(expr) do { if (!(expr)) { std::fprintf(stderr, "failed line %d: %s\n", __LINE__, #expr); std::exit(1); } } while (false)

int main() {
    using namespace LetterDraft;
    QTemporaryDir temp;
    CHECK(temp.isValid());
    const auto base = QDir(temp.path()).canonicalPath();
    CHECK(!base.isEmpty());
    const auto name = base + QStringLiteral("/测试.ladraft");
    const Draft first{QStringLiteral("  测试📝"), QStringLiteral("第一段\r\n\n第二段:\t\"引号\"\\  ")};
    const Draft second{QStringLiteral("候选二"), QStringLiteral("独立内容")};
    QString error;
    Draft current;
    auto same = [](const Draft &a, const Draft &b) { return a.title == b.title && a.body == b.body; };
    auto refuse = [&](const QString &path) {
        current = second;
        error.clear();
        CHECK(!load(path, current, error) && !error.isEmpty() && same(current, second));
    };
    refuse(name);
    CHECK(saveNew(name, first, error) && error.isEmpty());
    CHECK(!saveNew(name, second, error) && !error.isEmpty());
    CHECK(load(name, current, error) && error.isEmpty() && same(current, first));
    struct stat st{};
    CHECK(::stat(name.toUtf8().constData(), &st) == 0 && !(st.st_mode & 0077));
    QFile source(name);
    CHECK(source.open(QIODevice::ReadOnly));
    const auto original = source.readAll();
    source.close();
    CHECK(original.contains(first.title.toUtf8()));
    const auto obj = QJsonDocument::fromJson(original).object();
    CHECK(obj.value(QStringLiteral("format")).toString() == QStringLiteral("letter-assistant.dtk.text"));
    CHECK(obj.value(QStringLiteral("version")).toInt() == 1);

    const auto broken = base + QStringLiteral("/invalid.ladraft");
    auto bad = [&](const QByteArray &bytes) {
        QFile file(broken);
        CHECK(file.open(QIODevice::WriteOnly | QIODevice::Truncate));
        CHECK(file.write(bytes) == bytes.size());
        file.close();
        refuse(broken);
    };
    bad({});
    bad(original.chopped(1));
    bad(original + '\0');
    bad(QByteArray(original).replace("第一段", "\\u0000"));
    bad(QByteArray(original).replace("第一段", QByteArray(1, char(0xff))));
    bad(QByteArray(original).replace("第一段", "\\ud800"));
    bad(QByteArray(original).replace("第一段", "a\\qz"));
    bad(QByteArray(original).replace("第一段", "a\\vz"));
    bad(original + QByteArray(4 * 1024 * 1024 + 1 - original.size(), ' '));
    bad(QByteArray("{\"version\":2,") + original.mid(1));
    auto wrong = [&](const QString &key, const QJsonValue &value) {
        auto changed = obj;
        changed.insert(key, value);
        bad(QJsonDocument(changed).toJson());
    };
    wrong(QStringLiteral("format"), QStringLiteral("full.project.draft"));
    wrong(QStringLiteral("version"), 2);
    wrong(QStringLiteral("version"), QStringLiteral("1"));
    wrong(QStringLiteral("version"), 1.5);
    wrong(QStringLiteral("body"), false);
    wrong(QStringLiteral("title"), QJsonValue(QJsonValue::Undefined));
    wrong(QStringLiteral("attachments"), true);

    const auto fresh = base + QStringLiteral("/new.ladraft");
    CHECK(!saveNew(fresh, Draft{first.title, QString(1, QChar(u'\0'))}, error));
    CHECK(!saveNew(fresh, Draft{first.title, QString(1500000, QChar(u'一'))}, error));
    CHECK(!saveNew(fresh + QStringLiteral(".json"), first, error));
    CHECK(!saveNew(fresh + QChar(u'\0') + QStringLiteral(".ladraft"), first, error));
    CHECK(!QFile::exists(fresh));
    const auto link = base + QStringLiteral("/alias.ladraft");
    for (const auto &path : {name, fresh}) {
        CHECK(::symlink(path.toUtf8().constData(), link.toUtf8().constData()) == 0);
        refuse(link);
        CHECK(!saveNew(link, second, error));
        CHECK(::unlink(link.toUtf8().constData()) == 0);
    }
    CHECK(!QFile::exists(fresh));
    CHECK(::symlink(".", link.toUtf8().constData()) == 0);
    refuse(link + QStringLiteral("/测试.ladraft"));
    CHECK(!saveNew(link + QStringLiteral("/new.ladraft"), second, error));
    CHECK(::unlink(link.toUtf8().constData()) == 0);
    CHECK(::mkfifo(link.toUtf8().constData(), 0600) == 0);
    refuse(link);
    CHECK(::unlink(link.toUtf8().constData()) == 0);
    CHECK(load(name, current, error) && same(current, first));

    std::promise<void> start;
    const auto gate = start.get_future().share();
    auto writer = [&](Draft d) {
        QString message;
        gate.wait();
        const bool ok = saveNew(fresh, d, message);
        CHECK(ok == message.isEmpty());
        return ok;
    };
    auto a = std::async(std::launch::async, writer, first);
    auto b = std::async(std::launch::async, writer, second);
    start.set_value();
    const bool won = a.get();
    CHECK(won != b.get());
    CHECK(load(fresh, current, error) && same(current, won ? first : second));
    CHECK(QDir(base).entryList(QDir::AllEntries | QDir::Hidden | QDir::NoDotAndDotDot).size() == 3);
    // An empty draft is valid. A file that failed to open must not replace a
    // working edit, and saving a new revision must leave both originals intact.
    const auto empty = base + QStringLiteral("/empty.ladraft");
    const auto edited = base + QStringLiteral("/edited.ladraft");
    CHECK(saveNew(empty, Draft{}, error));
    CHECK(load(empty, current, error) && current.title.isEmpty() && current.body.isEmpty());
    CHECK(load(name, current, error) && same(current, first));
    current.title += QStringLiteral("：修订");
    current.body += QStringLiteral("\\q\r\n不换行\u00a0空格\u2028行\u2029段\r尾\n\n");
    const Draft revision = current;
    CHECK(!load(broken, current, error) && !error.isEmpty() && same(current, revision));
    CHECK(!saveNew(name, current, error) && !error.isEmpty());
    CHECK(saveNew(edited, current, error) && error.isEmpty());
    current = {};
    CHECK(load(edited, current, error) && same(current, revision));
    CHECK(source.open(QIODevice::ReadOnly) && source.readAll() == original);
    source.close();
    CHECK(load(empty, current, error) && current.title.isEmpty() && current.body.isEmpty());
    // The storage API does not silently trim or flatten multiline titles.
    // A single-line UI must decide whether to accept them before replacing its draft.
    const auto multi = base + QStringLiteral("/multi.ladraft");
    const Draft multiline{QStringLiteral("一\n二\r\n三\u2029四"), QStringLiteral("  \t\n")};
    CHECK(saveNew(multi, multiline, error) && load(multi, current, error) && same(current, multiline));
    std::puts("PASS draft reopen, edit, save another file, reopen both, preserve Unicode and blank text");
    std::puts("PASS DTK text draft, failure isolation, links, size and two competing writers");
}
