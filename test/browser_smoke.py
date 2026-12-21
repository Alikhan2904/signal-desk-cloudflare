"""Optional real Chromium check; run Wrangler locally before invoking."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = os.getenv("SIGNAL_DESK_URL", "http://127.0.0.1:8787").rstrip("/")
assert base.startswith(("http://127.0.0.1:", "http://localhost:")), "This test is local only."
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("CHROMIUM_PATH") or None,
        args=["--disable-background-networking"],
    )
    first = browser.new_context(viewport={"width": 1260, "height": 900})
    first.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
    page = first.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/")
    expect(page.get_by_text("Local demo", exact=True)).to_be_visible()
    page.get_by_role("button", name="Webhook 429").click()
    expect(page.get_by_role("textbox", name="Case details")).to_have_value(
        "Our fictional endpoint returned HTTP 429 for webhook delivery DL-024. It failed twice."
    )
    page.get_by_role("button", name="Analyze case").click()
    expect(page.get_by_text("Integrations · RB-03", exact=True)).to_be_visible()
    expect(page.get_by_text("P2", exact=True)).to_be_visible()
    page.get_by_role("textbox", name="Case details").fill("Only our test workspace was affected at 16:20 UTC.")
    page.get_by_role("button", name="Analyze case").click()
    expect(page.get_by_text("Includes prior case context.", exact=False).first).to_be_visible()
    page.reload()
    expect(page.get_by_text("Integrations · RB-03", exact=True)).to_be_visible()
    expect(page.get_by_role("log").get_by_text("Only our test workspace was affected at 16:20 UTC.", exact=False).first).to_be_visible()
    expect(page.get_by_text("Is the latest retry succeeding, or is it still failing?", exact=True).last).to_be_visible()
    screenshot = os.getenv("SIGNAL_DESK_SCREENSHOT")
    if screenshot:
        page.locator("#messages").evaluate("node => node.scrollTop = 0")
        page.screenshot(path=Path(screenshot), full_page=True, animations="disabled")
    separate = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    separate.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
    other = separate.new_page()
    other.goto(base+"/")
    expect(other.get_by_text("Your latest note appears here.", exact=True)).to_be_visible()
    expect(other.get_by_role("heading", name="Case conversation")).to_be_visible()
    assert other.evaluate("document.documentElement.scrollWidth === document.documentElement.clientWidth")
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="New case").click()
    expect(page.get_by_text("Your latest note appears here.", exact=True)).to_be_visible()
    page.reload()
    expect(page.get_by_text("Your latest note appears here.", exact=True)).to_be_visible()
    assert not errors, errors
    print("Chromium passed: demo load, sample and follow-up, refresh persistence, isolated mobile session, reset, and no page errors.")
    browser.close()
