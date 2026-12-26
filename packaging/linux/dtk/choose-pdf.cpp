#include <DApplication>
#include <DFileDialog>
#include <QtGlobal>
#ifndef LETTER_DTK_ABI
#define LETTER_DTK_ABI (QT_VERSION >> 16)
#endif
static_assert((DTK_VERSION >> 24)==LETTER_DTK_ABI && (QT_VERSION >> 16)==LETTER_DTK_ABI && (LETTER_DTK_ABI==5||LETTER_DTK_ABI==6), "DTK/Qt ABI mismatch");
namespace LetterDtk = DTK_WIDGET_NAMESPACE;
#include <QDir>
#include <QFileInfo>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTimer>
#include <QRegularExpression>
#include <QSysInfo>
#include <QWindow>
#include <memory>
#ifdef LETTER_DTK_FIXTURE
#include <QMessageBox>
#include <QAbstractButton>
#endif
#include <cstdio>
#include <iostream>
#include <cstring>

static constexpr int requestLimit=8192;
struct Request { QString defaultPath,nonce,parentXid; };
static bool safePath(const QString &path) {
    if (path.isEmpty() || path.toUtf8().size()>4096 || !QDir::isAbsolutePath(path)) return false;
    for (const auto c:path) if(c.unicode()<0x20 || c.unicode()==0x7f) return false;
    return true;
}
static bool request(Request& request) {
    char bytes[requestLimit+1];
    const size_t n=std::fread(bytes,1,sizeof(bytes),stdin);
    if(std::ferror(stdin)||n==0||n>requestLimit) return false;
    QJsonParseError error;
    auto doc=QJsonDocument::fromJson(QByteArray(bytes,int(n)),&error);
    if(error.error!=QJsonParseError::NoError||!doc.isObject()) return false;
    const auto obj=doc.object();
    if(obj.size()!=4||!obj.contains(QStringLiteral("version"))||!obj.contains(QStringLiteral("defaultPath"))||!obj.contains(QStringLiteral("nonce"))||!obj.contains(QStringLiteral("parentXid"))
        ||!obj["version"].isDouble()||obj["version"].toDouble()!=1||!obj["defaultPath"].isString()||!obj["nonce"].isString()||!obj["parentXid"].isString()) return false;
    // Canonical compact protocol, fixed field names/order; rejects duplicates and extraneous inputs.
    if(doc.toJson(QJsonDocument::Compact)!=QByteArray(bytes,int(n))) return false;
    request.defaultPath=obj["defaultPath"].toString();
    request.nonce=obj["nonce"].toString();request.parentXid=obj["parentXid"].toString();
    if(!QRegularExpression(QStringLiteral("^[0-9a-f]{32}$")).match(request.nonce).hasMatch()||
       !QRegularExpression(QStringLiteral("^[1-9a-f][0-9a-f]{0,7}$")).match(request.parentXid).hasMatch())return false;
    return safePath(request.defaultPath)&&QFileInfo(request.defaultPath).suffix().compare(QStringLiteral("pdf"),Qt::CaseInsensitive)==0;
}
static int reply(const char* status,const QString& path=QString(),const QString& nonce=QString()) {
    QJsonObject obj{{QStringLiteral("status"),QString::fromLatin1(status)},{QStringLiteral("version"),1}};
    if(!path.isEmpty()) obj.insert(QStringLiteral("filePath"),path);
    if(!nonce.isEmpty()) obj.insert(QStringLiteral("nonce"),nonce);
    const auto data=QJsonDocument(obj).toJson(QJsonDocument::Compact);
    std::cout.write(data.constData(),data.size());
    std::cout.flush();
    return std::strcmp(status,"error")==0?1:0;
}
#ifdef LETTER_DTK_FIXTURE
class FixtureDialog final: public LetterDtk::DFileDialog {
public:
    using DFileDialog::DFileDialog;
    using QFileDialog::accept;
};
#endif

int main(int argc,char** argv) {
    // No GUI and no document input in the ABI attestation.
    if(argc==2&&std::strcmp(argv[1],"--probe")==0){
#if QT_VERSION >= QT_VERSION_CHECK(6,0,0)
        // A separately built Qt6 helper cannot claim another Qt runtime ABI.
        if(QString::fromLatin1(QT_VERSION_STR)!=QString::fromLatin1(qVersion()))return 2;
#endif
        QJsonObject values{{QStringLiteral("arch"),QSysInfo::currentCpuArchitecture()},
                           {QStringLiteral("dtkBuild"),LetterDtk::DApplication::buildDtkVersion()},
                           {QStringLiteral("dtkRuntime"),LetterDtk::DApplication::runtimeDtkVersion()},
                           {QStringLiteral("qt"),QString::fromLatin1(qVersion())},
                           {QStringLiteral("version"),1}};
        auto b=QJsonDocument(values).toJson(QJsonDocument::Compact);std::cout.write(b.constData(),b.size());std::cout.flush();return 0;
    }
    // No arbitrary options, commands, files or writes. A separate trusted main
    // process owns the user action, parent-window admission and actual export.
    bool fixture=false;
#ifdef LETTER_DTK_FIXTURE
    const int mode=argc==2?(std::strcmp(argv[1],"--fixture-accept")==0?1:
        std::strcmp(argv[1],"--fixture-cancel")==0?2:
        std::strcmp(argv[1],"--fixture-existing-no")==0?3:
        std::strcmp(argv[1],"--fixture-existing-yes")==0?4:0):0;
    fixture=mode!=0;
#endif
    if(!fixture&&(argc!=2||std::strcmp(argv[1],"--choose-pdf")!=0)) return reply("error");
    Request req;
    if(!request(req)) return reply("error");
#ifdef LETTER_DTK_FIXTURE
    // Test files is an explicitly created child of temporary probe directory.
    if(fixture){
        const QString dir=QDir::currentPath()+QStringLiteral("/chooser-fixture");
        if(!QFileInfo(dir).isDir()||QFileInfo(req.defaultPath).absolutePath()!=dir) return reply("error");
        if((mode>=3)!=QFileInfo(dir+QStringLiteral("/approved.pdf")).isFile())return reply("error");
    }
#endif
    // Discard argv before Qt, so the helper exposes no Qt command line flags.
    int qtArgc=1; char* qtArgv[]={argv[0],nullptr};
    LetterDtk::DApplication app(qtArgc,qtArgv);
    app.setApplicationName(QStringLiteral("letter-pdf-chooser"));
    app.setProductName(QStringLiteral("Letter PDF chooser"));
    const QFileInfo info(req.defaultPath);
    std::unique_ptr<QWindow> parent;
    if(!fixture){
        // Only X11/XCB. Verified DDE parent modality is a separate deployment gate.
        if(app.platformName()!=QStringLiteral("xcb")&&app.platformName()!=QStringLiteral("dxcb"))return reply("error");
        bool ok=false;const auto xid=req.parentXid.toUInt(&ok,16);
        if(!ok||!xid)return reply("error");
        parent.reset(QWindow::fromWinId(WId(xid)));
        if(!parent)return reply("error");
    }
#ifdef LETTER_DTK_FIXTURE
    FixtureDialog dialog(nullptr,QStringLiteral("另存 A4 PDF（请使用新文件名）"),info.absolutePath(),QStringLiteral("PDF (*.pdf)"));
#else
    LetterDtk::DFileDialog dialog(nullptr,QStringLiteral("另存 A4 PDF（请使用新文件名）"),info.absolutePath(),QStringLiteral("PDF (*.pdf)"));
#endif
    dialog.setAcceptMode(QFileDialog::AcceptSave);
    dialog.setFileMode(QFileDialog::AnyFile);
    dialog.setNameFilter(QStringLiteral("PDF (*.pdf)"));
    dialog.setDefaultSuffix(QStringLiteral("pdf"));
    dialog.setOption(QFileDialog::DontConfirmOverwrite,false);
    dialog.setAllowMixedSelection(false);
    dialog.selectFile(info.fileName());
    if(parent){
        (void)dialog.winId();
        if(!dialog.windowHandle())return reply("error");
        dialog.setWindowModality(Qt::WindowModal);
        dialog.windowHandle()->setTransientParent(parent.get());
        if(dialog.windowHandle()->transientParent()!=parent.get())return reply("error");
    }
    if(dialog.testOption(QFileDialog::DontConfirmOverwrite)||dialog.nameFilters()!=QStringList{QStringLiteral("PDF (*.pdf)")}||dialog.defaultSuffix()!=QStringLiteral("pdf"))return reply("error");
#ifdef LETTER_DTK_FIXTURE
    bool confirmationSeen=false;
    QTimer confirmation;
    if(fixture) {
        // Only fixture build can select a known synthetic path or reject.
        // This tests actual Qt offscreen fallback, NOT native DDE chooser.
        if(app.platformName()!=QStringLiteral("offscreen")) return reply("error");
        dialog.setOption(QFileDialog::DontUseNativeDialog,true);
        if(mode>=3){
            // Observe the real nested overwrite question and use its actual
            // standard button. The selected path is a fixed synthetic file.
            QObject::connect(&confirmation,&QTimer::timeout,[&]{
                auto* message=qobject_cast<QMessageBox*>(QApplication::activeModalWidget());
                if(!message)return;
                auto* yes=message->button(QMessageBox::Yes);auto* no=message->button(QMessageBox::No);
                if(!yes||!no)return;
                confirmationSeen=true;confirmation.stop();(mode==4?yes:no)->click();
            });
            confirmation.start(10);
        }
        QTimer::singleShot(0,&dialog,[&]{
            if(mode==2){dialog.reject();return;}
            dialog.selectFile(QStringLiteral("approved"));dialog.accept();
            if(mode==3)dialog.reject();
        });
    }
#endif
    const int outcome=dialog.exec();
#ifdef LETTER_DTK_FIXTURE
    if(fixture&&mode>=3&&!confirmationSeen)return reply("error");
#endif
    if(outcome!=QDialog::Accepted) return reply("canceled",QString(),req.nonce);
    const auto files=dialog.selectedFiles();
    if(files.size()!=1||!safePath(files[0])) return reply("error");
    QString path=files[0];
    if(!path.endsWith(QStringLiteral(".pdf"),Qt::CaseInsensitive))path+=QStringLiteral(".pdf");
    if(!safePath(path))return reply("error");
    return reply("accepted",path,req.nonce);
}
