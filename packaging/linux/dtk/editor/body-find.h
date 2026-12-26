#pragma once

#include "body-editor.h"
#include <DToolButton>
#include <QAction>
#include <QHBoxLayout>
#include <QInputMethodEvent>
#include <QKeyEvent>
#include <QLabel>
#include <QLineEdit>
#include <QMenu>
#include <QPointer>
#include <QScrollBar>
#include <QShortcut>
#include <QTextBlock>
#include <QTextDocument>
#include <QTimer>
#include <functional>
#include <utility>

namespace BodySearch {
// QTextDocument positions are UTF-16 offsets, including paragraph separators.
// Restart at the opposite end at most once. An empty query never selects text.
inline QTextCursor locate(const QTextCursor &initial, const QTextCursor &previous,
                          const QString &needle, bool backwards) {
    if (initial.isNull() || needle.isEmpty()) return {};
    auto *doc = initial.document();
    int start = initial.selectionStart();
    if (!previous.isNull())
        start = backwards ? previous.selectionStart() : previous.selectionEnd();
    QTextDocument::FindFlags flags;
    if (backwards) flags |= QTextDocument::FindBackward;
    const auto found = doc->find(needle, start, flags);
    if (!found.isNull()) return found;
    const int wrap = backwards ? doc->characterCount() - 1 : 0;
    return start == wrap ? QTextCursor() : doc->find(needle, wrap, flags);
}
}

// Input is the same IME-aware line edit used for titles. Search only the
// editor's committed document; never copy the body or rebuild the preview.
template<class Input>
class BodyFind final : public QWidget {
    LetterBodyEditor *body;
    Input *query;
    QLabel *feedback;
    QToolButton *jump;
    QTimer delay;
    QPointer<QWidget> origin;
    QTextCursor initial, match;
    int top = 0;
    std::function<bool()> ready;
    std::function<void()> reveal;
public:
    BodyFind(QWidget *parent, LetterBodyEditor *editor, std::function<bool()> canMove,
             std::function<void()> showBody = {})
        : QWidget(parent), body(editor), ready(std::move(canMove)), reveal(std::move(showBody)) {
        hide();
        setAccessibleName(QStringLiteral("查找正文"));
        auto *row = new QHBoxLayout(this);
        row->setContentsMargins(4, 3, 4, 3);
        row->setSpacing(3);
        query = new Input(this);
        query->setAccessibleName(QStringLiteral("查找正文"));
        query->setPlaceholderText(QStringLiteral("查找正文"));
        query->setAcceptDrops(false);
        query->setSizePolicy(QSizePolicy::Ignored, QSizePolicy::Fixed);
        query->setMinimumWidth(48);
        query->installEventFilter(this);
        row->addWidget(query, 1);
        feedback = new QLabel(this);
        feedback->setObjectName(QStringLiteral("bodyFindResult"));
        feedback->setTextFormat(Qt::PlainText);
        row->addWidget(feedback);
        const auto button = [this, row](QStyle::StandardPixmap icon, const QString &label, auto act) {
            auto *tool = new DTK_WIDGET_NAMESPACE::DToolButton(this);
            tool->setAccessibleName(label);
            tool->setToolTip(label);
            tool->setIcon(style()->standardIcon(icon, nullptr, tool));
            tool->setAutoRaise(true);
            tool->setFocusPolicy(Qt::TabFocus);
            connect(tool, &QToolButton::clicked, this, act);
            row->addWidget(tool);
            return tool;
        };
        button(QStyle::SP_ArrowUp, QStringLiteral("上一个 (Shift+F3)"), [this] { step(true); });
        button(QStyle::SP_ArrowDown, QStringLiteral("下一个 (F3)"), [this] { step(false); });
        jump = button(QStyle::SP_DialogApplyButton, QStringLiteral("定位到正文 (Ctrl+Enter)"),
                      [this] { finish(true); });
        jump->setEnabled(false);
        button(QStyle::SP_TitleBarCloseButton, QStringLiteral("返回原位置 (Esc)"), [this] { finish(false); });
        delay.setInterval(140);
        delay.setSingleShot(true);
        connect(&delay, &QTimer::timeout, this, [this] {
            // Never move the insertion point after the user has tabbed or
            // clicked back into an editor during the debounce interval.
            if (query->hasFocus() && !composing()) step(false);
        });
        connect(query, &QLineEdit::textChanged, this, [this] {
            match = {};
            feedback->clear();
            jump->setEnabled(false);
            if (!isHidden() && !composing()) delay.start();
        });
        // Invalidate stale cursors on edits, undo and setPlainText (including
        // switching to a different draft with the same text).
        connect(body, &QPlainTextEdit::textChanged, this, [this] {
            if (!isHidden()) reset();
        });
        const auto bind = [this](QKeySequence key, auto act) {
            auto *shortcut = new QShortcut(key, this);
            connect(shortcut, &QShortcut::activated, this, act);
        };
        bind(QKeySequence(Qt::Key_F3), [this] { step(false); });
        bind(QKeySequence(Qt::SHIFT | Qt::Key_F3), [this] { step(true); });
        bind(QKeySequence(Qt::Key_Escape), [this] { finish(false); });
    }

    void attach(QWidget *host, QMenu *menu) {
        auto *action = menu->addAction(QStringLiteral("查找正文"));
        action->setShortcut(QKeySequence(Qt::CTRL | Qt::Key_F));
        action->setAutoRepeat(false);
        host->addAction(action);
        connect(action, &QAction::triggered, this, [this] { begin(); });
    }

    bool pending() const { return delay.isActive(); }
    bool composing() const { return query->composing; }

    void begin() {
        if (!ready()) return;
        if (isHidden()) {
            initial = body->textCursor();
            top = body->verticalScrollBar()->value();
            origin = window()->focusWidget();
            show();
            if (initial.hasSelection() && initial.selectionEnd() - initial.selectionStart() <= 128 &&
                initial.blockNumber() == body->document()->findBlock(initial.anchor()).blockNumber())
                query->setText(initial.selectedText());
        }
        query->setFocus(Qt::ShortcutFocusReason);
        query->selectAll();
    }

    void step(bool backwards) {
        delay.stop();
        if (isHidden() || !ready()) return;
        const auto needle = query->text();
        match = BodySearch::locate(initial, match, needle, backwards);
        jump->setEnabled(!match.isNull());
        feedback->setText(match.isNull() && !needle.isEmpty() ? QStringLiteral("未找到") : QString());
        body->setTextCursor(match.isNull() ? initial : match);
        body->ensureCursorVisible();
        if (reveal) reveal();
    }

    void finish(bool stay) {
        if (isHidden() || !ready()) return;
        if (stay && (pending() || match.isNull())) step(false);
        if (stay && match.isNull()) return;
        const auto cursor = stay ? match : initial;
        QWidget *target = stay || !origin || !origin->isVisibleTo(window()) ? body : origin.data();
        reset();
        body->setTextCursor(cursor);
        target->setFocus(Qt::ShortcutFocusReason);
        if (stay) {
            body->ensureCursorVisible();
            if (reveal) reveal();
        } else body->verticalScrollBar()->setValue(top);
    }

private:
    void reset() {
        hide();
        delay.stop();
        query->setText(QString()); // also clear query undo on draft change
        initial = match = {};
        origin.clear();
    }
    bool eventFilter(QObject *object, QEvent *event) override {
        // A focus round trip or a cancelled composition can finish within
        // 140 ms. Checking only the state at timeout would run an old search.
        if (object == query && (event->type() == QEvent::FocusOut ||
            (event->type() == QEvent::InputMethod &&
             !static_cast<QInputMethodEvent *>(event)->preeditString().isEmpty())))
            delay.stop();
        if (object == query && event->type() == QEvent::KeyPress && !composing()) {
            auto *key = static_cast<QKeyEvent *>(event);
            if (key->key() == Qt::Key_Enter || key->key() == Qt::Key_Return) {
                if (key->modifiers() & Qt::ControlModifier) finish(true);
                else step(key->modifiers() & Qt::ShiftModifier);
                return true;
            }
        }
        return QWidget::eventFilter(object, event);
    }
};
