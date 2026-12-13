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
    page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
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
    page.goto(ORIGIN)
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
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "390px overflow"
    assert not blocked, "Candidate tried to make an unexpected request"
    assert not errors, errors
    browser.close()

print("PASS: empty state, validation, add, keyboard toggle/undo, persistence, clear completed,"
      " literal rendering, network isolation, and mobile width.")
