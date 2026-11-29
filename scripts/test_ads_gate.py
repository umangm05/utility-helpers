#!/usr/bin/env python3
"""EEA/UK/CH ad gate, browser side (D-UH-ADS-EEA-OWN-CONSENT).

The edge (functions/_middleware.js -> server/ads-region.mjs) swaps Google's
AdSense tag for <meta name="uh-ads-gate"> for EEA/UK/CH visitors. This test
builds that gated copy of dist/ with the real gateHtml() and drives a browser:

  * no choice      -> banner + region note shown, ZERO AdSense requests
  * Essential only -> ZERO AdSense requests (also after a reload)
  * Reject         -> ZERO AdSense requests
  * Accept all     -> exactly one loader request with the site client id,
                      requestNonPersonalizedAds = 1 set before it loads,
                      and it is loaded again on the next page without a prompt
  * withdraw       -> switching Accept all -> Reject reloads with no ad code
  * ungated build  -> region note stays hidden (non-EEA visitors see no change)

The AdSense loader is aborted (hermetic); only the request is observed.

Usage:  python3 scripts/test_ads_gate.py      (needs npm run build first)
"""

from __future__ import annotations

import http.server
import json
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verify import free_port  # noqa: E402

from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
ADS_CLIENT = json.loads((ROOT / "site.config.json").read_text(encoding="utf-8"))["site"]["adsenseClient"]
AD_LOADER = "https://pagead2.googlesyndication.com/"
FAILS: list[str] = []


def check(ok: bool, label: str, detail=None) -> None:
    print(("PASS " if ok else "FAIL ") + label + ("" if ok or detail is None else f"  -> {detail}"))
    if not ok:
        FAILS.append(label)


def gated_copy(dst: Path) -> int:
    shutil.copytree(DIST, dst)
    js = (
        "import { gateHtml } from './server/ads-region.mjs';"
        "import fs from 'node:fs'; import path from 'node:path';"
        "let n = 0; const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f);"
        " if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.html')) {"
        " const g = gateHtml(fs.readFileSync(p, 'utf8')); if (g !== null) { fs.writeFileSync(p, g); n++; } } } };"
        f"walk({json.dumps(str(dst))}); console.log(n);"
    )
    out = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, check=True,
                         capture_output=True, text=True).stdout
    return int(out.strip())


def serve(root: Path, port: int):
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(root), **kw)

        def log_message(self, format, *args):  # noqa: A002
            pass

        def do_POST(self):  # noqa: N802  (/api/e usage events: accept and drop)
            self.rfile.read(int(self.headers.get("content-length") or 0))
            self.send_response(204)
            self.end_headers()

    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


class Visitor:
    def __init__(self, browser, base: str):
        self.ctx = browser.new_context()
        self.ads: list[str] = []
        self.ctx.route(AD_LOADER + "**", lambda r: r.abort())
        self.ctx.on("request", lambda r: self.ads.append(r.url) if r.url.startswith(AD_LOADER) else None)
        self.page = self.ctx.new_page()
        self.base = base

    def open(self, path: str = "/") -> None:
        self.page.goto(self.base + path, wait_until="load")
        self.page.wait_for_timeout(300)

    def choose(self, c: str) -> None:
        self.page.evaluate("(c) => window.uhConsent.set(c)", c)
        self.page.wait_for_timeout(500)

    def visible(self, sel: str) -> bool:
        return self.page.evaluate(f"() => {{ const e = document.querySelector({json.dumps(sel)}); return !!e && !e.hidden; }}")

    def close(self) -> None:
        self.ctx.close()


def main() -> int:
    if not DIST.is_dir():
        print("dist/ missing: run npm run build first")
        return 2
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp) / "eea"
        n = gated_copy(root)
        check(n >= 20, f"gateHtml gated {n} indexable pages", n)
        eea = serve(root, free_port(8841))
        plain = serve(DIST, free_port(8842))
        eea_base = f"http://127.0.0.1:{eea.server_address[1]}"
        plain_base = f"http://127.0.0.1:{plain.server_address[1]}"
        want = AD_LOADER + "pagead/js/adsbygoogle.js?client=" + ADS_CLIENT
        with sync_playwright() as pw:
            browser = pw.chromium.launch()

            v = Visitor(browser, eea_base)
            v.open("/")
            check(v.visible("#uh-consent"), "EEA, no choice: banner shown")
            check(v.visible("[data-uh-ads-note]"), "EEA, no choice: region ad note shown")
            check(v.ads == [], "EEA, no choice: no AdSense request", v.ads)
            v.open("/word-counter/")
            check(v.ads == [], "EEA, no choice, 2nd page: no AdSense request", v.ads)
            v.close()

            for c in ("essential", "reject"):
                v = Visitor(browser, eea_base)
                v.open("/")
                v.choose(c)
                v.open("/json-formatter/")
                check(v.ads == [], f"EEA, {c}: no AdSense request (incl. after navigation)", v.ads)
                v.close()

            v = Visitor(browser, eea_base)
            v.open("/")
            v.choose("all")
            check(v.ads == [want], "EEA, Accept all: one loader request with the site client id", v.ads)
            npa = v.page.evaluate("() => window.adsbygoogle && window.adsbygoogle.requestNonPersonalizedAds")
            check(npa == 1, "EEA, Accept all: requestNonPersonalizedAds = 1", npa)
            v.ads.clear()
            v.open("/word-counter/")
            check(v.ads == [want], "EEA, Accept all: loads on the next page without a prompt", v.ads)
            check(not v.visible("#uh-consent"), "EEA, Accept all: banner stays closed")
            v.ads.clear()
            with v.page.expect_navigation():
                v.page.evaluate("() => window.uhConsent.set('reject')")
            v.page.wait_for_timeout(500)
            tags = v.page.evaluate("() => document.querySelectorAll('script[src*=adsbygoogle]').length")
            check(v.ads == [] and tags == 0, "EEA, withdraw (Accept all -> Reject): reload, no ad code", (v.ads, tags))
            v.close()

            v = Visitor(browser, plain_base)
            v.open("/")
            check(not v.visible("[data-uh-ads-note]"), "non-EEA: region ad note hidden")
            check(v.ads == [want], "non-EEA: standard tag requested with no choice made", v.ads)
            v.close()
            browser.close()
        eea.shutdown()
        plain.shutdown()
    print(f"\n{'FAILED: ' + str(len(FAILS)) if FAILS else 'OK'}")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
