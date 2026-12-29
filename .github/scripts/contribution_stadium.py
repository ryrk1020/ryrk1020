#!/usr/bin/env python3
"""Keep the contribution stadium up to date, in the profile README and on its own page.

What counts is a commit, pull request, issue or review in a public repository
that is not a fork and has an OSI-approved licence. Private activity is never
requested. Forks, unlicensed repositories and newly created repositories are
left out. Each run lists the public repositories it counted and the ones it
left out, with the reason.

Each run counts every year since joining GitHub and saves the counts per day in
docs/contributions.json, which the interactive page in docs/ reads. Chrome then
opens that same page and photographs the stadium for the README: all years from
above, and each year with contributions from inside.

Usage:  GITHUB_TOKEN=... python3 contribution_stadium.py LOGIN

Needs Chrome and the Python standard library.
"""

import datetime as dt
import http.server
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from collections import Counter
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
PICTURES = DOCS / "pictures"
DAY = dt.timedelta(days=1)
HOME = ZoneInfo("Asia/Kolkata")  # GitHub's API reports UTC, but the profile files work under the local day

# The OSI-approved licences among those GitHub can identify, from the SPDX licence list
OSI_APPROVED = set(
    """0BSD AFL-3.0 AGPL-3.0 Apache-2.0 Artistic-2.0 BSD-2-Clause BSD-2-Clause-Patent BSD-3-Clause BSL-1.0
    BlueOak-1.0.0 CECILL-2.1 CERN-OHL-P-2.0 CERN-OHL-S-2.0 CERN-OHL-W-2.0 ECL-2.0 EPL-1.0 EPL-2.0 EUPL-1.1
    EUPL-1.2 GPL-2.0 GPL-3.0 ISC LGPL-2.1 LGPL-3.0 LPPL-1.3c MIT MIT-0 MPL-2.0 MS-PL MS-RL MulanPSL-2.0 NCSA
    OFL-1.1 OSL-3.0 PostgreSQL UPL-1.0 Unlicense Zlib""".split()
)
# Projects whose licence GitHub cannot identify, confirmed by reading their own licence files
CONFIRMED = {"tqdm/tqdm": "MPL-2.0 and MIT", "date-fns/date-fns": "MIT"}

KINDS = {
    "commits": "commitContributionsByRepository",
    "pull requests": "pullRequestContributionsByRepository",
    "issues": "issueContributionsByRepository",
    "reviews": "pullRequestReviewContributionsByRepository",
}
QUERY = """query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { contributionsCollection(from: $from, to: $to) { %s } }
}""" % "".join(
    """
    %s(maxRepositories: 100) {
      repository { nameWithOwner visibility isFork licenseInfo { spdxId } }
      contributions(first: 100) { pageInfo { hasNextPage } nodes { occurredAt %s } }
    }"""
    % (field, "commitCount" if kind == "commits" else "")
    for kind, field in KINDS.items()
)


def ask(query, token, **variables):
    """Send GitHub a question about a user, and return the user from its answer."""
    request = urllib.request.Request(
        "https://api.github.com/graphql",
        data=json.dumps({"query": query, "variables": variables}).encode(),
        headers={"Authorization": f"bearer {token}", "User-Agent": "contribution-stadium"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        reply = json.load(response)
    if reply.get("errors") or not reply["data"]["user"]:
        sys.exit(f"GitHub returned nothing for {variables['login']}: {reply.get('errors')}")
    return reply["data"]["user"]


def joined(login, token):
    """The day LOGIN joined GitHub."""
    user = ask("query($login: String!) { user(login: $login) { createdAt } }", token, login=login)
    return dt.datetime.fromisoformat(user["createdAt"]).astimezone(HOME).date()


def contributions(login, token, start, end):
    """List every contribution to a visible repository as (kind, repository, day, count)."""

    def midnight(day, less=0):
        moment = dt.datetime.combine(day, dt.time(), HOME) - dt.timedelta(seconds=less)
        return f"{moment.astimezone(dt.timezone.utc):%Y-%m-%dT%H:%M:%SZ}"

    period = {"from": midnight(start), "to": midnight(end + DAY, less=1)}
    found = ask(QUERY, token, login=login, **period)["contributionsCollection"]
    groups = [(kind, group) for kind, field in KINDS.items() for group in found[field]]
    if any(len(found[field]) > 99 for field in KINDS.values()) or any(
        group["contributions"]["pageInfo"]["hasNextPage"] for _, group in groups
    ):  # GitHub stops at 100 per list, so ask again for two shorter periods
        if start == end:
            sys.exit(f"GitHub cut the list for {start} short, so the total would be wrong")
        middle = start + (end - start) // 2
        return contributions(login, token, start, middle) + contributions(login, token, middle + DAY, end)
    listed = []
    for kind, group in groups:
        for node in group["contributions"]["nodes"]:
            day = dt.datetime.fromisoformat(node["occurredAt"]).astimezone(HOME).date()
            if start <= day <= end:
                listed.append((kind, group["repository"], day, node.get("commitCount", 1)))
    return listed


def verdict(repository):
    """Whether work in a public repository counts, and its licence or the reason why not."""
    name, licence = repository["nameWithOwner"], (repository["licenseInfo"] or {}).get("spdxId")
    if repository["isFork"]:
        return False, "a fork"
    if licence in OSI_APPROVED:
        return True, licence
    if name in CONFIRMED:
        return True, CONFIRMED[name]
    if licence in (None, "NOASSERTION"):
        return False, "no licence GitHub can identify"
    return False, f"{licence} is not OSI-approved"


def tally(found):
    """Count open-source contributions per day, and list which public repositories counted and why."""
    days, work = Counter(), {}
    for kind, repository, day, count in found:
        if repository["visibility"] != "PUBLIC":
            continue
        counts, why = verdict(repository)
        work.setdefault((not counts, repository["nameWithOwner"], why), Counter())[kind] += count
        if counts:
            days[day] += count
    rows = [["", "Repository", "Licence or reason", *KINDS], ["---"] * (3 + len(KINDS))]
    for (skipped, name, why), kinds in sorted(work.items(), key=lambda item: (item[0][0], -item[1].total())):
        rows.append(["left out" if skipped else "counted", name, why, *(str(kinds[kind] or "") for kind in KINDS)])
    table = "\n".join(f"| {' | '.join(row)} |" for row in rows)
    years = ", ".join(f"{year}: {count:,}" for year, count in sorted(by_year(days).items())) or "none yet"
    return days, f"**{days.total():,} open-source contributions** ({years})\n\n{table}\n"


def by_year(days):
    years = Counter()
    for day, count in days.items():
        years[day.year] += count
    return years


# Photographs


class Darkroom(http.server.SimpleHTTPRequestHandler):
    """Serves the page to Chrome with the new counts, and keeps the pictures that the page sends back."""

    def __init__(self, *arguments):
        super().__init__(*arguments, directory=DOCS)

    def do_GET(self):
        if self.path != "/contributions.json":
            return super().do_GET()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(self.server.counts.encode())

    def do_POST(self):
        address = urllib.parse.urlsplit(self.path)
        name, body = address.path.rpartition("/")[2], self.rfile.read(int(self.headers["Content-Length"] or 0))
        if name in ("done", "failed"):
            self.server.outcome = name if name == "done" else body.decode()
        else:
            self.server.pictures[name] = (int(urllib.parse.parse_qs(address.query)["total"][0]), body)
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_):
        pass


def photograph(counts, totals):
    """Have Chrome photograph each subject in TOTALS, and return the finished pictures by name."""
    browser = next(filter(None, map(shutil.which, ("google-chrome", "google-chrome-stable", "chromium"))), None)
    if not browser:
        sys.exit("Chrome is needed to photograph the stadium")
    darkroom = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Darkroom)
    darkroom.counts, darkroom.pictures, darkroom.outcome = counts, {}, None
    threading.Thread(target=darkroom.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{darkroom.server_port}/index.html?photograph={','.join(totals)}"
    options = ["--headless=new", "--no-sandbox", "--no-first-run", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        command = [browser, *options, "--remote-debugging-port=0", f"--user-data-dir={profile}", address]
        chrome = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        latest = time.monotonic() + 300 * (1 + len(totals))
        while darkroom.outcome is None and chrome.poll() is None and time.monotonic() < latest:
            time.sleep(0.5)
        chrome.kill()
        chrome.wait()
    darkroom.shutdown()
    if darkroom.outcome != "done":
        sys.exit(f"The stadium could not be photographed, so the last good pictures stay: {darkroom.outcome or 'Chrome stopped early'}")
    for subject, total in totals.items():
        for name in (subject, f"{subject}-phone"):
            if darkroom.pictures.get(name, (None, b""))[0] != total:
                sys.exit(f"The photograph {name} does not show {total} contributions, so the last good pictures stay")
    return {name: content for name, (_, content) in darkroom.pictures.items()}


# The README


def in_words(count):
    return f"{count:,} open-source contribution{'' if count == 1 else 's'}"


def published(repository):
    """The address of the interactive page once GitHub Pages publishes it. Until then there is nothing to link to."""
    owner, name = repository.split("/")
    address = f"https://{owner.lower()}.github.io/{name}/"
    try:
        with urllib.request.urlopen(address, timeout=30) as reply:
            return address if b"stadium/page.js" in reply.read() else None
    except OSError:
        return None


def picture(name, alt, link):
    """A photograph for wide screens and one for phones, leading to LINK if there is one."""
    lines = [
        "<picture>",
        f'  <source media="(max-width: 600px)" srcset="./docs/pictures/{name}-phone.webp">',
        f'  <img src="./docs/pictures/{name}.webp" alt="{alt}">',
        "</picture>",
    ]
    return "\n".join([f'<a href="{link}">', *(f"  {line}" for line in lines), "</a>"] if link else lines)


def readme(days, since, page):
    """README.md with the part between the stadium markers written again."""
    years = sorted(by_year(days).items(), reverse=True)
    alt = f"A model stadium with {in_words(days.total())} since {since.year}: a tier of stands for each year, and a tower for each active day."
    parts = [picture("all-years", alt, page or "https://github.com/search?q=author%3Aryrk1020+is%3Apr&type=pullrequests")]
    if page:
        choices = [("All years", "all"), *((year, year) for year, _ in years)]
        parts.append(f"Walk around it: {' · '.join(f'[{name}]({page}#{anchor})' for name, anchor in choices)}")
    for year, total in years:
        active = {day: days[day] for day in sorted(days) if day.year == year}
        busiest, months = max(active, key=active.get), Counter()
        for day, count in active.items():
            months[f"{day:%B}"] += count
        alt = (
            f"Inside the stadium of {year}, where each stand is a month. A tower on each active day shows its count, "
            f"with the date below it. The busiest was {busiest.day} {busiest:%b}, with {active[busiest]:,}."
        )
        parts.append(f"""<details>
<summary>Go inside {year}: {in_words(total)}</summary>
<br>

{picture(str(year), alt, page and f"{page}#{year}")}

{" · ".join(f"{month} {count:,}" for month, count in months.items())}

</details>""")
    block, text = "\n\n".join(parts) + "\n", (ROOT / "README.md").read_text(encoding="utf-8")
    text, found = re.subn(r"(<!-- stadium[^>]*-->\n).*?(<!-- /stadium -->)", lambda m: m[1] + block + m[2], text, flags=re.S)
    if found != 1:
        sys.exit("README.md needs one <!-- stadium --> ... <!-- /stadium --> block")
    return text


def main(login, token):
    since, today = joined(login, token), dt.datetime.now(HOME).date()
    found = []
    for year in range(since.year, today.year + 1):  # GitHub answers for a year at most
        found += contributions(login, token, max(since, dt.date(year, 1, 1)), min(today, dt.date(year, 12, 31)))
    days, summary = tally(found)
    years, counts = by_year(days), {str(day): days[day] for day in sorted(days)}
    data = json.dumps({"since": str(since), "today": str(today), "days": counts}, indent=1) + "\n"

    # A finished year looks the same every day, so the daily run only photographs it again if its counts changed
    saved = DOCS / "contributions.json"
    before = json.loads(saved.read_text(encoding="utf-8"))["days"] if saved.exists() else {}

    def unchanged(year):
        old, new = ({day: count for day, count in some.items() if day.startswith(str(year))} for some in (before, counts))
        return old == new and all((PICTURES / f"{year}{size}.webp").exists() for size in ("", "-phone"))

    daily = os.environ.get("GITHUB_EVENT_NAME") == "schedule"
    due = {str(year): years[year] for year in sorted(years) if not (daily and year < today.year and unchanged(year))}

    # Nothing is saved until everything has worked
    pictures = photograph(data, {"all-years": days.total(), **due})
    text = readme(days, since, published(os.environ.get("GITHUB_REPOSITORY", f"{login}/{login}")))
    PICTURES.mkdir(exist_ok=True)
    for name, content in pictures.items():
        (PICTURES / f"{name}.webp").write_bytes(content)
    for old in PICTURES.glob("[0-9]*.webp"):
        if int(old.name[:4]) not in years:
            old.unlink()
    saved.write_text(data, encoding="utf-8")
    (ROOT / "README.md").write_text(text, encoding="utf-8")
    print(summary)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
            output.write(summary)


if __name__ == "__main__":
    main(sys.argv[1], os.environ["GITHUB_TOKEN"])
