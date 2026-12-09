"""Run the library, study split and cross-document evidence flow on Windows."""
import argparse
import os
from pathlib import Path
import sqlite3
import tempfile

from playwright.sync_api import expect, sync_playwright
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from desktop import ROOT, change_page, desktop, open_file, select_lines, slot, wait_for_paper

CLAIM = "小样本下方法更稳定"
STUDY = "两篇论文的方法对照"
PAPER_A = "论文甲 · 实验结果"
PAPER_B = "论文乙 · 适用条件"
SUPPORT = "重复抽样中，方法甲的误差波动更小。"
REBUTTAL = "样本分布改变时，误差波动优势消失。"


def papers(output):
    font_path = Path(os.environ.get("FOLIORA_TEST_CJK_FONT", Path(os.environ["WINDIR"]) / "Fonts/msyh.ttc"))
    if font_path.is_file():
        family = "StudyChinese"
        pdfmetrics.registerFont(TTFont(family, str(font_path)))
    else:
        family = "STSong-Light"
        pdfmetrics.registerFont(UnicodeCIDFont(family))
    result = []
    for index, title in enumerate((PAPER_A, PAPER_B)):
        file = output / f"{title}.pdf"
        pdf = Canvas(str(file), pagesize=(612, 792), invariant=True)
        sections = (
            [("重复抽样实验", SUPPORT, "六轮抽样均使用同一验证集。")],
            [("样本分布与评估条件", "实验分两组进行。", "下一页列出改变分布后的结果。"),
             ("改变分布后的结果", REBUTTAL, "需要区分原有样本与外部样本。")],
        )[index]
        sections += [(
            f"补充实验 {number}", "各版本的标注页码应当能单独对齐。", "页码可能随新增内容发生变化。"
        ) for number in range(1, 5 + index)]
        for heading, quote, detail in sections:
            pdf.setFont(family, 10)
            pdf.setFillColorRGB(0.35, 0.39, 0.45)
            pdf.drawString(50, 738, "阅屿工作台验收资料")
            pdf.setStrokeColorRGB(0.75, 0.80, 0.86)
            pdf.line(50, 721, 562, 721)
            pdf.setFont(family, 25)
            pdf.setFillColorRGB(0.12, 0.17, 0.24)
            pdf.drawString(50, 666, heading)
            pdf.setFont(family, 15)
            pdf.drawString(50, 595, "结果与证据")
            pdf.setFont(family, 13)
            pdf.drawString(52, 552, quote)
            pdf.drawString(52, 524, detail)
            pdf.showPage()
        pdf.save()
        result.append(file)
    return result


def name_dialog(page, title):
    dialog = page.get_by_role("dialog")
    expect(dialog).to_be_visible()
    dialog.get_by_role("textbox", name="名称").fill(title)
    dialog.get_by_role("textbox", name="名称").press("Enter")
    expect(dialog).to_be_hidden()


def select_documents(page):
    page.get_by_role("button", name="选择", exact=True).click()
    for title in (PAPER_A, PAPER_B):
        page.get_by_role("button", name="选择 " + title, exact=True).click()


def select_claim(page):
    page.locator("#study-map").get_by_role("button", name=CLAIM, exact=True).click()
    return page.locator("#node-inspector")


def add_evidence(page, number, quote, kind, screenshot=None):
    select_lines(page, number, quote, quote)
    if screenshot:
        page.screenshot(path=str(screenshot))
    page.get_by_role("button", name="摘录到脑图", exact=True).click()
    inspector = page.locator("#node-inspector")
    expect(inspector.locator(".inspector-quote")).to_contain_text(quote[:-1])
    inspector.get_by_role("combobox", name="选择观点").select_option(label=CLAIM)
    inspector.get_by_role("combobox", name="关系类型").select_option(kind)
    inspector.get_by_role("button", name="关联", exact=True).click()
    expect(inspector.locator(".relation-row")).to_have_count(1)


def reference_page(page, number):
    field = page.get_by_role("textbox", name="对照页码", exact=True)
    field.fill(str(number))
    field.press("Enter")
    expect(field).to_have_value(str(number))
    expect(slot(page.locator("#reference-scroll"), number)).to_have_attribute("data-ready", "true")


def verify_comparison(page, output):
    primary = page.get_by_role("textbox", name="页码", exact=True)
    reference = page.get_by_role("textbox", name="对照页码", exact=True)
    layout = page.get_by_role("combobox", name="学习集布局")
    compare = page.get_by_role("button", name="双文对照", exact=True)
    add_point = page.get_by_role("button", name="对齐当前页")
    link = page.get_by_role("button", name="同步滚动")
    page.locator("#tabs").get_by_role("button", name=PAPER_A, exact=True).click()
    wait_for_paper(page, 1, "重复抽样实验")
    layout.select_option("document-only")
    expect(page.locator("#study-pane")).to_be_hidden()
    compare.click()
    expect(compare).to_have_attribute("aria-pressed", "true")
    reference_page(page, 2)
    expect(primary).to_have_value("1")
    add_point.click()
    expect(page.locator("#compare-point-count")).to_have_text("1")

    change_page(page, 4)
    expect(primary).to_have_value("4")
    expect(reference).to_have_value("2")
    reference_page(page, 6)
    add_point.click()
    expect(page.locator("#compare-point-count")).to_have_text("2")
    page.locator("#compare-points-toggle").click()
    points = page.get_by_role("group", name="对齐点列表")
    expect(points).to_be_visible()
    points.get_by_role("button", name="第 1 页 ↔ 第 2 页", exact=True).click()
    expect(primary).to_have_value("1")
    expect(reference).to_have_value("2")
    expect(points).to_be_hidden()

    link.click()
    expect(link).to_have_attribute("aria-pressed", "true")
    paper = page.locator("#paper-scroll")
    box = paper.bounding_box()
    assert box
    before = page.locator("#reference-scroll").evaluate("element => element.scrollTop")
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 3)
    page.mouse.wheel(0, 126)
    page.wait_for_function("before => document.querySelector('#reference-scroll').scrollTop > before + 25", arg=before)
    reference_box = page.locator("#reference-scroll").bounding_box()
    assert reference_box
    primary_before = paper.evaluate("element => element.scrollTop")
    page.mouse.move(reference_box["x"] + reference_box["width"] / 2, reference_box["y"] + reference_box["height"] / 3)
    page.mouse.wheel(0, 126)
    page.wait_for_function("before => document.querySelector('#paper-scroll').scrollTop > before + 25", arg=primary_before)
    reference_page(page, 6)
    expect(primary).to_have_value("4")
    change_page(page, 1)
    wait_for_paper(page, 1, "重复抽样实验")
    expect(reference).to_have_value("2")
    expect(slot(page.locator("#reference-scroll"), 2)).to_have_attribute("data-ready", "true")
    page.screenshot(path=str(output / "comparison.png"))

    layout.select_option("map-top")
    expect(page.get_by_role("separator")).to_have_attribute("aria-orientation", "horizontal")
    select_lines(page, 2, REBUTTAL, REBUTTAL, scroller="#reference-scroll")
    page.get_by_role("button", name="摘录到脑图", exact=True).click()
    expect(page.locator("#node-inspector .inspector-quote")).to_contain_text(REBUTTAL[:-1])
    selected = page.locator('#study-map .source-node[aria-pressed="true"]')
    expect(selected).to_be_visible()
    selected.click()
    expect(slot(page.locator("#reference-scroll"), 2).locator(".mark.located")).to_be_in_viewport()
    change_page(page, 4)
    expect(primary).to_have_value("4")
    expect(reference).to_have_value("6")


def verify(exe, output, packaged):
    source_a, source_b = papers(output)
    profile = output / "profile"
    profile.mkdir()
    errors = []

    with sync_playwright() as playwright:
        with desktop(playwright, exe, profile, output / "study-first.log", packaged) as (page, pid):
            page.on("pageerror", lambda error: errors.append(str(error)))
            open_file(page, pid, source_a)
            wait_for_paper(page, 1, "重复抽样实验")
            page.screenshot(path=str(output / "reader.png"))
            page.get_by_role("button", name="返回资料库").click()
            try:
                expect(page.locator("#library-home")).to_be_visible()
            except AssertionError:
                print("Workspace notice:", page.locator("#notice").inner_text(), "Renderer errors:", errors, flush=True)
                raise

            open_file(page, pid, source_b)
            wait_for_paper(page, 1, "样本分布与评估条件")
            page.get_by_role("button", name="返回资料库").click()
            expect(page.locator("#library-list .cover img")).to_have_count(2, timeout=12_000)

            page.get_by_role("button", name="新建文件夹").click()
            name_dialog(page, "论文研究")
            expect(page.locator("#library-scope")).to_have_text("论文研究")
            page.get_by_role("button", name="全部文档").click()
            select_documents(page)
            page.get_by_role("combobox", name="移动到文件夹").select_option(label="论文研究")
            expect(page.locator("#library-actions")).to_be_hidden()
            expect(page.locator("#library-list .cover img")).to_have_count(2)
            assert page.locator("#library-list .cover img").evaluate_all("""images => images.every(image =>
                image.getBoundingClientRect().bottom <= image.closest('.library-card')
                    .querySelector('.file-name').getBoundingClientRect().top
            )""")
            page.screenshot(path=str(output / "library.png"))

            page.locator("#folder-routes").get_by_role("button", name="论文研究").click()
            expect(page.locator("#library-scope")).to_have_text("论文研究")
            select_documents(page)
            page.get_by_role("button", name="新建学习集").click()
            name_dialog(page, STUDY)
            expect(page.locator("#study-pane")).to_be_visible()
            expect(page.locator("#reader-title")).to_have_text(STUDY)
            expect(page.locator("#right-panel")).to_be_hidden()
            wait_for_paper(page, 1, "重复抽样实验")
            assert page.locator("#paper-scroll").evaluate("element => element.scrollWidth <= element.clientWidth + 1")

            separator = page.get_by_role("separator", name="学习集与文档分隔线")
            layout = page.get_by_role("combobox", name="学习集布局")
            study_pane = page.locator("#study-pane")
            reader_panel = page.locator(".reader-panel")
            for value, axis, after in (
                ("map-right", "x", True), ("map-top", "y", False),
                ("map-bottom", "y", True), ("map-left", "x", False),
            ):
                layout.select_option(value)
                expect(page.locator("#reader")).to_have_attribute("data-layout", value)
                assert (study_pane.bounding_box()[axis] > reader_panel.bounding_box()[axis]) == after
            change_page(page, 2)
            wait_for_paper(page, 2, "补充实验 1")
            layout.select_option("map-only")
            expect(reader_panel).to_be_hidden()
            page.get_by_role("button", name="放大脑图").click()
            expect(page.locator("#map-zoom")).to_have_text("116%")
            page.get_by_role("button", name="重置脑图缩放").click()
            page.get_by_role("button", name="文档", exact=True).click()
            wait_for_paper(page, 2, "补充实验 1")
            change_page(page, 1)
            wait_for_paper(page, 1, "重复抽样实验")
            bar = separator.bounding_box()
            assert bar
            handle = (bar["x"] + 2, bar["y"] + 105)
            page.mouse.move(*handle)
            page.mouse.down()
            page.mouse.move(handle[0] - 32, handle[1], steps=7)
            page.mouse.up()
            expect(separator).not_to_have_attribute("aria-valuenow", "50")
            ratio = separator.get_attribute("aria-valuenow")

            page.get_by_role("button", name="子主题", exact=True).click()
            name_dialog(page, CLAIM)
            expect(page.locator("#study-map").get_by_role("button", name=CLAIM, exact=True)).to_be_visible()
            add_evidence(page, 1, SUPPORT, "supports", output / "selection.png")

            page.locator("#tabs").get_by_role("button", name=PAPER_B, exact=True).click()
            wait_for_paper(page, 1, "样本分布与评估条件")
            change_page(page, 2)
            wait_for_paper(page, 2, "改变分布后的结果")
            add_evidence(page, 2, REBUTTAL, "rebuts")

            inspector = select_claim(page)
            rows = inspector.locator(".evidence-source")
            expect(rows).to_have_count(2)
            inspector.get_by_role("button", name="反驳", exact=True).click()
            expect(rows).to_have_count(1)
            expect(rows.first).to_contain_text(PAPER_B)
            expect(rows.first).to_contain_text("第 2 页")
            inspector.get_by_role("button", name="支持", exact=True).click()
            expect(rows).to_have_count(1)
            expect(rows.first).to_contain_text(PAPER_A)
            rows.first.click()
            wait_for_paper(page, 1, "重复抽样实验")
            expect(slot(page, 1).locator(".mark.located")).to_be_in_viewport()
            inspector.get_by_role("button", name="全部", exact=True).click()
            expect(rows).to_have_count(2)
            page.screenshot(path=str(output / "split.png"))

        with desktop(playwright, exe, profile, output / "study-reopened.log", packaged) as (page, _):
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.get_by_role("button", name="学习集库").click()
            page.locator("#library-list").get_by_role("button", name=STUDY).click()
            expect(page.get_by_role("separator")).to_have_attribute("aria-valuenow", ratio)
            wait_for_paper(page, 1, "重复抽样实验")
            inspector = select_claim(page)
            expect(inspector.locator(".evidence-source")).to_have_count(2)
            inspector.get_by_role("button", name="反驳", exact=True).click()
            source = inspector.locator(".evidence-source")
            expect(source).to_have_count(1)
            expect(source).to_contain_text(REBUTTAL[:-1])
            source.click()
            wait_for_paper(page, 2, "改变分布后的结果")
            expect(slot(page, 2).locator(".mark.located")).to_be_in_viewport()
            page.screenshot(path=str(output / "restored.png"))
            verify_comparison(page, output)

        with desktop(playwright, exe, profile, output / "comparison-reopened.log", packaged) as (page, _):
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.get_by_role("button", name="学习集库").click()
            page.locator("#library-list").get_by_role("button", name=STUDY).click()
            expect(page.get_by_role("combobox", name="学习集布局")).to_have_value("map-top")
            expect(page.get_by_role("button", name="同步滚动")).to_have_attribute("aria-pressed", "true")
            expect(page.locator("#compare-point-count")).to_have_text("2")
            expect(page.get_by_role("textbox", name="页码", exact=True)).to_have_value("4")
            expect(page.get_by_role("textbox", name="对照页码", exact=True)).to_have_value("6")
            expect(slot(page.locator("#reference-scroll"), 6)).to_have_attribute("data-ready", "true")
            page.screenshot(path=str(output / "comparison-restored.png"))

    with sqlite3.connect(profile / "library.sqlite") as database:
        assert database.execute("PRAGMA foreign_key_check").fetchall() == []
        assert database.execute("SELECT kind FROM study_relations ORDER BY rowid").fetchall() == [("supports",), ("rebuts",)]
        assert database.execute("SELECT count(DISTINCT document_id) FROM study_nodes").fetchone() == (2,)
    assert not errors, errors
    print("PASS: covers, folders, four study splits, map zoom, source excerpts, bidirectional PDF alignment and restart")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", type=Path, default=ROOT / "node_modules/electron/dist/electron.exe")
    parser.add_argument("--packaged", action="store_true")
    options = parser.parse_args()
    results = ROOT / "test-output"
    results.mkdir(exist_ok=True)
    run = Path(tempfile.mkdtemp(prefix="study-windows-", dir=results))
    print(f"Evidence: {run}", flush=True)
    verify(options.exe.resolve(), run, options.packaged)
