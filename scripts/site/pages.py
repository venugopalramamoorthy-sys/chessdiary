#!/usr/bin/env python3
"""Maintenance for the static site in web/ (the marketing + content pages).

    python scripts/site/pages.py dates     # write "Published / Updated" lines from each page's JSON-LD
    python scripts/site/pages.py index     # regenerate the guide cards on /guides/ (categories, dates, reading time)
    python scripts/site/pages.py sitemap   # regenerate web/sitemap.xml from the pages' real modified dates
    python scripts/site/pages.py all       # dates + index + sitemap
    python scripts/site/pages.py check     # deploy gate: fails on drift, drafts, broken links, missing GA tag

Dates have exactly one source each: an Article page's JSON-LD (datePublished /
dateModified), or <meta name="last-modified"> on pages without JSON-LD. Edit
those when the content really changes, then run `all`. deploy.sh runs `check`,
which refuses to deploy if anything generated is out of date.

Drafts: a page marked <meta name="robots" content="noindex"> is a draft (or a
utility page). It is left out of the sitemap, and no public page may link to it.
A public page may not show the text "TODO" -- unfinished writing stays in HTML
comments (<!-- TODO(venu): ... -->) or on a noindex draft page.
"""
from __future__ import annotations

import html
import json
import math
import re
import sys
from datetime import date
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
SITE = "https://chessdiary.app"
GA_ID = "G-8KWDLD0JLY"
GA_STREAM_LINE = "gtag('config', 'G-T6JH6LZ7VD');"  # Firebase-linked "ChessDiary Web" stream

# Guide categories for /guides/ (slug -> category). New guides must be added here.
CATEGORIES = [
    ("Tactics", "Patterns you can learn to see on the board, and a routine for calculating them."),
    ("Endgames", "The endings that quietly decide games."),
    ("Openings & Structure", "How to start a game sensibly and read the pawn skeleton that follows."),
    ("Improving / Review", "How to review, track and learn from your own games."),
    ("Scoresheets & Import", "Getting a game off paper or out of another app and into a form you can analyse."),
    ("Using ChessDiary", "How the app analyses your games, and what happens when the engine is unavailable."),
]
GUIDE_CATEGORY = {
    "common-chess-blunders": "Tactics",
    "back-rank-mate-how-to-stop-it": "Tactics",
    "knight-forks-how-to-spot-them": "Tactics",
    "pins-skewers-and-discovered-attacks": "Tactics",
    "checkmate-patterns-every-player-should-know": "Tactics",
    "candidate-moves-and-calculation": "Tactics",
    "king-and-pawn-endgames-opposition-key-squares": "Endgames",
    "chess-opening-principles": "Openings & Structure",
    "pawn-structure-basics": "Openings & Structure",
    "centipawns-and-win-probability": "Improving / Review",
    "how-to-review-a-tournament-loss": "Improving / Review",
    "chess-time-management-classical-games": "Improving / Review",
    "what-to-record-in-a-chess-journal": "Improving / Review",
    "how-to-read-a-chess-scoresheet": "Scoresheets & Import",
    "photographing-a-scoresheet-for-ocr": "Scoresheets & Import",
    "scoresheet-ocr-messy-handwriting": "Scoresheets & Import",
    "pgn-import-vs-chess-com-lichess-sync": "Scoresheets & Import",
    "how-to-read-a-stockfish-analysis-report": "Using ChessDiary",
    "what-happens-when-stockfish-is-unreachable": "Using ChessDiary",
}
WORDS_PER_MINUTE = 220

# Links that are fine to point at even though the target is noindex / not a static page.
LINK_EXCEPTIONS = ("/app", "/404.html", "/g/", "/games/")


# ── page model ────────────────────────────────────────────────────────────

class Page:
    def __init__(self, path: Path):
        self.path = path
        rel = path.relative_to(WEB).as_posix()
        self.rel = rel
        if rel == "landing/index.html":
            self.url = "/"
        elif rel.endswith("index.html"):
            self.url = "/" + rel[: -len("index.html")]
        else:
            self.url = "/" + rel
        self.text = path.read_text(encoding="utf-8")

    @property
    def noindex(self) -> bool:
        return bool(re.search(r'<meta name="robots" content="[^"]*noindex', self.text))

    @property
    def public(self) -> bool:
        return not self.noindex and self.url != "/404.html"

    def jsonld(self) -> list[dict]:
        out = []
        for block in re.findall(r'(?s)<script type="application/ld\+json">(.*?)</script>', self.text):
            out.append(json.loads(block))
        return out

    def article(self) -> dict | None:
        for d in self.jsonld():
            if d.get("@type") in ("Article", "WebApplication") and d.get("dateModified"):
                return d
        return None

    def published(self) -> str | None:
        a = self.article()
        return a.get("datePublished") if a else None

    def modified(self) -> str | None:
        a = self.article()
        if a:
            return a["dateModified"]
        m = re.search(r'<meta name="last-modified" content="(\d{4}-\d\d-\d\d)">', self.text)
        return m.group(1) if m else None

    def main_text(self) -> str:
        m = re.search(r"(?s)<main[^>]*>(.*)</main>", self.text)
        body = m.group(1) if m else self.text
        body = re.sub(r"(?s)<!--.*?-->", " ", body)
        body = re.sub(r"(?s)<(script|style|svg)[^>]*>.*?</\1>", " ", body)
        return html.unescape(re.sub(r"<[^>]+>", " ", body))

    def visible_text(self) -> str:
        body = re.search(r"(?s)<body[^>]*>(.*)</body>", self.text)
        body = body.group(1) if body else self.text
        body = re.sub(r"(?s)<!--.*?-->", " ", body)
        body = re.sub(r"(?s)<(script|style)[^>]*>.*?</\1>", " ", body)
        return html.unescape(re.sub(r"<[^>]+>", " ", body))

    def write(self, text: str) -> bool:
        if text != self.text:
            self.path.write_text(text, encoding="utf-8", newline="")
            self.text = text
            return True
        return False


def pages() -> list[Page]:
    out = []
    for p in sorted(WEB.rglob("*.html")):
        rel = p.relative_to(WEB).as_posix()
        if rel == "index.html":  # the Flutter app shell, served at /app
            continue
        out.append(Page(p))
    return out


def nice(d: str) -> str:
    y, m, dd = (int(x) for x in d.split("-"))
    return date(y, m, dd).strftime("%-d %B %Y") if sys.platform != "win32" else date(y, m, dd).strftime("%#d %B %Y")


def short(d: str) -> str:
    y, m, dd = (int(x) for x in d.split("-"))
    return date(y, m, dd).strftime("%-d %b %Y") if sys.platform != "win32" else date(y, m, dd).strftime("%#d %b %Y")


def reading_minutes(p: Page) -> int:
    return max(1, math.ceil(len(re.findall(r"[A-Za-z0-9'’-]+", p.main_text())) / WORDS_PER_MINUTE))


# ── dates ─────────────────────────────────────────────────────────────────

DATES_CSS = "    .page-dates { font-size: 12.5px; color: var(--muted); font-style: italic; margin: -32px 0 40px; }\n"


def dates_line(p: Page) -> str | None:
    pub, mod = p.published(), p.modified()
    if not pub:
        return None
    parts = [f'Published <time datetime="{pub}">{nice(pub)}</time>']
    if mod and mod != pub:
        parts.append(f'Updated <time datetime="{mod}">{nice(mod)}</time>')
    return '<p class="page-dates">' + " · ".join(parts) + "</p>"


def dated_page(p: Page) -> bool:
    return (p.url.startswith("/guides/") and p.url != "/guides/") or (
        p.url.startswith("/sample-analysis/") and p.url != "/sample-analysis/")


def apply_dates(p: Page) -> str:
    text = p.text
    line = dates_line(p)
    if not line:
        return text
    text = re.sub(r'\n?\s*<p class="page-dates">.*?</p>', "", text)
    m = re.search(r'(\n(\s*)<p class="byline">.*?</p>)', text)
    if not m:
        raise SystemExit(f"{p.rel}: no byline to put the dates under")
    text = text[: m.end()] + "\n" + m.group(2) + line + text[m.end():]
    if ".page-dates" not in text:
        text = re.sub(r"(\n\s*\.byline \{[^\n]*\}\n)", lambda mm: mm.group(1) + DATES_CSS, text, count=1)
        if ".page-dates" not in text:
            raise SystemExit(f"{p.rel}: no .byline CSS rule to add .page-dates after")
    return text


def cmd_dates() -> None:
    n = sum(p.write(apply_dates(p)) for p in pages() if dated_page(p))
    print(f"dates: updated {n} page(s)")


# ── guides index ──────────────────────────────────────────────────────────

INDEX_START, INDEX_END = "<!-- guides:start (generated by scripts/site/pages.py index) -->", "<!-- guides:end -->"
CARD_CSS = "    .guide-meta { font-size: 12px; color: var(--muted); font-style: italic; margin-top: 10px; display: block; }\n"


def index_text(index: Page, by_url: dict[str, Page]) -> str:
    text = index.text
    cards = {}
    for m in re.finditer(r'(?s)<a class="guide-card" href="/guides/([^/]+)/">\s*<span class="guide-number">([^<]*)</span>\s*'
                         r'<div class="guide-title">(.*?)</div>\s*<div class="guide-desc">(.*?)</div>', text):
        cards[m.group(1)] = (m.group(2), m.group(3), m.group(4))
    guide_slugs = {p.url.split("/")[2] for p in by_url.values() if p.url.startswith("/guides/") and p.url != "/guides/" and p.public}
    missing = guide_slugs - set(GUIDE_CATEGORY)
    if missing:
        raise SystemExit(f"guides without a category in scripts/site/pages.py: {sorted(missing)}")
    nocard = guide_slugs - set(cards)
    if nocard:
        raise SystemExit(f"guides with no card on /guides/ yet (add one by hand first): {sorted(nocard)}")
    out = [INDEX_START]
    for cat, note in CATEGORIES:
        slugs = [s for s in GUIDE_CATEGORY if GUIDE_CATEGORY[s] == cat and s in guide_slugs]
        if not slugs:
            continue
        pg = {s: by_url[f"/guides/{s}/"] for s in slugs}
        slugs.sort(key=lambda s: (pg[s].published() or "", cards[s][0]), reverse=True)
        out.append(f'    <h2 class="section-title">{html.escape(cat)}</h2>')
        out.append(f'    <p class="section-note">{html.escape(note)}</p>')
        out.append('    <div class="guide-list">')
        for s in slugs:
            num, title, desc = cards[s]
            p = pg[s]
            meta = f"Published {short(p.published())}"
            if p.modified() != p.published():
                meta += f" · Updated {short(p.modified())}"
            meta += f" · {reading_minutes(p)} min read"
            out += [f'      <a class="guide-card" href="/guides/{s}/">',
                    f'        <span class="guide-number">{num}</span>',
                    f'        <div class="guide-title">{title}</div>',
                    f'        <div class="guide-desc">{desc}</div>',
                    f'        <span class="guide-meta">{meta}</span>',
                    '      </a>']
        out.append("    </div>")
    out.append("    " + INDEX_END)
    block = "\n".join(out)
    if INDEX_START in text:
        text = re.sub(re.escape(INDEX_START) + r".*?" + re.escape(INDEX_END), lambda _: block.strip(), text, flags=re.S)
    else:  # first run: replace the hand-written sections
        start = text.index('    <h2 class="section-title">')
        end = text.index("  </main>")
        text = text[:start] + block + "\n" + text[end:]
    if ".guide-meta" not in text:
        text = re.sub(r"(\n\s*\.guide-desc \{[^\n]*\}\n)", lambda mm: mm.group(1) + CARD_CSS, text, count=1)
    return text


def cmd_index() -> None:
    allp = pages()
    by_url = {p.url: p for p in allp}
    index = by_url["/guides/"]
    print("index:", "updated" if index.write(index_text(index, by_url)) else "unchanged")


# ── sitemap ───────────────────────────────────────────────────────────────

def sitemap_text(allp: list[Page]) -> str:
    current = (WEB / "sitemap.xml").read_text(encoding="utf-8")
    old = {}
    for m in re.finditer(r"(?s)<url>\s*<loc>([^<]+)</loc>.*?<changefreq>([^<]+)</changefreq>\s*<priority>([^<]+)</priority>", current):
        old[m.group(1)] = (m.group(2), m.group(3))
    order = list(old)
    public = [p for p in allp if p.public]
    for p in public:
        if not p.modified():
            raise SystemExit(f"{p.rel}: public page without a modified date (JSON-LD dateModified or <meta name=\"last-modified\">)")
    by_loc = {SITE + p.url: p for p in public}
    locs = [l for l in order if l in by_loc] + sorted(l for l in by_loc if l not in old)
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for loc in locs:
        freq, prio = old.get(loc, ("monthly", "0.6"))
        lines += ["  <url>", f"    <loc>{loc}</loc>", f"    <lastmod>{by_loc[loc].modified()}</lastmod>",
                  f"    <changefreq>{freq}</changefreq>", f"    <priority>{prio}</priority>", "  </url>"]
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def cmd_sitemap() -> None:
    sm = WEB / "sitemap.xml"
    new = sitemap_text(pages())
    changed = new != sm.read_text(encoding="utf-8")
    if changed:
        sm.write_text(new, encoding="utf-8", newline="")
    print("sitemap:", "updated" if changed else "unchanged", f"({new.count('<url>')} URLs)")


# ── check (deploy gate) ───────────────────────────────────────────────────

def cmd_check() -> int:
    allp = pages()
    by_url = {p.url: p for p in allp}
    errors: list[str] = []

    if GA_ID not in (WEB / "index.html").read_text(encoding="utf-8"):  # the Flutter app shell
        errors.append("web/index.html: Google Analytics tag missing")
    if GA_STREAM_LINE not in (WEB / "index.html").read_text(encoding="utf-8"):
        errors.append("web/index.html: Firebase GA stream line missing")
    for p in allp:
        if GA_ID not in p.text:
            errors.append(f"{p.rel}: Google Analytics tag {GA_ID} missing")
        if GA_STREAM_LINE not in p.text:
            errors.append(f"{p.rel}: Firebase GA stream line missing ({GA_STREAM_LINE})")
        if re.search(r"G-(?!8KWDLD0JLY|T6JH6LZ7VD)[A-Z0-9]{8,}", p.text):
            errors.append(f"{p.rel}: a different Google Analytics ID appears")
        try:
            p.jsonld()
        except json.JSONDecodeError as e:
            errors.append(f"{p.rel}: invalid JSON-LD ({e})")
        if p.public and re.search(r"\bTODO\b", p.visible_text()):
            errors.append(f"{p.rel}: public page shows the text TODO (finish it, move it into an HTML comment, or mark the page noindex)")
        if p.public:
            for h in re.findall(r'href="([^"#?]*)', re.search(r"(?s)<body.*", p.text).group(0)):
                h = re.sub(r"^https://chessdiary\.app", "", h)
                if not h.startswith("/") or h.startswith("//"):
                    continue
                if h.startswith(LINK_EXCEPTIONS) or (WEB / h.lstrip("/")).is_file():
                    continue
                target = by_url.get(h) or by_url.get(h.rstrip("/") + "/")
                if not target:
                    errors.append(f"{p.rel}: broken link {h}")
                elif not target.public:
                    errors.append(f"{p.rel}: links to draft/noindex page {h}")
        if p.public and p.url.startswith("/guides/") and p.url != "/guides/":
            blk = re.search(r'(?s)<div class="related">(.*?)</div>', p.text)
            if not blk or len(set(re.findall(r'href="/guides/([^/"]+)/"', blk.group(1)))) < 3:
                errors.append(f"{p.rel}: fewer than 3 related-guide links (no guide should be a dead end)")
        if dated_page(p) and p.public and dates_line(p) and dates_line(p) not in p.text:
            errors.append(f"{p.rel}: visible dates out of date -- run: python scripts/site/pages.py dates")

    index = by_url.get("/guides/")
    if index and index_text(index, by_url) != index.text:
        errors.append("web/guides/index.html: guide cards out of date -- run: python scripts/site/pages.py index")

    sm = (WEB / "sitemap.xml").read_text(encoding="utf-8")
    try:
        ElementTree.fromstring(sm.encode())
    except ElementTree.ParseError as e:
        errors.append(f"web/sitemap.xml: not valid XML ({e})")
    try:
        if sitemap_text(allp) != sm:
            errors.append("web/sitemap.xml: out of date -- run: python scripts/site/pages.py sitemap")
    except SystemExit as e:
        errors.append(str(e))

    robots = (WEB / "robots.txt").read_text(encoding="utf-8")
    if "Allow: /" not in robots or f"Sitemap: {SITE}/sitemap.xml" not in robots:
        errors.append("web/robots.txt: changed unexpectedly")
    if "pub-1687484988403199" not in (WEB / "ads.txt").read_text(encoding="utf-8"):
        errors.append("web/ads.txt: publisher line missing")
    if 'name="google-adsense-account"' not in by_url["/"].text:
        errors.append("web/landing/index.html: google-adsense-account meta tag missing")

    for e in errors:
        print("FAIL", e)
    pub = sum(p.public for p in allp)
    print(f"site check: {len(allp)} pages ({pub} public, {len(allp) - pub} noindex) -- "
          + ("OK" if not errors else f"{len(errors)} problem(s)"))
    return 1 if errors else 0


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    if cmd == "dates":
        cmd_dates()
    elif cmd == "index":
        cmd_index()
    elif cmd == "sitemap":
        cmd_sitemap()
    elif cmd == "all":
        cmd_dates(); cmd_index(); cmd_sitemap()
    elif cmd == "check":
        return cmd_check()
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
