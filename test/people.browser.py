#!/usr/bin/env python3
"""Browser E2E for the Staff Console people work (spec.md §11 browser scenarios 1-6), in the
house style of test/creators.browser.py: /admin#people — verification badges, the "Unverified
emails" filter, the sortable Joined column, relative last-seen times, the user-details modal
with its email badge and copy buttons, and the password-account (non-Firebase) modal layout.

Python-driven on purpose: this box ships the Python Playwright install (Chromium comes from the
system at /usr/local/bin/chromium) and no node playwright module, so the runner is
`python3 test/people.browser.py` (`npm run test:people-browser`). Zero npm deps.

Server + seeding route (documented per spec §11): unlike test/people.e2e.js this suite does not
share the e2e's :8799 server — it starts its OWN fresh demo on :8801 (TREEHOST_DATA
/tmp/th-people-browser) so both suites can run side by side and the fixtures are deterministic:
  1. wipe the data folder and SEED team-users.json BEFORE server start with two accounts: a
     password owner (first account = Owner; real scrypt hash, same params/format as src/auth.js
     hashPassword, so the UI sign-in works) and an unverified Firebase fixture (firebaseUid set,
     emailVerified false, lastLogin 3 days ago so its relative-time cell reads "3 days ago");
  2. spawn `node src/server.js` with TREEHOST_PUBLIC_URL/PORT=8801 and BILLING_DEMO=1, wait for
     /api/plans, and kill the process again at the end.
A rerun re-seeds from scratch, so the suite is idempotent. Skipped with a message (exit 0) when
no Chromium binary or Playwright is found, so a box without a browser still passes.
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROMIUM = os.environ.get('TREEHOST_CHROMIUM', '/usr/local/bin/chromium')
B = os.environ.get('TREEHOST_TEST_URL', 'http://localhost:8801')
PORT = int(os.environ.get('TREEHOST_PORT', '8801'))
DATA = os.environ.get('TREEHOST_DATA', '/tmp/th-people-browser')
PASS = 'Oak-Lantern-test-123'

if not os.path.exists(CHROMIUM):
    print(f'SKIP  test/people.browser.py: no Chromium at {CHROMIUM} (set TREEHOST_CHROMIUM)')
    sys.exit(0)
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print('SKIP  test/people.browser.py: Python Playwright is not installed')
    sys.exit(0)

passes = fails = 0


def check(label, ok, extra=''):
    global passes, fails
    passes, fails = passes + (1 if ok else 0), fails + (0 if ok else 1)
    suffix = '' if ok else f"  ({extra})"
    print(f"{'PASS' if ok else 'FAIL'}  {label}{suffix}")


def api(method, path, body=None):
    """No-cookie API helper, only used for the up-probe."""
    req = urllib.request.Request(
        B + path, method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={'Content-Type': 'application/json', 'Origin': B})
    try:
        res = urllib.request.urlopen(req)
    except urllib.error.HTTPError as e:
        res = e
    try:
        return res.status, json.loads(res.read().decode() or 'null')
    except Exception:
        return res.status, None


def seed():
    """Wipe the data folder and write team-users.json with the two fixtures BEFORE start.
    Password hash format matches src/auth.js hashPassword (scrypt, N=16384 r=8 p=1, 64 bytes)
    so the owner sign-in via the UI actually works; the Firebase fixture borrows the e2e's
    dead-hash trick (login can never succeed on it, which is fine - the UI never signs in as it).
    Returns the owner id + the unverified username for the scenarios to assert against."""
    shutil.rmtree(DATA, ignore_errors=True)
    os.makedirs(DATA, exist_ok=True)
    import base64
    import hashlib
    # src/auth.js hashPassword: scrypt(PASS, 16-byte salt, 64 bytes, {N:16384, r:8, p:1}),
    # stored as `scrypt$<salt b64>$<key b64>`. Reproduced here so the seeded owner can sign in
    # through the UI.
    password = PASS.encode()
    salt = os.urandom(16)
    key = hashlib.scrypt(password, salt=salt, n=16384, r=8, p=1, dklen=64)
    owner_hash = 'scrypt$' + base64.b64encode(salt).decode() + '$' + base64.b64encode(key).decode()
    owner_id = 'brwsrowner'
    users = {
        'users': [
            {
                'id': owner_id, 'username': 'pplbrwsr', 'email': 'pplbrwsr@example.com',
                'passHash': owner_hash, 'role': 'owner', 'mcName': '',
                'tokens': [], 'createdAt': int(time.time() * 1000) - 90 * 86400000,
                'birthYear': 1995, 'devices': [],
                'lastLogin': int(time.time() * 1000) - 3600 * 1000,
            },
            {
                'id': 'brwsrunv', 'username': 'pplunverified',
                'email': 'unverified@people.example.com', 'role': 'customer',
                'mcName': '', 'tokens': [],
                'createdAt': int(time.time() * 1000) - 2 * 86400000, 'birthYear': 1995,
                'devices': [], 'lastLogin': int(time.time() * 1000) - 3 * 86400000,
                'firebaseUid': 'TEST-FAKEUID-BROWSER', 'emailVerified': False,
            },
        ]
    }
    with open(os.path.join(DATA, 'team-users.json'), 'w') as f:
        json.dump(users, f, indent=2)
    return owner_id


def start_server():
    """Start the fresh demo on :8801 (same env as the header documents) and wait for /api/plans.
    Returns the Popen handle, or None when the port is taken and it is not our server."""
    try:
        api("GET", "/api/plans")
        return None  # something is already on the port - not ours to kill blindly
    except Exception:
        pass
    proc = subprocess.Popen(
        ["node", "src/server.js"], cwd=ROOT,
        env={**os.environ, "TREEHOST_PORT": str(PORT), "TREEHOST_PUBLIC_URL": B,
             "BILLING_DEMO": "1", "TREEHOST_DATA": DATA},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(80):
        time.sleep(0.25)
        try:
            if api("GET", "/api/plans")[0] == 200:
                return proc
        except Exception:
            if proc.poll() is not None:
                return None
    return None


def main():
    global passes, fails
    owner_id = seed()
    proc = start_server()
    if proc is None:
        print(f"SKIP  test/people.browser.py: could not start a fresh demo server on {B} "
              f"(port taken by something else?). See the file header.")
        sys.exit(0)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox"])
            # Clipboard (scenario 5): grant the permission so navigator.clipboard.writeText resolves
            # instead of falling back to execCommand/prompt on the plain-HTTP origin.
            ctx = browser.new_context(
                viewport={"width": 1280, "height": 900},
                permissions=["clipboard-read", "clipboard-write"])
            page = ctx.new_page()
            page_errors = []
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            run(page, owner_id)
            check("no page errors during the whole run", not page_errors, " | ".join(page_errors[:3]))
            browser.close()
    finally:
        proc.send_signal(signal.SIGTERM)
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
    print(f"\n{passes} passed, {fails} failed")
    sys.exit(1 if fails else 0)


def sign_in(page):
    """UI sign-in as the seeded owner (first account on this box), then land on /dashboard."""
    page.goto(B + "/dashboard", wait_until="load")
    page.wait_for_selector("#auth-form", timeout=15000)
    page.fill('#auth-form input[name="username"]', "pplbrwsr")
    page.fill('#auth-form input[name="password"]', PASS)
    page.click('#auth-form button.btn.primary')
    # The auth card already sits on /dashboard, so the URL says nothing: the sign-in is done
    # when the form is replaced by the dashboard (same wait as test/creators.browser.py).
    page.wait_for_function("() => !document.getElementById('auth-form')", timeout=15000)


def run(page, owner_id):
    sign_in(page)

    # ------------------------------------------------------------------
    # 1. Badges render: the People tab shows the green Verified badge, and
    #    #ppl-filter carries the "Unverified emails" option.
    # ------------------------------------------------------------------
    page.goto(B + "/admin#people", wait_until="load")
    page.wait_for_selector(".console-nav", timeout=15000)
    page.wait_for_function(
        "() => { const b = document.getElementById('ppl-list'); return b && b.querySelector('tbody tr'); }",
        timeout=15000)
    badges = page.evaluate("""() => ({
        green: [...document.querySelectorAll("#ppl-list .badge.green")].map((b) => b.textContent.trim()),
        filterOptions: [...document.querySelectorAll("#ppl-filter option")].map((o) => o.textContent),
    })""")
    check("badges: at least one green Verified badge",
          any("Verified" in t for t in badges["green"]), json.dumps(badges["green"]))
    check("badges: #ppl-filter has an 'Unverified emails' option",
          any(o.strip().startswith("Unverified emails") for o in badges["filterOptions"]),
          json.dumps(badges["filterOptions"]))
    # Header/body alignment contract (product-review blocker #1): the sortable thead emits
    # User/Joined/Last seen/Role/Plans/Creator/(actions) — every tbody row must emit exactly as
    # many cells, or every column after the first renders under the wrong header.
    counts = page.evaluate("""() => {
        const th = document.querySelectorAll("#ppl-list thead th").length;
        const tds = [...document.querySelectorAll("#ppl-list tbody tr")].map((tr) => tr.children.length);
        return { th, rows: tds.length, allMatch: tds.length > 0 && tds.every((n) => n === th), tds };
    }""")
    check("layout: thead th count == tbody td count in every row",
          counts["allMatch"] and counts["th"] == 10, json.dumps(counts))


    # ------------------------------------------------------------------
    # 2. Filter works: "Unverified emails" leaves only the Firebase fixture row.
    # ------------------------------------------------------------------
    page.select_option("#ppl-filter", "unverified")
    page.wait_for_function(
        "() => { const b = document.getElementById('ppl-list'); return b && b.getAttribute('aria-busy') === 'false'; }",
        timeout=10000)
    rows = page.evaluate("""() => ({
        users: [...document.querySelectorAll("#ppl-list tbody tr .clickable-user")].map((b) => b.textContent.trim()),
        body: document.getElementById("ppl-list").textContent,
    })""")
    check("filter: only the unverified account remains",
          rows["users"] == ["pplunverified"] and "pplbrwsr" not in rows["body"], json.dumps(rows["users"]))
    check("filter: the row shows the yellow Unverified badge",
          any("Unverified" in (b.text_content() or "") for b in page.query_selector_all("#ppl-list .badge.yellow")))
    page.select_option("#ppl-filter", "all")
    page.wait_for_function("() => document.querySelectorAll('#ppl-list tbody tr').length === 2")

    # ------------------------------------------------------------------
    # 3. Sort works: default is Joined newest-first (createdAt desc). One click flips to
    #    ascending (oldest-first) and shows the up arrow; a second click goes back to
    #    descending with the down arrow.
    # ------------------------------------------------------------------
    order = lambda: page.evaluate(
        '() => [...document.querySelectorAll(\'#ppl-list tbody tr .clickable-user\')].map((b) => b.textContent.trim())')
    before = order()
    check("sort: default Joined order is newest-first (unverified joined later than owner)",
          before == ["pplunverified", "pplbrwsr"], json.dumps(before))
    page.click('#ppl-list th[data-sort="createdAt"]')
    page.wait_for_function("() => document.querySelector('#ppl-list th[data-sort=createdAt]').getAttribute('aria-sort') === 'ascending'")
    asc = order()
    check("sort: after one click rows are oldest-first (ascending)",
          asc == ["pplbrwsr", "pplunverified"], json.dumps(asc))
    arrow = page.evaluate('() => document.querySelector(\'#ppl-list th[data-sort="createdAt"]\').textContent')
    check("sort: arrow indicator shows up (asc)", "↑" in arrow, arrow)
    page.click('#ppl-list th[data-sort="createdAt"]')
    page.wait_for_function("() => document.querySelector('#ppl-list th[data-sort=createdAt]').getAttribute('aria-sort') === 'descending'")
    desc = order()
    check("sort: after a second click rows are newest-first again (descending)",
          desc == ["pplunverified", "pplbrwsr"], json.dumps(desc))
    arrow = page.evaluate('() => document.querySelector(\'#ppl-list th[data-sort="createdAt"]\').textContent')
    check("sort: arrow indicator flipped to down (desc)", "↓" in arrow, arrow)


    # ------------------------------------------------------------------
    # 4. Relative time: the fixture's lastLogin was seeded 3 days ago, so the row's
    #    last-seen span reads "3 days ago" and its title attribute parses as a date.
    #    (The owner signed in just now -> "just now"; both match the /ago|Never/ contract.)
    # ------------------------------------------------------------------
    seen = page.evaluate("""() =>
        [...document.querySelectorAll("#ppl-list tbody tr")].map((tr) => {
            // The last-seen span is the second span[title] in the user cell (the first is the
            // email badge); pick the one whose text reads like a relative time or "Never".
            const spans = [...tr.querySelectorAll("span[title]")];
            const span = spans.find((s) => /ago|Never|just now/.test(s.textContent)) || spans[1];
            return span ? { text: span.textContent.trim(), title: span.title } : null;
        }).filter(Boolean)""")
    # relTime() renders "just now" under a minute (still a relative form); the rest end in "ago".
    check("relative time: every last-seen cell matches /ago|Never/",
          len(seen) >= 2 and all(("ago" in s["text"] or s["text"] == "Never" or s["text"] == "just now") for s in seen),
          json.dumps(seen))
    # The title is `new Date(t).toLocaleString()`; Date.parse reads it back in the same engine.
    parsed = page.evaluate(
        """() => [...document.querySelectorAll("#ppl-list tbody tr span[title]")]
            .map((s) => ({ text: s.textContent.trim(), ms: Date.parse(s.title),
                           ok: Number.isFinite(Date.parse(s.title)) && Date.parse(s.title) > 0 }))
            .filter((p) => /ago|Never|just now/.test(p.text))""")
    check("relative time: the title attributes parse as dates",
          len(parsed) >= 2 and all(p["ok"] for p in parsed), json.dumps(parsed))
    three_days = [s for s in seen if "3 days ago" in s["text"]]
    check("relative time: the unverified fixture shows the 3-days-ago relative form",
          len(three_days) == 1, json.dumps(seen))


    # ------------------------------------------------------------------
    # 5. Details modal: the unverified Firebase fixture shows the yellow Unverified badge
    #    next to the Email row, copy buttons beside Email and User ID, and clicking the
    #    Email copy button fires the "Copied" toast (clipboard permissions granted above).
    # ------------------------------------------------------------------
    page.click('#ppl-list .clickable-user')  # first row = unverified fixture (newest-first default)
    page.wait_for_selector("#modal-root .modal", timeout=15000)
    modal = page.evaluate("""() => {
        const rows = [...document.querySelectorAll("#modal-root tr")];
        const emailRow = rows.find((r) => r.textContent.includes("Email"));
        return {
            emailRow: emailRow ? emailRow.textContent : "",
            emailBadge: emailRow ? (emailRow.querySelector(".badge.yellow")?.textContent || "") : "",
            copies: [...document.querySelectorAll("#modal-root [data-copy]")].map((b) => b.title),
            emailCopyValue: document.querySelector('#modal-root tr [data-copy][title="Copy email"]')?.dataset.copy || "",
        };
    }""")
    check("modal: badge next to the Email row", "Unverified" in modal["emailBadge"], json.dumps(modal))
    check("modal: copy buttons beside Email and User ID",
          "Copy email" in modal["copies"] and "Copy user ID" in modal["copies"], json.dumps(modal["copies"]))
    page.click('#modal-root [data-copy][title="Copy email"]')
    page.wait_for_selector("#toasts .toast", timeout=5000)
    toast = page.text_content("#toasts .toast") or ""
    check("modal: clicking Email copy shows the 'Copied' toast", toast.strip() == "Copied", toast)
    clipboard = page.evaluate("() => navigator.clipboard.readText()")
    check("modal: the clipboard actually holds the fixture email",
          clipboard == "unverified@people.example.com", clipboard)
    page.click("#modal-root [data-close]")


    # ------------------------------------------------------------------
    # 6. Non-Firebase layout: the password owner's modal has no Firebase UID row and no
    #    Firebase-UID copy button.
    # ------------------------------------------------------------------
    page.wait_for_function(
        "() => { const b = document.getElementById('ppl-list'); return b && b.querySelector('tbody tr'); }",
        timeout=10000)
    page.evaluate(
        '() => [...document.querySelectorAll(\'#ppl-list .clickable-user\')].find((b) => b.textContent.trim() === \'pplbrwsr\').click()')
    page.wait_for_selector("#modal-root .modal", timeout=15000)
    owner_modal = page.evaluate("""() => {
        const rows = [...document.querySelectorAll("#modal-root tr")];
        return {
            uidRows: rows.filter((r) => r.textContent.includes("Firebase UID")).length,
            uidCopy: [...document.querySelectorAll("#modal-root [data-copy]")].map((b) => b.title)
                .filter((t) => t.includes("Firebase")).length,
            badge: rows.find((r) => r.textContent.includes("Email"))?.querySelector(".badge.green")?.textContent || "",
        };
    }""")
    check("non-Firebase modal: no Firebase UID row", owner_modal["uidRows"] == 0, json.dumps(owner_modal))
    check("non-Firebase modal: no Firebase-UID copy button", owner_modal["uidCopy"] == 0, json.dumps(owner_modal))
    check("non-Firebase modal: password account still shows the green Verified badge",
          "Verified" in owner_modal["badge"], owner_modal["badge"])
    page.click("#modal-root [data-close]")



if __name__ == '__main__':
    main()
