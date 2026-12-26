#pragma once
#include <DFileDialog>
#include <DMainWindow>
#include "editor-theme.h"
#include <DTitlebar>
#include <QAction>
#include <QCoreApplication>
#include <QEvent>
#include <QDragEnterEvent>
#include <QDropEvent>
#include <QMimeData>
#include <QUrl>
#include <memory>
#include <QFontMetrics>
#include <QIcon>
#include <QMap>
#include <QStyle>
#include <QTextCursor>
#include <QTextDocument>
#include <QCloseEvent>
#include <QClipboard>
#include <QComboBox>
#include <QDate>
#include <QFileInfo>
#include <QFile>
#include <QFormLayout>
#include <QGuiApplication>
#include <QInputMethodEvent>
#include <QImage>
#include <QJsonObject>
#include <QKeyEvent>
#include <QLabel>
#include <QLineEdit>
#include <QMenu>
#include <QMessageBox>
#include <QResizeEvent>
#include <QScopedValueRollback>
#include <QScreen>
#include <QScrollArea>
#include <QScrollBar>
#include <QShortcut>
#include <QSplitter>
#include <QTimer>
#include <QToolButton>
#include <QVBoxLayout>
#include <algorithm>
#include <cstdio>
#include <utility>

#include "body-editor.h"
#include "body-find.h"
#include "plain-paste.h"
#include "letter-docx.h"
#include "letter-draft.h"
#include "letter-preview.h"

namespace ContactLetter {
namespace Ui = DTK_WIDGET_NAMESPACE;

// Shared by the text draft and letter form so a cancelled IME replacement
// leaves the original selection intact in every single-line field.
class LineEdit final : public QLineEdit {
public:
    explicit LineEdit(QWidget *parent) : QLineEdit(parent) {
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
    QAction *wordExport = nullptr;

protected:
    void keyPressEvent(QKeyEvent *event) override {
        // On X11 QLineEdit can take Ctrl+E as MoveToEndOfLine before
        // the window shortcut runs. Route just that consumed key through
        // the same action. The old draft title has no export action.
        if (wordExport && event->keyCombination() == wordExport->shortcut()[0]) {
            event->accept();
            if (!event->isAutoRepeat()) wordExport->trigger();
            return;
        }
        QLineEdit::keyPressEvent(event);
    }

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

// The native chooser and drop target accept exactly one local file. Do not
// turn remote hosts, fragments or a list into a guessed local filename.
inline bool localPath(const QString &path) {
    return path.startsWith(QLatin1Char('/')) && !path.startsWith(QStringLiteral("//"))
        && !path.contains(QStringLiteral("/../")) && !path.contains(QChar::Null)
        && path.isValidUtf16();
}

inline QString localSelection(const QList<QUrl> &urls) {
    if (urls.size() != 1) return {};
    const auto &url = urls.front();
    if (!url.isValid() || !url.isLocalFile() || !url.authority().isEmpty()
        || url.hasQuery() || url.hasFragment()) return {};
    const auto path = url.toLocalFile();
    return localPath(path) ? path : QString();
}

inline QString localFileDrop(const QDropEvent *event) {
    if (!event->possibleActions().testFlag(Qt::CopyAction) || !event->mimeData()) return {};
    return localSelection(event->mimeData()->urls());
}

inline bool accepts(const QString &path) {
    return localPath(path) && path.endsWith(QStringLiteral(".laletter"));
}

inline QJsonObject blank() {
    QJsonObject out;
    for (const auto *key : {"subject","to","body","org","branch","agent","receiver",
                            "level","stem","seq","date","closing","attachment"})
        out.insert(QLatin1String(key), QStringLiteral(""));
    out.insert(QStringLiteral("date"), QDate::currentDate().toString(Qt::ISODate));
    out.insert(QStringLiteral("level"), QStringLiteral("普通"));
    out.insert(QStringLiteral("stem"), QStringLiteral("LH"));
    return out;
}

class Window : public Ui::DMainWindow {
public:
    using OpenDraft = bool (*)(const QString &, QString &);
    explicit Window(OpenDraft openDraft = nullptr) : openText(openDraft) {
        auto *page = new QWidget;
        auto *stack = new QVBoxLayout(page);
        stack->setContentsMargins(0, 0, 0, 0);
        stack->setSpacing(0);
        setCentralWidget(page);
        setAcceptDrops(true);
        panes = new QSplitter(page);
        panes->setChildrenCollapsible(false);
        stack->addWidget(panes, 1);
        scroll = new QScrollArea(panes);
        scroll->setWidgetResizable(true);
        scroll->setFrameShape(QFrame::NoFrame);
        scroll->setFocusPolicy(Qt::NoFocus);
        scroll->setAccessibleName(QStringLiteral("工作联系函填写"));
        auto *sheet = new QWidget;
        auto *column = new QVBoxLayout(sheet);
        column->setContentsMargins(18, 12, 18, 20);
        column->setSpacing(10);
        // Recompute the scroll range when DDE changes the inherited font.
        column->setSizeConstraint(QLayout::SetMinimumSize);
        QWidget *last = nullptr;
        const auto bind = [this, &last](QWidget *field, const QString &key, const QString &label) {
            field->setObjectName(key);
            field->setAccessibleName(label);
            field->setAcceptDrops(false);
            field->installEventFilter(this);
            new EditorTheme::FocusEdge(field);
            if (last) QWidget::setTabOrder(last, field);
            last = field;
        };
        const auto section = [column, sheet](const QString &name) {
            if (column->count()) column->addSpacing(6);
            auto *caption = new QLabel(name, sheet);
            auto font = caption->font();
            font.setBold(true);
            caption->setFont(font);
            column->addWidget(caption);
            auto *form = new QFormLayout;
            form->setFieldGrowthPolicy(QFormLayout::AllNonFixedFieldsGrow);
            form->setRowWrapPolicy(QFormLayout::WrapLongRows);
            form->setHorizontalSpacing(12);
            form->setVerticalSpacing(8);
            form->setLabelAlignment(Qt::AlignLeft | Qt::AlignVCenter);
            column->addLayout(form);
            return form;
        };
        auto *form = section(QStringLiteral("工作联系函"));
        const auto line = [&](const char *name, const QString &label, const QString &hint,
                                    const char *key = nullptr) {
            auto *edit = new LineEdit(sheet);
            const auto id = QString::fromLatin1(name);
            edit->setPlaceholderText(hint);
            edit->setClearButtonEnabled(true);
            edit->setMaxLength(50000);
            bind(edit, id, label);
            lines.insert(id, edit);
            form->addRow(label, edit);
            if (key) shortcut(edit, key);
            connect(edit, &QLineEdit::textChanged, this, [this] { changed(); });
        };
        const auto multiline = [&](const QString &id, const QString &label, const QString &hint,
                                          int rows) {
            auto *edit = new LetterBodyEditor(sheet);
            bind(edit, id, label);
            edit->setTabChangesFocus(true);
            edit->setPlaceholderText(hint);
            edit->setMinimumHeight(edit->fontMetrics().lineSpacing() * rows + 16);
            edit->setSizePolicy(QSizePolicy::Expanding, QSizePolicy::MinimumExpanding);
            auto *caption = new QLabel(label, sheet);
            caption->setBuddy(edit);
            form->addRow(caption);
            form->addRow(edit);
            connect(edit, &QPlainTextEdit::textChanged, this, [this] { changed(); });
            connect(edit, &QPlainTextEdit::cursorPositionChanged, this, [this, edit] {
                if (focusWidget() == edit && edit->height() > scroll->viewport()->height())
                    queueReveal();
            });
            return edit;
        };
        line("subject", QStringLiteral("主题"), QStringLiteral("输入事由，无需加“主题：”"), "Alt+T");
        line("to", QStringLiteral("收文单位"), QStringLiteral("填写收文单位全称"), "Alt+R");
        body = multiline(QStringLiteral("body"), QStringLiteral("正文"),
                         QStringLiteral("每行一段，填写事实、协调事项和反馈时间。"), 7);
        shortcut(body, "Alt+B");
        form = section(QStringLiteral("收发信息"));
        line("org", QStringLiteral("发文单位"), QStringLiteral("填写发文单位全称"), "Alt+G");
        line("branch", QStringLiteral("分支机构"), QStringLiteral("分公司或部门（选填）"));
        line("agent", QStringLiteral("发文经办人"), QStringLiteral("选填"));
        line("receiver", QStringLiteral("收文经办人"), QStringLiteral("选填"));
        level = new QComboBox(sheet);
        level->addItems({QStringLiteral("普通"), QStringLiteral("加急"), QStringLiteral("紧急")});
        bind(level, QStringLiteral("level"), QStringLiteral("紧急程度"));
        form->addRow(QStringLiteral("紧急程度"), level);
        connect(level, &QComboBox::currentIndexChanged, this, [this] { changed(); });
        line("stem", QStringLiteral("编号前缀"), QStringLiteral("例如 LH"));
        line("seq", QStringLiteral("流水号"), QStringLiteral("1 至 3 位数字，可留空"), "Alt+S");
        line("date", QStringLiteral("发文日期"), QStringLiteral("年-月-日，同步到落款"), "Alt+D");
        form = section(QStringLiteral("结语与附件"));
        line("closing", QStringLiteral("结语"), QStringLiteral("正文已有结语可留空"));
        attachment = multiline(QStringLiteral("attachment"), QStringLiteral("附件名称"),
                               QStringLiteral("每行一个名称，仅列清单"), 3);
        attachment->setMaximumHeight(attachment->fontMetrics().lineSpacing() * 5 + 16);
        column->addStretch(1);
        scroll->setWidget(sheet);
        scroll->viewport()->installEventFilter(this);
        preview = new LetterPreview(panes);
        preview->setObjectName(QStringLiteral("letterPreview"));
        preview->setAccessibleName(QStringLiteral("工作联系函 A4 预览"));
        preview->setAccessibleDescription(QStringLiteral("只读。按 F6 返回上一个填写项。"));
        panes->setStretchFactor(0, 0);
        panes->setStretchFactor(1, 1);
        status = new QLabel(page);
        status->setMargin(6);
        status->setTextFormat(Qt::PlainText);
        status->setWordWrap(true);
        status->setAccessibleName(QStringLiteral("联系函状态"));
        finder = new BodyFind<LineEdit>(page, body, [this] { return ready(); },
                                         [this] { keepVisible(body); });
        stack->addWidget(finder);
        stack->addWidget(status);
        configureActions();
        new EditorTheme::FocusEdge(preview, true);
        EditorTheme::apply(page, preview);
        redraw.setSingleShot(true);
        redraw.setInterval(85);
        connect(&redraw, &QTimer::timeout, this, [this] { updatePreview(); });
        resize(QSize(1160, 750).boundedTo(screen()->availableGeometry().size()));
        updateLayout();
        panes->setSizes({420, 740});
        restore(blank(), {});
        loading = false;
    }

    void openInitial(const QString &path) { changeDraft(true, path); }

    static std::unique_ptr<Window> fromFile(const QString &path, QString &error, OpenDraft opener = nullptr) {
        auto fresh = std::make_unique<Window>(opener);
        QJsonObject next;
        if (!fresh->readChecked(path, next, error)) return {};
        fresh->restore(next, path);
        return fresh;
    }

protected:
    void dragEnterEvent(QDragEnterEvent *event) override {
        event->ignore();
        if (!busy && !loading && !composing() && canOpen(localFileDrop(event))) {
            event->setDropAction(Qt::CopyAction);
            event->accept();
        }
    }
    void dropEvent(QDropEvent *event) override {
        event->ignore();
        if (busy || loading || composing()) return;
        const auto path = localFileDrop(event);
        if (canOpen(path) && changeDraft(true, path)) {
            event->setDropAction(Qt::CopyAction);
            event->accept();
        }
    }
    virtual const QMimeData *clipboardSource() {
        return QGuiApplication::clipboard()->mimeData();
    }
    enum class Operation { Open, Save, Word };
    virtual QString choose(Operation kind) {
        const bool word = kind == Operation::Word;
        const bool save = kind != Operation::Open;
        Ui::DFileDialog dialog(this);
        dialog.setOption(QFileDialog::DontResolveSymlinks);
        dialog.setSupportedSchemes({QStringLiteral("file")});
        dialog.setWindowTitle(word ? QStringLiteral("导出 Word")
                                  : save ? QStringLiteral("另存联系函草稿") : QStringLiteral("打开联系函草稿"));
        dialog.setNameFilter(word ? QStringLiteral("Word 文档 (*.docx)")
                                  : !save && openText ? QStringLiteral("本地草稿 (*.laletter *.ladraft)")
                                  : QStringLiteral("工作联系函草稿 (*.laletter)"));
        if (save) dialog.setDefaultSuffix(word ? QStringLiteral("docx") : QStringLiteral("laletter"));
        dialog.setAcceptMode(save ? QFileDialog::AcceptSave : QFileDialog::AcceptOpen);
        dialog.setFileMode(save ? QFileDialog::AnyFile : QFileDialog::ExistingFile);
        if (save) dialog.setOption(QFileDialog::DontConfirmOverwrite);
        if (dialog.exec() != QDialog::Accepted) return {};
        return localSelection(dialog.selectedUrls());
    }
    virtual QMessageBox::StandardButton ask() {
        return QMessageBox::question(this, QStringLiteral("联系函尚未保存"),
            QStringLiteral("是否先另存联系函草稿？导出的 Word 文件不能恢复全部填写项。"),
            QMessageBox::Save | QMessageBox::Discard | QMessageBox::Cancel, QMessageBox::Cancel);
    }
    virtual void report(const QString &message) {
        QMessageBox box(QMessageBox::Warning, QStringLiteral("联系函已保留"), QString(), QMessageBox::Ok, this);
        box.setTextFormat(Qt::PlainText);
        box.setText(message);
        box.exec();
    }
    void closeEvent(QCloseEvent *event) override {
        event->ignore();
        if (!ready()) return;
        QScopedValueRollback<bool> lock(busy, true);
        if (!mayLeave()) return;
        event->accept();
        Ui::DMainWindow::closeEvent(event);
    }
    bool eventFilter(QObject *watched, QEvent *event) override {
        // Recompute from the actual editors after the inherited font changes.
        if (event->type() == QEvent::FontChange && (watched == body || watched == attachment)) {
            auto *field = static_cast<QWidget *>(watched);
            const int row = field->fontMetrics().lineSpacing();
            field->setMinimumHeight(row * (field == body ? 7 : 3) + 16);
            if (field == attachment) field->setMaximumHeight(row * 5 + 16);
        }
        if (scroll && watched == scroll->viewport() && event->type() == QEvent::Resize)
            queueReveal();
        // Track only fields on the sheet, not the viewport or preview.
        if (event->type() == QEvent::FocusIn && !loading && scroll &&
                watched->parent() == scroll->widget()) {
            lastField = qobject_cast<QWidget *>(watched);
            if (lastField == lines.value(QStringLiteral("subject")))
                scroll->verticalScrollBar()->setValue(0);
            queueReveal();
        }
        return Ui::DMainWindow::eventFilter(watched, event);
    }
    void resizeEvent(QResizeEvent *event) override {
        Ui::DMainWindow::resizeEvent(event);
        updateLayout();
    }
    void changeEvent(QEvent *event) override {
        Ui::DMainWindow::changeEvent(event);
        const auto type = event->type();
        if (EditorTheme::changed(type) && centralWidget()) {
            EditorTheme::apply(centralWidget(), preview);
            for (const auto &tool : tools) tool.refresh();
        }
        if (type == QEvent::FontChange || EditorTheme::changed(type)) {
            updateLayout();
            queueReveal();
        }
    }

private:
    friend class Check;
    QSplitter *panes = nullptr;
    QScrollArea *scroll = nullptr;
    QMap<QString, LineEdit *> lines;
    LetterBodyEditor *body = nullptr, *attachment = nullptr;
    BodyFind<LineEdit> *finder = nullptr;
    QComboBox *level = nullptr;
    LetterPreview *preview = nullptr;
    QLabel *status = nullptr;
    QList<EditorTheme::Tool> tools;
    QWidget *lastField = nullptr;
    QAction *switchPane = nullptr, *toggle = nullptr, *exportWord = nullptr;
    QTimer redraw;
    QJsonObject saved;
    QString fileName, currentPath;
    const OpenDraft openText;
    bool canOpen(const QString &path) const {
        return accepts(path) || (openText && localPath(path) && path.endsWith(QStringLiteral(".ladraft")));
    }
    bool loading = true, busy = false;

    void updateLayout() {
        if (!panes) return;
        const int em = qMax(12, fontMetrics().horizontalAdvance(QStringLiteral("文")));
        const auto orientation = width() < qMax(720, em * 43) ? Qt::Vertical : Qt::Horizontal;
        if (panes->orientation() != orientation) {
            panes->setOrientation(orientation);
            panes->setSizes(orientation == Qt::Vertical ? QList<int>{330, 400} : QList<int>{420, 740});
        }
        // Reserve the titlebar's system controls. Prioritize the Word caption
        // when fitting the remaining actions at large font sizes or narrow widths.
        int icons = qMax(204, 4 * titlebar()->height());
        int labels = 0, primary = 0;
        for (const auto &tool : tools) {
            auto *button = tool.button;
            icons += button->iconSize().width() + 18;
            const int label = button->fontMetrics().horizontalAdvance(button->defaultAction()->text()) + 6;
            labels += label;
            if (button->defaultAction() == exportWord) primary = label;
        }
        for (const auto &tool : tools) {
            auto *button = tool.button;
            if (button->defaultAction() == exportWord) {
                const bool shortLabel = width() < icons + primary;
                exportWord->setIconText(shortLabel ? QStringLiteral("Word") : exportWord->text());
                button->setToolButtonStyle(shortLabel || button->icon().isNull()
                    ? Qt::ToolButtonTextOnly : Qt::ToolButtonTextBesideIcon);
            } else {
                button->setToolButtonStyle(button->icon().isNull() ? Qt::ToolButtonTextOnly :
                    width() >= icons + labels ? Qt::ToolButtonTextBesideIcon : Qt::ToolButtonIconOnly);
            }
        }
    }
    // A large-font multiline field can be taller than the outer viewport.
    // Centering the entire field would put its first/last lines off screen.
    bool revealPending = false;
    void queueReveal() {
        if (revealPending || loading || !lastField) return;
        revealPending = true;
        QTimer::singleShot(0, this, [this] {
            revealPending = false;
            if (!lastField || loading || focusWidget() != lastField || !lastField->isVisible()) return;
            keepVisible(lastField);
        });
    }
    void keepVisible(QWidget *field) {
        if (field == lines.value(QStringLiteral("subject"))) {
            scroll->verticalScrollBar()->setValue(0);
            return;
        }
        if ((field == body || field == attachment) && field->height() > scroll->viewport()->height()) {
            auto *edit = static_cast<LetterBodyEditor *>(field);
            const auto point = edit->viewport()->mapTo(scroll->widget(), edit->cursorRect().center());
            scroll->ensureVisible(point.x(), point.y(), 8, edit->fontMetrics().lineSpacing());
        } else {
            scroll->ensureWidgetVisible(field, 0, 20);
        }
    }
    void reveal(QWidget *field) {
        lastField = field;
        field->setFocus(Qt::ShortcutFocusReason);
        keepVisible(field);
    }
    bool reading() const {
        return focusWidget() == preview || (focusWidget() && preview->isAncestorOf(focusWidget()));
    }
    void shortcut(QWidget *target, const char *key) {
        const QKeySequence sequence(QString::fromLatin1(key));
        target->setAccessibleDescription(QStringLiteral("快捷键 %1").arg(sequence.toString(QKeySequence::NativeText)));
        auto *action = new QShortcut(sequence, this);
        connect(action, &QShortcut::activated, this, [this, target] {
            if (!ready()) return;
            reveal(target);
        });
    }

    LetterBodyEditor *pasteTarget() const {
        if (loading || busy || composing()) return nullptr;
        for (auto *field : {body, attachment})
            if (PlainPaste::accepts(this, field)) return field;
        return nullptr;
    }
    void pasteText() {
        if (!ready()) return;
        auto *field = pasteTarget();
        if (!field) {
            status->setText(QStringLiteral("请先在正文或附件名称中选择粘贴位置。"));
        } else {
            QScopedValueRollback<bool> lock(busy, true);
            const auto result = PlainPaste::insert(this, field, [this] { return clipboardSource(); });
            if (result != PlainPaste::Result::NoText) return;
            status->setText(QStringLiteral("请复制可用的文字，文件和图片不能作为文字粘贴。"));
        }
        QTimer::singleShot(2500, this, [this] { if (!loading && !busy) reflect(fields() != saved); });
    }

    void configureActions() {
        auto *bar = titlebar();
        bar->setFocusPolicy(Qt::TabFocus);
        bar->setMenuVisible(true);
        auto *menu = bar->menu();
        const auto tool = [this, bar, menu](const QString &name, const QString &key,
                                            const char *icon, QStyle::StandardPixmap fallback) {
            auto *action = menu->addAction(name);
            action->setShortcut(QKeySequence(key));
            addAction(action);
            auto *button = EditorTheme::addTool(tools, bar, action, icon, fallback);
            bar->addWidget(button, Qt::AlignLeft);
            return action;
        };
        auto *fresh = tool(QStringLiteral("新建"), QStringLiteral("Ctrl+N"), "document-new", QStyle::SP_FileIcon);
        auto *open = tool(QStringLiteral("打开"), QStringLiteral("Ctrl+O"), "document-open", QStyle::SP_DialogOpenButton);
        auto *save = tool(QStringLiteral("另存草稿"), QStringLiteral("Ctrl+S"), "document-save-as", QStyle::SP_DialogSaveButton);
        save->setShortcuts({QKeySequence(QStringLiteral("Ctrl+S")), QKeySequence(QStringLiteral("Ctrl+Shift+S"))});
        toggle = tool(QStringLiteral("预览"), QStringLiteral("Ctrl+Shift+P"), "document-print-preview", QStyle::SP_FileDialogDetailedView);
        toggle->setCheckable(true);
        toggle->setChecked(true);
        exportWord = tool(QStringLiteral("导出 Word"), QStringLiteral("Ctrl+E"), "document-export", QStyle::SP_ArrowForward);
        exportWord->setAutoRepeat(false);
        for (auto *line : lines) line->wordExport = exportWord;
        menu->addSeparator();
        auto *paste = PlainPaste::add(this, menu, QStringLiteral("粘贴为纯文本"),
                                      [this] { return pasteTarget() != nullptr; });
        connect(paste, &QAction::triggered, this, [this] { pasteText(); });
        finder->attach(this, menu);
        switchPane = menu->addAction(QStringLiteral("切换填写和预览"));
        switchPane->setShortcuts({QKeySequence(Qt::Key_F6), QKeySequence(Qt::SHIFT | Qt::Key_F6)});
        addAction(switchPane);
        connect(switchPane, &QAction::triggered, this, [this] {
            if (!ready()) return;
            if (reading()) {
                reveal(lastField);
            } else {
                if (focusWidget() && focusWidget()->parent() == scroll->widget())
                    lastField = focusWidget();
                if (!toggle->isChecked()) toggle->setChecked(true);
                preview->setFocus(Qt::ShortcutFocusReason);
            }
        });
        auto *leave = menu->addAction(QStringLiteral("关闭联系函"));
        leave->setShortcuts({QKeySequence(QStringLiteral("Ctrl+W")), QKeySequence(QStringLiteral("Ctrl+Q"))});
        addAction(leave);
        menu->addSeparator();
        bar->setQuitMenuVisible(false);
        connect(fresh, &QAction::triggered, this, [this] { changeDraft(false); });
        connect(open, &QAction::triggered, this, [this] { changeDraft(true); });
        connect(save, &QAction::triggered, this, [this] { submit(Operation::Save); });
        connect(exportWord, &QAction::triggered, this, [this] { submit(Operation::Word); });
        connect(leave, &QAction::triggered, this, [this] { close(); });
        connect(toggle, &QAction::toggled, this, [this](bool visible) {
            if (!visible && reading()) reveal(lastField);
            preview->setVisible(visible);
            if (visible) updatePreview();
        });
        auto *showMenu = new QShortcut(QKeySequence(Qt::Key_F10), this);
        connect(showMenu, &QShortcut::activated, this, [this, bar, menu, fresh] {
            if (!ready() || bar->menuIsDisabled()) return;
            QTimer::singleShot(0, menu, [menu, fresh] {
                if (menu->isVisible()) menu->setActiveAction(fresh);
            });
            bar->optionClicked();
        });
    }

    static QString editorText(const LetterBodyEditor *field) {
        auto text = field->document()->toRawText();
        text.replace(QChar::ParagraphSeparator, QChar('\n'));
        return text;
    }
    QString fieldText(const QString &key, const LetterBodyEditor *field) const {
        const auto text = editorText(field);
        // A title-only edit must not rewrite the original paragraph separators.
        auto original = saved.value(key).toString();
        if (!original.contains(QLatin1Char('\r')) && !original.contains(QChar::ParagraphSeparator))
            return text;
        original.replace(QStringLiteral("\r\n"), QStringLiteral("\n"));
        original.replace(QLatin1Char('\r'), QLatin1Char('\n'));
        original.replace(QChar::ParagraphSeparator, QChar('\n'));
        return original == text ? saved.value(key).toString() : text;
    }
    QJsonObject fields() const {
        QJsonObject out;
        for (auto it = lines.cbegin(); it != lines.cend(); ++it)
            out.insert(it.key(), it.value()->text());
        out.insert(QStringLiteral("level"), level->currentText());
        out.insert(QStringLiteral("body"), fieldText(QStringLiteral("body"), body));
        out.insert(QStringLiteral("attachment"), fieldText(QStringLiteral("attachment"), attachment));
        return out;
    }
    bool composing() const {
        for (auto *edit : lines) if (edit->composing) return true;
        return body->composing() || attachment->composing() || (finder && finder->composing());
    }
    bool ready() {
        if (busy || loading) return false;
        if (!composing()) return true;
        status->setText(QStringLiteral("请确认或取消输入法候选后再操作。"));
        return false;
    }
    void changed() {
        if (loading) return;
        if (!redraw.isActive()) reflect(true);
        redraw.start();
    }
    void reflect(bool dirty) {
        const QString name = fileName.isEmpty() ? QStringLiteral("新工作联系函") : fileName;
        setWindowTitle((dirty ? QStringLiteral("• ") : QString()) + name);
        status->setText(dirty ? QStringLiteral("草稿未保存 · Ctrl+S 另存")
                              : fileName.isEmpty() ? QStringLiteral("填写主题、收发单位与正文后可导出 Word")
                                                   : QStringLiteral("草稿已保存"));
    }
    void updatePreview() {
        redraw.stop();
        const auto current = fields();
        reflect(current != saved);
        if (!preview->isHidden()) preview->setFields(current);
    }

    void restore(const QJsonObject &next, const QString &path) {
        QScopedValueRollback<bool> guard(loading, true);
        saved = next;
        currentPath = path;
        fileName = QFileInfo(path).fileName();
        for (auto it = lines.cbegin(); it != lines.cend(); ++it)
            it.value()->setText(next.value(it.key()).toString());
        level->setCurrentText(next.value(QStringLiteral("level")).toString());
        body->setPlainText(next.value(QStringLiteral("body")).toString());
        attachment->setPlainText(next.value(QStringLiteral("attachment")).toString());
        updatePreview();
        lastField = lines.value(QStringLiteral("subject"));
        lastField->setFocus();
        // A new document starts at its own heading. Keep the reading position
        // for ordinary edits, preview toggles and exports of the same letter.
        scroll->verticalScrollBar()->setValue(0);
        preview->verticalScrollBar()->setValue(0);
    }

    bool validForWrite(const QJsonObject &value, bool word) {
        const auto missing = [&](const char *key) {
            return value.value(QLatin1String(key)).toString().trimmed().isEmpty();
        };
        const auto reject = [this](QWidget *field, const QString &problem) {
            report(problem);
            reveal(field);
            return false;
        };
        if (word) {
            if (missing("subject")) return reject(lines.value(QStringLiteral("subject")), QStringLiteral("请填写主题。"));
            if (missing("to")) return reject(lines.value(QStringLiteral("to")), QStringLiteral("请填写收文单位。"));
            if (missing("body")) return reject(body, QStringLiteral("请填写正文。"));
            if (missing("org")) return reject(lines.value(QStringLiteral("org")), QStringLiteral("请填写发文单位。"));
            if (missing("stem")) return reject(lines.value(QStringLiteral("stem")), QStringLiteral("请填写编号前缀。"));
        }
        // A draft can be incomplete, but its format requires a valid date and
        // optional 1–3 digit sequence. Catch these before the file chooser.
        const auto date = value.value(QStringLiteral("date")).toString();
        const auto parsed = QDate::fromString(date, Qt::ISODate);
        const auto seq = value.value(QStringLiteral("seq")).toString();
        if (!parsed.isValid() || parsed.year() < 1900 || parsed.toString(Qt::ISODate) != date)
            return reject(lines.value(QStringLiteral("date")), QStringLiteral("请填写有效发文日期，例如 2026-01-08。"));
        if (seq.size() > 3 || std::any_of(seq.cbegin(), seq.cend(), [](QChar c) {
                return c < QLatin1Char('0') || c > QLatin1Char('9');
            })) return reject(lines.value(QStringLiteral("seq")), QStringLiteral("流水号限 1 至 3 位数字，也可留空。"));
        // Both file formats use the same UTF-16 limits. Keep pasted text
        // intact so the user can correct it before choosing a destination.
        for (const auto &spec : LetterDraftFile::detail::schema) {
            const auto key = QString::fromLatin1(spec.key);
            const auto length = value.value(key).toString().size();
            if (length <= spec.limit) continue;
            auto *field = scroll->widget()->findChild<QWidget *>(key, Qt::FindDirectChildrenOnly);
            if (!field) continue; // File writers still reject unknown fields.
            return reject(field, QStringLiteral("%1最多可填 %2 位，当前 %3 位。部分汉字和表情占两位。请缩短后重试。")
                          .arg(field->accessibleName()).arg(spec.limit).arg(length));
        }
        return true;
    }
    bool write(Operation kind) {
        const bool word = kind == Operation::Word;
        const auto value = fields();
        if (!validForWrite(value, word)) return false;
        auto path = choose(kind);
        if (!localPath(path) || composing() || fields() != value) return false;
        const auto suffix = word ? QStringLiteral(".docx") : QStringLiteral(".laletter");
        if (path.endsWith(suffix, Qt::CaseInsensitive)) path.chop(suffix.size());
        path += suffix;
        QString error;
        const bool ok = word ? LetterDocx::saveNew(path, value, error)
                             : LetterDraftFile::saveNew(path, value, error);
        if (!ok) {
            report(error.isEmpty() ? QStringLiteral("未能写入文件，请检查路径并使用新文件名。") : error);
            return false;
        }
        if (!word) {
            saved = value;
            currentPath = path;
            body->document()->setModified(false);
            attachment->document()->setModified(false);
            fileName = QFileInfo(path).fileName();
        }
        updatePreview();
        if (word) {
            const auto state = fields() != saved ? QStringLiteral("  ·  草稿仍未保存") : QString();
            status->setText(QStringLiteral("已导出 Word  ·  ") + QFileInfo(path).fileName() + state);
        }
        return true;
    }
    bool submit(Operation kind) {
        if (!ready()) return false;
        QScopedValueRollback<bool> lock(busy, true);
        return write(kind);
    }
    bool mayLeave() {
        if (composing()) return false;
        const auto pending = fields();
        if (pending == saved) return true;
        const auto answer = ask();
        if (composing() || fields() != pending) return false;
        return answer == QMessageBox::Discard ||
               (answer == QMessageBox::Save && write(Operation::Save) && fields() == saved);
    }
    bool readChecked(const QString &path, QJsonObject &next, QString &error) const {
        if (!accepts(path) || !LetterDraftFile::load(path, next, error)) {
            if (error.isEmpty()) error = QStringLiteral("请选择有效的 .laletter 联系函草稿。");
            return false;
        }
        // Do not silently truncate a valid future file in a single-line editor.
        for (auto it = lines.cbegin(); it != lines.cend(); ++it) {
            const auto text = next.value(it.key()).toString();
            if (text.size() > it.value()->maxLength() || text.contains(QLatin1Char('\n')) ||
                text.contains(QLatin1Char('\r')) || text.contains(QChar::ParagraphSeparator) ||
                text.contains(QChar::LineSeparator)) {
                error = QStringLiteral("草稿中有当前版本无法完整显示的单行字段。");
                return false;
            }
        }
        return true;
    }
    bool changeDraft(bool opening, QString path = {}) {
        if (!ready()) return false;
        QScopedValueRollback<bool> lock(busy, true);
        auto next = blank();
        if (opening) {
            if (path.isEmpty()) path = choose(Operation::Open);
            if (path.isEmpty() || composing()) return false;
            QString error;
            // Opening a plain draft must not ask to discard this letter.
            if (canOpen(path) && !accepts(path)) {
                if (openText(path, error)) return true;
                if (!error.isEmpty()) report(error);
                return false;
            }
            if (!readChecked(path, next, error)) { report(error); return false; }
            // Re-read before comparing: the file may have been replaced externally.
            if (currentPath == path && next == saved && fields() == saved) return true;
        }
        if (!mayLeave()) return false;
        restore(next, path);
        return true;
    }
};

void launch(const QString &path = {});

// Offscreen only, under main's isolated --self-test root. Use the production
// window, form, preview and file layers. Only the modal choices are replaced.
class Check final : public Window {
    QMimeData sample;
    int reads = 0;
    bool moveDuringRead = false;
    const QMimeData *clipboardSource() override {
        ++reads;
        if (moveDuringRead) body->moveCursor(QTextCursor::Start);
        return &sample;
    }
    QString target;
    int errors = 0, prompts = 0, choices = 0;
    QMessageBox::StandardButton answer = QMessageBox::Cancel;
    QString choose(Operation) override { ++choices; return target; }
    void report(const QString &error) override {
        ++errors;
        std::fprintf(stderr, "letter check dialog: %s\n", qPrintable(error));
    }
    QMessageBox::StandardButton ask() override { ++prompts; return answer; }
public:
    inline static QString routed;
    Check() : Window([](const QString &path, QString &) {
        routed = path;
        return path.endsWith(QStringLiteral("/普通 #1.ladraft"));
    }) { routed.clear(); }

    int run(const QString &root) {
#define CHECK_LETTER(ok) do { if (!(ok)) { std::fprintf(stderr, "letter form failed at %d\n", __LINE__); return 1; } } while (false)
        CHECK_LETTER(!isVisible() && fields() == blank() && lines.size() == 10);
        // Deliver the key directly as on an X11 single-line shortcut override.
        auto *subject = lines.value(QStringLiteral("subject"));
        QKeyEvent invoke(QEvent::KeyPress, Qt::Key_E, Qt::ControlModifier);
        QCoreApplication::sendEvent(subject, &invoke);
        CHECK_LETTER(invoke.isAccepted() && choices == 0 && errors == 1 && fields() == saved);
        QKeyEvent held(QEvent::KeyPress, Qt::Key_E, Qt::ControlModifier, QString(), true);
        QCoreApplication::sendEvent(subject, &held);
        CHECK_LETTER(choices == 0 && errors == 1 && fields() == saved);
        std::puts("DTK6 blank letter Ctrl+E from subject blocked once before chooser OK");
        lines.value(QStringLiteral("subject"))->setText(QStringLiteral("合成联测 A&B <西区>"));
        lines.value(QStringLiteral("to"))->setText(QStringLiteral("模拟收文组"));
        lines.value(QStringLiteral("org"))->setText(QStringLiteral("模拟发文组"));
        lines.value(QStringLiteral("seq"))->setText(QStringLiteral("007"));
        lines.value(QStringLiteral("date"))->setText(QStringLiteral("2024-02-29"));
        level->setCurrentIndex(1);
        body->insertPlainText(QStringLiteral("第一段。\n第二段。"));
        attachment->insertPlainText(QStringLiteral("附表一\n附表二"));
        const auto first = fields();
        CHECK_LETTER(first.size() == 13 && !changeDraft(false) && prompts == 1 && fields() == first);
        const auto original = root + QStringLiteral("/联系函 甲.laletter");
        target = original;
        CHECK_LETTER(submit(Operation::Save) && fields() == saved && saved == first);
        body->moveCursor(QTextCursor::End);
        body->insertPlainText(QStringLiteral("续办。"));
        const auto revised = fields();
        CHECK_LETTER(!submit(Operation::Save) && errors == 2 && fields() == revised && saved == first);
        target.clear();
        CHECK_LETTER(!submit(Operation::Word) && fields() == revised && saved == first);
        target = root + QStringLiteral("/联系函 样本.docx");
        CHECK_LETTER(submit(Operation::Word) && QFileInfo(target).size() > 0);
        CHECK_LETTER(saved == first && fields() == revised && !mayLeave());
        CHECK_LETTER(!submit(Operation::Word) && errors == 3 && fields() == revised);
        // A theme switch while edits are outstanding must not touch the
        // cursor, the undo checkpoint, the 13 values, or the exported bytes.
        const auto originalPalette = palette();
        auto dark = originalPalette;
        dark.setColor(QPalette::Base, Qt::black);
        dark.setColor(QPalette::Text, Qt::white);
        dark.setColor(QPalette::Accent, Qt::cyan);
        dark.setColor(QPalette::Highlight, Qt::yellow);
        dark.setColor(QPalette::HighlightedText, Qt::yellow);
        dark.setColor(QPalette::Mid, Qt::white);
        dark.setColor(QPalette::Disabled, QPalette::Text, Qt::black);
        body->setFocus();
        body->moveCursor(QTextCursor::Left, QTextCursor::KeepAnchor);
        const auto selection = body->textCursor().selectedText();
        // Render the actual preview viewport at a fixed logical width so a
        // splitter resize or a different scrollbar width cannot mask tinting.
        updatePreview();
        const auto oldSize = preview->size();
        const auto oldMinimum = preview->minimumSize(), oldMaximum = preview->maximumSize();
        preview->setFixedSize(560, 630);
        const auto paper = [this] {
            // Hidden widgets defer their resize. Warm up the viewport before
            // taking the sample. Exclude only the outer gutter and scrollbar.
            QImage warm(preview->size(), QImage::Format_RGB32);
            preview->render(&warm);
            auto *view = preview->viewport();
            if (view->width() < 520 || view->height() < 590) return QImage();
            QImage image(view->size(), QImage::Format_RGB32);
            image.fill(Qt::magenta);
            view->render(&image);
            return image.copy(QRect(20, 20, 490, 560));
        };
        const auto lightPaper = paper();
        int whitePixels = 0, inkPixels = 0;
        for (int y = 0; y < lightPaper.height(); ++y)
            for (int x = 0; x < lightPaper.width(); ++x) {
                const auto rgb = lightPaper.pixel(x, y);
                whitePixels += (rgb == qRgb(255, 255, 255));
                inkPixels += (qGray(rgb) < 128);
            }
        CHECK_LETTER(whitePixels > 200000 && inkPixels > 100);
        const auto savedFont = font();
        const int oldBodyHeight = body->minimumHeight();
        const auto beforeCursor = body->textCursor();
        setPalette(dark);
        const auto colors = body->palette();
        CHECK_LETTER(colors.color(QPalette::Active, QPalette::Highlight) == Qt::yellow);
        CHECK_LETTER(EditorTheme::contrast(colors.color(QPalette::Active, QPalette::HighlightedText),
                                          Qt::yellow) >= 4.5);
        CHECK_LETTER(EditorTheme::contrast(subject->palette().color(QPalette::Disabled, QPalette::Text),
                                          Qt::black) >= 3);
        CHECK_LETTER(EditorTheme::contrast(preview->palette().color(QPalette::Active, QPalette::Mid),
                                          Qt::white) >= 1.4);
        CHECK_LETTER(!selection.isEmpty() && body->textCursor().selectedText() == selection);
        CHECK_LETTER(lightPaper == paper());
        QFont zoom = savedFont;
        zoom.setPixelSize(qMax(32, body->fontMetrics().height() * 2));
        setFont(zoom);
        CHECK_LETTER(body->minimumHeight() > oldBodyHeight && body->textCursor().selectedText() == selection);
        CHECK_LETTER(body->textCursor().position() == beforeCursor.position() &&
                     body->textCursor().anchor() == beforeCursor.anchor());
        CHECK_LETTER(focusWidget() == body && fields() == revised && saved == first);
        setFont(savedFont);
        CHECK_LETTER(body->minimumHeight() == oldBodyHeight && body->textCursor().selectedText() == selection);
        CHECK_LETTER(body->document()->isUndoAvailable() && focusWidget() == body);
        CHECK_LETTER(saved == first && fields() == revised);
        QFile before(target);
        target = root + QStringLiteral("/联系函 换色.docx");
        CHECK_LETTER(submit(Operation::Word));
        QFile after(target);
        CHECK_LETTER(before.open(QIODevice::ReadOnly) && after.open(QIODevice::ReadOnly));
        CHECK_LETTER(before.size() > 0 && before.readAll() == after.readAll());
        setPalette(originalPalette);
        CHECK_LETTER(lightPaper == paper() && selection == body->textCursor().selectedText());
        preview->setMinimumSize(oldMinimum);
        preview->setMaximumSize(oldMaximum);
        preview->resize(oldSize);
        std::printf("DTK6 offscreen palette reversal: paper unchanged ink=%d white=%d; selected text and font restored OK\n",
                    inkPixels, whitePixels);
        CHECK_LETTER(fields() == revised && saved == first);
        body->undo();
        CHECK_LETTER(fields() == first && changeDraft(false));
        CHECK_LETTER(changeDraft(true, original) && fields() == first && saved == first);
        const int count = choices;
        auto *dateInput = lines.value(QStringLiteral("date"));
        reveal(dateInput);
        switchPane->trigger();
        CHECK_LETTER(reading());
        switchPane->trigger();
        CHECK_LETTER(focusWidget() == dateInput && fields() == first);
        switchPane->trigger();
        toggle->setChecked(false);
        CHECK_LETTER(preview->isHidden() && focusWidget() == dateInput && fields() == first);
        toggle->setChecked(true);
        reveal(subject);
        CHECK_LETTER(focusWidget() == subject && scroll->verticalScrollBar()->value() == 0);
        CHECK_LETTER(tools.size() == 5 && !exportWord->icon().isNull());
        for (const auto &tool : tools)
            CHECK_LETTER(!tool.button->accessibleName().isEmpty() && tool.button->focusPolicy() == Qt::TabFocus &&
                         tool.button->testAttribute(Qt::WA_Hover) && !tool.button->accessibleDescription().isEmpty());
        exportWord->setEnabled(false);
        CHECK_LETTER(!tools.last().button->isEnabled());
        exportWord->setEnabled(true);
        CHECK_LETTER(tools.last().button->isEnabled() && fields() == first);
        const auto originalSize = size();
        resize(440, 660);
        updateLayout();
        CHECK_LETTER(panes->orientation() == Qt::Vertical && !exportWord->iconText().isEmpty());
        CHECK_LETTER(tools.last().button->toolButtonStyle() != Qt::ToolButtonIconOnly);
        const auto initialFont = font();
        QFont larger = initialFont;
        larger.setPixelSize(32);
        setFont(larger);
        CHECK_LETTER(body->minimumHeight() >= 7 * body->fontMetrics().lineSpacing());
        CHECK_LETTER(attachment->minimumHeight() >= 3 * attachment->fontMetrics().lineSpacing());
        CHECK_LETTER(attachment->maximumHeight() == 5 * attachment->fontMetrics().lineSpacing()+16);
        CHECK_LETTER(focusWidget() == subject && !exportWord->iconText().isEmpty());
        reveal(dateInput);
        const auto originalCursor = body->textCursor();
        finder->begin();
        auto *dateQuery = finder->findChild<QLineEdit *>();
        CHECK_LETTER(dateQuery && !finder->isHidden());
        dateQuery->setText(QStringLiteral("第二段"));
        finder->step(false);
        CHECK_LETTER(body->textCursor().selectedText() == QStringLiteral("第二段"));
        finder->finish(false);
        CHECK_LETTER(focusWidget() == dateInput && finder->isHidden() && fields() == first &&
                     body->textCursor().anchor() == originalCursor.anchor() &&
                     body->textCursor().position() == originalCursor.position());
        reveal(subject);
        setFont(initialFont);
        QEvent changedPalette(QEvent::ApplicationPaletteChange);
        QCoreApplication::sendEvent(this, &changedPalette);
        resize(originalSize);
        updateLayout();
        CHECK_LETTER(fields() == first && first == saved && choices == count);
        body->setFocus();
        QInputMethodEvent pending(QStringLiteral("zhong"), {});
        QCoreApplication::sendEvent(body, &pending);
        setPalette(dark);
        setPalette(originalPalette);
        CHECK_LETTER(composing() && fields() == first && focusWidget() == body);
        switchPane->trigger();
        CHECK_LETTER(focusWidget() == body);
        finder->begin();
        CHECK_LETTER(finder->isHidden() && body->composing());
        CHECK_LETTER(composing() && !submit(Operation::Word) && !changeDraft(false) && choices == count);
        QInputMethodEvent cancel;
        QCoreApplication::sendEvent(body, &cancel);
        CHECK_LETTER(!composing() && fields() == first && !isVisible());
        auto *bar = preview->verticalScrollBar();
        bar->setValue(bar->maximum());
        CHECK_LETTER(changeDraft(false) && bar->value() == 0);
        auto *dateField = lines.value(QStringLiteral("date"));
        dateField->setText(QStringLiteral("2025-02-29"));
        CHECK_LETTER(!submit(Operation::Save) && choices == count && focusWidget() == dateField);
        dateField->setText(QStringLiteral("2024-02-29"));
        auto *seqField = lines.value(QStringLiteral("seq"));
        seqField->setText(QStringLiteral("0A7"));
        CHECK_LETTER(!submit(Operation::Save) && choices == count && focusWidget() == seqField);
        CHECK_LETTER(seqField->text() == QStringLiteral("0A7") && errors == 5);
        restore(first, original);
        auto *recipient = lines.value(QStringLiteral("to"));
        const QString tooLong(91, QChar(u'示'));
        recipient->setText(tooLong);
        for (const auto op : {Operation::Save, Operation::Word}) {
            body->setFocus();
            CHECK_LETTER(!submit(op) && choices == count && focusWidget() == recipient);
            CHECK_LETTER(recipient->text() == tooLong && saved == first);
        }
        CHECK_LETTER(errors == 7);
        recipient->setText(tooLong.left(90));
        CHECK_LETTER(validForWrite(fields(), false) && validForWrite(fields(), true));
        CHECK_LETTER(choices == count && errors == 7);
        const auto unfinished = fields();
        QMimeData mime;
        const auto local = QUrl::fromLocalFile(original);
        const auto drop = [this, &mime](Qt::DropActions modes) {
            QDropEvent event(QPointF(5, 5), modes, &mime, Qt::LeftButton, Qt::NoModifier);
            dropEvent(&event);
            return event.isAccepted() && event.dropAction() == Qt::CopyAction;
        };
        const int requests = prompts;
        mime.setUrls({local, local});
        CHECK_LETTER(!drop(Qt::CopyAction));
        mime.setUrls({QUrl(QStringLiteral("file://remote/other.laletter"))});
        CHECK_LETTER(!drop(Qt::CopyAction));
        mime.setUrls({local});
        CHECK_LETTER(!drop(Qt::MoveAction) && prompts == requests);
        QInputMethodEvent preedit(QStringLiteral("zhong"), {});
        QCoreApplication::sendEvent(recipient, &preedit);
        CHECK_LETTER(composing() && !drop(Qt::CopyAction) && prompts == requests && fields() == unfinished);
        QInputMethodEvent clear;
        QCoreApplication::sendEvent(recipient, &clear);
        CHECK_LETTER(!composing() && fields() == unfinished);
        answer = QMessageBox::Cancel;
        CHECK_LETTER(!drop(Qt::CopyAction) && prompts == requests+1 && fields() == unfinished);
        answer = QMessageBox::Discard;
        CHECK_LETTER(drop(Qt::CopyAction | Qt::MoveAction) && fields() == first && saved == first);
        std::puts("DTK6 local letter drop, cancellation and reload OK");
        QAction *plain = nullptr;
        for (auto *command : actions()) {
            if (command->shortcut() == QKeySequence(QStringLiteral("Ctrl+Shift+V"))) {
                CHECK_LETTER(!plain);
                plain = command;
            }
        }
        CHECK_LETTER(plain && titlebar()->menu()->actions().contains(plain) && reads == 0);
        sample.setHtml(QStringLiteral("<b>不得插入格式</b>"));
        sample.setText(QStringLiteral("追加\n合成行"));
        reveal(subject);
        plain->trigger();
        switchPane->trigger();
        CHECK_LETTER(reading());
        plain->trigger();
        switchPane->trigger();
        CHECK_LETTER(!reads && fields() == first && focusWidget() == subject);
        for (auto *edit : {body, attachment}) {
            reveal(edit);
            edit->selectAll();
            const auto old = edit->textCursor().selectedText();
            edit->setReadOnly(true);
            const int initialReads = reads;
            plain->trigger();
            edit->setReadOnly(false);
            QInputMethodEvent marked(QStringLiteral("xiu"), {});
            QCoreApplication::sendEvent(edit, &marked);
            CHECK_LETTER(edit->composing());
            plain->trigger();
            CHECK_LETTER(edit->composing() && reads == initialReads);
            QInputMethodEvent cancelled;
            QCoreApplication::sendEvent(edit, &cancelled);
            CHECK_LETTER(edit->textCursor().selectedText() == old && fields() == first);
            plain->trigger();
            auto expected = first;
            expected[edit->objectName()] = sample.text();
            CHECK_LETTER(reads == initialReads+1 && fields() == expected && saved == first);
            edit->undo();
            CHECK_LETTER(fields() == first && edit->document()->isRedoAvailable());
            edit->redo();
            CHECK_LETTER(fields() == expected && focusWidget() == edit);
            edit->undo();
            CHECK_LETTER(fields() == first);
        }
        reveal(body);
        body->moveCursor(QTextCursor::Start);
        finder->begin();
        auto *query = finder->findChild<QLineEdit *>();
        CHECK_LETTER(query && !finder->isHidden());
        query->setText(QStringLiteral("段"));
        finder->step(false);
        const auto firstHit = body->textCursor().selectionStart();
        CHECK_LETTER(body->textCursor().selectedText() == QStringLiteral("段") && firstHit == 2);
        finder->step(true);
        CHECK_LETTER(body->textCursor().selectionStart() == 7);
        finder->step(false);
        CHECK_LETTER(body->textCursor().selectionStart() == firstHit);
        finder->finish(true);
        CHECK_LETTER(finder->isHidden() && focusWidget() == body && fields() == first &&
                     saved == first && body->document()->isRedoAvailable());
        std::puts("DTK6 letter find forward/back wrap, jump and redo preserved OK");
        body->moveCursor(QTextCursor::End);
        moveDuringRead = true;
        plain->trigger();
        moveDuringRead = false;
        CHECK_LETTER(fields() == first && body->textCursor().atStart() && reads == 3);
        std::puts("DTK6 plain paste body + attachment: preview, mixed MIME, IME, delayed read, undo/redo OK");
        for (const auto &spec : LetterDraftFile::detail::schema) {
            auto *field = scroll->widget()->findChild<QWidget *>(QString::fromLatin1(spec.key), Qt::FindDirectChildrenOnly);
            CHECK_LETTER(field && !field->accessibleName().isEmpty());
            bool linked = false;
            for (auto *label : scroll->widget()->findChildren<QLabel *>())
                if (label->buddy() == field) linked = true;
            CHECK_LETTER(linked);
        }
        CHECK_LETTER(!subject->accessibleDescription().isEmpty() && !preview->accessibleDescription().isEmpty());
        body->moveCursor(QTextCursor::End);
        body->insertPlainText(QStringLiteral("末"));
        body->undo();
        body->selectAll();
        const auto keptSelection = body->textCursor().selectedText();
        CHECK_LETTER(!keptSelection.isEmpty() && body->document()->isRedoAvailable());
        CHECK_LETTER(changeDraft(true, original) && body->textCursor().selectedText() == keptSelection);
        CHECK_LETTER(body->document()->isRedoAvailable());
        body->moveCursor(QTextCursor::End);
        body->insertPlainText(QStringLiteral("待"));
        body->moveCursor(QTextCursor::Left, QTextCursor::KeepAnchor);
        const auto pendingLetter = fields();
        const int beforeRoute = prompts;
        target.clear();
        CHECK_LETTER(!changeDraft(true) && fields() == pendingLetter);
        const auto ordinary = root + QStringLiteral("/普通 #1.ladraft");
        mime.setUrls({QUrl::fromLocalFile(ordinary)});
        CHECK_LETTER(!drop(Qt::MoveAction) && routed.isEmpty());
        QInputMethodEvent pendingText(QStringLiteral("dai"), {});
        QCoreApplication::sendEvent(body, &pendingText);
        CHECK_LETTER(composing() && !drop(Qt::CopyAction) && routed.isEmpty());
        QInputMethodEvent cancelled;
        QCoreApplication::sendEvent(body, &cancelled);
        CHECK_LETTER(!composing() && fields() == pendingLetter);
        body->moveCursor(QTextCursor::End);
        body->moveCursor(QTextCursor::Left, QTextCursor::KeepAnchor);
        CHECK_LETTER(drop(Qt::CopyAction) && routed == ordinary && prompts == beforeRoute);
        CHECK_LETTER(fields() == pendingLetter && body->textCursor().selectedText() == QStringLiteral("待"));
        body->undo();
        CHECK_LETTER(fields() == first && saved == first);
        std::puts("DTK6 letter labels, same-file selection, plain draft dispatch, preedit and undo OK");
        std::puts("DTK6 long recipient kept, focused and corrected before chooser OK");
        std::puts("DTK6 letter reset and draft validation before chooser OK");
        std::puts("DTK6 toolbar, return to field, caption and preedit protection OK");
        std::puts("DTK6 letter palette, larger font, selection, preedit and identical Word bytes OK");
        std::puts("DTK6 letter form OK: 13 fields, draft, Word, no overwrite, cancel, undo, IME");
#undef CHECK_LETTER
        return 0;
    }
};

inline int selfTest(const QString &root) {
    if (root.isEmpty() || QGuiApplication::platformName() != QStringLiteral("offscreen")) return 2;
    Check check;
    return check.run(root);
}

} // namespace ContactLetter
