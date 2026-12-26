// Qt6Core only. Use a dedicated synthetic output directory; never overwrite.
#include "notice-document.h"
#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <cstdio>
#define VERIFY(expr) do { if (!(expr)) { std::fprintf(stderr,"notice check failed at %d: %s\n",__LINE__,#expr);return 1; } } while (false)
int main(int argc, char **argv) {
    QCoreApplication app(argc,argv);
    using namespace PublicNotice;
    if (argc != 2) return 2;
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
    std::puts("PASS native notice title, JSON, revision, preserved original, duplicate, date, export");
}
