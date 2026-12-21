"""Integration test against a running local Wrangler instance, no dependencies."""
import http.cookiejar
import json
import os
import urllib.error
import urllib.request

base = os.getenv("SIGNAL_DESK_URL", "http://127.0.0.1:8787").rstrip("/")
assert base.startswith(("http://127.0.0.1:", "http://localhost:")), "This test is local only."

def browser():
    return urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
    )

def call(client, path, method="GET", data=None, origin=base):
    headers = {"Origin": origin}
    if data is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(data).encode()
    req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with client.open(req, timeout=5) as res:
            mime = res.headers.get_content_type()
            raw = res.read()
            return res.status, res.headers, json.loads(raw) if mime=="application/json" else raw
    except urllib.error.HTTPError as e:
        return e.code, e.headers, json.loads(e.read())

a, b = browser(), browser()
code, headers, html = call(a, "/")
assert code == 200 and b"Signal Desk" in html and "Content-Security-Policy" in headers
for asset in ("/desk.css", "/desk.js"):
    assert call(a, asset)[0] == 200
session, headers, data = call(a, "/api/session")
assert session == 200 and data["demo"] is True and not data["turns"]
assert "HttpOnly" in headers["Set-Cookie"]
status, headers, data = call(a, "/api/triage", "POST", {"text":"An Acme Demo invoice was billed twice."})
assert status == 200 and data["turns"][-1]["card"]["category"] == "BILLING"
assert data["turns"][-1]["mode"] == "fixture"
assert "HttpOnly" in headers["Set-Cookie"]
status, _, data = call(a, "/api/triage", "POST", {"text":"It only affected our test workspace."})
assert status == 200 and len(data["turns"]) == 4
assert data["turns"][-1]["card"]["reference"] == "RB-02"
_, _, remembered = call(a, "/api/session")
assert len(remembered["turns"]) == 4
assert not call(b, "/api/session")[2]["turns"]
assert call(a, "/api/triage", "POST", {"text":"wrong origin"}, "https://unrelated.example")[0] == 403
assert call(a, "/api/session", "DELETE")[0] == 200
assert not call(a, "/api/session")[2]["turns"]
print("Wrangler HTTP passed: HTML/assets, cookies, SQLite Durable Object writes/read, follow-up, isolation, cross-origin reject, and deletion.")
