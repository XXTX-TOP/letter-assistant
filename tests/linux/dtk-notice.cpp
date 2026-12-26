// Qt6Core only. Use a dedicated synthetic output directory; never overwrite.
#include "notice-document.h"
#include "dtk-notice-v1.h"
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QTemporaryFile>
#include <cstdio>
#define VERIFY(expr) do { if (!(expr)) { std::fprintf(stderr,"notice check failed at %d: %s\n",__LINE__,#expr);return 1; } } while (false)
int main(int argc, char **argv) {
    QCoreApplication app(argc,argv);
    using namespace PublicNotice;
    if (argc != 2 && argc != 3) return 2;
    const QDir root(QString::fromLocal8Bit(argv[1]));
    VERIFY(root.isAbsolute() && root.exists() && root.isEmpty());
    for (const auto s : {"电梯保养","关于电梯保养","电梯保养的通知","关于电梯保养的通知。"})
        VERIFY(title(QString::fromUtf8(s)) == QStringLiteral("关于电梯保养的通知"));
    VERIFY(title("关于的通知").isEmpty());
    QJsonObject f{{"topic","电梯保养"},{"to","各位业主:"},{"body","第一段 <A&B>。\n第二段。"},
                  {"issuer","合成服务中心"},{"date","2024-02-29"}};
    const auto path = root.filePath("通知 # 50%.lanotice");
    const auto revision = root.filePath("新稿.lanotice");
    const auto docx = root.filePath("合成通知.docx");
    VERIFY(!write(docx,blank(),true).isEmpty() && !QFile::exists(docx));
    VERIFY(write(path,f,false).isEmpty());
    QJsonObject reopened;
    VERIFY(load(path,reopened) && reopened == f);
    reopened["topic"] = "关于设备检查的通知";
    VERIFY(!write(path,reopened,false).isEmpty());
    VERIFY(write(revision,reopened,false).isEmpty());
    QJsonObject copy;
    VERIFY(load(revision,copy) && copy == reopened);
    VERIFY(load(path,copy) && copy == f);
    VERIFY(!load(docx,copy) && copy == f);
    VERIFY(write(docx,reopened,true).isEmpty());
    VERIFY(!write(docx,f,true).isEmpty());
    VERIFY(!write(revision,f,true).isEmpty());
    const auto broken = root.filePath("损坏.lanotice");
    QFile file(broken);
    VERIFY(file.open(QIODevice::NewOnly | QIODevice::WriteOnly));
    const auto corrupt = encode(f).replace("{\"fields\":","{\"version\":1,\"fields\":");
    VERIFY(corrupt != encode(f) && file.write(corrupt) == corrupt.size());
    file.close();
    VERIFY(!load(broken,copy) && copy == f);
    f["date"] = "2025-02-29";
    VERIFY(!problem(f,true).isEmpty() && problem(f,false).isEmpty());
    f["to"] = "第一行\n第二行";
    VERIFY(!problem(f,false).isEmpty());
    // Optional, immutable N1 synthetic fixture. Its old five-field envelope
    // must remain byte-identical even after an announcement was current.
    if (argc == 3) {
        const auto oldPath = QString::fromLocal8Bit(argv[2]);
        QFile old(oldPath);
        VERIFY(old.open(QIODevice::ReadOnly));
        const auto before = old.readAll();
        auto current = blank(announcement);
        VERIFY(load(oldPath,current) && current == reopened && kindOf(current) == notice);
        VERIFY(encode(current) == before);
        VERIFY(old.seek(0) && old.readAll() == before);
        std::puts("PASS synthetic N1 file, exact old bytes and type");
    }
    for (const auto s : {"车库通行","关于车库通行","车库通行的公告","关于车库通行的公告："}) {
        VERIFY(title(s,announcement) == QStringLiteral("关于车库通行的公告"));
        VERIFY(title(s,reminder) == QString::fromUtf8(s));
    }
    VERIFY(title("关于的公告",announcement).isEmpty());
    VERIFY(title("  早晚出行请注意。 ",reminder) == QStringLiteral("早晚出行请注意。"));
    auto previous = reopened;
    for (const auto &kind : {announcement,reminder}) {
        const bool publicBoard = kind == announcement;
        auto draft = blank(kind);
        draft["topic"] = publicBoard ? "关于车库通行的公告：" : "雨天出行温馨提示";
        draft["to"] = publicBoard ? "各位车主" : "各位住户";
        draft["body"] = publicBoard ? "东区车库入口临时调整。\n请按现场指示通行。" :
                                       "雨天路滑，请留意台阶。\n经过坡道时请慢行。";
        draft["issuer"] = publicBoard ? "合成甲服务中心" : "合成乙服务中心";
        draft["date"] = publicBoard ? "2026-12-12" : "2026-12-13";
        const auto source = root.filePath(kind+".lanotice");
        const auto exported = root.filePath(kind+".docx");
        const auto expected = publicBoard ? "关于车库通行的公告" : "雨天出行温馨提示";
        VERIFY(write(source,draft,false).isEmpty());
        VERIFY(load(source,previous) && previous == draft && kindOf(previous) == kind);
        VERIFY(Content(previous).heading == QString::fromUtf8(expected));
        VERIFY(write(exported,previous,true).isEmpty());
        auto edited = previous;
        edited["body"] = edited["body"].toString()+"补充。";
        VERIFY(!write(source,edited,false).isEmpty() && !write(exported,edited,true).isEmpty());
        const auto rev = root.filePath(kind+"修订.lanotice");
        VERIFY(write(rev,edited,false).isEmpty());
        VERIFY(load(rev,previous) && previous == edited);
        VERIFY(load(source,previous) && previous == draft);

        auto extended = draft;
        extended["images"] = "unsupported";
        VERIFY(!write(root.filePath("拒绝.lanotice"),extended,false).isEmpty());
        VERIFY(!write(root.filePath("拒绝.docx"),extended,true).isEmpty());
        auto unknown = draft;
        unknown["kind"] = "其他";
        const auto downgraded = encode(draft).replace("\"version\":2","\"version\":1");
        const auto settings = encode(draft).replace("{\"fields\":","{\"prefs\":{},\"fields\":");
        for (const auto &bad : {encode(extended),encode(unknown),downgraded,settings}) {
            QTemporaryFile input(root.filePath("不完整-XXXXXX.lanotice"));
            VERIFY(input.open() && input.write(bad) == bad.size());
            input.close();
            VERIFY(!load(input.fileName(),previous) && previous == draft);
        }
        VERIFY(!QFile::exists(root.filePath("拒绝.docx")) && !QFile::exists(root.filePath("拒绝.lanotice")));
    }
    VERIFY(load(revision,previous) && previous == reopened && !previous.contains("kind"));
    for (const auto *sample : oldNotices) {
        const auto original = QJsonDocument::fromJson(sample).object();
        const auto kind = original["kind"].toString();
        QFile source(root.filePath(kind+".草稿.json"));
        VERIFY(source.open(QIODevice::NewOnly | QIODevice::WriteOnly));
        VERIFY(source.write(sample) == qint64(std::strlen(sample)));
        source.close();
        auto imported = blank(reminder);
        VERIFY(importProject(source.fileName(),imported).isEmpty());
        VERIFY(kindOf(imported) == kind && NoticeLegacy::project(imported) == original);
        const auto native = root.filePath(kind+"副本.lanotice");
        const auto exported = root.filePath(kind+"导入.docx");
        VERIFY(write(native,imported,false).isEmpty());
        QJsonObject readBack;
        VERIFY(load(native,readBack) && NoticeLegacy::project(readBack) == original);
        if (wantsFonts(readBack)) {
            VERIFY(!write(exported,readBack,true).isEmpty() && !QFile::exists(exported));
        }
        VERIFY(write(exported,readBack,true,true).isEmpty());
        VERIFY(!write(source.fileName(),readBack,false).isEmpty());
        auto revised = original;
        revised["body"] = revised["body"].toString()+"\n已复查。";
        readBack["body"] = revised["body"];
        const auto changed = root.filePath(kind+"副本修订.lanotice");
        VERIFY(write(changed,readBack,false).isEmpty());
        VERIFY(load(changed,readBack) && NoticeLegacy::project(readBack) == revised);
        VERIFY(write(root.filePath(kind+"副本修订.docx"),readBack,true,true).isEmpty());
        VERIFY(source.open(QIODevice::ReadOnly) && source.readAll() == QByteArray(sample));
        source.close();
        VERIFY(load(native,readBack) && NoticeLegacy::project(readBack) == original);
    }
    const auto old = QJsonDocument::fromJson(oldNotices[0]).object();
    auto reject = [&](const QByteArray &bad) {
        QTemporaryFile input(root.filePath("无损拒绝-XXXXXX.草稿.json"));
        if (!input.open() || input.write(bad) != bad.size()) return false;
        input.close();
        auto keep = reopened;
        const auto why = importProject(input.fileName(),keep);
        return why.contains("原完整工作台") && keep == reopened;
    };
    auto altered = [&](const QString &key, const QJsonValue &v) {
        auto bad = old;
        bad.insert(key,v);
        return QJsonDocument(bad).toJson(QJsonDocument::Compact);
    };
    VERIFY(reject(altered("kind","工作联系函")));
    VERIFY(reject(altered("noticeLogos",QJsonObject{{"left","north"},{"right","none"}})));
    VERIFY(reject(altered("images","模拟图片")) && reject(altered("captions","图注")));
    VERIFY(reject(altered("marks",QJsonArray{})) && reject(altered("typography",QJsonObject{})));
    VERIFY(reject(altered("unknown",true)) && reject(altered("embed",1)));
    VERIFY(reject(altered("closing","附加结语")) && reject(altered("dept","分公司")));
    VERIFY(reject(altered("title","")) && reject(altered("body","")));
    VERIFY(reject(altered("body","## 标题")) && reject(altered("body","1. 事项")));
    VERIFY(reject(altered("size",16)) && reject(altered("showDate",false)));
    VERIFY(reject(QByteArray(oldNotices[0]).replace("{\"format\":","{\"body\":\"隐藏\",\"format\":")));
    VERIFY(reject(QByteArray(oldNotices[0]).replace("设备检查","\\q")));
    VERIFY(reject(QByteArray(oldNotices[0]).left(70)));
    std::puts("PASS native import: three 47-field desktop JSONs, revisions, font consent and unsafe input refusal");
    std::puts("PASS announcement and reminder save, reopen, revise, export, reject type/version/images/settings and return to notice");
    std::puts("PASS native notice title, JSON, revision, preserved original, duplicate, date, export");
}
