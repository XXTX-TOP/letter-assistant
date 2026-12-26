#pragma once

#include <QtCore/QDate>
#include <QtCore/QJsonObject>
#include <QtCore/QRegularExpression>
#include <QtCore/QtMath>
#include <QtGui/QImage>
#include <QtGui/QPainter>
#include <QtGui/QResizeEvent>
#include <QtGui/QTextLayout>
#include <QtWidgets/QAbstractScrollArea>
#include <QtWidgets/QScrollBar>
#include <algorithm>
#include <memory>
#include <vector>

// legacy/both/standard. Ten Word twips per layout unit, independent of
// monitor DPI and splitter size. Only the painter and scrollbar use zoom.
class LetterPreview final : public QAbstractScrollArea {
public:
    explicit LetterPreview(QWidget *parent = nullptr) : QAbstractScrollArea(parent)
    {
        setAccessibleName(QStringLiteral("工作联系函 A4 预览"));
        setHorizontalScrollBarPolicy(Qt::ScrollBarAlwaysOff);
        setVerticalScrollBarPolicy(Qt::ScrollBarAlwaysOn);
        setFocusPolicy(Qt::StrongFocus);
        setFields({});
    }

    // Pass committed field values only, never the editor's preedit layout.
    void setFields(const QJsonObject &fields)
    {
        if (!pages_.isEmpty() && fields_ == fields)
            return;
        fields_ = fields;
        pages_.clear();
        layouts_.clear();
        nextPage();
        compose();
        fit();
        viewport()->update();
    }

protected:
    void resizeEvent(QResizeEvent *event) override
    {
        QAbstractScrollArea::resizeEvent(event);
        fit();
    }

    void scrollContentsBy(int, int) override { viewport()->update(); }

    void paintEvent(QPaintEvent *) override
    {
        QPainter painter(viewport());
        painter.fillRect(viewport()->rect(), palette().brush(QPalette::Mid));
        const int offset = verticalScrollBar()->value();
        for (int i = offset / stride_; i < pages_.size(); ++i) {
            const int top = gap + i * stride_ - offset;
            if (top >= viewport()->height()) break;
            painter.save();
            painter.translate((viewport()->width() - widthA4 * scale_) / 2, top);
            painter.scale(scale_, scale_);
            painter.fillRect(QRectF(0, 0, widthA4, heightA4), Qt::white);
            painter.setPen(QPen(Qt::black, 1.0));
            if (!i) painter.drawLine(QLineF(left, start, left + widthBody, start));
            for (const auto &cell : pages_[i].cells) painter.drawRect(cell);
            paintText(painter, pages_[i].runs);
            painter.setFont(face(18));
            painter.drawText(QRectF(left, heightA4-78, widthBody, 27), Qt::AlignCenter,
                             QStringLiteral("第 %1 页 共 %2 页").arg(i+1).arg(pages_.size()));
            painter.restore();
        }
    }

private:
    friend struct LetterPreviewCheck;
    static constexpr qreal widthA4 = 1190.6, heightA4 = 1683.8, left = 124.7;
    static constexpr qreal widthBody = widthA4 - 2*left, start = 85.1, bottom = heightA4 - 104.5;
    static constexpr int gap = 10;
    struct Run {
        const QTextLayout *layout;
        int number;
        QPointF origin;
        QTextLine line() const { return layout->lineAt(number); }
    };
    struct Page { QList<Run> runs; QList<QRectF> cells; };
    using Lines = QList<Run>;
    QJsonObject fields_;
    std::vector<std::unique_ptr<QTextLayout>> layouts_;
    QList<Page> pages_;
    qreal y_ = start, scale_ = 1;
    int stride_ = 1;

    void fit()
    {
        auto *bar = verticalScrollBar();
        const qreal anchor = qreal(bar->value()) / stride_;
        scale_ = std::max(1, viewport()->width()-2*gap) / widthA4;
        stride_ = qCeil(heightA4 * scale_) + gap;
        bar->setPageStep(viewport()->height());
        bar->setSingleStep(std::max(1, qRound(52*scale_)));
        bar->setRange(0, std::max(0, int(pages_.size())*stride_ + gap - viewport()->height()));
        bar->setValue(qRound(anchor * stride_));
    }

    // At fit-to-width on a narrow 1x display, 28 document units may
    // be only six device pixels. Thin CJK strokes then wash out against
    // white. Render glyphs once and composite the same coverage twice
    // (remaining white = (1 - alpha)^2). Do not move, widen or reflow
    // glyphs, darken table rules, or change the document/export fonts.
    static void paintText(QPainter &painter, const Lines &lines)
    {
        const auto draw = [&lines](QPainter &target) {
            for (const auto &run : lines) run.line().draw(&target, run.origin);
        };
        const qreal zoom = qAbs(painter.deviceTransform().m11());
        if (zoom <= 0 || zoom * 28 >= 8) {
            draw(painter);
            return;
        }
        // At most 341 x 482 pixels, transient and only for visible pages.
        QImage ink(qCeil(widthA4 * zoom), qCeil(heightA4 * zoom),
                   QImage::Format_ARGB32_Premultiplied);
        if (ink.isNull()) {
            draw(painter);
            return;
        }
        ink.fill(Qt::transparent);
        {
            QPainter layer(&ink);
            layer.setPen(painter.pen());
            layer.setRenderHint(QPainter::TextAntialiasing);
            layer.scale(zoom, zoom);
            draw(layer);
        }
        painter.save();
        painter.scale(1/zoom, 1/zoom);
        painter.drawImage(QPointF(), ink);
        painter.drawImage(QPointF(), ink);
        painter.restore();
    }

    static QFont face(int size, bool body = false)
    {
        QFont font;
        font.setFamilies({body ? QStringLiteral("仿宋_GB2312") : QStringLiteral("宋体"),
                          body ? QStringLiteral("FangSong") : QStringLiteral("SimSun"),
                          QStringLiteral("Noto Serif CJK SC"), QStringLiteral("Source Han Serif SC")});
        font.setPixelSize(size);
        font.setHintingPreference(QFont::PreferNoHinting);
        return font;
    }

    Lines wrap(const QString &text, const QFont &font, qreal width,
               Qt::Alignment align = Qt::AlignLeft, qreal indent = 0)
    {
        Lines lines;
        if (text.isEmpty()) return lines;
        auto &layout = layouts_.emplace_back(std::make_unique<QTextLayout>(text, font));
        QTextOption option(align);
        option.setUseDesignMetrics(true);
        option.setWrapMode(QTextOption::WrapAtWordBoundaryOrAnywhere);
        layout->setTextOption(option);
        layout->setCacheEnabled(true);
        layout->beginLayout();
        for (;;) {
            auto line = layout->createLine();
            if (!line.isValid()) break;
            line.setLineWidth(width - (lines.isEmpty() ? indent : 0));
            lines.append(Run{layout.get(), line.lineNumber(), {}});
        }
        layout->endLayout();
        return lines;
    }

    void nextPage() { pages_.append(Page{}); y_ = start; }
    void reserve(qreal height)
    {
        if (y_ > start && y_ + height > bottom) nextPage();
    }
    void put(Run run, qreal x, qreal y, qreal step)
    {
        run.origin = QPointF(x, y+(step-run.line().height())/2);
        pages_.last().runs.append(run);
    }

    // Wrap values independently. A long recipient must grow the entire row,
    // never overwrite a neighbouring cell or force the page to grow wider.
    void row(const QStringList &values, const QList<qreal> &widths, bool grid)
    {
        QList<Lines> cells;
        int count = 1;
        for (int i = 0; i < values.size(); ++i) {
            const auto align = grid || i == 1 ? Qt::AlignHCenter : i ? Qt::AlignRight : Qt::AlignLeft;
            Lines lines;
            for (const auto &part : values[i].split('\n'))
                lines += wrap(part, face(21), widths[i] - (grid ? 12 : 0), align);
            count = std::max(count, int(lines.size()));
            cells.append(lines);
        }
        const qreal step = grid ? 34 : 46;
        const int pad = grid ? 6 : 0;
        const int capacity = int((bottom-start-pad)/step);
        for (int first = 0; first < count; first += capacity) {
            const int n = std::min(capacity, count-first);
            const qreal height = std::max(grid ? 81.3 : 46.0, n*step+pad);
            reserve(height);
            qreal x = grid ? (widthA4 - 935.6)/2 : left;
            for (int i = 0; i < cells.size(); ++i) {
                if (grid) pages_.last().cells.append(QRectF(x,y_,widths[i],height));
                const int used = std::clamp(int(cells[i].size())-first, 0, n);
                for (int k = 0; k < used; ++k)
                    put(cells[i][first+k], x+(grid ? 6 : 0), y_+(height-used*step)/2+k*step, step);
                x += widths[i];
            }
            y_ += height;
        }
    }

    void flow(const Lines &lines, qreal step, qreal x, qreal indent = 0, qreal tail = 0)
    {
        // A draft can be longer than the export limits. Never reserve a
        // multi-page signature again on every remaining line.
        if (tail + 5*step > bottom-start) tail = 0;
        for (int k = 0; k < lines.size(); ++k) {
            const int remaining = int(lines.size())-k;
            if (remaining <= 2 || (tail && remaining <= 5))
                reserve(remaining*step+tail);
            else
                reserve(k ? step : 2*step);
            put(lines[k], x+(k ? 0 : indent), y_, step);
            y_ += step;
        }
    }

    void compose();
};

inline void LetterPreview::compose()
{
    const auto clean = [&](const char *key) {
        static const QRegularExpression controls(QStringLiteral("[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x{fffe}\\x{ffff}]"));
        auto text = fields_.value(QLatin1String(key)).toString();
        return text.remove(controls).replace("\r\n", "\n").replace('\r', '\n');
    };
    const auto one = [&](const char *key) {
        static const QRegularExpression breaks(QStringLiteral("[\\t\\n]+"));
        return clean(key).replace(breaks, QStringLiteral(" ")).trimmed();
    };
    const auto paragraphs = [&](const char *key) {
        QStringList result;
        for (const auto &line : clean(key).split('\n')) {
            const auto trimmed = line.trimmed();
            if (!trimmed.isEmpty()) result.append(trimmed);
        }
        return result;
    };

    QStringList issuer;
    for (const auto *key : {"org", "branch"})
        if (const auto s = one(key); !s.isEmpty()) issuer.append(s);
    const auto date = QDate::fromString(one("date"), Qt::ISODate);
    const auto stem = one("stem").remove(QRegularExpression("-+$"));
    const auto seq = one("seq");
    const auto number = (stem.isEmpty() ? QString() : stem + '-') +
        (date.isValid() ? date.toString("yyyy-MM-") : QStringLiteral("____-__-")) +
        (seq.isEmpty() ? QStringLiteral("___") : seq.rightJustified(3, '0'));
    QStringList flags;
    const auto level = one("level");
    for (const auto &s : QStringList{"加急", "紧急", "普通"})
        flags << ((s == level ? QStringLiteral("☑") : QStringLiteral("□")) + s);
    const auto to = one("to").remove(QRegularExpression(QStringLiteral("^致\\s*[:：]\\s*")))
                             .remove(QRegularExpression(QStringLiteral("[：:]$"))).trimmed();
    const auto subject = one("subject").remove(QRegularExpression(QStringLiteral("^主题\\s*[:：]\\s*")));

    // Native Word uses a top border, without a logo or an extra logo paragraph.
    y_ += 16;
    flow(wrap(QStringLiteral("工作联系函"), face(44), widthBody, Qt::AlignHCenter), 70, left);
    row({"文件编号:"+number, "紧急程度："+flags.join(' '), "发文时间"+date.toString("yyyy.M.d")},
        {304, widthBody-608, 304}, false);
    const QList<qreal> columns{119.9,319.6,99,127.8,99.3,170};
    row({"发文部门",issuer.join('\n'),"经办人",one("agent"),"签发",{}}, columns, true);
    row({"收文部门",to,"经办人",one("receiver"),"签收",{}}, columns, true);
    auto title = face(28);
    title.setBold(true);
    title.setUnderline(true);
    const auto subjectLines = wrap("主题："+subject, title, widthBody);
    reserve(16 + (subjectLines.size()+1)*52);
    y_ += 10;
    flow(subjectLines, 52, left);
    y_ += 6;
    const auto body = face(28, true);
    if (!to.isEmpty()) flow(wrap(to+"：", body, widthBody), 52, left, 0, 52);

    auto parts = paragraphs("body");
    const auto closing = one("closing");
    if (!closing.isEmpty() && (parts.isEmpty() || parts.last()!=closing)) parts << closing;
    const auto attachments = paragraphs("attachment");
    static const QRegularExpression attachmentPrefix(QStringLiteral("^附件[：:]\\s*"));
    static const QRegularExpression attachmentNumber(QStringLiteral("^[0-9]+[、.．]\\s*"));
    for (int i = 0; i < attachments.size(); ++i) {
        auto label = attachments[i];
        label.remove(attachmentPrefix);
        if (attachments.size() > 1)
            label = QString::number(i+1) + "、" + label.remove(attachmentNumber);
        parts << (i ? QString() : QStringLiteral("附件：")) + label;
    }

    const int chars = issuer.isEmpty() ? 0 : int(issuer.first().toUcs4().size());
    const qreal signWidth = qRound(28 * std::min(31., std::max(10, chars)+0.25));
    if (date.isValid()) issuer << date.toString(QStringLiteral("yyyy年M月d日"));
    Lines sign;
    for (const auto &name : issuer) sign += wrap(name, body, signWidth, Qt::AlignHCenter);
    const qreal signHeight = sign.isEmpty() ? 0 : 52 + 48*sign.size();
    static const QRegularExpression heading(QStringLiteral("^[一二三四五六七八九十百]+[、.．]"));
    for (int i = 0; i < parts.size(); ++i) {
        const auto &text = parts[i];
        const bool head = text.size()<=42 && heading.match(text).hasMatch();
        const int indent = head ? 0 : 56;
        const auto lines = wrap(text, body, widthBody, Qt::AlignJustify, indent);
        const qreal tail = i+1 == parts.size() ? signHeight : head ? 52 : 0;
        flow(lines, 52, left, indent, tail);
    }
    if (!sign.isEmpty()) {
        reserve(signHeight);
        y_ += 52;
        flow(sign, 48, left+widthBody-signWidth);
    }
}
