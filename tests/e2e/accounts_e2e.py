"""Clicks through accounts in a real browser, with a pretend Firebase (fake_sdk.js). Real Firebase isn't touched.

    python3 tests/e2e/accounts_e2e.py [folder for screenshots]        needs playwright and Chrome
"""
import json, mimetypes, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
SITE, OLD = "https://neurobridge-36c1b.web.app/", "https://rama-llama.github.io/neurobridge/"
FAKE = (ROOT / "tests/e2e/fake_sdk.js").read_text()
FIELDS = {"v", "ageConfirmed", "displayName", "progress", "resets", "code", "createdAt", "updatedAt"}


class Server:
    def __init__(self):
        self.users, self.docs, self.pw, self.down, self.next_popup, self.log = {}, {}, {}, False, "sam@x.org", []

    def call(self, op, a):
        self.log.append(op)
        if self.down: return {"error": "auth/network-request-failed"}
        by_email = {u["email"]: u for u in self.users.values()}
        def new(email, p):
            u = {"uid": f"u{len(self.log)}", "email": email, "emailVerified": p != "password", "providers": [p]}
            self.users[u["uid"]] = u
            return u
        if op == "user": return self.users.get(a[0])
        if op == "popup": return by_email.get(self.next_popup) or new(self.next_popup, a[0])
        if op == "signup":
            if a[0] in by_email: return {"error": "auth/email-already-in-use"}
            self.pw[a[0]] = a[1]; return new(a[0], "password")
        if op == "login": return by_email[a[0]] if self.pw.get(a[0]) == a[1] else {"error": "auth/invalid-credential"}
        if op == "reauth": return {"error": "auth/wrong-password"} if a[0] and self.pw.get(a[0]) != a[1] else True
        if op == "link": self.users[a[0]]["providers"].append(a[1]); return self.users[a[0]]
        if op == "unlink": self.users[a[0]]["providers"].remove(a[1]); return self.users[a[0]]
        if op == "deluser": del self.users[a[0]]; return True
        if op in ("verify", "reset"): return True
        assert a[0] == a[1], "someone touched another person's document"
        if op == "get": return self.docs.get(a[1])
        if op == "del": self.docs.pop(a[1], None); return True
        if op == "set":
            assert set(a[2]) == FIELDS and a[2]["ageConfirmed"] is True, a[2]
            self.docs[a[1]] = a[2]; return True
        if op == "update":
            assert set(a[2]) == {"displayName", "progress", "resets", "code", "updatedAt"}, a[2]
            self.docs[a[1]].update(a[2]); return True
        raise AssertionError(op)


def main():
    srv = Server()
    with sync_playwright() as p:
        chrome = p.chromium.launch(channel="chrome")
        problems, sdk = [], []

        def computer(w=1280, h=1000, scheme="dark"):
            ctx = chrome.new_context(viewport={"width": w, "height": h}, color_scheme=scheme, accept_downloads=True)
            ctx.expose_function("__srv", srv.call)

            def serve(route):
                url = route.request.url.split("#")[0].split("?")[0]
                if "/firebasejs/ui/" in url: return route.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="gray"/></svg>', content_type="image/svg+xml")
                if "/firebasejs/" in url: sdk.append(url); return route.fulfill(body=FAKE if url.endswith("app.js") else f'export * from "{url.rsplit("/", 1)[0]}/firebase-app.js";', content_type="text/javascript", headers={"access-control-allow-origin": "*"})
                for base in (SITE, OLD):
                    if url.startswith(base):
                        f = ROOT / url[len(base):]
                        f = f / "index.html" if f.is_dir() else f
                        return route.fulfill(path=f, content_type=mimetypes.guess_type(f.name)[0] or "text/plain") if f.exists() else route.fulfill(status=404)
                return route.abort()
            ctx.route("**/*", serve)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: "pyodide" in str(e) or problems.append(str(e)))
            return pg

        def shot(pg, name):
            if SHOTS: pg.screenshot(path=SHOTS / f"{name}.png", full_page=True)

        def answer(pg, item, value):
            pg.fill(f"#a-{'euler' if item == 'euler-unstable' else item}", value); pg.click(f'[data-check="{item}"]')

        # 1. No account: works, says so, and loads nothing from Firebase.
        a = computer(); a.goto(SITE + "learn/lif/")
        expect(a.locator("#save-box")).to_be_visible(); expect(a.locator("#account-link")).to_have_text("Sign in")
        answer(a, "rheobase", "1.5"); expect(a.locator("#prog-count")).to_have_text("1 of 6")
        a.fill("#py-code", "# from computer A")
        assert not sdk, sdk
        a.locator("#save-box").scroll_into_view_if_needed(); SHOTS and a.screenshot(path=SHOTS / "1b-save-box.png"); shot(a, "1-lesson-signed-out"); print("ok  visitors without an account never load Firebase")

        # 2. Create an account with Google: age is asked, progress comes along, back to the lesson.
        a.click("#save-box a.btn"); expect(a.locator("#v-form")).to_be_visible(); shot(a, "2-sign-in")
        a.click("#providers button"); expect(a.locator("#msg")).to_contain_text("13 or older"); assert not srv.users
        a.check("#age"); a.click("#providers button")
        a.wait_for_url("**/learn/lif/"); expect(a.locator(".welcome")).to_contain_text("The challenge you finished")
        expect(a.locator("#save-line")).to_contain_text("Saved to your account"); expect(a.locator("#save-box")).to_be_hidden()
        doc = next(iter(srv.docs.values())); assert "rheobase" in doc["progress"]["lif"] and doc["code"]["lif"]["text"] == "# from computer A"
        shot(a, "3-lesson-signed-in"); print("ok  new account keeps earlier progress")

        # 3. New work is saved by itself.
        answer(a, "max-rate", "200"); a.wait_for_timeout(1500); assert "max-rate" in doc["progress"]["lif"]; print("ok  new work saves by itself")

        # 4. Another computer, with its own earlier work.
        b = computer(); b.goto(SITE + "learn/lif/"); answer(b, "euler-unstable", "20"); b.fill("#py-code", "# from computer B")
        b.click("#account-link"); b.click("#switch"); b.click("#providers button"); b.wait_for_url("**/learn/lif/")
        expect(b.locator("#prog-count")).to_have_text("3 of 6"); expect(b.locator("#py-code")).to_have_value("# from computer A")
        expect(b.locator("#py-other")).to_be_visible(); b.click("#py-other"); expect(b.locator("#py-code")).to_have_value("# from computer B")
        b.wait_for_timeout(4800); assert doc["code"]["lif"]["text"] == "# from computer B"; print("ok  two computers combine, no code lost")

        # 5. Reset travels too.
        b.click("#prog-reset"); b.wait_for_timeout(1200); a.reload(); expect(a.locator("#prog-count")).to_have_text("0 of 6"); print("ok  reset reaches the other computer")

        # 6. Account page: name, connect, download.
        answer(a, "rheobase", "1.5"); a.wait_for_timeout(1200)
        a.click("#account-link"); expect(a.locator("#v-account")).to_be_visible()
        a.fill("#name", "Sam <b>"); a.click("#name-form button"); expect(a.locator("#name-msg")).to_have_text("Saved.")
        shot(a, "4-account")
        with a.expect_download() as d: a.click("#download")
        data = json.loads(Path(d.value.path()).read_text()); assert data["account"]["displayName"] == "Sam <b>" and "rheobase" in data["progress"]["lif"]
        a.click('[aria-label="Connect Email and password"]'); a.fill("#new-pw", "longenough"); a.click("#pw-form button"); expect(a.locator("#ways-msg")).to_have_text("Password added.")
        a.goto(SITE); expect(a.locator("#account-link")).to_contain_text("Sam <b>"); expect(a.locator("#lif-state")).to_have_text("1 of 6 done"); print("ok  account page: name, download, second way to sign in")
        a.goto(SITE + "workbench/"); expect(a.locator("#account-link")).to_contain_text("Sam"); shot(a, "5-workbench")

        # 7. Sign out offline is refused; online it clears the browser. The next person starts clean.
        a.goto(SITE + "learn/lif/"); expect(a.locator("#save-line")).to_contain_text("Saved to"); srv.down = True; answer(a, "max-rate", "200"); expect(a.locator("#save-line")).to_contain_text("back online", timeout=6000)
        srv.down = False; a.evaluate("dispatchEvent(new Event('online'))"); expect(a.locator("#save-line")).to_contain_text("Saved to your account"); assert "max-rate" in doc["progress"]["lif"]
        a.goto(SITE + "account/"); a.click("#sign-out"); a.wait_for_url(SITE); expect(a.locator("#lif-state")).to_have_text("Open")
        a.goto(SITE + "sign-in/"); a.check("#age"); a.fill("#email", "kim@x.org"); a.fill("#password", "short"); a.click("#go"); expect(a.locator("#msg")).to_contain_text("8 characters")
        a.fill("#password", "longenough"); a.click("#go"); a.wait_for_url("**/account/"); expect(a.locator("#saved-list")).to_contain_text("0 of 6"); expect(a.locator("#verify")).to_be_visible()
        assert len(srv.docs) == 2 and len(doc["progress"]["lif"]) == 2; print("ok  shared computer: next person starts clean")

        # 8. Delete, with the wrong password first.
        a.click("#del-ask"); a.fill("#del-pw", "nope"); a.click("#del-go"); expect(a.locator("#del-msg")).to_contain_text("password"); assert len(srv.docs) == 2
        a.fill("#del-pw", "longenough"); a.click("#del-go"); a.wait_for_url(SITE); assert len(srv.docs) == 1 and len(srv.users) == 1; print("ok  delete removes the data and the sign-in")

        # 9. Signed in without ticking the box: asked. Under 13: nothing kept.
        c = computer(); srv.next_popup = "young@x.org"; c.goto(SITE + "sign-in/"); c.click("#switch"); c.click("#providers button"); expect(c.locator("#v-age")).to_be_visible(); assert len(srv.docs) == 1
        c.click("#age-no"); expect(c.locator("#v-young")).to_be_visible(); assert len(srv.docs) == 1 and len(srv.users) == 1; print("ok  under 13: nothing kept")

        # 10. A bad "next" can't send people elsewhere. The old site shows no sign-in. The move link works.
        srv.next_popup = "sam@x.org"; c.goto(SITE + "sign-in/?next=https://evil.example/"); c.click("#switch"); c.click("#providers button"); c.wait_for_url("**/account/")
        o = computer(); o.goto(OLD + "learn/lif/"); answer(o, "rheobase", "1.5"); expect(o.locator("#account-link")).to_be_hidden(); expect(o.locator("#save-box")).to_be_hidden()
        o.goto(OLD + "sign-in/"); expect(o.locator("#v-off")).to_be_visible(); expect(o.locator("#card")).to_be_hidden()
        frag = o.evaluate("(async()=>{const m=await import('/neurobridge/assets/js/account/move.js');return m.packMove(JSON.parse(localStorage['neurobridge.progress.v1']))})()")
        o.goto(SITE + "learn/lif/#" + frag); expect(o.locator("#prog-count")).to_have_text("1 of 6"); assert "#" not in o.url; print("ok  old site unchanged, and its progress can move over")

        # 11. Light mode and a phone: nothing wider than the screen.
        for path, name in (("sign-in/", "signin"), ("privacy/", "privacy"), ("learn/lif/", "lesson"), ("", "home")):
            m = computer(390, 844, "light"); m.goto(SITE + path); m.wait_for_timeout(400); shot(m, f"phone-{name}")
            assert m.evaluate("document.documentElement.scrollWidth") <= 390, path
        c.set_viewport_size({"width": 390, "height": 844}); c.wait_for_timeout(300); shot(c, "phone-account"); assert c.evaluate("document.documentElement.scrollWidth") <= 390
        print("ok  fits a phone")
        assert not problems, problems
        chrome.close()
    print("all passed")


main()
