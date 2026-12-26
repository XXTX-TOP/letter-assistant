#pragma once

#include <DIconTheme>
#include <DToolButton>
#include <QList>
#include <QAction>
#include <QEvent>
#include <QPainter>
#include <QPalette>
#include <QStyle>
#include <QToolButton>
#include <cmath>

// Leave DDE's style, title bar and system palette in charge. The form and
// plain editor share these small, window-local accessibility adjustments.
namespace EditorTheme {
using P = QPalette;

inline double luminance(QColor c) {
    const auto linear = [](double x) {
        return x <= .04045 ? x/12.92 : std::pow((x+.055)/1.055, 2.4);
    };
    return .2126*linear(c.redF()) + .7152*linear(c.greenF()) + .0722*linear(c.blueF());
}

inline double contrast(QColor ink, QColor base) {
    const auto a = ink.alphaF();
    if (a < 1)
        ink = QColor::fromRgbF(ink.redF()*a + base.redF()*(1-a),
                              ink.greenF()*a + base.greenF()*(1-a),
                              ink.blueF()*a + base.blueF()*(1-a));
    const double x = luminance(ink)+.05, y = luminance(base)+.05;
    return qMax(x, y)/qMin(x, y);
}

// Keep the native hue. Walk only as far as necessary towards the better
// endpoint. Never replace a readable high-contrast or inactive selection.
inline QColor readable(QColor ink, QColor base, double ratio) {
    if (contrast(ink, base) >= ratio) return ink;
    // For translucent hint text, first raise opacity without changing hue.
    for (int alpha = ink.alpha() + 16; alpha < 255; alpha += 16) {
        ink.setAlpha(alpha);
        if (contrast(ink, base) >= ratio) return ink;
    }
    const int end = luminance(base) > .179 ? 0 : 255;
    for (int i = 0; i <= 16; ++i) {
        const auto blend = [=](int v) { return (v*(16-i)+end*i)/16; };
        const QColor candidate(blend(ink.red()), blend(ink.green()), blend(ink.blue()));
        if (contrast(candidate, base) >= ratio) return candidate;
    }
    return QColor(end, end, end);
}

inline P corrections(const P &system) {
    P changes;
    changes.setResolveMask(0);
    for (const auto group : {P::Active, P::Inactive, P::Disabled}) {
        const auto fix = [&](P::ColorRole ink, P::ColorRole ground, double ratio) {
            if (system.brush(group, ink).style() != Qt::SolidPattern ||
                system.brush(group, ground).style() != Qt::SolidPattern) return;
            const auto original = system.color(group, ink);
            const auto value = readable(original, system.color(group, ground), ratio);
            if (value != original) changes.setColor(group, ink, value);
        };
        const double ratio = group == P::Disabled ? 3.0 : 4.5;
        fix(P::Text, P::Base, ratio);
        fix(P::WindowText, P::Window, ratio);
        fix(P::ButtonText, P::Button, ratio);
        fix(P::PlaceholderText, P::Base, 3.0);
        const auto base = system.color(group, P::Base);
        const auto select = system.color(group, P::Highlight);
        if (system.brush(group, P::Base).style() == Qt::SolidPattern &&
            system.brush(group, P::Highlight).style() == Qt::SolidPattern &&
            contrast(select, base) < 1.10) {
            // A selection painted in the field background would disappear.
            const auto mark = readable(system.color(group, P::Accent), base, 3.0);
            changes.setColor(group, P::Highlight, mark);
            changes.setColor(group, P::HighlightedText,
                             readable(system.color(group, P::HighlightedText), mark, ratio));
        } else fix(P::HighlightedText, P::Highlight, ratio);
    }
    return changes;
}

// A4 itself is drawn by LetterPreview, always black on white. Confine the
// optional backdrop correction to the preview, never to the document.
inline void apply(QWidget *content, QWidget *paperView = nullptr) {
    const P system = content->window()->palette();
    content->setPalette(corrections(system));
    if (!paperView) return;
    P backdrop;
    backdrop.setResolveMask(0);
    for (const auto group : {P::Active, P::Inactive, P::Disabled}) {
        const auto mid = system.color(group, P::Mid);
        if (system.brush(group, P::Mid).style() == Qt::SolidPattern &&
            contrast(mid, Qt::white) < 1.4)
            backdrop.setColor(group, P::Mid, readable(mid, Qt::white, 1.4));
    }
    paperView->setPalette(backdrop);
    paperView->update();
}

inline bool changed(QEvent::Type kind) {
    return kind == QEvent::PaletteChange || kind == QEvent::ApplicationPaletteChange ||
           kind == QEvent::StyleChange || kind == QEvent::ThemeChange;
}

struct Tool {
    QToolButton *button;
    QString name;
    QStyle::StandardPixmap fallback;
    void refresh() const {
        const auto backup = button->style()->standardIcon(fallback, nullptr, button);
        auto icon = DTK_GUI_NAMESPACE::DIconTheme::findQIcon(name, backup);
        if (icon.isNull()) icon = backup;
        // During a theme switch both providers may briefly be empty. Keep
        // the previous icon and the compact button's hit area in that case.
        if (!icon.isNull()) button->defaultAction()->setIcon(icon);
    }
};

// Same native control for both windows. Leave hover, checked, focus and
// disabled rendering to the system and share a single action with the menu.
inline QToolButton *addTool(QList<Tool> &tools, QWidget *parent, QAction *action,
                           const char *icon, QStyle::StandardPixmap fallback) {
    auto *button = new DTK_WIDGET_NAMESPACE::DToolButton(parent);
    button->setAutoRaise(true);
    button->setAttribute(Qt::WA_Hover);
    button->setToolButtonStyle(Qt::ToolButtonTextOnly);
    const auto key = action->shortcut().toString(QKeySequence::NativeText);
    action->setToolTip(action->text() + QStringLiteral("  ") + key);
    button->setDefaultAction(action);
    button->setAccessibleName(action->text());
    button->setAccessibleDescription(key);
    // Clicking preview must not blur an editor during IME composition.
    button->setFocusPolicy(Qt::TabFocus);
    tools.append(Tool{button, QString::fromLatin1(icon), fallback});
    tools.last().refresh();
    return button;
}

// A focus cue in the frame gutter, even for styles that draw no focus on a
// read-only scroll area. No layout margin, document format or mouse target.
class FocusEdge final : public QWidget {
public:
    explicit FocusEdge(QWidget *field, bool paper = false) : QWidget(field), paper_(paper) {
        setAttribute(Qt::WA_TransparentForMouseEvents);
        setFocusPolicy(Qt::NoFocus);
        hide();
        field->installEventFilter(this);
    }
protected:
    bool eventFilter(QObject *source, QEvent *event) override {
        auto *field = parentWidget();
        if (!field || source != field) return false;
        switch (event->type()) {
        case QEvent::FocusOut: hide(); break;
        case QEvent::FocusIn:
        case QEvent::Show:
        case QEvent::EnabledChange:
        case QEvent::Resize:
            if (field->isEnabled() && field->hasFocus()) {
                setGeometry(0, 3, 2, qMax(0, field->height()-6));
                raise();
                show();
            } else hide();
            break;
        default: break;
        }
        return false;
    }
    void paintEvent(QPaintEvent *) override {
        const auto p = parentWidget()->palette();
        const auto base = p.color(paper_ ? P::Mid : P::Base);
        const auto accent = p.accent().color();
        QPainter(this).fillRect(rect(), readable(accent, base, 3.0));
    }
private:
    bool paper_;
};
} // namespace EditorTheme
