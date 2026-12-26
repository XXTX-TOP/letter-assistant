#pragma once

#include <QtCore/QMimeData>
#include <QtCore/QScopedValueRollback>
#include <QtGui/QFocusEvent>
#include <QtGui/QInputMethodEvent>
#include <QtGui/QTextBlock>
#include <QtGui/QTextCursor>
#include <QtGui/QTextLayout>
#include <QtWidgets/QPlainTextEdit>

class LetterBodyEditor : public QPlainTextEdit {
public:
    explicit LetterBodyEditor(QWidget *parent = nullptr) : QPlainTextEdit(parent)
    {
        setAcceptDrops(false);
        // Undo/redo, a new draft or a cursor move may end a composition
        // without a matching empty IME event. Keep the native key bindings.
        const auto changed = [this] {
            if (!receiving_ && !marked_.isNull())
                discardMark();
        };
        connect(this, &QPlainTextEdit::textChanged, this, changed);
        connect(this, &QPlainTextEdit::cursorPositionChanged, this, changed);
    }

    bool composing() const
    {
        return !marked_.isNull() && marked_.document() == document();
    }

protected:
    void inputMethodEvent(QInputMethodEvent *event) override
    {
        if (isReadOnly()) {
            event->ignore();
            return;
        }
        QScopedValueRollback<bool> guard(receiving_, true);
        const bool pending = !event->preeditString().isEmpty();
        const bool replacing = !event->commitString().isEmpty() || event->replacementLength() != 0;
        QTextCursor restore;
        if (pending && !replacing && textCursor().hasSelection()) {
            // Qt otherwise deletes the selection on the first preedit,
            // leaving a separate deletion in undo history even on cancel.
            selected_ = textCursor();
            QTextCursor start = selected_;
            start.setPosition(start.selectionStart());
            setTextCursor(start);
        } else if (!selected_.isNull() && (replacing || !pending)) {
            if (selected_.document() == document()) {
                if (replacing)
                    setTextCursor(selected_);
                else
                    restore = selected_;
            }
            selected_ = {};
        }

        // Synchronous textChanged observers must see the final state. Qt
        // owns replacement offsets, preedit formatting and the undo block.
        marked_ = pending ? textCursor() : QTextCursor();
        QPlainTextEdit::inputMethodEvent(event);
        if (!restore.isNull())
            setTextCursor(restore);
    }

    void focusOutEvent(QFocusEvent *event) override
    {
        QPlainTextEdit::focusOutEvent(event);
        if (composing()) {
            const auto restore = selected_;
            discardMark();
            if (!restore.isNull())
                setTextCursor(restore);
        }
    }

    bool canInsertFromMimeData(const QMimeData *data) const override
    {
        return !isReadOnly() && !composing() && data && data->hasFormat(QStringLiteral("text/plain"))
            && !data->hasHtml() && !data->hasUrls() && !data->hasImage();
    }

    void insertFromMimeData(const QMimeData *data) override
    {
        if (!canInsertFromMimeData(data))
            return;
        const auto text = data->text();
        if (!text.isEmpty())
            insertPlainText(text);
    }

private:
    void discardMark()
    {
        const auto mark = marked_;
        marked_ = {};
        selected_ = {};
        if (mark.document() != document())
            return;
        auto *layout = mark.block().layout();
        if (layout && !layout->preeditAreaText().isEmpty()) {
            layout->setPreeditArea(-1, QString());
            layout->clearFormats();
            viewport()->update();
        }
    }

    QTextCursor marked_;
    QTextCursor selected_;
    bool receiving_ = false;
};
