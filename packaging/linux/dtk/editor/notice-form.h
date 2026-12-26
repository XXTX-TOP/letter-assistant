#pragma once

#include "letter-form.h"
#include "notice-document.h"
#include <QFile>
#include <QScreen>
#include <QScrollArea>
#include <QTemporaryDir>
#include <cstdio>
#include <QScrollBar>
#include <QTextEdit>
#include <QVBoxLayout>

namespace PublicNotice {
namespace Ui = DTK_WIDGET_NAMESPACE;

class Window : public Ui::DMainWindow {
    using Line = ContactLetter::LineEdit;
    QSplitter *panes = nullptr;
    QScrollArea *scroll = nullptr;
    QTextEdit *paper = nullptr;
    QLabel *topicLabel = nullptr;
    Line *topic, *to, *issuer, *date;
    LetterBodyEditor *body;
    QLabel *status;
    QList<EditorTheme::Tool> tools;
    QTimer debounce;
    QJsonObject saved;
    QString name;
    bool busy = false, unsavedCopy = false;
    enum class Op { Open, Save, Word };

public:
    explicit Window(const QString &kind = notice) {
        panes = new QSplitter(Qt::Horizontal, this);
        panes->setChildrenCollapsible(false);
        setCentralWidget(panes);
        scroll = new QScrollArea(panes);
        scroll->setWidgetResizable(true);
        scroll->setFrameShape(QFrame::NoFrame);
        auto *page = new QWidget;
        scroll->setWidget(page);
        auto *layout = new QVBoxLayout(page);
        auto field = [&](const QString &label, QWidget *edit) {
            auto *caption = new QLabel(label,page);
            caption->setBuddy(edit);
            edit->setAccessibleName(label);
            edit->setAcceptDrops(false);
            layout->addWidget(caption);
            layout->addWidget(edit);
            new EditorTheme::FocusEdge(edit);
            return caption;
        };
        auto line = [&](const QString &label, const QString &hint) {
            auto *edit = new Line(page);
            edit->setPlaceholderText(hint);
            field(label,edit);
            return edit;
        };
        topic = new Line(page);
        topicLabel = field("主题",topic);
        to = line("称谓","例如各位业主");
        body = new LetterBodyEditor(page);
        body->setPlaceholderText("每行一段，段首自动缩进两字");
        body->setTabChangesFocus(true);
        field("正文",body);
        layout->setStretchFactor(body,1);
        issuer = line("落款单位","填写发文单位");
        date = line("发文日期","年-月-日，例如 2026-12-01");
        status = new QLabel(page);
        status->setWordWrap(true);
        status->setTextFormat(Qt::PlainText);
        status->setAccessibleName("草稿保存状态");
        layout->addWidget(status);
        paper = new QTextEdit(panes);
        paper->setAccessibleName("文稿预览");
        paper->setReadOnly(true);
        paper->setAcceptDrops(false);
        paper->setUndoRedoEnabled(false);
        paper->setTabChangesFocus(true);
        paper->document()->setDocumentMargin(22);
        new EditorTheme::FocusEdge(paper,true);
        auto *bar = titlebar();
        bar->setMenuVisible(true);
        bar->setQuitMenuVisible(false);
        bar->setFocusPolicy(Qt::TabFocus);
        auto *menu = bar->menu();
        const auto tool = [&](const QString &name, const QString &key, const char *icon,
                              QStyle::StandardPixmap fallback, Op op) {
            auto *action = menu->addAction(name);
            action->setShortcut(QKeySequence(key));
            action->setAutoRepeat(false);
            addAction(action);
            auto *button = EditorTheme::addTool(tools,bar,action,icon,fallback);
            bar->addWidget(button,Qt::AlignLeft);
            connect(action,&QAction::triggered,this,[this,op] {
                if (!ready()) return;
                QScopedValueRollback<bool> guard(busy,true);
                if (op == Op::Open) openDraft();
                else save(op);
            });
            return action;
        };
        tool("打开草稿","Ctrl+O","document-open",QStyle::SP_DialogOpenButton,Op::Open);
        tool("另存草稿","Ctrl+S","document-save-as",QStyle::SP_DialogSaveButton,Op::Save);
        auto *wordAction = tool("导出 Word","Ctrl+E","document-export",QStyle::SP_ArrowForward,Op::Word);
        auto *closeAction = menu->addAction("关闭文稿");
        closeAction->setShortcut(QKeySequence::Close);
        addAction(closeAction);
        connect(closeAction,&QAction::triggered,this,[this] { close(); });
        auto *showMenu = new QShortcut(QKeySequence(Qt::Key_F10),this);
        connect(showMenu,&QShortcut::activated,this,[this,bar] {
            if (ready()) bar->optionClicked();
        });
        debounce.setSingleShot(true);
        connect(&debounce,&QTimer::timeout,this,[this] { render(); });
        for (auto *edit : {topic,to,issuer,date}) {
            edit->wordExport = wordAction;
            connect(edit,&QLineEdit::textChanged,this,[this] { changed(); });
        }
        connect(body,&QPlainTextEdit::textChanged,this,[this] { changed(); });
        setMinimumSize(430,420);
        resize(QSize(1080,720).boundedTo(screen()->availableGeometry().size()));
        styleForm();
        restore(blank(kind),{});
    }

protected:
    void closeEvent(QCloseEvent *event) override {
        if (!ready()) { event->ignore(); return; }
        QScopedValueRollback<bool> guard(busy,true);
        if (mayLeave()) event->accept();
        else event->ignore();
    }
    void resizeEvent(QResizeEvent *event) override {
        Ui::DMainWindow::resizeEvent(event);
        if (panes && paper) arrange();
    }
    void changeEvent(QEvent *event) override {
        Ui::DMainWindow::changeEvent(event);
        if (paper && (EditorTheme::changed(event->type()) || event->type() == QEvent::FontChange))
            styleForm();
    }

private:
    friend int selfTest(const QString &root);
    void arrange() {
        const bool narrow = width() < qMax(740,fontMetrics().horizontalAdvance(QStringLiteral("文"))*45);
        const auto orientation = narrow ? Qt::Vertical : Qt::Horizontal;
        if (panes->orientation() != orientation) {
            panes->setOrientation(orientation);
            panes->setSizes({360,440});
        }
        for (const auto &tool : tools)
            tool.button->setToolButtonStyle(tool.button->icon().isNull() ? Qt::ToolButtonTextOnly :
                narrow ? Qt::ToolButtonIconOnly : Qt::ToolButtonTextBesideIcon);
    }
    void styleForm() {
        EditorTheme::apply(panes);
        QPalette white;
        white.setColor(QPalette::Base,Qt::white);
        white.setColor(QPalette::Text,Qt::black);
        paper->setPalette(white);
        body->setMinimumHeight(body->fontMetrics().lineSpacing()*7 + 16);
        for (const auto &tool : tools) tool.refresh();
        arrange();
    }
    QJsonObject values() const {
        auto text = body->document()->toRawText();
        text.replace(QChar::ParagraphSeparator,'\n');
        QJsonObject result{{"topic",topic->text()},{"to",to->text()},{"body",text},
                           {"issuer",issuer->text()},{"date",date->text()}};
        if (saved.contains("kind")) result.insert("kind",saved["kind"]);
        if (saved.contains("workbench")) result.insert("workbench",saved["workbench"]);
        return result;
    }
    bool ready() {
        if (busy) return false;
        if (!body->composing() && !topic->composing && !to->composing &&
            !issuer->composing && !date->composing) return true;
        status->setText("请先完成或取消输入法组词。");
        return false;
    }
    void changed() {
        if (busy) return;
        reflect();
        debounce.start(90);
    }
    void reflect() {
        const bool dirty = unsavedCopy || saved != values();
        const auto kind = kindOf(saved);
        setWindowTitle((dirty ? QStringLiteral("• ") : QString()) +
            (name.isEmpty() ? QStringLiteral("新") + kind : name + QStringLiteral(" · ") + kind));
        status->setText(unsavedCopy ? QStringLiteral("旧稿副本尚未保存 · Ctrl+S 另存为 .lanotice，原文件不变") :
            dirty ? QStringLiteral("草稿未保存 · Ctrl+S 另存草稿") :
            name.isEmpty() ? kind + QStringLiteral(" · Ctrl+O 打开原生稿或旧版纯文字 .草稿.json") : QStringLiteral("草稿已保存"));
    }
    void render() {
        debounce.stop();
        const Content c(values());
        const int top = paper->verticalScrollBar()->value();
        QTextCursor cursor(paper->document());
        cursor.select(QTextCursor::Document);
        cursor.removeSelectedText();
        bool first = true;
        auto paragraph = [&](const QString &text, Qt::Alignment align, int size, int space, int indent) {
            if (text.isEmpty()) return;
            QTextBlockFormat block;
            block.setAlignment(align);
            block.setTopMargin(space);
            block.setLineHeight(150,QTextBlockFormat::ProportionalHeight);
            QTextCharFormat style;
            style.setFontFamilies({size == 20 ? QStringLiteral("宋体") : QStringLiteral("仿宋_GB2312")});
            style.setFontPointSize(size);
            style.setFontWeight(size == 20 ? QFont::Bold : QFont::Normal);
            block.setTextIndent(indent * QFontMetricsF(style.font()).horizontalAdvance(QStringLiteral("文")));
            if (first) cursor.setBlockFormat(block);
            else cursor.insertBlock(block);
            first = false;
            cursor.insertText(text,style);
        };
        paragraph(c.heading,Qt::AlignHCenter,20,4,0);
        paragraph(c.greeting,Qt::AlignLeft,14,16,0);
        for (const auto &line : c.paragraphs) paragraph(line,Qt::AlignJustify,14,0,2);
        paragraph(c.issuer,Qt::AlignRight,14,20,0);
        paragraph(c.date,Qt::AlignRight,14,0,0);
        paper->verticalScrollBar()->setValue(top);
    }
    void restore(const QJsonObject &f, const QString &path, bool imported = false) {
        QScopedValueRollback<bool> guard(busy,true);
        // Reset all editors, including their undo stacks, before exposing the
        // new draft. A pending preview can only render the restored fields.
        debounce.stop();
        saved = f;
        unsavedCopy = imported;
        const auto kind = kindOf(f);
        const bool full = kind == reminder;
        topicLabel->setText(full ? QStringLiteral("完整标题") : QStringLiteral("主题"));
        topic->setAccessibleName(topicLabel->text());
        topic->setPlaceholderText(full ? QStringLiteral("例如 装修用水防渗漏温馨提示") :
            kind == announcement ? QStringLiteral("只填事项，自动生成关于…的公告") :
                                   QStringLiteral("只填事项，自动生成关于…的通知"));
        paper->setAccessibleName(kind + QStringLiteral("内容预览"));
        topic->setText(f["topic"].toString());
        to->setText(f["to"].toString());
        body->setPlainText(f["body"].toString());
        issuer->setText(f["issuer"].toString());
        date->setText(f["date"].toString());
        name = imported ? QStringLiteral("旧稿副本") : QFileInfo(path).fileName();
        topic->setFocus();
        scroll->verticalScrollBar()->setValue(0);
        reflect();
        render();
        paper->verticalScrollBar()->setValue(0);
    }
    QString choose(Op op) {
        const bool writing = op != Op::Open, docx = op == Op::Word;
        Ui::DFileDialog dialog(this);
        dialog.setOption(QFileDialog::DontResolveSymlinks);
        dialog.setSupportedSchemes({"file"});
        const auto kind = kindOf(saved);
        dialog.setWindowTitle(docx ? QStringLiteral("导出") + kind + QStringLiteral(" Word") :
            writing ? QStringLiteral("另存") + kind + QStringLiteral("草稿") : QStringLiteral("打开草稿"));
        dialog.setNameFilter(!writing ? "原生草稿或旧版纯文字稿 (*.lanotice *.草稿.json)" :
                             docx ? "Word 文档 (*.docx)" : "通知、公告和温馨提示 (*.lanotice)");
        dialog.setAcceptMode(writing ? QFileDialog::AcceptSave : QFileDialog::AcceptOpen);
        dialog.setFileMode(writing ? QFileDialog::AnyFile : QFileDialog::ExistingFile);
        if (writing) {
            dialog.setDefaultSuffix(docx ? "docx" : "lanotice");
            dialog.setOption(QFileDialog::DontConfirmOverwrite);
        }
        return dialog.exec() == QDialog::Accepted ? ContactLetter::localSelection(dialog.selectedUrls()) : QString();
    }
    bool save(Op op) {
        const auto f = values();
        const bool docx = op == Op::Word;
        auto why = problem(f,docx);
        if (why.isEmpty()) {
            const bool explicitCopy = docx && wantsFonts(f);
            if (explicitCopy && (QMessageBox::question(this,"旧稿要求嵌入字体",
                "原生版只能导出不嵌字的 Word，其他电脑可能替换字体。是否仅本次导出不嵌字副本？"
                "如需嵌字，请取消并在原完整工作台导出。",
                QMessageBox::Yes | QMessageBox::Cancel,QMessageBox::Cancel) != QMessageBox::Yes
                || f != values())) return false;
            const auto path = choose(op);
            if (path.isEmpty() || f != values()) return false;
            return publish(path,f,docx,explicitCopy);
        }
        status->setText(why);
        scroll->ensureWidgetVisible(status);
        return false;
    }
    bool publish(const QString &path, const QJsonObject &f, bool docx, bool explicitCopy = false) {
        const auto why = write(path,f,docx,explicitCopy);
        if (why.isEmpty()) {
            if (!docx) {
                saved = f;
                unsavedCopy = false;
                name = QFileInfo(path).fileName();
                reflect();
            }
            status->setText(docx ? (!unsavedCopy && saved == f ? "Word 已导出。" : "Word 已导出，草稿仍未保存。")
                                 : "草稿已另存。");
            return true;
        }
        status->setText(why);
        scroll->ensureWidgetVisible(status);
        return false;
    }
    bool mayLeave() {
        const auto before = values();
        if (!unsavedCopy && before == saved) return true;
        const auto answer = QMessageBox::question(this,kindOf(saved) + QStringLiteral("尚未保存"),"是否先另存草稿？",
            QMessageBox::Save | QMessageBox::Discard | QMessageBox::Cancel,QMessageBox::Cancel);
        return before == values() && (answer == QMessageBox::Discard ||
            (answer == QMessageBox::Save && save(Op::Save)));
    }
    void openDraft() {
        const auto before = values();
        const auto path = choose(Op::Open);
        if (path.isEmpty() || before != values()) return;
        openChecked(path);
    }
    bool openChecked(const QString &path) {
        QJsonObject next;
        const bool legacy = path.endsWith(QStringLiteral(".草稿.json"));
        QString reason;
        if (legacy) reason = importProject(path,next);
        else if (!load(path,next)) reason = "无法完整读取此文稿。当前草稿已保留，请检查文种、版本或扩展内容。";
        if (reason.isEmpty() && next.contains("workbench")) {
            QTextDocument probe;
            probe.setPlainText(next["body"].toString());
            auto text = probe.toRawText();
            if (text.replace(QChar::ParagraphSeparator,'\n') != next["body"].toString())
                reason = "原生编辑器无法保留全部正文，请使用原完整工作台。当前草稿未更改。";
        }
        if (!reason.isEmpty()) {
            status->setText(reason);
            scroll->ensureWidgetVisible(status);
            return false;
        }
        if (!mayLeave()) return false;
        restore(next,path,legacy);
        return true;
    }
};

inline int selfTest(const QString &root) {
    if (QGuiApplication::platformName() != "offscreen" || root.isEmpty()) return 2;
    QTemporaryDir temp(root + "/notice-XXXXXX");
    if (!temp.isValid()) return 2;
    Window w;
    const auto file = temp.filePath("原稿 # 1.lanotice");
    const auto docx = temp.filePath("合成通知.docx");
    const auto failure = [](int line) {
        std::fprintf(stderr,"DTK6 notice check failed at %d\n",line);
        return 1;
    };
    w.topic->setText("关于设备检查的通知");
    w.to->setText("各位业主");
    w.body->setPlainText("首段。\n次段。");
    w.issuer->setText("合成服务中心");
    w.date->setText("2024-02-29");
    w.render();
    const auto original = w.values();
    const auto view = w.paper->toPlainText();
    if (!w.paper->isReadOnly() || view != QStringLiteral(
        "关于设备检查的通知\n各位业主：\n首段。\n次段。\n合成服务中心\n2024年2月29日")) return failure(__LINE__);
    if (!w.publish(file, original, false) || w.saved != original) return failure(__LINE__);
    QInputMethodEvent preedit("pin",{});
    QCoreApplication::sendEvent(w.body,&preedit);
    w.render();
    if (w.ready() || w.values() != original || w.paper->toPlainText() != view) return failure(__LINE__);
    QInputMethodEvent commit;
    commit.setCommitString("拼");
    QCoreApplication::sendEvent(w.body,&commit);
    w.render();
    if (!w.ready() || w.values() == original || !w.paper->toPlainText().contains("拼")) return failure(__LINE__);
    if (!w.publish(docx,w.values(),true) || w.saved != original || w.saved == w.values() ||
        w.publish(file,w.values(),false)) return failure(__LINE__);
    w.body->undo();
    if (w.values() != original) return failure(__LINE__);
    QJsonObject next;
    if (!load(file,next) || next != original) return failure(__LINE__);
    w.restore(next,file);
    if (w.paper->toPlainText() != view || w.body->document()->isUndoAvailable()) return failure(__LINE__);
    // Use this very window across types. A queued preview and undo stack
    // must never show the previous draft after a successful open.
    for (const auto &kind : {announcement,reminder}) {
        auto typed = blank(kind);
        typed["topic"] = "临时通行";
        typed["body"] = kind + "正文";
        typed["issuer"] = "另一单位";
        typed["date"] = "2024-03-01";
        typed["to"] = "各位住户";
        const auto other = temp.filePath(kind + ".lanotice");
        if (!write(other,typed,false).isEmpty() || !load(other,next)) return failure(__LINE__);
        w.topic->insert("旧标题");
        w.body->insertPlainText("旧段落");
        w.restore(next,other);
        const auto text = w.paper->toPlainText();
        if (w.values() != typed || w.saved != typed || !w.windowTitle().contains(kind) ||
            w.debounce.isActive() || w.topic->isUndoAvailable() || w.body->document()->isUndoAvailable() ||
            text.contains("旧") || text.contains("合成服务中心") ||
            !text.startsWith(kind == announcement ? "关于临时通行的公告\n" : "临时通行\n"))
            return failure(__LINE__);
    }
    if (!load(file,next)) return failure(__LINE__);
    w.restore(next,file);
    if (w.values() != original || w.paper->toPlainText() != view ||
        !w.windowTitle().contains(notice) || w.saved.contains("kind")) return failure(__LINE__);
    QJsonObject compatible = original;
    compatible["workbench"] = QJsonObject{{"embed",false},{"branding",false}};
    QFile desktop(temp.filePath("旧版.草稿.json"));
    const auto raw = QJsonDocument(NoticeLegacy::project(compatible)).toJson(QJsonDocument::Compact);
    if (!desktop.open(QFile::WriteOnly | QFile::NewOnly) || desktop.write(raw) != raw.size())
        return failure(__LINE__);
    desktop.close();
    if (!w.openChecked(desktop.fileName()) || !w.unsavedCopy || w.values() != compatible ||
        !w.windowTitle().contains("•") || w.paper->toPlainText() != view) return failure(__LINE__);
    w.body->insertPlainText("修订");
    const auto edited = w.values();
    const auto copy = temp.filePath("旧版副本.lanotice");
    if (w.openChecked(temp.filePath("损坏.草稿.json")) || w.values() != edited ||
        !w.unsavedCopy || !w.body->document()->isUndoAvailable()) return failure(__LINE__);
    w.body->undo();
    if (w.values() != compatible || !w.unsavedCopy || !w.publish(copy,w.values(),false) ||
        w.unsavedCopy || !w.openChecked(file) || w.values() != original ||
        !w.openChecked(copy) || w.values() != compatible) return failure(__LINE__);
    if (!desktop.open(QFile::ReadOnly) || desktop.readAll() != raw) return failure(__LINE__);
    std::puts("DTK6 legacy notice copy dirty, blocked switch, undo, reopen and original intact OK");
    std::puts("DTK6 announcement, reminder and N1 notice isolated across restore OK");
    std::puts("DTK6 notice fields, composition, preview, new-only export, undo and reopen OK");
    return 0;
}

inline void launch(const QString &kind = notice) {
    auto *window = new Window(kind);
    window->setAttribute(Qt::WA_DeleteOnClose);
    window->show();
}
}
