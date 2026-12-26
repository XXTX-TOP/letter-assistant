// Standalone Qt6Widgets probe. No desktop, clipboard, real input or file I/O.
#include "../../packaging/linux/dtk/editor/letter-preview.h"
#include "../../packaging/linux/dtk/editor/body-editor.h"
#include <QtWidgets/QApplication>
#include <cstdio>

#define CHECK(condition) do { if (!(condition)) { \
    std::fprintf(stderr, "letter preview check failed: %d: %s\n", __LINE__, #condition); return 1; \
} } while (false)

struct LetterPreviewCheck {
    static int run()
    {
        LetterPreview paper;
        paper.setAttribute(Qt::WA_DontShowOnScreen);
        QJsonObject fields{{"subject","主题：合成核对"}, {"to","致：模拟收文组："},
            {"org","合成项目服务公司"}, {"branch","试验分部"}, {"agent","甲"}, {"receiver","乙"},
            {"level","加急"}, {"stem","TEST-"}, {"seq","007"}, {"date","2028-02-29"},
            {"body","一、现场情况\n正文甲乙\n特此函告。"}, {"closing","特此函告。"},
            {"attachment","附件：3、图纸\r\n\n4.清单"}};
        paper.setFields(fields);
        auto texts = [&] {
            QStringList result;
            for (const auto &page : paper.pages_)
                for (const auto &run : page.runs) {
                    const auto line = run.line();
                    if (run.number == 0) result.append(QString());
                    result.last() += run.layout->text().mid(line.textStart(), line.textLength());
                }
            return result;
        };
        const auto expected = QStringList{"工作联系函","文件编号:TEST-2028-02-007",
            "紧急程度：☑加急 □紧急 □普通","发文时间2028.2.29",
            "发文部门","合成项目服务公司","试验分部","经办人","甲","签发",
            "收文部门","模拟收文组","经办人","乙","签收","主题：合成核对","模拟收文组：",
            "一、现场情况","正文甲乙","特此函告。","附件：1、图纸","2、清单",
            "合成项目服务公司","试验分部","2028年2月29日"};
        CHECK(texts() == expected && paper.pages_.size()==1);
        CHECK(paper.pages_.first().cells.size()==12);
        const auto &runs = paper.pages_.first().runs;
        CHECK(runs.size()==expected.size());
        CHECK(runs[17].origin.x()==paper.left && runs[18].origin.x()==paper.left+56);
        CHECK(runs[22].origin.x()==runs[23].origin.x() && runs[23].origin.x()==runs[24].origin.x());

        LetterBodyEditor editor;
        editor.setPlainText("甲旧乙");
        auto cursor = editor.textCursor();
        cursor.setPosition(2);
        cursor.setPosition(1,QTextCursor::KeepAnchor);
        editor.setTextCursor(cursor);
        auto send = [&](QString pending, QString committed = {}) {
            QInputMethodEvent event(pending, {});
            event.setCommitString(committed);
            QApplication::sendEvent(&editor,&event);
            fields["body"] = editor.document()->toRawText();
            paper.setFields(fields);
        };
        send("xin");
        CHECK(editor.composing() && texts().contains("甲旧乙") && !texts().join("").contains("xin"));
        send({});
        CHECK(!editor.composing() && texts().contains("甲旧乙"));
        send("xin");
        send({}, "新");
        CHECK(texts().contains("甲新乙") && !editor.composing());

        fields["body"] = QString("段落甲👷乙、进度说明。").repeated(180) + "\n末行核验";
        fields["to"] = QString("模拟收文单位").repeated(10);
        paper.setFields(fields);
        const int count = int(paper.pages_.size());
        CHECK(count > 1 && paper.pages_.last().runs.size() >= 4);
        const auto *first = paper.layouts_.front().get();
        qreal wideScale = 0;
        for (int width : {720, 310, 720}) {
            paper.resize(width,420);
            QImage image(paper.size(), QImage::Format_ARGB32_Premultiplied);
            paper.render(&image);
            CHECK(paper.pages_.size()==count && first==paper.layouts_.front().get());
            CHECK(paper.verticalScrollBar()->maximum()>0);
            if (!wideScale) wideScale = paper.scale_;
            CHECK(width == 310 ? paper.scale_ < wideScale : paper.scale_ == wideScale);
            // Check painted ink inside the sheet, away from the viewport frame.
            int ink = 0;
            for (int y=80; y<380; ++y)
                for (int x=width/4; x<width*3/4; ++x)
                    if (qGray(image.pixel(x,y)) < 100) ++ink;
            CHECK(ink > 50);
            CHECK(paper.scale_*paper.widthA4 <= paper.viewport()->width());
            for (const auto &page : paper.pages_) {
                CHECK(!page.runs.isEmpty());
                for (const auto &run : page.runs) {
                    CHECK(run.origin.y()>=0 && run.origin.y()+run.line().height()<=paper.bottom+1);
                    CHECK(run.origin.x()>=0 && run.origin.x()+run.line().naturalTextWidth()<=paper.widthA4);
                }
            }
        }
        paper.setFields({});
        CHECK(paper.pages_.size()==1 && !texts().join("").contains("合成"));
        std::printf("OK legacy/both/standard, committed text, A4 %d pages, resize, reset\n", count);
        return 0;
    }
};

int main(int argc, char **argv)
{
    qputenv("QT_QPA_PLATFORM","offscreen");
    QApplication app(argc,argv);
    CHECK(app.platformName()=="offscreen");
    return LetterPreviewCheck::run();
}
