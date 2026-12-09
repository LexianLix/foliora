"""Verify the Windows GUI with native file dialogs, real pointer input and a disposable library."""
import argparse
import contextlib
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import tempfile
import threading
import time

from playwright.sync_api import expect, sync_playwright
import psutil
from pywinauto import Desktop
from pywinauto.timings import TimeoutError as NativeTimeout
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[1]


@contextlib.contextmanager
def desktop(playwright, exe, data_dir, log, packaged):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    command = [str(exe), f"--remote-debugging-port={port}"]
    if not packaged:
        command.append(str(ROOT))
    env = dict(os.environ, FOLIORA_DATA_DIR=str(data_dir))
    env.pop("ELECTRON_RUN_AS_NODE", None)
    with log.open("wb") as output:
        process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=output, stderr=output)
        try:
            deadline = time.monotonic() + 35
            while True:
                if process.poll() is not None:
                    raise RuntimeError(f"Electron exited with {process.returncode}. See {log}")
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                        break
                except OSError:
                    if time.monotonic() > deadline:
                        raise TimeoutError(f"Electron did not expose a local browser session. See {log}")
                    time.sleep(0.2)
            browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{port}")
            try:
                context = browser.contexts[0]
                page = context.pages[0] if context.pages else context.wait_for_event("page")
                page.wait_for_url("foliora://workspace/index.html", timeout=15_000)
                page.wait_for_load_state("domcontentloaded")
                yield page, process.pid
            finally:
                if process.poll() is None:
                    with contextlib.suppress(Exception):
                        windows = Desktop(backend="win32").windows(process=process.pid, class_name="Chrome_WidgetWin_1")
                        [main] = [window for window in windows if window.is_visible()]
                        main.post_message(0x0010)  # WM_CLOSE exercises the application's progress flush.
        finally:
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=8)
                raise RuntimeError(f"The application did not close normally. See {log}")


def open_file(page, pid, path):
    page.keyboard.press("Control+o")
    dialog = Desktop(backend="win32").window(process=pid, class_name="#32770")
    dialog.wait("visible", timeout=15)
    fields = [control for control in dialog.descendants(class_name="Edit")
              if control.parent().class_name() == "ComboBox"]
    assert len(fields) == 1, dialog.print_control_identifiers()
    fields[0].set_edit_text(str(path))
    assert fields[0].window_text() == str(path)
    button = dialog.child_window(control_id=1, class_name="Button")
    button.wait("enabled", timeout=15)
    button.click()
    try:
        dialog.wait_not("visible", timeout=3)
        return
    except NativeTimeout:
        # The shell can expose the dialog before it is the active Win32 window.
        dialog.wrapper_object().send_message(0x0111, 1, button.wrapper_object().handle)
    dialog.wait_not("visible", timeout=15)


def slot(page, number):
    return page.locator(f'.page-slot[data-page="{number}"]')


def change_page(page, number):
    field = page.get_by_role("textbox", name="页码", exact=True)
    field.fill(str(number))
    field.press("Enter")


def wait_for_paper(page, page_number, text):
    expect(page.get_by_role("textbox", name="页码", exact=True)).to_have_value(str(page_number), timeout=20_000)
    paper = slot(page.locator("#paper-scroll"), page_number)
    expect(paper).to_have_attribute("data-ready", "true", timeout=20_000)
    expect(paper.locator(".textLayer").get_by_text(text, exact=True)).to_be_visible()
    expect(page.locator("#reading-status")).to_be_hidden()


def reading_offset(page, number):
    return slot(page, number).evaluate("""element => {
        const top = element.closest('#paper-scroll').getBoundingClientRect().top;
        const box = element.getBoundingClientRect();
        return Math.max(0, Math.min(1, (top + 16 - box.top) / box.height));
    }""")


def wait_until(predicate, description, seconds=8):
    deadline = time.monotonic() + seconds
    while not predicate():
        assert time.monotonic() < deadline, description
        time.sleep(0.05)


def wheel(page, amount):
    view = page.locator("#paper-scroll")
    box = view.bounding_box()
    assert box
    page.mouse.move(box["x"] + box["width"] * 0.6, box["y"] + box["height"] * 0.4)
    page.mouse.wheel(0, amount)


def select_lines(page, number, first, last, vertical=False, scroller=None):
    container = page.locator(scroller) if scroller else page
    layer = slot(container, number).locator(".textLayer")
    start = layer.get_by_text(first, exact=True)
    end = layer.get_by_text(last, exact=True)
    start.scroll_into_view_if_needed()
    end.scroll_into_view_if_needed()
    head = start.bounding_box()
    tail = end.bounding_box()
    assert head and tail
    if vertical:
        assert head["height"] > head["width"] * 2, head
        # On this rotated text run, start at the lower edge to keep the native selection anchor on the line.
        origin = (tail["x"] + tail["width"] / 2, tail["y"] + tail["height"] - 0.5)
        target = (head["x"] + head["width"] / 2, head["y"] + 0.5)
    else:
        origin = (head["x"] + 0.5, head["y"] + head["height"] / 2)
        target = (tail["x"] + tail["width"] - 0.5, tail["y"] + tail["height"] / 2)
    page.mouse.move(*origin)
    page.mouse.down()
    page.mouse.move(*target, steps=23)
    page.mouse.up()
    try:
        expect(page.get_by_role("button", name="黄色高亮")).to_be_visible()
    except AssertionError:
        print("Selection probe:", page.evaluate("""() => {
            const selected = window.getSelection();
            return {
                text: selected.toString(),
                anchor: selected.anchorNode?.parentElement?.outerHTML.slice(0, 250),
                focus: selected.focusNode?.parentElement?.outerHTML.slice(0, 250),
                scroll: document.querySelector('#paper-scroll').scrollTop,
                paletteHidden: document.querySelector('#selection-bar').hidden,
            };
        }"""), "drag:", origin, target, flush=True)
        raise


def scroll_metrics(page, pid):
    root = psutil.Process(pid)

    def working_set():
        total = 0
        with contextlib.suppress(psutil.NoSuchProcess):
            processes = [root, *root.children(recursive=True)]
            for child in processes:
                with contextlib.suppress(psutil.NoSuchProcess, psutil.AccessDenied):
                    total += child.memory_info().rss
        return round(total / (1024 ** 2), 1)

    samples = [working_set()]
    stop = threading.Event()

    def sample():
        while not stop.wait(0.05):
            samples.append(working_set())

    watcher = threading.Thread(target=sample, daemon=True)
    watcher.start()
    try:
        frames = page.locator("#paper-scroll").evaluate("""scroller => new Promise(resolve => {
            const intervals = [];
            let lastTimestamp;
            let maxSlots = 0;
            let maxCanvases = 0;
            function frame(now) {
                if (lastTimestamp !== undefined) intervals.push(now - lastTimestamp);
                lastTimestamp = now;
                maxSlots = Math.max(maxSlots, scroller.querySelectorAll('.page-slot').length);
                maxCanvases = Math.max(maxCanvases, scroller.querySelectorAll('canvas').length);
                scroller.scrollTop += 42;
                if (intervals.length < 150) requestAnimationFrame(frame);
                else resolve({ intervals, maxSlots, maxCanvases, scrollTop: scroller.scrollTop });
            }
            requestAnimationFrame(frame);
        })""")
    finally:
        stop.set()
        watcher.join(timeout=3)
    intervals = sorted(frames.pop("intervals"))
    return {
        **frames,
        "frames": len(intervals),
        "medianMs": round(intervals[len(intervals) // 2], 2),
        "p95Ms": round(intervals[int(0.95 * len(intervals)) - 1], 2),
        "maxMs": round(intervals[-1], 2),
        "workingSetStartMiB": samples[0],
        "workingSetPeakMiB": max(samples),
        "workingSetEndMiB": working_set(),
    }


def chinese_fixture(path):
    font_path = Path(os.environ.get("FOLIORA_TEST_CJK_FONT", Path(os.environ["WINDIR"]) / "Fonts/msyh.ttc"))
    if font_path.is_file():
        pdfmetrics.registerFont(TTFont("FixtureChinese", str(font_path)))
        family = "FixtureChinese"
    else:
        family = "STSong-Light"
        pdfmetrics.registerFont(UnicodeCIDFont(family))
    pdf = Canvas(str(path), pagesize=(612, 792), invariant=True)
    pdf.setFont(family, 17)
    pdf.drawString(46, 735, "双栏文献试样")
    pdf.drawString(46, 574, "阅屿保留原文坐标")
    pdf.drawString(46, 545, "左栏引文用于回源")
    pdf.drawString(332, 574, "右栏文字独立排列")
    pdf.drawString(332, 545, "选区不应跨到此栏")
    pdf.showPage()
    pdf.setPageRotation(90)
    pdf.setFont("Helvetica", 16)
    pdf.drawString(70, 500, "Rotated glyph coordinates")
    pdf.drawString(70, 460, "Select the rotated line")
    pdf.save()
    return font_path.is_file()


def verify(exe, output, packaged):
    data_dir = output / "profile"
    data_dir.mkdir()
    original = output / "Reading field guide.pdf"
    subprocess.run(["node", str(ROOT / "tests/fixture.mjs"), str(original), "500", "12000"], check=True)
    failures = []
    first = "An exact quotation lets you return to the evidence."
    second = "Keep the original page close to every working claim."

    with sync_playwright() as playwright:
        with desktop(playwright, exe, data_dir, output / "first.log", packaged) as (page, pid):
            page.on("pageerror", lambda error: failures.append(str(error)))
            expect(page.get_by_role("heading", name="打开一本书，或一篇论文")).to_be_visible()
            started = time.monotonic()
            open_file(page, pid, original)
            wait_for_paper(page, 1, "Reading and evidence")
            print(f"500-page fixture opened through the Windows file dialog in {time.monotonic() - started:.2f}s", flush=True)
            expect(page.locator("#page-total")).to_have_text("/ 500")
            expect(page.get_by_role("combobox", name="阅读模式")).to_have_value("continuous")
            expect(page.locator("#left-panel")).to_be_hidden()
            expect(page.locator("#reader-title")).to_have_text("Reading field guide")
            expect(page.get_by_role("button", name="目录", exact=True)).to_have_attribute("aria-pressed", "true")
            expect(page.get_by_role("button", name="Return to the source", exact=True)).to_be_visible()

            sidebar = page.get_by_role("button", name="文档库侧栏")
            sidebar.click()
            expect(page.locator("#left-panel")).to_be_visible()
            page.get_by_role("button", name="专注阅读", exact=True).click()
            expect(page.locator("#reader-toolbar")).to_be_hidden()
            expect(page.locator("#tabbar")).to_be_hidden()
            expect(page.locator("#right-panel")).to_be_hidden()
            expect(page.get_by_role("navigation", name="页码导航")).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.locator("#left-panel")).to_be_visible()
            expect(page.locator("#right-panel")).to_be_visible()
            sidebar.click()

            metrics = scroll_metrics(page, pid)
            assert metrics["scrollTop"] > 5000 and 2 <= metrics["maxSlots"] <= 12, metrics
            (output / "scroll-metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
            print(json.dumps(metrics), flush=True)
            change_page(page, 1)
            wait_for_paper(page, 1, "Reading and evidence")
            page.get_by_role("button", name="抓手拖动").click()
            paper = page.locator("#paper-scroll")
            paper_box = paper.bounding_box()
            assert paper_box
            start = (paper_box["x"] + paper_box["width"] * 0.56, paper_box["y"] + paper_box["height"] * 0.62)
            page.mouse.move(*start)
            page.mouse.down()
            page.mouse.move(start[0], start[1] - 120, steps=8)
            page.mouse.up()
            assert paper.evaluate("element => element.scrollTop") >= 100
            page.get_by_role("button", name="文字选择").click()
            change_page(page, 1)
            wait_for_paper(page, 1, "Reading and evidence")
            wheel(page, round(slot(page, 1).bounding_box()["height"] + 55))
            wait_for_paper(page, 2, "Fragments and arguments")
            select_lines(page, 2, first, second)
            page.get_by_role("button", name="黄色高亮").click()
            expect(page.locator(".highlight-row .quote")).to_contain_text("return to the evidence")
            expect(page.locator(".highlight-row .quote")).to_contain_text("Keep the original page")
            expect(slot(page, 2).locator(".mark")).to_have_count(2)

            offset_before = reading_offset(page, 2)
            page.get_by_role("button", name="放大").click()
            expect(page.get_by_role("button", name="适合宽度")).not_to_have_text("适宽")
            wait_for_paper(page, 2, "Fragments and arguments")
            assert abs(reading_offset(page, 2) - offset_before) < 0.015
            expect(slot(page, 2).locator(".mark")).to_have_count(2)
            page.get_by_role("button", name="适合宽度").click()
            wait_for_paper(page, 2, "Fragments and arguments")
            assert abs(reading_offset(page, 2) - offset_before) < 0.015
            width_before = slot(page, 2).bounding_box()["width"]
            sidebar.click()
            wait_until(lambda: slot(page, 2).bounding_box()["width"] < width_before - 25, "Fit width did not update")
            expect(slot(page, 2)).to_have_attribute("data-ready", "true")
            assert abs(reading_offset(page, 2) - offset_before) < 0.02
            sidebar.click()

            mode = page.get_by_role("combobox", name="阅读模式")
            mode.select_option("single")
            expect(page.locator(".page-stage .page-slot")).to_have_count(1)
            wait_for_paper(page, 2, "Fragments and arguments")
            mode.select_option("continuous")
            expect(page.locator(".page-stage .page-slot")).not_to_have_count(1)
            wait_for_paper(page, 2, "Fragments and arguments")

            page.get_by_role("button", name="缩略图", exact=True).click()
            thumb = page.get_by_role("button", name="跳至第 2 页", exact=True)
            expect(thumb).to_have_attribute("data-ready", "true")
            expect(thumb).to_have_attribute("aria-current", "page")
            expect(thumb.locator("canvas")).to_be_visible()
            page.screenshot(path=str(output / "thumbnails.png"))
            page.get_by_role("button", name="跳至第 3 页", exact=True).click()
            wait_for_paper(page, 3, "Return to the source")
            expect(page.get_by_role("button", name="跳至第 3 页", exact=True)).to_have_attribute("aria-current", "page")

            page.get_by_role("button", name="目录", exact=True).click()
            started = time.monotonic()
            page.get_by_role("button", name="Return to the source", exact=True).click()
            wait_for_paper(page, 500, "Archive page 500")
            print(f"Outline jump to page 500 painted in {time.monotonic() - started:.2f}s", flush=True)
            wheel(page, 275)
            wait_until(lambda: reading_offset(page, 500) > 0.12, "The last page did not scroll")
            return_offset = reading_offset(page, 500)
            assert return_offset > 0.12
            page.locator("#show-highlights").click()
            page.locator(".highlight-row .jump").click()
            wait_for_paper(page, 2, "Fragments and arguments")
            expect(slot(page, 2).locator(".mark.located")).to_have_count(2)
            expect(slot(page, 2).locator(".mark.located").first).to_be_in_viewport()
            page.screenshot(path=str(output / "source-jump.png"))
            page.get_by_role("button", name="返回上一位置", exact=True).click()
            wait_for_paper(page, 500, "Archive page 500")
            assert abs(reading_offset(page, 500) - return_offset) < 0.015
            page.keyboard.press("Alt+ArrowRight")
            wait_for_paper(page, 2, "Fragments and arguments")
            page.keyboard.press("Alt+ArrowLeft")
            wait_for_paper(page, 500, "Archive page 500")

            broken = output / "Broken.pdf"
            broken.write_bytes(b"This is not a PDF.")
            open_file(page, pid, broken)
            expect(page.locator("#notice")).to_contain_text("PDF 标头")
            expect(page.locator(".highlight-row .quote")).to_have_count(1)
            wheel(page, 90)
            wait_until(lambda: reading_offset(page, 500) > return_offset + 0.02, "Final progress did not advance")
            expected_restore = reading_offset(page, 500)

        with sqlite3.connect(data_dir / "library.sqlite") as connection:
            assert connection.execute("PRAGMA user_version").fetchone()[0] == 4
            page_number, offset, count = connection.execute("SELECT last_page, last_offset, page_count FROM documents").fetchone()
            assert (page_number, count) == (500, 500)
            assert abs(offset - expected_restore) < 0.01
            assert connection.execute("SELECT page, color FROM highlights").fetchall() == [(2, "yellow")]
        original.unlink()

        with desktop(playwright, exe, data_dir, output / "reopened.log", packaged) as (page, _):
            page.on("pageerror", lambda error: failures.append(str(error)))
            page.get_by_role("button", name="Reading field guide", exact=True).click()
            wait_for_paper(page, 500, "Archive page 500")
            assert abs(reading_offset(page, 500) - expected_restore) < 0.01
            page.screenshot(path=str(output / "restored-position.png"))
            page.locator("#show-highlights").click()
            expect(page.locator(".highlight-row .quote")).to_contain_text("return to the evidence")
            page.locator(".highlight-row .jump").click()
            wait_for_paper(page, 2, "Fragments and arguments")
            expect(slot(page, 2).locator(".mark")).to_have_count(2)
            page.screenshot(path=str(output / "restored.png"))
            page.get_by_role("button", name="删除高亮").click()
            expect(page.locator(".mark")).to_have_count(0)

        cjk = output / "Chinese columns.pdf"
        cjk_profile = output / "cjk-profile"
        cjk_profile.mkdir()
        embedded = chinese_fixture(cjk)
        with desktop(playwright, exe, cjk_profile, output / "cjk.log", packaged) as (page, pid):
            page.on("pageerror", lambda error: failures.append(str(error)))
            open_file(page, pid, cjk)
            wait_for_paper(page, 1, "双栏文献试样")
            select_lines(page, 1, "阅屿保留原文坐标", "左栏引文用于回源")
            page.get_by_role("button", name="黄色高亮").click()
            chinese_quote = page.locator(".highlight-row .quote")
            expect(chinese_quote).to_contain_text("阅屿保留原文坐标")
            expect(chinese_quote).to_contain_text("左栏引文用于回源")
            expect(chinese_quote).not_to_contain_text("右栏")
            expect(slot(page, 1).locator(".mark")).to_have_count(2)
            page.screenshot(path=str(output / "chinese-columns.png"))
            change_page(page, 2)
            wait_for_paper(page, 2, "Rotated glyph coordinates")
            select_lines(page, 2, "Rotated glyph coordinates", "Rotated glyph coordinates", vertical=True)
            page.get_by_role("button", name="蓝色高亮").click()
            expect(page.locator(".highlight-row .quote").last).to_contain_text("Rotated glyph coordinates")
            expect(slot(page, 2).locator(".mark")).to_have_count(1)
            page.screenshot(path=str(output / "rotated.png"))

    with sqlite3.connect(data_dir / "library.sqlite") as connection:
        assert connection.execute("SELECT count(*) FROM highlights").fetchone()[0] == 0
    assert not failures, failures
    print(f"PASS: continuous scroll, single page, thumbnails, jump history, close and reopen, Chinese columns (embedded={embedded}), rotated selection")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", type=Path, default=ROOT / "node_modules/electron/dist/electron.exe")
    parser.add_argument("--packaged", action="store_true")
    options = parser.parse_args()
    results = ROOT / "test-output"
    results.mkdir(exist_ok=True)
    run = Path(tempfile.mkdtemp(prefix="windows-", dir=results))
    print(f"Evidence: {run}", flush=True)
    verify(options.exe.resolve(), run, options.packaged)
