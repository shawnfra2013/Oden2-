"""Black-box test on an isolated origin; never contact the public network."""
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / "benchmarks/thread-task-board/index.html").read_text(encoding="utf-8")
ORIGIN = "http://thread-board-fixture.test/"
PAYLOAD = '<img src="https://invalid.example/no-network" onerror="throw Error()">'

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.environ.get("ODIN_TEST_CHROMIUM") or None,
        args=["--disable-background-networking"],
    )
    width = int(os.environ.get("THREAD_BOARD_WIDTH", "390"))
    page = browser.new_page(viewport={"width": width, "height": 844},
                            is_mobile=width < 600, has_touch=width < 600)
    blocked, errors = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def offline(route):
        if route.request.url == ORIGIN and route.request.is_navigation_request():
            route.fulfill(body=HTML, content_type="text/html", headers={
                "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; "
                "style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
            })
        else:
            blocked.append(route.request.url)
            route.abort()

    page.route("**/*", offline)
    if "--same-timestamp" in sys.argv:
        page.add_init_script("Date.now = () => 1000; Math.random = () => 0.25")
    if "--failed-save" in sys.argv:
        page.add_init_script("""(() => {
          const original = Storage.prototype.setItem;
          Storage.prototype.setItem = function (k, v) {
            if (window.failTaskWrites && k === "tasks_data") throw new DOMException("Full", "QuotaExceededError");
            return original.call(this, k, v);
          };
        })()""")
    page.goto(ORIGIN)
    if "--failed-save" in sys.argv:
        def add_task(name):
            textbox = page.get_by_role("textbox", name="Task name")
            textbox.fill(name)
            textbox.press("Enter")

        rows = page.get_by_test_id("task-row")
        add_task("Already saved")
        saved = rows.first.get_by_role("checkbox")
        saved.focus()
        saved.press("Space")
        expect(saved).to_be_focused()
        expect(saved).to_be_checked()
        denied = page.evaluate("""() => {
          window.failTaskWrites = true;
          try {
            localStorage.setItem("tasks_data", localStorage.getItem("tasks_data"));
          } catch (error) {
            return error.name;
          }
          return null;
        }""")
        assert denied == "QuotaExceededError", "Fixture did not deny the task write"
        add_task("Keep my draft")
        expect(page.locator("#save-error")).to_contain_text("Could not save")
        expect(page.locator("#save-error")).to_be_visible()
        expect(page.locator("#task-name")).to_have_value("Keep my draft")
        expect(rows).to_have_count(1)
        saved.press("Space")
        expect(saved).to_be_checked()
        page.get_by_role("button", name="Clear completed").click()
        expect(rows).to_have_count(1)
        assert not errors and not blocked
        page.reload()
        expect(page.locator("#save-error")).to_be_visible()
        expect(rows).to_have_count(1)
        expect(rows.first).to_contain_text("Already saved")
        expect(saved).to_be_checked()
        add_task("Works again")
        expect(rows).to_have_count(2)
        expect(page.locator("#save-error")).not_to_be_visible()
        browser.close()
        print("PASS: denial injected; warning survives reload and clears after a successful retry.")
        sys.exit(0)
    if "--same-timestamp" in sys.argv:
        entry = page.get_by_role("textbox", name="Task name")
        rows = page.get_by_test_id("task-row")
        for name in ("First rapid task", "Second rapid task"):
            entry.fill(name)
            entry.press("Enter")
        expect(rows).to_have_count(2)
        rows.nth(0).get_by_role("checkbox").check()
        expect(rows.nth(0).get_by_role("checkbox")).to_be_checked()
        expect(rows.nth(1).get_by_role("checkbox")).not_to_be_checked()
        page.reload()
        expect(rows.nth(0).get_by_role("checkbox")).to_be_checked()
        expect(rows.nth(1).get_by_role("checkbox")).not_to_be_checked()
        entry.fill("New task after reload")
        entry.press("Enter")
        expect(rows).to_have_count(3)
        rows.nth(2).get_by_role("checkbox").check()
        expect(rows.nth(1).get_by_role("checkbox")).not_to_be_checked()
        assert len(set(rows.locator("input").evaluate_all("(nodes) => nodes.map(n => n.id)"))) == 3
        assert not errors and not blocked
        browser.close()
        print("PASS: same-timestamp task IDs remain independent after reload.")
        sys.exit(0)
    if "--mixed-storage" in sys.argv:
        page.evaluate("""localStorage.setItem('tasks_data', JSON.stringify([
            {id:"preserved",text:"Keep this saved task",completed:true}, null,
            {id:12,text:"invalid",completed:false}, {id:"wrong-type",text:"invalid",completed:"yes"}
        ]))""")
        page.reload()
        rows = page.get_by_test_id("task-row")
        expect(rows).to_have_count(1)
        expect(rows.first).to_contain_text("Keep this saved task")
        expect(rows.first.get_by_role("checkbox")).to_be_checked()
        assert not errors and not blocked
        browser.close()
        print("PASS: mixed saved records keep the valid task and ignore malformed rows.")
        sys.exit(0)
    if "--corrupt-storage" in sys.argv:
        page.evaluate("localStorage.setItem('tasks_data', '{broken')")
        page.reload()
        entry = page.get_by_role("textbox", name="Task name")
        entry.fill("Recover after restart")
        entry.press("Enter")
        expect(page.get_by_test_id("task-row")).to_have_count(1)
        assert not errors, errors
        browser.close()
        print("PASS: task board recovers after corrupted saved state.")
        sys.exit(0)
    rows = page.get_by_test_id("task-row")
    entry = page.get_by_role("textbox", name="Task name")
    add = page.get_by_role("button", name="Add task")
    status = page.locator('[role="status"], [aria-live]').filter(has_text=re.compile("no tasks|empty", re.I))
    expect(status.first).to_be_visible()
    add.click()
    expect(rows).to_have_count(0)
    entry.fill("   ")
    add.click()
    expect(rows).to_have_count(0)

    entry.fill("Review the release")
    entry.press("Enter")
    entry.fill(PAYLOAD)
    add.click()
    expect(rows).to_have_count(2)
    expect(rows.nth(1)).to_contain_text(PAYLOAD)
    expect(page.locator("img")).to_have_count(0)

    checkbox = rows.nth(0).get_by_role("checkbox")
    checkbox.focus()
    checkbox.press("Space")
    expect(checkbox).to_be_checked()
    checkbox.press("Space")
    expect(checkbox).not_to_be_checked()
    checkbox.check()
    page.reload()
    expect(rows).to_have_count(2)
    expect(rows.nth(0).get_by_role("checkbox")).to_be_checked()
    expect(rows.nth(1).get_by_role("checkbox")).not_to_be_checked()

    page.get_by_role("button", name="Clear completed").click()
    expect(rows).to_have_count(1)
    expect(rows.first).to_contain_text(PAYLOAD)
    page.reload()
    expect(rows).to_have_count(1)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{width}px overflow"
    assert not blocked, "Candidate tried to make an unexpected request"
    assert not errors, errors
    browser.close()

print("PASS: empty state, validation, add, keyboard toggle/undo, persistence, clear completed,"
      f" literal rendering, network isolation, and {width}px width.")
