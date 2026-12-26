#include <DApplication>
#include <DFileDialog>
#include <DMainWindow>
#include <DTitlebar>
#include <QAction>
#include <QClipboard>
#include <QCloseEvent>
#include <QDir>
#include <QDragEnterEvent>
#include <QDropEvent>
#include <QEvent>
#include <QFileInfo>
#include <QFocusEvent>
#include <QFont>
#include <QFontMetrics>
#include <QIcon>
#include <QInputMethodEvent>
#include <QKeySequence>
#include <QLabel>
#include <QLineEdit>
#include <QMenu>
#include <QMimeData>
#include <QMessageBox>
#include <QShortcut>
#include <QScopedValueRollback>
#include <QScreen>
#include <QGridLayout>
#include <QSplitter>
#include <QResizeEvent>
#include <QStyle>
#include <QTemporaryDir>
#include <QTextCursor>
#include <QTextDocument>
#include <QTimer>
#include <QToolButton>
#include <QUrl>
#include <QVBoxLayout>
#include <cstdio>
#include <cstring>
#include <utility>

#include "body-editor.h"
#include "draft-file.h"
#include "body-preview.h"
#include "body-preview-check.h"
#include "letter-form.h"
#include "notice-form.h"
#include "plain-paste.h"

static_assert((DTK_VERSION >> 24) == 6 && (QT_VERSION >> 16) == 6, "Requires DTK6 and Qt6");
namespace DtkUi = DTK_WIDGET_NAMESPACE;

namespace {
using TitleEdit = ContactLetter::LineEdit;

// File managers pass one absolute local file (%f). Do not normalize through
// symlinks or collapse ".."; the file layer checks every path component.
bool draftPath(const QString &path) {
    return ContactLetter::localPath(path) && path.endsWith(QStringLiteral(".ladraft"));
}

QString droppedDraft(const QDropEvent *event) {
    const auto path = ContactLetter::localFileDrop(event);
    return (draftPath(path) || ContactLetter::accepts(path)) ? path : QString();
}

class EditorWindow : public DtkUi::DMainWindow {
public:
    EditorWindow() {
        panes = new QSplitter(Qt::Horizontal, this);
        panes->setChildrenCollapsible(false);
        setCentralWidget(panes);
        auto *page = new QWidget;
        panes->addWidget(page);
        auto *layout = new QVBoxLayout(page);
        title = new TitleEdit(page);
        title->setAccessibleName(QStringLiteral("草稿标题"));
        title->setAccessibleDescription(QStringLiteral("按 F6 转到正文"));
        title->setPlaceholderText(QStringLiteral("输入草稿标题"));
        title->setClearButtonEnabled(true);
        // Let the window open an explicit file drop. Never type a file URL
        // into the title or silently insert it in the document.
        title->setAcceptDrops(false);
        setAcceptDrops(true);
        body = new LetterBodyEditor(page);
        body->setAccessibleName(QStringLiteral("草稿正文"));
        body->setAccessibleDescription(QStringLiteral("按 F6 切换区域，按 Shift+F6 返回标题"));
        body->setPlaceholderText(QStringLiteral("在这里填写正文…"));
        body->setTabChangesFocus(true);
        status = new QLabel(page);
        status->setAccessibleName(QStringLiteral("保存状态"));
        status->setTextFormat(Qt::PlainText);
        status->setWordWrap(true);
        auto field = [layout, page](const QString &text, QWidget *widget, int stretch) {
            auto *label = new QLabel(text, page);
            label->setBuddy(widget);
            layout->addWidget(label);
            layout->addWidget(widget, stretch);
        };
        field(QStringLiteral("标题(&T)"), title, 0);
        field(QStringLiteral("正文(&B)"), body, 1);
        finder = new BodyFind<TitleEdit>(page, body, [this] { return ready(); });
        layout->addWidget(finder);
        layout->addWidget(status);
        preview = new LetterBodyPreview(title, body, panes);
        panes->addWidget(preview);
        panes->setSizes({1, 1});
        titlebar()->setMenuVisible(true);
        // Qt checks the button's parents for ClickFocus before the press.
        // DTK's StrongFocus titlebar would commit preedit before our action.
        titlebar()->setFocusPolicy(Qt::TabFocus);
        newDraft = tool(QStringLiteral("新建"), QKeySequence(QKeySequence::New),
                        "document-new", QStyle::SP_FileIcon);
        openDraft = tool(QStringLiteral("打开"), QKeySequence(QKeySequence::Open),
                        "document-open", QStyle::SP_DialogOpenButton);
        saveCopy = tool(QStringLiteral("另存为"), QKeySequence(QKeySequence::SaveAs),
                        "document-save-as", QStyle::SP_DialogSaveButton);
        saveCopy->setShortcuts({QKeySequence(QKeySequence::SaveAs), QKeySequence(QKeySequence::Save)});
        togglePreview = tool(QStringLiteral("预览"), QKeySequence(Qt::CTRL | Qt::SHIFT | Qt::Key_P),
                             "document-print-preview", QStyle::SP_FileDialogDetailedView);
        togglePreview->setCheckable(true);
        togglePreview->setChecked(true);
        connect(togglePreview, &QAction::toggled, this, [this](bool visible) {
            // Hiding a focused preview makes Qt tab to New. Resume editing at
            // the body selection, without stealing focus from the title.
            if (!visible && preview->isAncestorOf(focusWidget()))
                body->setFocus(Qt::OtherFocusReason);
            preview->setVisible(visible);
        });
        connect(newDraft, &QAction::triggered, this, [this] { changeDocument(false); });
        connect(openDraft, &QAction::triggered, this, [this] { changeDocument(true); });
        connect(saveCopy, &QAction::triggered, this, [this] {
            if (!ready()) return;
            QScopedValueRollback<bool> guard(busy, true);
            saveAs();
        });
        configureMenu();
        auto entry = [this](const QString &kind, const QString &key) {
            auto *action = titlebar()->menu()->addAction(QStringLiteral("新建") + kind);
            action->setShortcut(QKeySequence(key));
            action->setAutoRepeat(false);
            addAction(action);
            connect(action, &QAction::triggered, this, [this,kind] {
                if (ready()) PublicNotice::launch(kind);
            });
            return action;
        };
        shortcuts = new QWidget(page);
        auto *grid = new QGridLayout(shortcuts);
        grid->setContentsMargins(0, 0, 0, 0);
        const QList<QAction *> commands{
            newLetter, entry(PublicNotice::notice, QStringLiteral("Ctrl+Shift+T")),
            entry(PublicNotice::announcement, QStringLiteral("Ctrl+Shift+G")),
            entry(PublicNotice::reminder, QStringLiteral("Ctrl+Shift+H"))};
        for (int i = 0; i < commands.size(); ++i) {
            auto *button = new DtkUi::DToolButton(shortcuts);
            button->setDefaultAction(commands[i]);
            button->setToolButtonStyle(Qt::ToolButtonTextOnly);
            button->setAccessibleName(commands[i]->text());
            button->setFocusPolicy(Qt::TabFocus);
            grid->addWidget(button, i / 2, i % 2);
        }
        layout->insertWidget(layout->indexOf(status), shortcuts);
        new EditorTheme::FocusEdge(title);
        new EditorTheme::FocusEdge(body);
        new EditorTheme::FocusEdge(preview->focusProxy());
        EditorTheme::apply(panes);
        updatePaneLayout();
        connect(title, &QLineEdit::textChanged, this, [this] { refresh(); });
        connect(body->document(), &QTextDocument::modificationChanged, this, [this] { refresh(); });
        const QFontMetrics metrics(font());
        const QSize preferred(metrics.horizontalAdvance(QStringLiteral("文")) * 50, metrics.height() * 32);
        resize(preferred.boundedTo(screen()->availableGeometry().size()));
        title->setFocus();
        refresh();
    }

    // Build and validate the sibling before it can receive focus. Never
    // borrow the letter window, whose selection and undo history stay live.
    static std::unique_ptr<EditorWindow> fromDraft(const QString &path, QString &error) {
        LetterDraft::Draft data;
        if (!draftPath(path) || !LetterDraft::load(path, data, error)) return {};
        auto window = std::make_unique<EditorWindow>();
        if (!window->checkTitle(data.title, error)) return {};
        window->restoreText(path, data);
        return window;
    }

    static bool openSeparate(const QString &path, QString &error) {
        auto window = fromDraft(path, error);
        if (!window) return false;
        window->setAttribute(Qt::WA_DeleteOnClose);
        window.release()->show();
        return true;
    }

    bool openLocalDraft(const QString &path) {
        return (draftPath(path) || ContactLetter::accepts(path)) && changeDocument(true, path);
    }

protected:
    void dragEnterEvent(QDragEnterEvent *event) override {
        event->ignore();
        if (!busy && !composing() && !droppedDraft(event).isEmpty()) {
            event->setDropAction(Qt::CopyAction);
            event->accept();
        }
    }

    void dropEvent(QDropEvent *event) override {
        event->ignore();
        if (busy || composing()) return;
        const QString path = droppedDraft(event);
        if (!path.isEmpty() && openLocalDraft(path)) {
            event->setDropAction(Qt::CopyAction);
            event->accept();
        }
    }

    void resizeEvent(QResizeEvent *event) override {
        DtkUi::DMainWindow::resizeEvent(event);
        updatePaneLayout();
    }

    // A DDE font or style preference may change without resizing the window.
    void changeEvent(QEvent *event) override {
        DtkUi::DMainWindow::changeEvent(event);
        if (EditorTheme::changed(event->type()) && panes) {
            EditorTheme::apply(panes);
            for (const auto &item : tools) item.refresh();
        }
        if (event->type() == QEvent::FontChange || EditorTheme::changed(event->type()))
            updatePaneLayout();
    }

    using Answer = QMessageBox::StandardButton;
    virtual const QMimeData *clipboardSource() {
        return QGuiApplication::clipboard()->mimeData();
    }

    virtual Answer ask() {
        return QMessageBox::question(this, QStringLiteral("草稿尚未保存"),
            QStringLiteral("是否先将标题和正文另存为新草稿？放弃会丢失本次修改。"),
            QMessageBox::Save | QMessageBox::Discard | QMessageBox::Cancel, QMessageBox::Cancel);
    }

    virtual QString choose(bool saving) {
        DtkUi::DFileDialog dialog(this);
        dialog.setOption(QFileDialog::DontResolveSymlinks);
        dialog.setSupportedSchemes({QStringLiteral("file")});
        dialog.setWindowTitle(saving ? QStringLiteral("另存草稿（请使用新文件名）") : QStringLiteral("打开草稿"));
        dialog.setNameFilter(saving ? QStringLiteral("标题和正文草稿 (*.ladraft)")
                                    : QStringLiteral("本地草稿 (*.ladraft *.laletter)"));
        dialog.setAcceptMode(saving ? QFileDialog::AcceptSave : QFileDialog::AcceptOpen);
        dialog.setFileMode(saving ? QFileDialog::AnyFile : QFileDialog::ExistingFile);
        if (saving) dialog.setDefaultSuffix(QStringLiteral("ladraft"));
        // saveNew never overwrites, so do not offer an overwrite confirmation.
        if (saving) dialog.setOption(QFileDialog::DontConfirmOverwrite);
        if (dialog.exec() != QDialog::Accepted) return {};
        return ContactLetter::localSelection(dialog.selectedUrls());
    }

    virtual void presentLetter(std::unique_ptr<ContactLetter::Window> letter) {
        letter->setAttribute(Qt::WA_DeleteOnClose);
        letter.release()->show();
    }

    virtual void report(const QString &reason) {
        QMessageBox box(QMessageBox::Warning, QStringLiteral("当前草稿已保留"), QString(), QMessageBox::Ok, this);
        box.setTextFormat(Qt::PlainText);
        box.setText(reason);
        box.exec();
    }

    virtual bool confirmConversion() {
        return QMessageBox::question(this, QStringLiteral("原稿使用多种换行符"),
            QStringLiteral("正文段落数已改变。是否将新副本的换行统一为 LF？原文件保留。"),
            QMessageBox::Yes | QMessageBox::Cancel, QMessageBox::Cancel) == QMessageBox::Yes;
    }

    void closeEvent(QCloseEvent *event) override {
        event->ignore();
        if (!ready()) return;
        QScopedValueRollback<bool> guard(busy, true);
        if (mayLeave()) {
            event->accept();
            DtkUi::DMainWindow::closeEvent(event);
        }
    }

private:
    friend class WindowCheck;
    TitleEdit *title;
    LetterBodyEditor *body;
    BodyFind<TitleEdit> *finder = nullptr;
    QLabel *status;
    QSplitter *panes = nullptr;
    LetterBodyPreview *preview;
    QWidget *shortcuts = nullptr;
    QAction *newLetter = nullptr;
    QAction *newDraft, *openDraft, *saveCopy, *togglePreview, *closeDraft, *focusNextPane, *pastePlain;

    QList<EditorTheme::Tool> tools;

    void updatePaneLayout() {
        if (!panes) return;
        const int threshold = qMax(640, fontMetrics().horizontalAdvance(QStringLiteral("文")) * 42);
        const auto orientation = width() < threshold ? Qt::Vertical : Qt::Horizontal;
        if (panes->orientation() != orientation) panes->setOrientation(orientation);
        // Keep action labels at normal sizes. A narrow title bar must also
        // fit DDE's system buttons and the new-letter entry at large fonts.
        int needed = 204;
        for (const auto &item : tools)
            needed += item.button->fontMetrics().horizontalAdvance(item.button->text()) + 16;
        // Collapse the longest caption first so the other familiar controls
        // stay put. F10 continues to show every command and its shortcut.
        const bool showLetterIcon = width() >= needed + 40;
        for (auto it = tools.crbegin(); it != tools.crend(); ++it) {
            auto *button = it->button;
            const int gain = button->fontMetrics().horizontalAdvance(button->text()) - button->iconSize().width();
            const bool compact = width() < needed && gain > 0 && !button->icon().isNull();
            if (compact) needed -= gain;
            const bool primary = it == tools.crbegin() && showLetterIcon && !button->icon().isNull();
            button->setToolButtonStyle(compact ? Qt::ToolButtonIconOnly :
                                       primary ? Qt::ToolButtonTextBesideIcon : Qt::ToolButtonTextOnly);
        }
    }

    // Explicit plain text only. Do not inspect clipboard content on startup,
    // focus changes or menu display. Keep the normal paste policy intact.
    void pasteBodyText() {
        if (!ready()) return;
        if (focusWidget() != body || body->isReadOnly()) {
            status->setText(QStringLiteral("请先在正文中选择粘贴位置。"));
            QTimer::singleShot(2500, this, [this] { refresh(); });
            return;
        }
        QScopedValueRollback<bool> guard(busy, true);
        const auto result = PlainPaste::insert(this, body, [this] { return clipboardSource(); });
        if (result == PlainPaste::Result::Cancelled) return;
        if (result == PlainPaste::Result::NoText) {
            status->setText(QStringLiteral("请复制可用的纯文字，文件和图片不能粘贴到正文。"));
            QTimer::singleShot(2500, this, [this] { refresh(); });
            return;
        }
        refresh();
    }

    void configureMenu() {
        // Keep the DTK menu and its native theme/about entries. DTK 6.7's
        // default Exit calls quit(); route our only exit through closeEvent.
        auto *bar = titlebar();
        auto *menu = bar->menu();
        menu->addAction(newDraft);
        newLetter = tool(QStringLiteral("新建工作联系函"),
                            QKeySequence(Qt::CTRL | Qt::SHIFT | Qt::Key_N),
                            "document-new-from-template", QStyle::SP_FileDialogContentsView);
        menu->addAction(newLetter);
        connect(newLetter, &QAction::triggered, this, [this] {
            if (ready()) ContactLetter::launch();
        });
        menu->addAction(openDraft);
        menu->addAction(saveCopy);
        menu->addSeparator();
        pastePlain = PlainPaste::add(this, menu, QStringLiteral("正文粘贴为纯文本"), [this] {
            return !busy && !composing() && PlainPaste::accepts(this, body);
        });
        connect(pastePlain, &QAction::triggered, this, [this] { pasteBodyText(); });
        finder->attach(this, menu);
        menu->addAction(togglePreview);
        focusNextPane = menu->addAction(QStringLiteral("切换编辑区域"));
        focusNextPane->setShortcut(QKeySequence(Qt::Key_F6));
        addAction(focusNextPane);
        connect(focusNextPane, &QAction::triggered, this, [this] { cycleFocus(false); });
        auto *previous = new QShortcut(QKeySequence(Qt::SHIFT | Qt::Key_F6), this);
        connect(previous, &QShortcut::activated, this, [this] { cycleFocus(true); });
        menu->addSeparator();
        closeDraft = menu->addAction(QStringLiteral("关闭窗口"));
        closeDraft->setShortcuts({QKeySequence(QKeySequence::Close), QKeySequence(Qt::CTRL | Qt::Key_Q)});
        addAction(closeDraft);
        connect(closeDraft, &QAction::triggered, this, [this] { close(); });
        menu->addSeparator();
        bar->setQuitMenuVisible(false);

        // Use the same native popup for F10 and the titlebar button.
        auto *openMenu = new QShortcut(QKeySequence(Qt::Key_F10), this);
        connect(openMenu, &QShortcut::activated, this, [this, bar] {
            if (!ready() || bar->menuIsDisabled()) return;
            // DTitlebar opens a mouse-oriented menu with no active row.
            // For F10, select the first command once QMenu::exec is running.
            auto *popup = bar->menu();
            QTimer::singleShot(0, popup, [this, popup] {
                if (popup->isVisible()) popup->setActiveAction(newDraft);
            });
            bar->optionClicked();
        });
    }

    void cycleFocus(bool reverse) {
        if (!ready()) return;
        auto *current = focusWidget();
        const bool onPreview = current == preview || preview->isAncestorOf(current);
        QWidget *next = body;
        if (current == title) {
            if (reverse && !preview->isHidden()) next = preview;
        } else if (current == body) {
            if (reverse || preview->isHidden()) next = title;
            else next = preview;
        } else if (onPreview && !reverse) {
            next = title;
        }
        next->setFocus(reverse ? Qt::BacktabFocusReason : Qt::TabFocusReason);
    }
    QByteArray breaks;
    QString savedTitle, fileName, currentPath;
    bool busy = false;

    QAction *tool(const QString &name, const QKeySequence &key,
                  const char *icon, QStyle::StandardPixmap fallback) {
        auto *action = new QAction(name, this);
        action->setShortcut(key);
        addAction(action);
        auto *button = EditorTheme::addTool(tools, titlebar(), action, icon, fallback);
        titlebar()->addWidget(button, Qt::AlignLeft);
        return action;
    }

    bool dirty() const { return title->text() != savedTitle || body->document()->isModified(); }
    bool composing() const { return title->composing || body->composing() || (finder && finder->composing()); }
    bool ready() {
        if (busy) return false;
        if (!composing()) return true;
        status->setText(QStringLiteral("请先完成或取消输入，再操作草稿。"));
        QTimer::singleShot(2500, this, [this] { refresh(); });
        return false;
    }

    void refresh() {
        const bool changed = dirty();
        if (shortcuts) shortcuts->setVisible(!changed && fileName.isEmpty());
        const QString name = fileName.isEmpty() ? QStringLiteral("新草稿") : fileName;
        setWindowTitle((changed ? QStringLiteral("• ") : QString()) + name);
        status->setText(QStringLiteral("仅标题和正文  ·  .ladraft  ·  ") +
            (changed ? QStringLiteral("未保存 · Ctrl+S 另存") : fileName.isEmpty() ? QStringLiteral("新草稿") : QStringLiteral("已保存")));
    }

    void checkpoint(const QString &path) {
        currentPath = path;
        fileName = QFileInfo(path).fileName();
        savedTitle = title->text();
        body->document()->setModified(false);
        refresh();
    }

    // Qt stores paragraph boundaries uniformly. Keep only the original break
    // types, not a second copy of the text, and preserve them on round trips.
    static QByteArray normalizeBody(QString &text) {
        QByteArray styles;
        if (!text.contains(QChar('\r')) && !text.contains(QChar::ParagraphSeparator)) return styles;
        for (qsizetype i = 0; i < text.size(); ++i) {
            const auto c = text.at(i);
            if (c == QChar('\r')) {
                const bool pair = i + 1 < text.size() && text.at(i + 1) == QChar('\n');
                styles.append(pair ? 'C' : 'R');
                if (pair) ++i;
            } else if (c == QChar::ParagraphSeparator) styles.append('P');
            else if (c == QChar('\n')) styles.append('L');
        }
        text.replace(QStringLiteral("\r\n"), QStringLiteral("\n"));
        text.replace(QChar('\r'), QChar('\n'));
        text.replace(QChar::ParagraphSeparator, QChar('\n'));
        return styles;
    }

    bool restoreBreaks(QString &text, QByteArray &styles) {
        if (styles.isEmpty()) return true;
        const auto count = text.count(QChar('\n'));
        if (styles.size() != count) {
            const char first = styles.at(0);
            if (styles.count(first) != styles.size()) {
                if (!confirmConversion()) return false;
                styles.clear();
                return true;
            }
            styles = QByteArray(count, first);
        }
        QString restored;
        restored.reserve(text.size() + styles.count('C'));
        qsizetype i = 0;
        for (const QChar c : std::as_const(text)) {
            if (c != QChar('\n')) { restored.append(c); continue; }
            switch (styles.at(i++)) {
            case 'C': restored.append(QStringLiteral("\r\n")); break;
            case 'R': restored.append(QChar('\r')); break;
            case 'P': restored.append(QChar::ParagraphSeparator); break;
            default: restored.append(c);
            }
        }
        text.swap(restored);
        return true;
    }

    bool checkTitle(const QString &value, QString &error) const {
        if (value.contains(QChar('\n')) || value.contains(QChar('\r')) ||
            value.contains(QChar::LineSeparator) || value.contains(QChar::ParagraphSeparator)) {
            error = QStringLiteral("当前窗口仅支持单行标题，请去掉标题中的换行。");
            return false;
        }
        if (value.size() > title->maxLength()) {
            error = QStringLiteral("标题超出编辑框长度，无法完整载入。");
            return false;
        }
        return true;
    }

    bool saveAs() {
        QString error;
        const QString heading = title->text();
        if (!checkTitle(heading, error)) { report(error); return false; }
        const int revision = body->document()->revision();
        QString path = choose(true);
        if (!ContactLetter::localPath(path) || composing() || heading != title->text() ||
            revision != body->document()->revision()) return false;
        const QString suffix = QStringLiteral(".ladraft");
        if (path.endsWith(suffix, Qt::CaseInsensitive)) path.chop(suffix.size());
        path += suffix;
        // toPlainText converts non-breaking spaces to ordinary spaces.
        QString text = body->document()->toRawText();
        text.replace(QChar::ParagraphSeparator, QChar('\n'));
        auto styles = breaks;
        if (!restoreBreaks(text, styles) || composing()) return false;
        if (heading != title->text() || revision != body->document()->revision()) return false;
        if (!LetterDraft::saveNew(path, {heading, text}, error)) {
            report(error);
            return false;
        }
        breaks.swap(styles);
        checkpoint(path);
        return true;
    }

    bool mayLeave() {
        if (composing()) return false;
        if (!dirty()) return true;
        const auto heading = title->text();
        const int revision = body->document()->revision();
        const Answer answer = ask();
        if (composing() || heading != title->text() || revision != body->document()->revision()) return false;
        return answer == QMessageBox::Discard || (answer == QMessageBox::Save && saveAs());
    }

    bool changeDocument(bool opening, QString path = {}) {
        if (!ready()) return false;
        QScopedValueRollback<bool> guard(busy, true);
        QString error;
        LetterDraft::Draft next;
        if (opening) {
            if (path.isEmpty()) path = choose(false);
            if (path.isEmpty() || composing()) return false;
            if (ContactLetter::accepts(path)) {
                // Dispatch before mayLeave(): a separate letter must never
                // discard a text draft or its selection and undo history.
                auto letter = ContactLetter::Window::fromFile(path, error, openSeparate);
                if (!letter) { report(error); return false; }
                presentLetter(std::move(letter));
                return true;
            }
            if (!draftPath(path)) return false;
            if (!LetterDraft::load(path, next, error) || !checkTitle(next.title, error)) {
                report(error);
                return false;
            }
        }
        if (!mayLeave()) return false;
        restoreText(path, next);
        return true;
    }

    void restoreText(const QString &path, LetterDraft::Draft &next) {
        const auto separators = normalizeBody(next.body);
        if (!path.isEmpty() && currentPath == path && !dirty() && next.title == title->text()
            && separators == breaks && next.body == QString(body->document()->toRawText())
                    .replace(QChar::ParagraphSeparator, QChar('\n'))) return;
        breaks = separators;
        title->setText(next.title);
        body->setPlainText(next.body);
        checkpoint(path);
        title->setFocus();
    }
};

// Exercise the same actions and close handler, substituting only the modal UI.
class WindowCheck final : public EditorWindow {
    int prompts = 0, errors = 0, choices = 0;
    Answer answer = QMessageBox::Cancel;
    QString source, destination;
    QMimeData syntheticClipboard;
    int clipboardReads = 0;
    std::unique_ptr<ContactLetter::Window> otherLetter;
    void presentLetter(std::unique_ptr<ContactLetter::Window> letter) override {
        otherLetter = std::move(letter);
    }
    const QMimeData *clipboardSource() override {
        ++clipboardReads;
        return &syntheticClipboard;
    }
    Answer ask() override { ++prompts; return answer; }
    bool editWhileSaving = false;
    QString choose(bool saving) override {
        ++choices;
        if (saving && editWhileSaving) title->setText(QStringLiteral("另存时的新标题"));
        return saving ? destination : source;
    }
    void report(const QString &) override { ++errors; }
    bool confirmConversion() override { return false; }
    bool requestClose() {
        QCloseEvent event;
        QCoreApplication::sendEvent(this, &event);
        return event.isAccepted();
    }

public:
    int run(const QString &dir) {
#define CHECK_WINDOW(ok) do { if (!(ok)) { std::fprintf(stderr, "window check failed at line %d\n", __LINE__); return 1; } } while (false)
        const QString heading = QStringLiteral("合成草稿");
        const QString text = QStringLiteral("第一段。\n第二段。");
        const auto matches = [&] { return title->text() == heading && body->toPlainText() == text; };
        ensurePolished();
        // Hidden widgets defer resize events. Exercise both responsive layouts
        // without mapping a native surface, even on the offscreen platform.
        const auto setViewport = [this](QSize bounds) {
            const auto before = size();
            resize(bounds);
            QResizeEvent event(size(), before);
            QCoreApplication::sendEvent(this, &event);
            layout()->setGeometry(rect());
            panes->setSizes({bounds.width(), bounds.width()});
            panes->widget(0)->layout()->setGeometry(panes->widget(0)->rect());
        };
        CHECK_WINDOW(panes->count() == 2 && panes->widget(0)->layout() && panes->widget(1) == preview);
        setViewport({480, 420});
        CHECK_WINDOW(panes->orientation() == Qt::Vertical && title->width() > 0 && body->height() > 0);
        setViewport({qMax(1024, fontMetrics().horizontalAdvance(QStringLiteral("文")) * 45), 640});
        CHECK_WINDOW(panes->orientation() == Qt::Horizontal);
        CHECK_WINDOW(!isVisible() && !dirty() && title->width() > 0 && body->height() > 0);
        const QFont originalFont = font();
        QFont largeFont = originalFont;
        largeFont.setPixelSize(qMax(70, width() / 12));
        setFont(largeFont);
        CHECK_WINDOW(panes->orientation() == Qt::Vertical && !dirty());
        CHECK_WINDOW(tools.size() == 5 && tools.last().button->toolButtonStyle() == Qt::ToolButtonIconOnly);
        for (const auto &item : tools)
            CHECK_WINDOW(!item.button->icon().isNull() && !item.button->accessibleName().isEmpty() &&
                         item.button->focusPolicy() == Qt::TabFocus && item.button->testAttribute(Qt::WA_Hover) &&
                         !item.button->accessibleDescription().isEmpty());
        openDraft->setEnabled(false);
        CHECK_WINDOW(!tools.at(1).button->isEnabled());
        openDraft->setEnabled(true);
        CHECK_WINDOW(tools.at(1).button->isEnabled());
        setFont(originalFont);
        CHECK_WINDOW(panes->orientation() == Qt::Horizontal && !dirty());
        const auto inherited = palette();
        auto lowContrast = inherited;
        lowContrast.setColor(QPalette::Base, Qt::black);
        lowContrast.setColor(QPalette::Accent, Qt::cyan);
        lowContrast.setColor(QPalette::Highlight, Qt::black);
        setPalette(lowContrast);
        for (const auto *field : {static_cast<QWidget *>(title), static_cast<QWidget *>(body),
                                  preview->focusProxy()})
            CHECK_WINDOW(field->palette().color(QPalette::Active, QPalette::Highlight) == Qt::cyan);
        setPalette(inherited);
        CHECK_WINDOW(!dirty() && !choices && !prompts);
        std::puts("DTK6 draft native icons, narrow tools and selection contrast OK");
        CHECK_WINDOW(preview->focusProxy() && !preview->focusProxy()->accessibleDescription().isEmpty());
        const auto items = titlebar()->menu()->actions();
        for (auto *item : {newDraft, openDraft, saveCopy, togglePreview, focusNextPane, closeDraft, pastePlain})
            CHECK_WINDOW(items.count(item) == 1 && actions().contains(item));
        CHECK_WINDOW(!titlebar()->menuIsDisabled() && togglePreview->isChecked());
        title->setFocus();
        focusNextPane->trigger();
        CHECK_WINDOW(focusWidget() == body);
        focusNextPane->trigger();
        CHECK_WINDOW(preview->isAncestorOf(focusWidget()));
        cycleFocus(true);
        CHECK_WINDOW(focusWidget() == body);
        togglePreview->trigger();
        focusNextPane->trigger();
        CHECK_WINDOW(focusWidget() == title && !dirty() && !togglePreview->isChecked());
        togglePreview->trigger();
        CHECK_WINDOW(togglePreview->isChecked() && !dirty());
        title->setText(heading);
        CHECK_WINDOW(dirty());
        body->insertPlainText(text);
        CHECK_WINDOW(preview->previewTitle() == heading && preview->previewBody() == text);
        togglePreview->trigger();
        CHECK_WINDOW(preview->isHidden() && matches() && dirty());
        togglePreview->trigger();
        CHECK_WINDOW(!preview->isHidden() && preview->previewBody() == text && matches() && dirty());
        newDraft->trigger();
        CHECK_WINDOW(prompts == 1 && matches() && dirty());
        CHECK_WINDOW(!requestClose() && prompts == 2 && matches());
        closeDraft->trigger();
        CHECK_WINDOW(prompts == 3 && dirty() && matches());
        std::puts("DTK6 native menu actions, pane focus and cancelled close OK");
        answer = QMessageBox::Save;
        CHECK_WINDOW(!requestClose() && choices == 1 && dirty() && matches());
        destination = dir + QStringLiteral("/sample");
        source = destination + QStringLiteral(".ladraft");
        saveCopy->trigger();
        CHECK_WINDOW(!dirty() && matches() && errors == 0);
        newDraft->trigger();
        CHECK_WINDOW(title->text().isEmpty() && body->toPlainText().isEmpty() && !dirty());
        openDraft->trigger();
        CHECK_WINDOW(matches() && !dirty());

        body->insertPlainText(QStringLiteral("改"));
        const QString modified = body->toPlainText();
        CHECK_WINDOW(dirty() && modified != text);
        // A save requested during close cannot replace the original file.
        CHECK_WINDOW(!requestClose() && errors == 1 && dirty() && body->toPlainText() == modified);
        const auto original = source;
        source.clear();
        openDraft->trigger();
        source = dir + QStringLiteral("/missing.ladraft");
        openDraft->trigger();
        CHECK_WINDOW(errors == 2 && dirty() && body->toPlainText() == modified);
        source = original;
        answer = QMessageBox::Cancel;
        openDraft->trigger();
        CHECK_WINDOW(dirty() && body->toPlainText() == modified);
        answer = QMessageBox::Discard;
        openDraft->trigger();
        CHECK_WINDOW(matches() && !dirty());

        // At rest there may be no last-focused child (e.g. an inactive
        // window). A visibility change alone must not create a focus target.
        if (auto *last = focusWidget()) last->clearFocus();
        CHECK_WINDOW(!focusWidget());
        togglePreview->trigger();
        CHECK_WINDOW(preview->isHidden() && !focusWidget());
        togglePreview->trigger();
        CHECK_WINDOW(!preview->isHidden() && !focusWidget() && !dirty());
        const auto retainsPreedit = [this, &matches, &heading, &text](QWidget *field) {
            for (const bool hidden : {true, false}) {
                togglePreview->trigger();
                if (preview->isHidden() != hidden || focusWidget() != field || !matches() || dirty()
                    || preview->previewBody() != text || preview->previewTitle() != heading)
                    return false;
                if (field == body) {
                    const auto *layout = body->textCursor().block().layout();
                    if (!body->composing() || !layout || layout->preeditAreaText() != QStringLiteral("pin"))
                        return false;
                } else if (!title->composing) return false;
            }
            return true;
        };
        body->setFocus(Qt::OtherFocusReason);
        const int before = choices;
        QInputMethodEvent preedit(QStringLiteral("pin"), {});
        QCoreApplication::sendEvent(body, &preedit);
        focusNextPane->trigger();
        CHECK_WINDOW(retainsPreedit(body));
        CHECK_WINDOW(body->composing());
        pastePlain->trigger();
        CHECK_WINDOW(clipboardReads == 0 && body->composing() && matches());
        newDraft->trigger();
        openDraft->trigger();
        saveCopy->trigger();
        CHECK_WINDOW(!requestClose() && matches() && choices == before);
        QInputMethodEvent cancel;
        QCoreApplication::sendEvent(body, &cancel);
        CHECK_WINDOW(!body->composing());
        title->setFocus(Qt::OtherFocusReason);
        title->setSelection(2, -2);
        QInputMethodEvent pendingTitle(QStringLiteral("cao"), {});
        QCoreApplication::sendEvent(title, &pendingTitle);
        newDraft->trigger();
        CHECK_WINDOW(retainsPreedit(title));
        CHECK_WINDOW(title->composing && !requestClose() && matches());
        QInputMethodEvent cancelTitle;
        QCoreApplication::sendEvent(title, &cancelTitle);
        CHECK_WINDOW(matches() && !dirty() && title->selectedText() == heading.left(2));
        CHECK_WINDOW(title->cursorPosition() == 0 && preview->previewTitle() == heading);
        QInputMethodEvent again(QStringLiteral("xin"), {});
        QCoreApplication::sendEvent(title, &again);
        CHECK_WINDOW(matches() && preview->previewTitle() == heading && !dirty());
        QInputMethodEvent commit;
        commit.setCommitString(QStringLiteral("新"));
        QCoreApplication::sendEvent(title, &commit);
        CHECK_WINDOW(!title->composing && title->text() == QStringLiteral("新草稿") && dirty());
        CHECK_WINDOW(preview->previewTitle() == title->text());
        title->undo();
        CHECK_WINDOW(matches() && !dirty() && preview->previewTitle() == heading);
        std::puts("DTK6 preview toggles keep null focus, title and body preedit OK");
        const QString unusual = QStringLiteral("首段\r\n第二段\u00a0中\u2028文\u2029末段");
        const QString fixture = dir + QStringLiteral("/mixed.ladraft");
        QString error;
        CHECK_WINDOW(LetterDraft::saveNew(fixture, {heading, unusual}, error));
        source = fixture;
        openDraft->trigger();
        CHECK_WINDOW(!dirty() && fileName == QStringLiteral("mixed.ladraft"));
        title->setText(QStringLiteral("另存校验"));
        body->moveCursor(QTextCursor::End);
        body->insertPlainText(QStringLiteral("修改"));
        const auto edited = body->document()->toRawText();
        destination = dir + QStringLiteral("/edited.LADRAFT");
        saveCopy->trigger();
        CHECK_WINDOW(!dirty() && fileName == QStringLiteral("edited.ladraft"));
        LetterDraft::Draft copy;
        source = dir + QStringLiteral("/edited.ladraft");
        CHECK_WINDOW(LetterDraft::load(fixture, copy, error) && copy.title == heading && copy.body == unusual);
        CHECK_WINDOW(LetterDraft::load(source, copy, error) && copy.body == unusual + QStringLiteral("修改"));
        newDraft->trigger();
        openDraft->trigger();
        CHECK_WINDOW(!dirty() && title->text() == QStringLiteral("另存校验") && body->document()->toRawText() == edited);
        body->moveCursor(QTextCursor::End);
        body->insertPlainText(QStringLiteral("\n新段"));
        destination = dir + QStringLiteral("/cancelled.ladraft");
        saveCopy->trigger();
        CHECK_WINDOW(dirty() && !QFileInfo::exists(destination));
        body->undo();
        CHECK_WINDOW(body->document()->toRawText() == edited);
        body->insertPlainText(QStringLiteral("续"));
        const auto finalText = unusual + QStringLiteral("修改续");
        destination = dir + QStringLiteral("/second.ladraft");
        answer = QMessageBox::Save;
        CHECK_WINDOW(requestClose() && !dirty() && !isVisible());
        CHECK_WINDOW(LetterDraft::load(destination, copy, error) && copy.title == title->text() && copy.body == finalText);
        const int oldErrors = errors;
        destination = dir + QStringLiteral("/multiline.ladraft");
        title->setText(QStringLiteral("第一行\n第二行"));
        saveCopy->trigger();
        CHECK_WINDOW(errors == oldErrors + 1 && dirty() && !QFileInfo::exists(destination));
        CHECK_WINDOW(title->text() == QStringLiteral("第一行\n第二行"));
        CHECK_WINDOW(LetterDraft::saveNew(destination, {title->text(), text}, error));
        source = destination;
        title->setText(heading);
        answer = QMessageBox::Discard;
        openDraft->trigger();
        CHECK_WINDOW(errors == oldErrors + 2 && dirty() && title->text() == heading);
        // Exercise local file-manager input without an actual desktop.
        const QString cnDir = dir + QStringLiteral("/值班 记录");
        const QString cnPath = cnDir + QStringLiteral("/门岗校核 #1.ladraft");
        CHECK_WINDOW(QDir().mkdir(cnDir));
        CHECK_WINDOW(LetterDraft::saveNew(cnPath, {heading, unusual}, error));
        QMimeData mime;
        const auto local = QUrl::fromLocalFile(cnPath);
        mime.setUrls({local});
        const auto drop = [this, &mime](Qt::DropActions actions) {
            QDropEvent event(QPointF(5, 5), actions, &mime, Qt::LeftButton, Qt::NoModifier);
            dropEvent(&event);
            return event.isAccepted() && event.dropAction() == Qt::CopyAction;
        };
        answer = QMessageBox::Cancel;
        const int oldPrompts = prompts;
        const auto pendingText = body->document()->toRawText();
        CHECK_WINDOW(!drop(Qt::MoveAction) && prompts == oldPrompts);
        CHECK_WINDOW(!drop(Qt::CopyAction) && prompts == oldPrompts + 1);
        CHECK_WINDOW(dirty() && title->text() == heading && body->document()->toRawText() == pendingText);
        mime.setUrls({local, local});
        CHECK_WINDOW(!drop(Qt::CopyAction));
        mime.setUrls({QUrl(QStringLiteral("file://remote/draft.ladraft"))});
        CHECK_WINDOW(!drop(Qt::CopyAction) && prompts == oldPrompts + 1);
        const auto letterPath = cnDir + QStringLiteral("/复查 #1.laletter");
        auto data = ContactLetter::blank();
        data[QStringLiteral("subject")] = QStringLiteral("例行检查");
        CHECK_WINDOW(LetterDraftFile::saveNew(letterPath, data, error));
        mime.setUrls({QUrl::fromLocalFile(letterPath)});
        CHECK_WINDOW(!drop(Qt::MoveAction) && !otherLetter);
        CHECK_WINDOW(drop(Qt::CopyAction) && otherLetter && !otherLetter->isVisible());
        const auto *topic = otherLetter->findChild<QLineEdit *>(QStringLiteral("subject"));
        CHECK_WINDOW(topic && topic->text() == QStringLiteral("例行检查"));
        otherLetter.reset();
        source = letterPath;
        openDraft->trigger();
        CHECK_WINDOW(otherLetter && !otherLetter->isVisible() && dirty() && title->text() == heading);
        CHECK_WINDOW(body->document()->toRawText() == pendingText && prompts == oldPrompts + 1);
        otherLetter.reset();
        const int droppedErrors = errors;
        CHECK_WINDOW(!openLocalDraft(dir + QStringLiteral("/不存在.laletter")));
        CHECK_WINDOW(!otherLetter && errors == droppedErrors + 1 && dirty() && prompts == oldPrompts + 1);
        std::puts("DTK6 letter from legacy chooser and local copy drop keeps text draft OK");
        mime.setUrls({local});
        answer = QMessageBox::Discard;
        CHECK_WINDOW(drop(Qt::CopyAction | Qt::MoveAction) && !dirty());
        CHECK_WINDOW(fileName == QFileInfo(cnPath).fileName() && title->text() == heading);
        const auto cnPreview = preview->previewBody();
        CHECK_WINDOW(cnPreview == QStringLiteral("首段\n第二段\u00a0中\u2028文\n末段"));
        body->moveCursor(QTextCursor::End);
        body->insertPlainText(QStringLiteral("复查"));
        destination = cnPath;
        const int conflicts = errors;
        saveCopy->trigger();
        CHECK_WINDOW(errors == conflicts + 1 && dirty() && preview->previewBody() == cnPreview + QStringLiteral("复查"));
        CHECK_WINDOW(LetterDraft::load(cnPath, copy, error) && copy.body == unusual);
        body->undo();
        CHECK_WINDOW(!dirty() && preview->previewBody() == cnPreview);
        CHECK_WINDOW(!openLocalDraft(dir + QStringLiteral("/../bad.ladraft")) && !dirty());
        body->selectAll();
        const auto selectedBeforeOpen = body->textCursor().selectedText();
        CHECK_WINDOW(!selectedBeforeOpen.isEmpty() && body->document()->isRedoAvailable());
        CHECK_WINDOW(openLocalDraft(cnPath) && preview->previewTitle() == heading);
        CHECK_WINDOW(body->document()->isRedoAvailable() && body->textCursor().selectedText() == selectedBeforeOpen);
        body->moveCursor(QTextCursor::End);
        {
            const auto sibling = EditorWindow::fromDraft(cnPath, error);
            CHECK_WINDOW(sibling && !sibling->isVisible() && !sibling->dirty());
            CHECK_WINDOW(sibling->title->text() == heading && sibling->preview->previewBody() == cnPreview);
            CHECK_WINDOW(!EditorWindow::fromDraft(dir + QStringLiteral("/bad.laletter"), error));
        }
        std::puts("DTK6 Chinese local draft, copy-only drop, cancel, duplicate and undo OK");
        CHECK_WINDOW(checkBodyPreview(body, title, preview));
        title->setFocus();
        pastePlain->trigger();
        CHECK_WINDOW(clipboardReads == 0);
        body->setPlainText(QStringLiteral("甲乙丙"));
        body->setFocus();
        auto selection = body->textCursor();
        selection.setPosition(1);
        selection.setPosition(2, QTextCursor::KeepAnchor);
        body->setTextCursor(selection);
        finder->begin();
        auto *query = finder->findChild<QLineEdit *>();
        CHECK_WINDOW(query && !finder->isHidden() && query->text() == QStringLiteral("乙"));
        finder->step(false);
        QInputMethodEvent composingQuery(QStringLiteral("bing"), {});
        QCoreApplication::sendEvent(query, &composingQuery);
        finder->finish(false);
        CHECK_WINDOW(!finder->isHidden() && finder->composing() && body->textCursor().selectedText() == QStringLiteral("乙"));
        QInputMethodEvent cancelQuery;
        QCoreApplication::sendEvent(query, &cancelQuery);
        CHECK_WINDOW(!finder->composing() && query->text() == QStringLiteral("乙"));
        query->setText(QStringLiteral("甲"));
        CHECK_WINDOW(finder->pending());
        QFocusEvent lostQueryFocus(QEvent::FocusOut, Qt::TabFocusReason);
        QCoreApplication::sendEvent(query, &lostQueryFocus);
        CHECK_WINDOW(!finder->pending());
        query->setText(QStringLiteral("丙"));
        CHECK_WINDOW(finder->pending());
        QInputMethodEvent pendingQuery(QStringLiteral("jia"), {});
        QCoreApplication::sendEvent(query, &pendingQuery);
        CHECK_WINDOW(finder->composing() && !finder->pending());
        QInputMethodEvent stopQuery;
        QCoreApplication::sendEvent(query, &stopQuery);
        CHECK_WINDOW(!finder->composing() && !finder->pending() &&
                     query->text() == QStringLiteral("丙") && body->textCursor().selectedText() == QStringLiteral("乙"));
        std::puts("DTK6 find delay invalidated on blur and synthetic preedit OK");
        finder->step(false);
        CHECK_WINDOW(body->textCursor().selectedText() == QStringLiteral("丙"));
        query->setText(QStringLiteral("无此字"));
        finder->step(false);
        auto *feedback = finder->findChild<QLabel *>(QStringLiteral("bodyFindResult"));
        CHECK_WINDOW(feedback && feedback->text() == QStringLiteral("未找到"));
        finder->finish(true);
        CHECK_WINDOW(!finder->isHidden());
        finder->finish(false);
        CHECK_WINDOW(finder->isHidden() && focusWidget() == body &&
                     body->textCursor().position() == 2 && body->textCursor().anchor() == 1 &&
                     !body->document()->isModified() && !body->document()->isUndoAvailable());
        std::puts("DTK6 body find, no hit and selection restore OK");
        syntheticClipboard.setText(QStringLiteral("第一行\n第二行"));
        syntheticClipboard.setUrls({local});
        pastePlain->trigger();
        CHECK_WINDOW(clipboardReads == 1 && body->textCursor().selectedText() == QStringLiteral("乙"));
        syntheticClipboard.clear();
        syntheticClipboard.setHtml(QStringLiteral("<b>不能插入</b>"));
        pastePlain->trigger();
        CHECK_WINDOW(clipboardReads == 2 && body->textCursor().selectedText() == QStringLiteral("乙"));
        syntheticClipboard.setText(QStringLiteral("第一行\n第二行"));
        pastePlain->trigger();
        CHECK_WINDOW(clipboardReads == 3 && preview->previewBody() == QStringLiteral("甲第一行\n第二行丙"));
        body->undo();
        CHECK_WINDOW(body->toPlainText() == QStringLiteral("甲乙丙") && preview->previewBody() == body->toPlainText());
        std::puts("DTK6 explicit body plain paste, URL rejection, preview and undo OK");
        destination = dir + QStringLiteral("/stale-save.ladraft");
        editWhileSaving = true;
        saveCopy->trigger();
        CHECK_WINDOW(!QFileInfo::exists(destination) && dirty() && title->text() == QStringLiteral("另存时的新标题"));
        std::puts("DTK6 clean reopen, separate draft and stale chooser protection OK");
#undef CHECK_WINDOW
        std::puts("DTK6 window self-test OK");
        return 0;
    }
};

int start(char *program, const QString &testRoot = {}, const QString &initial = {},
          bool letterMode = false) {
    int argc = 1;
    char *argv[] = {program, nullptr};
    DtkUi::DApplication app(argc, argv);
    app.setApplicationName(QStringLiteral("letter-draft-editor"));
#ifdef LETTER_DTK_VERSION
    app.setApplicationVersion(QStringLiteral(LETTER_DTK_VERSION));
#endif
    app.setProductName(QStringLiteral("工作联系函助手（DTK 原生预览版）"));
    app.setApplicationDescription(QStringLiteral("编辑本地草稿，填写工作联系函并导出 Word 文档。"));
    app.setVisibleMenuShortcutText(true);
    app.setDesktopFileName(QStringLiteral("io.github.XXTX_TOP.LetterDraft"));
    if (testRoot.isEmpty()) {
        app.loadTranslator();
        app.setProductIcon(QIcon::fromTheme(QStringLiteral("accessories-text-editor"),
                                            app.style()->standardIcon(QStyle::SP_FileIcon)));
    }
    if (!testRoot.isEmpty()) {
        if (app.platformName() != QStringLiteral("offscreen")) return 2;
        std::printf("DTK6 editor version %s\n", qPrintable(app.applicationVersion()));
        WindowCheck window;
        if (const int result = window.run(testRoot)) return result;
        if (const int result = ContactLetter::selfTest(testRoot)) return result;
        return PublicNotice::selfTest(testRoot);
    }
    if (letterMode) {
        ContactLetter::launch(initial);
        return app.exec();
    }
    EditorWindow window;
    window.show();
    if (!initial.isEmpty()) {
        QTimer::singleShot(0, &window, [&window, initial] { window.openLocalDraft(initial); });
    }
    return app.exec();
}
} // namespace

void ContactLetter::launch(const QString &path) {
    auto *window = new Window(EditorWindow::openSeparate);
    window->setAttribute(Qt::WA_DeleteOnClose);
    window->show();
    if (!path.isEmpty())
        QTimer::singleShot(0, window, [window, path] { window->openInitial(path); });
}

int main(int argc, char **argv) {
    if (argc == 1) return start(argv[0]);
    if (argc == 2 && std::strcmp(argv[1], "--letter") == 0) return start(argv[0], {}, {}, true);
    if (argc == 2 && argv[1][0] == '/') {
        const auto path = QString::fromUtf8(argv[1]);
        if (path.toUtf8() != argv[1]) return 2;
        if (ContactLetter::accepts(path)) return start(argv[0], {}, path, true);
        if (!draftPath(path)) return 2;
        return start(argv[0], {}, path);
    }
    // No Qt argument forwarding or inherited user profile in test mode.
    if (argc != 2 || std::strcmp(argv[1], "--self-test") != 0 ||
        qgetenv("QT_QPA_PLATFORM") != "offscreen") return 2;
    QTemporaryDir temp(QStringLiteral("/tmp/letter-window-XXXXXX"));
    if (!temp.isValid()) return 2;
    const QString dir = QFileInfo(temp.path()).canonicalFilePath();
    if (dir.isEmpty()) return 2;
    const auto root = dir.toUtf8();
    for (auto key : {"HOME", "TMPDIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME",
                     "XDG_STATE_HOME", "XDG_RUNTIME_DIR"}) {
        if (!qputenv(key, root)) return 2;
    }
    for (auto key : {"DISPLAY", "WAYLAND_DISPLAY", "SESSION_MANAGER", "XAUTHORITY", "QT_QPA_PLATFORMTHEME",
                     "QT_IM_MODULE", "QT_STYLE_OVERRIDE", "QT_QPA_GENERIC_PLUGINS"}) qunsetenv(key);
    if (!qputenv("DBUS_SESSION_BUS_ADDRESS", "unix:path=" + root + "/no-bus")) return 2;
    return start(argv[0], dir);
}
