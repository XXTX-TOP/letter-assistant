#pragma once

#include "body-preview.h"
#include <QtCore/QCoreApplication>
#include <QtCore/QUrl>
#include <QtGui/QKeyEvent>
#include <QtGui/QKeySequence>
#include <cstdio>

// Run on the actual window's widgets only, after the synthetic file checks.
inline bool checkBodyPreview(LetterBodyEditor *body, QLineEdit *title, LetterBodyPreview *preview)
{
#define CHECK_BODY_VIEW(condition) do { if (!(condition)) { \
    std::fprintf(stderr, "DTK6 body integration failed at line %d\n", __LINE__); return false; \
} } while (false)
    CHECK_BODY_VIEW(body && title && preview);
    const auto *paper = preview->findChild<QPlainTextEdit *>();
    CHECK_BODY_VIEW(paper && paper->isReadOnly() && paper->document() != body->document());
    const auto matches = [&](const QString &text) {
        auto raw = body->document()->toRawText();
        raw.replace(QChar::ParagraphSeparator, QChar('\n'));
        return text == raw && text == preview->previewBody() && title->text() == preview->previewTitle();
    };
    const auto ime = [body](QString pending, QString commit = {}) {
        QInputMethodEvent event(pending, {});
        event.setCommitString(commit);
        QCoreApplication::sendEvent(body, &event);
    };
    title->setText(QStringLiteral("<合成标题>"));
    body->setPlainText(QStringLiteral("甲乙"));
    auto cursor = body->textCursor();
    cursor.setPosition(1);
    body->setTextCursor(cursor);
    ime(QStringLiteral("zhong"));
    CHECK_BODY_VIEW(body->composing() && matches(QStringLiteral("甲乙")));
    ime(QStringLiteral("wen"), QStringLiteral("中"));
    CHECK_BODY_VIEW(body->composing() && matches(QStringLiteral("甲中乙")));
    ime({}, QStringLiteral("文"));
    CHECK_BODY_VIEW(!body->composing() && matches(QStringLiteral("甲中文乙")));
    CHECK_BODY_VIEW(body->textCursor().position() == 3);

    ime(QStringLiteral("pin"));
    const auto undo = QKeySequence(QKeySequence::Undo)[0];
    QKeyEvent key(QEvent::KeyPress, undo.key(), undo.keyboardModifiers());
    QCoreApplication::sendEvent(body, &key);
    CHECK_BODY_VIEW(!body->composing() && matches(QStringLiteral("甲中乙")));
    body->redo();
    CHECK_BODY_VIEW(matches(QStringLiteral("甲中文乙")));

    cursor = body->textCursor();
    cursor.setPosition(3);
    cursor.setPosition(1, QTextCursor::KeepAnchor);
    body->setTextCursor(cursor);
    ime(QStringLiteral("xin"));
    ime({});
    CHECK_BODY_VIEW(!body->composing() && matches(QStringLiteral("甲中文乙")));
    CHECK_BODY_VIEW(body->textCursor().anchor() == 3 && body->textCursor().position() == 1);

    // Exercise the real protected paste hook without touching the clipboard.
    struct PasteAccess : LetterBodyEditor {
        static void send(LetterBodyEditor *editor, const QMimeData &data)
        {
            const auto insert = &PasteAccess::insertFromMimeData;
            (editor->*insert)(&data);
        }
    };
    QMimeData rich, file, plain;
    rich.setHtml(QStringLiteral("<b>禁止插入</b>"));
    rich.setText(QStringLiteral("备用文本"));
    file.setUrls({QUrl(QStringLiteral("file:///synthetic.txt"))});
    file.setText(QStringLiteral("备用文本"));
    for (auto *item : {&rich, &file}) {
        PasteAccess::send(body, *item);
        CHECK_BODY_VIEW(matches(QStringLiteral("甲中文乙")) && body->textCursor().hasSelection());
    }
    const auto pasted = QStringLiteral("第一段\u00a0正文\n第二段\u2028续行");
    plain.setText(pasted);
    PasteAccess::send(body, plain);
    CHECK_BODY_VIEW(matches(QStringLiteral("甲") + pasted + QStringLiteral("乙")));
    body->undo();
    CHECK_BODY_VIEW(matches(QStringLiteral("甲中文乙")));
    body->redo();
    CHECK_BODY_VIEW(matches(QStringLiteral("甲") + pasted + QStringLiteral("乙")));
    body->setPlainText(QStringLiteral("换稿"));
    CHECK_BODY_VIEW(matches(QStringLiteral("换稿")) && !body->document()->isUndoAvailable());
#undef CHECK_BODY_VIEW
    std::puts("DTK6 body integration OK");
    return true;
}
