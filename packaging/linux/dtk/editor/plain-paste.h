#pragma once
#include "body-editor.h"
#include <QAction>
#include <QMenu>
#include <QPointer>
#include <QTextDocument>

// Ctrl+Shift+V is an explicit request for the text representation. Leave
// ordinary paste, the native context menu and the read-only preview alone.
namespace PlainPaste {
enum class Result { Inserted, NoText, Cancelled };

inline bool accepts(const QWidget *window, const LetterBodyEditor *field) {
    return field && window->focusWidget() == field && field->isEnabled()
           && !field->isReadOnly() && !field->composing();
}

inline QString textOnly(const QMimeData *source) {
    // Some providers supply both HTML and plain text. Never interpret the
    // markup, extract file names, or paste alternate text from an image.
    const QPointer<const QMimeData> data(source);
    if (!data || !data->hasFormat(QStringLiteral("text/plain"))) return {};
    if (!data || data->hasUrls() || !data || data->hasImage() || !data) return {};
    const auto text = data->text();
    return text.isValidUtf16() && !text.contains(QChar::Null) ? text : QString();
}

template<class Read>
Result insert(QWidget *window, LetterBodyEditor *field, Read read) {
    if (!accepts(window, field)) return Result::Cancelled;
    // A Wayland clipboard read may dispatch focus and document changes.
    // QTextCursor tracks edits, so freeze integer offsets before requesting data.
    const auto *document = field->document();
    const int revision = document->revision();
    const int position = field->textCursor().position(), anchor = field->textCursor().anchor();
    const bool active = window->isActiveWindow();
    const QString text = textOnly(read());
    if (active && !window->isActiveWindow()) return Result::Cancelled;
    if (!accepts(window, field) || field->document() != document ||
        document->revision() != revision || position != field->textCursor().position() ||
        anchor != field->textCursor().anchor()) return Result::Cancelled;
    if (text.isEmpty()) return Result::NoText;
    auto cursor = field->textCursor();
    cursor.beginEditBlock();
    cursor.insertText(text);
    cursor.endEditBlock();
    field->setTextCursor(cursor);
    field->ensureCursorVisible();
    return Result::Inserted;
}

// No clipboard access on focus, opening the menu, or cancelling it.
template<class Available>
QAction *add(QWidget *window, QMenu *menu, const QString &caption, Available available) {
    auto *action = menu->addAction(caption);
    action->setShortcut(QKeySequence(Qt::CTRL | Qt::SHIFT | Qt::Key_V));
    action->setAutoRepeat(false);
    window->addAction(action);
    QObject::connect(menu, &QMenu::aboutToShow, window,
                     [action, available] { action->setEnabled(available()); });
    // Restore shortcut dispatch when the popup closes. Recheck the live
    // target in the command handler, including for keyboard invocation.
    QObject::connect(menu, &QMenu::aboutToHide, window, [action] { action->setEnabled(true); });
    return action;
}
} // namespace PlainPaste
