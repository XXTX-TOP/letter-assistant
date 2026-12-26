// Single Qt6Widgets target. Synthetic events only, no window or clipboard.
#include "../../packaging/linux/dtk/editor/body-editor.h"
#include <QtCore/QUrl>
#include <QtGui/QKeyEvent>
#include <QtGui/QKeySequence>
#include <QtWidgets/QApplication>
#include <cstdio>

class TestBody : public LetterBodyEditor {
public:
    using LetterBodyEditor::canInsertFromMimeData;
    using LetterBodyEditor::insertFromMimeData;
    void ime(QString preedit, QString commit = {}, int start = 0, int length = 0)
    {
        QInputMethodEvent event(preedit, {});
        event.setCommitString(commit, start, length);
        QApplication::sendEvent(this, &event);
    }
    void range(int anchor, int position)
    {
        auto cursor = textCursor();
        cursor.setPosition(anchor);
        cursor.setPosition(position, QTextCursor::KeepAnchor);
        setTextCursor(cursor);
    }
    QString mark() const { return textCursor().block().layout()->preeditAreaText(); }
};

#define CHECK(expr) do { if (!(expr)) { std::fprintf(stderr, "line %d: %s\n", __LINE__, #expr); return 1; } } while (false)

int main(int argc, char **argv)
{
    qputenv("QT_QPA_PLATFORM", "offscreen");
    qputenv("QT_IM_MODULE", "none");
    QApplication app(argc, argv);
    CHECK(app.platformName() == QStringLiteral("offscreen"));
    TestBody edit;
    QString last;
    QObject::connect(&edit, &QPlainTextEdit::textChanged, &edit, [&] {
        if (!edit.composing())
            last = edit.toPlainText();
    });

    edit.ime("zhong");
    CHECK(edit.composing() && edit.toPlainText().isEmpty() && !edit.document()->isUndoAvailable());
    edit.ime("wen", "中");
    CHECK(edit.composing() && edit.toPlainText() == "中");
    edit.ime({}, "文");
    CHECK(!edit.composing() && last == "中文" && edit.textCursor().position() == 2);
    edit.ime({}, "字", -1, 1);
    CHECK(last == "中字");
    edit.undo();
    CHECK(last == "中文");
    edit.redo();
    CHECK(last == "中字");

    edit.ime("pin");
    edit.undo();
    CHECK(!edit.composing() && edit.mark().isEmpty() && last == "中文");
    edit.ime({});
    edit.redo();
    CHECK(last == "中字" && edit.mark().isEmpty());
    edit.ime("ci");
    const auto undoKey = QKeySequence(QKeySequence::Undo)[0];
    QKeyEvent key(QEvent::KeyPress, undoKey.key(), undoKey.keyboardModifiers());
    QApplication::sendEvent(&edit, &key);
    CHECK(!edit.composing() && edit.mark().isEmpty() && last == "中文");
    edit.redo();
    CHECK(last == "中字");
    edit.ime("huan");
    edit.setPlainText("换稿");
    CHECK(!edit.composing() && edit.mark().isEmpty() && last == "换稿");

    edit.setPlainText("甲旧稿乙");
    edit.range(3, 1);
    edit.ime("x");
    edit.ime("xin");
    CHECK(edit.composing() && edit.toPlainText() == "甲旧稿乙");
    edit.ime({});
    CHECK(!edit.composing() && edit.toPlainText() == "甲旧稿乙");
    CHECK(edit.textCursor().anchor() == 3 && edit.textCursor().position() == 1);
    CHECK(!edit.document()->isUndoAvailable());
    edit.ime("xin");
    QFocusEvent blur(QEvent::FocusOut);
    QApplication::sendEvent(&edit, &blur);
    CHECK(!edit.composing() && edit.mark().isEmpty());
    CHECK(edit.textCursor().anchor() == 3 && edit.textCursor().position() == 1);
    CHECK(!edit.document()->isUndoAvailable());
    edit.ime("xin");
    edit.ime({}, "新");
    CHECK(last == "甲新乙" && edit.textCursor().position() == 2);
    edit.undo();
    CHECK(last == "甲旧稿乙");
    edit.redo();
    CHECK(last == "甲新乙");

    edit.range(1, 2);
    QMimeData html, file, plain;
    html.setHtml("<b>html</b>");
    html.setText("fallback");
    file.setUrls({QUrl(QStringLiteral("file:///synthetic.txt"))});
    file.setText("fallback");
    for (auto *item : {&html, &file}) {
        CHECK(!edit.canInsertFromMimeData(item));
        edit.insertFromMimeData(item);
        CHECK(edit.toPlainText() == "甲新乙" && edit.textCursor().selectedText() == "新");
    }
    plain.setText("正文\n第二行");
    edit.ime("zi");
    CHECK(!edit.canInsertFromMimeData(&plain));
    edit.insertFromMimeData(&plain);
    CHECK(edit.composing() && edit.toPlainText() == "甲新乙");
    edit.ime({});
    CHECK(edit.canInsertFromMimeData(&plain));
    edit.insertFromMimeData(&plain);
    CHECK(last == "甲正文\n第二行乙" && edit.textCursor().position() == 7);
    edit.undo();
    CHECK(last == "甲新乙");
    edit.setReadOnly(true);
    edit.ime("zi");
    edit.ime({}, "字");
    edit.insertFromMimeData(&plain);
    CHECK(!edit.composing() && edit.toPlainText() == "甲新乙");
    CHECK(!edit.isVisible());
    std::printf("PASS Qt %s offscreen: IME commit/cancel, replacement, selection, history and MIME\n", qVersion());
}
