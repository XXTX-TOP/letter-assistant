#pragma once

#include "body-editor.h"
#include <QtGui/QTextDocument>
#include <QtWidgets/QLabel>
#include <QtWidgets/QLineEdit>
#include <QtWidgets/QVBoxLayout>

// Plain-text draft view. Never share the edit document: its layout carries
// the input method's preedit, cursor and undo stack.
class LetterBodyPreview : public QWidget {
public:
    explicit LetterBodyPreview(QLineEdit *title, LetterBodyEditor *body, QWidget *parent = nullptr)
        : QWidget(parent), heading_(new QLabel(this)), paper_(new QPlainTextEdit(this))
    {
        auto *column = new QVBoxLayout(this);
        column->setContentsMargins(0, 0, 0, 0);
        column->addWidget(new QLabel(QStringLiteral("实时预览"), this));
        heading_->setAccessibleDescription(QStringLiteral("标题预览"));
        heading_->setTextFormat(Qt::PlainText);
        heading_->setAlignment(Qt::AlignCenter);
        heading_->setWordWrap(true);
        auto font = heading_->font();
        font.setBold(true);
        heading_->setFont(font);
        column->addWidget(heading_);
        paper_->setAccessibleName(QStringLiteral("正文预览"));
        paper_->setAccessibleDescription(QStringLiteral("只读，按 F6 返回标题，按 Shift+F6 返回正文"));
        setFocusProxy(paper_);
        paper_->setReadOnly(true);
        paper_->setAcceptDrops(false);
        paper_->setUndoRedoEnabled(false);
        column->addWidget(paper_, 1);

        heading_->setText(title->text());
        connect(title, &QLineEdit::textChanged, heading_, &QLabel::setText);
        auto *source = body->document();
        paper_->setPlainText(source->toRawText());
        // Mirror committed ranges, including commits followed immediately by
        // new preedit. Neither the text layout nor the IME buffer is copied.
        connect(source, &QTextDocument::contentsChange, this,
                [this, source](int start, int removed, int added) {
            auto *target = paper_->document();
            const int length = source->characterCount() - 1;
            const int previous = target->characterCount() - 1;
            // Reset/loads may count the document's final paragraph marker.
            if (start < 0 || removed > previous - start || added > length - start ||
                previous - removed + added != length) {
                paper_->setPlainText(source->toRawText());
                return;
            }
            QTextCursor from(source), to(target);
            from.setPosition(start);
            from.setPosition(start + added, QTextCursor::KeepAnchor);
            to.setPosition(start);
            to.setPosition(start + removed, QTextCursor::KeepAnchor);
            const auto text = from.selectedText();
            if (removed != added || to.selectedText() != text)
                to.insertText(text);
        });
    }

    QString previewTitle() const { return heading_->text(); }
    QString previewBody() const
    {
        auto raw = paper_->document()->toRawText();
        raw.replace(QChar::ParagraphSeparator, QChar('\n'));
        return raw;
    }

private:
    QLabel *heading_;
    QPlainTextEdit *paper_;
};
