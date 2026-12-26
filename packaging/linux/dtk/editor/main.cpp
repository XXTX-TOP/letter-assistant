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

static_assert((DTK_VERSION >> 24) == 6 && (QT_VERSION >> 16) == 6, "Requires DTK6 and Qt6");
namespace DtkUi = DTK_WIDGET_NAMESPACE;

namespace {
class TitleEdit final : public QLineEdit {
public:
    explicit TitleEdit(QWidget *parent) : QLineEdit(parent) {
        const auto reset = [this] {
            if (!receiving) {
                anchor = -1;
                composing = false;
            }
        };
        connect(this, &QLineEdit::textChanged, this, reset);
        connect(this, &QLineEdit::cursorPositionChanged, this, reset);
    }
    bool composing = false;

protected:
    void inputMethodEvent(QInputMethodEvent *event) override {
        QScopedValueRollback<bool> inside(receiving, true);
        const bool pending = !event->preeditString().isEmpty();
        const bool replace = !event->commitString().isEmpty() || event->replacementLength() != 0;
        // QLineEdit deletes its selection on preedit, even if the candidate
        // is cancelled. Collapse it first and replace only on actual commit.
        if (pending && !replace && hasSelectedText()) {
            caret = cursorPosition();
            anchor = caret == selectionStart() ? selectionEnd() : selectionStart();
            const int start = selectionStart();
            deselect();
            setCursorPosition(start);
        } else if (replace) {
            restoreSelection();
        }
        composing = pending;
        QLineEdit::inputMethodEvent(event);
        if (!pending) restoreSelection();
    }
    void focusOutEvent(QFocusEvent *event) override {
        QLineEdit::focusOutEvent(event);
        composing = false;
        restoreSelection();
    }

private:
    int anchor = -1, caret = 0;
    bool receiving = false;

    void restoreSelection() {
        const int start = std::exchange(anchor, -1);
        if (start >= 0) setSelection(start, caret - start);
    }
};

// File managers pass one absolute local file (%f). Do not normalize through
// symlinks or collapse ".."; the file layer checks every path component.
bool draftPath(const QString &path) {
    return path.startsWith(QLatin1Char('/')) && !path.startsWith(QStringLiteral("//"))
        && path.endsWith(QStringLiteral(".ladraft")) && !path.contains(QChar::Null)
        && !path.contains(QStringLiteral("/../"));
}

QString droppedDraft(const QDropEvent *event) {
    if (!event->possibleActions().testFlag(Qt::CopyAction) || !event->mimeData()) return {};
    const auto urls = event->mimeData()->urls();
    if (urls.size() != 1) return {};
    const auto &url = urls.front();
    if (!url.isValid() || !url.isLocalFile() || !url.authority().isEmpty()
        || url.hasQuery() || url.hasFragment()) return {};
    const auto path = url.toLocalFile();
    return draftPath(path) ? path : QString();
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
        layout->addWidget(status);
        preview = new LetterBodyPreview(title, body, panes);
        panes->addWidget(preview);
        panes->setSizes({1, 1});
        titlebar()->setMenuVisible(true);
        // Qt checks the button's parents for ClickFocus before the press.
        // DTK's StrongFocus titlebar would commit preedit before our action.
        titlebar()->setFocusPolicy(Qt::TabFocus);
        newDraft = tool(QStringLiteral("新建"), QKeySequence(QKeySequence::New));
        openDraft = tool(QStringLiteral("打开"), QKeySequence(QKeySequence::Open));
        saveCopy = tool(QStringLiteral("另存为"), QKeySequence(QKeySequence::SaveAs));
        saveCopy->setShortcuts({QKeySequence(QKeySequence::SaveAs), QKeySequence(QKeySequence::Save)});
        togglePreview = tool(QStringLiteral("预览"), QKeySequence(Qt::CTRL | Qt::SHIFT | Qt::Key_P));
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
        connect(title, &QLineEdit::textChanged, this, [this] { refresh(); });
        connect(body->document(), &QTextDocument::modificationChanged, this, [this] { refresh(); });
        const QFontMetrics metrics(font());
        const QSize preferred(metrics.horizontalAdvance(QStringLiteral("文")) * 50, metrics.height() * 32);
        resize(preferred.boundedTo(screen()->availableGeometry().size()));
        title->setFocus();
        refresh();
    }

    bool openLocalDraft(const QString &path) {
        return draftPath(path) && changeDocument(true, path);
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
        if (event->type() == QEvent::FontChange || event->type() == QEvent::StyleChange)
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
        dialog.setWindowTitle(saving ? QStringLiteral("另存草稿（请使用新文件名）") : QStringLiteral("打开草稿"));
        dialog.setNameFilter(QStringLiteral("标题和正文草稿 (*.ladraft)"));
        dialog.setAcceptMode(saving ? QFileDialog::AcceptSave : QFileDialog::AcceptOpen);
        dialog.setFileMode(saving ? QFileDialog::AnyFile : QFileDialog::ExistingFile);
        dialog.setDefaultSuffix(QStringLiteral("ladraft"));
        // saveNew never overwrites, so do not offer an overwrite confirmation.
        if (saving) dialog.setOption(QFileDialog::DontConfirmOverwrite);
        if (dialog.exec() != QDialog::Accepted) return {};
        const auto files = dialog.selectedFiles();
        return files.size() == 1 ? files.front() : QString();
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
    QLabel *status;
    QSplitter *panes = nullptr;
    LetterBodyPreview *preview;
    QAction *newDraft, *openDraft, *saveCopy, *togglePreview, *closeDraft, *focusNextPane, *pastePlain;

    void updatePaneLayout() {
        if (!panes) return;
        const int threshold = qMax(640, fontMetrics().horizontalAdvance(QStringLiteral("文")) * 42);
        const auto orientation = width() < threshold ? Qt::Vertical : Qt::Horizontal;
        if (panes->orientation() != orientation) panes->setOrientation(orientation);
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
        const auto before = body->textCursor();
        const auto revision = body->document()->revision();
        const auto *data = clipboardSource();
        QString text;
        if (data && data->hasFormat(QStringLiteral("text/plain")) &&
            !data->hasUrls() && !data->hasImage())
            text = data->text();
        // A Wayland clipboard read may process events while waiting.
        if (focusWidget() != body || composing() || body->isReadOnly() ||
            body->document()->revision() != revision ||
            body->textCursor().position() != before.position() ||
            body->textCursor().anchor() != before.anchor()) return;
        if (text.isEmpty() || !text.isValidUtf16() || text.contains(QChar::Null)) {
            status->setText(QStringLiteral("请复制可用的纯文字，文件和图片不能粘贴到正文。"));
            QTimer::singleShot(2500, this, [this] { refresh(); });
            return;
        }
        auto cursor = body->textCursor();
        cursor.beginEditBlock();
        cursor.insertText(text);
        cursor.endEditBlock();
        body->setTextCursor(cursor);
        body->ensureCursorVisible();
        refresh();
    }

    void configureMenu() {
        // Keep the DTK menu and its native theme/about entries. DTK 6.7's
        // default Exit calls quit(); route our only exit through closeEvent.
        auto *bar = titlebar();
        auto *menu = bar->menu();
        menu->addAction(newDraft);
        menu->addAction(openDraft);
        menu->addAction(saveCopy);
        menu->addSeparator();
        pastePlain = menu->addAction(QStringLiteral("正文粘贴为纯文本"));
        pastePlain->setShortcut(QKeySequence(Qt::CTRL | Qt::SHIFT | Qt::Key_V));
        addAction(pastePlain);
        connect(pastePlain, &QAction::triggered, this, [this] { pasteBodyText(); });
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
    QString savedTitle, fileName;
    bool busy = false;

    QAction *tool(const QString &name, const QKeySequence &key) {
        auto *action = new QAction(name, this);
        action->setShortcut(key);
        addAction(action);
        auto *button = new QToolButton(titlebar());
        button->setAutoRaise(true);
        button->setToolButtonStyle(Qt::ToolButtonTextOnly);
        action->setToolTip(name + QStringLiteral("  ") + key.toString(QKeySequence::NativeText));
        button->setDefaultAction(action);
        button->setAccessibleName(name);
        // A mouse click must not commit the input method by taking focus first.
        button->setFocusPolicy(Qt::TabFocus);
        titlebar()->addWidget(button, Qt::AlignLeft);
        return action;
    }

    bool dirty() const { return title->text() != savedTitle || body->document()->isModified(); }
    bool composing() const { return title->composing || body->composing(); }
    bool ready() {
        if (busy) return false;
        if (!composing()) return true;
        status->setText(QStringLiteral("请先完成或取消输入，再操作草稿。"));
        QTimer::singleShot(2500, this, [this] { refresh(); });
        return false;
    }

    void refresh() {
        const bool changed = dirty();
        const QString name = fileName.isEmpty() ? QStringLiteral("新草稿") : fileName;
        setWindowTitle((changed ? QStringLiteral("• ") : QString()) + name);
        status->setText(QStringLiteral("仅标题和正文  ·  .ladraft  ·  ") +
            (changed ? QStringLiteral("未保存") : fileName.isEmpty() ? QStringLiteral("新草稿") : QStringLiteral("已保存")));
    }

    void checkpoint(const QString &path) {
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

    bool checkTitle(const QString &value) {
        if (value.contains(QChar('\n')) || value.contains(QChar('\r')) ||
            value.contains(QChar::LineSeparator) || value.contains(QChar::ParagraphSeparator)) {
            report(QStringLiteral("当前窗口仅支持单行标题，请去掉标题中的换行。"));
            return false;
        }
        if (value.size() > title->maxLength()) {
            report(QStringLiteral("标题超出编辑框长度，无法完整载入。"));
            return false;
        }
        return true;
    }

    bool saveAs() {
        if (!checkTitle(title->text())) return false;
        QString path = choose(true);
        if (path.isEmpty() || composing()) return false;
        const QString suffix = QStringLiteral(".ladraft");
        if (path.endsWith(suffix, Qt::CaseInsensitive)) path.chop(suffix.size());
        path += suffix;
        // toPlainText converts non-breaking spaces to ordinary spaces.
        QString text = body->document()->toRawText();
        text.replace(QChar::ParagraphSeparator, QChar('\n'));
        auto styles = breaks;
        if (!restoreBreaks(text, styles) || composing()) return false;
        QString error;
        if (!LetterDraft::saveNew(path, {title->text(), text}, error)) {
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
        const Answer answer = ask();
        if (composing()) return false;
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
            if (!LetterDraft::load(path, next, error)) {
                report(error);
                return false;
            }
            if (!checkTitle(next.title)) return false;
        }
        // Never clear the working copy or undo history before both checks pass.
        if (!mayLeave()) return false;
        breaks = normalizeBody(next.body);
        title->setText(next.title);
        body->setPlainText(next.body);
        checkpoint(path);
        title->setFocus();
        return true;
    }
};

// Exercise the same actions and close handler, substituting only the modal UI.
class WindowCheck final : public EditorWindow {
    int prompts = 0, errors = 0, choices = 0;
    Answer answer = QMessageBox::Cancel;
    QString source, destination;
    QMimeData syntheticClipboard;
    int clipboardReads = 0;
    const QMimeData *clipboardSource() override {
        ++clipboardReads;
        return &syntheticClipboard;
    }
    Answer ask() override { ++prompts; return answer; }
    QString choose(bool saving) override { ++choices; return saving ? destination : source; }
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
        setFont(originalFont);
        CHECK_WINDOW(panes->orientation() == Qt::Horizontal && !dirty());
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
        CHECK_WINDOW(openLocalDraft(cnPath) && preview->previewTitle() == heading);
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
#undef CHECK_WINDOW
        std::puts("DTK6 window self-test OK");
        return 0;
    }
};

int start(char *program, const QString &testRoot = {}, const QString &initial = {}) {
    int argc = 1;
    char *argv[] = {program, nullptr};
    DtkUi::DApplication app(argc, argv);
    app.setApplicationName(QStringLiteral("letter-draft-editor"));
    app.setProductName(QStringLiteral("工作联系函助手 · 草稿"));
    app.setApplicationDescription(QStringLiteral("编辑和预览标题与正文，另存为 .ladraft 草稿。"));
    app.setVisibleMenuShortcutText(true);
    app.setDesktopFileName(QStringLiteral("io.github.XXTX_TOP.LetterDraft"));
    if (testRoot.isEmpty()) {
        app.loadTranslator();
        app.setProductIcon(QIcon::fromTheme(QStringLiteral("accessories-text-editor"),
                                            app.style()->standardIcon(QStyle::SP_FileIcon)));
    }
    if (!testRoot.isEmpty()) {
        if (app.platformName() != QStringLiteral("offscreen")) return 2;
        WindowCheck window;
        return window.run(testRoot);
    }
    EditorWindow window;
    window.show();
    if (!initial.isEmpty()) {
        QTimer::singleShot(0, &window, [&window, initial] { window.openLocalDraft(initial); });
    }
    return app.exec();
}
} // namespace

int main(int argc, char **argv) {
    if (argc == 1) return start(argv[0]);
    if (argc == 2 && argv[1][0] == '/') {
        const auto path = QString::fromUtf8(argv[1]);
        if (!draftPath(path) || path.toUtf8() != argv[1]) return 2;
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
