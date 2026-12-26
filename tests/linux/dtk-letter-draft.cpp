// Hosted Deepin 25, in a private test directory:
// g++ -std=c++17 -Wall -Wextra -fPIC -pthread tests/linux/dtk-letter-draft.cpp $(pkg-config --cflags --libs Qt6Core) -o "$work/letter-draft"
#include "../../packaging/linux/dtk/editor/letter-draft.h"
#include <QtCore/QDir>
#include <QtCore/QFile>
#include <QtCore/QTemporaryDir>
#include <cstdio>
#include <cstdlib>
#include <future>

#define CHECK(x) do { if (!(x)) { std::fprintf(stderr, "failed line %d: %s\n", __LINE__, #x); std::exit(1); } } while (false)

int main() {
    using namespace LetterDraftFile;
    QTemporaryDir dir;
    CHECK(dir.isValid());
    const QString root = QDir(dir.path()).canonicalPath();
    CHECK(!root.isEmpty());
    const auto file = root + QStringLiteral("/合成.laletter");
    const auto copy = root + QStringLiteral("/复核.laletter");
    const auto bad = root + QStringLiteral("/异常.laletter");
    const QJsonObject fields{
        {"subject","  合成样本：A  "}, {"to","示例组"}, {"org","合成项目"}, {"branch","项目组"},
        {"agent","甲"}, {"receiver","乙"}, {"level","加急"}, {"stem","TEST/DEMO"}, {"seq","007"},
        {"date","2024-02-29"}, {"body",QStringLiteral("一:\r\n\n二\t\"文本\"\\\u00a0📝\u2029末段  ")},
        {"closing","请复核。"}, {"attachment","甲\n乙\n"}
    };
    QString error;
    QJsonObject current;
    CHECK(saveNew(file, fields, error) && error.isEmpty());
    CHECK(load(file, current, error) && error.isEmpty() && current == fields);
    current["seq"] = "008";
    current["body"] = "再编辑\n保留原件";
    const auto edited = current;
    CHECK(!saveNew(file, edited, error) && !error.isEmpty());
    CHECK(saveNew(copy, edited, error) && load(copy, current, error) && current == edited);
    CHECK(load(file, current, error) && current == fields);
    QFile input(file);
    CHECK(input.open(QIODevice::ReadOnly));
    const auto original = input.readAll();
    input.close();
    const auto envelope = QJsonDocument::fromJson(original).object();
    CHECK(envelope.size() == 3 && envelope["fields"].toObject() == fields);
    CHECK(envelope["format"].toString() == "letter-assistant.dtk.letter" && envelope["version"].toInt() == 1);

    auto reject = [&](const QString &path) {
        current = edited;
        CHECK(!load(path, current, error) && !error.isEmpty() && current == edited);
    };
    auto corrupt = [&](const QByteArray &bytes) {
        QFile broken(bad);
        CHECK(broken.open(QIODevice::WriteOnly | QIODevice::Truncate));
        CHECK(broken.write(bytes) == bytes.size());
        broken.close();
        reject(bad);
    };
    auto invalidFields = [&](QJsonObject invalid) {
        const auto path = root + QStringLiteral("/禁止.laletter");
        CHECK(!saveNew(path, invalid, error) && !error.isEmpty() && !QFile::exists(path));
        auto broken = envelope;
        broken["fields"] = invalid;
        corrupt(QJsonDocument(broken).toJson());
    };
    auto wrong = [&](const QString &key, const QJsonValue &value) {
        auto changed = fields;
        changed.insert(key, value);
        invalidFields(changed);
    };
    wrong("seq", 7);
    wrong("seq", "00x");
    wrong("seq", "0007");
    wrong("level", "其他");
    wrong("date", "2025-02-29");
    wrong("subject", "跨\n行");
    wrong("agent", QString(21, QChar(u'甲')));
    wrong("attachment", QString(1, QChar(u'\0')));
    wrong("extra", "不可忽略");
    wrong("receiver", QJsonValue(QJsonValue::Undefined));
    corrupt(original.chopped(1));
    corrupt(original + '\0');
    corrupt(QByteArray(original).replace("007", QByteArray(1, char(0xff))));
    corrupt(QByteArray(original).replace("007", "0\\q7"));
    corrupt(QByteArray(original).replace("\"seq\":", "\"seq\":\"001\",\"seq\":"));
    corrupt(QByteArray("{\"version\":1,") + original.mid(1));
    corrupt(QByteArray(original).replace("\"version\":1","\"version\":2"));
    corrupt(QByteArray(original).replace("dtk.letter","dtk.text"));
    corrupt(original + QByteArray(4*1024*1024, ' '));

    const auto link = root + QStringLiteral("/链接.laletter");
    CHECK(::symlink(file.toUtf8().constData(), link.toUtf8().constData()) == 0);
    reject(link);
    CHECK(!saveNew(link, edited, error));
    CHECK(::unlink(link.toUtf8().constData()) == 0);
    CHECK(::symlink(".", link.toUtf8().constData()) == 0);
    reject(link + QStringLiteral("/合成.laletter"));
    CHECK(!saveNew(link + QStringLiteral("/新件.laletter"), edited, error));
    CHECK(::unlink(link.toUtf8().constData()) == 0);
    CHECK(::link(file.toUtf8().constData(), link.toUtf8().constData()) == 0);
    reject(link);
    CHECK(::unlink(link.toUtf8().constData()) == 0);
    CHECK(!saveNew(root + QStringLiteral("/旧.ladraft"), fields, error));
    CHECK(!saveNew(QString(), fields, error));
    CHECK(load(file, current, error) && current == fields);

    CHECK(input.open(QIODevice::ReadOnly) && input.readAll() == original);
    input.close();
    struct stat state{};
    CHECK(::stat(file.toUtf8().constData(), &state) == 0 && (state.st_mode & 0077) == 0);
    auto blank = fields;
    for (const auto &key : fields.keys()) blank[key] = "";
    blank["date"] = "2026-01-01";
    blank["level"] = "普通";
    const auto empty = root + QStringLiteral("/起草.laletter");
    CHECK(saveNew(empty, blank, error) && load(empty, current, error) && current == blank);

    std::promise<void> start;
    const auto go = start.get_future().share();
    const auto race = root + QStringLiteral("/同名.laletter");
    auto write = [&](QJsonObject candidate) {
        QString why;
        go.wait();
        return saveNew(race, candidate, why);
    };
    auto a = std::async(std::launch::async, write, fields);
    auto b = std::async(std::launch::async, write, edited);
    start.set_value();
    const bool first = a.get();
    CHECK(first != b.get());
    CHECK(load(race, current, error) && current == (first ? fields : edited));
    CHECK(QDir(root).entryList({".laletter-*"}, QDir::Hidden | QDir::Files).isEmpty());
    std::puts("PASS L1 .laletter v1 exact fields, revisions, corruption, links and exclusive publish");
}
