#!/usr/bin/env python3
"""Keep the contribution stadium in the profile README up to date.

What counts is a commit, pull request, issue or review in a public repository
that is not a fork and has an OSI-approved licence. Private activity is never
requested. Forks, unlicensed repositories and newly created repositories are
left out. Each run lists the public repositories it counted and the ones it
left out, with the reason.

The stadium is a Three.js model in this folder. Every day of the last year is a
block of seats, and a day with contributions carries a tower instead. A tower's
height is the square root of that day's count, so one very busy day does not
flatten the rest, and its colour shows which quarter of the active days it is in.
Chrome photographs the model for the README. The same model can be turned and
pointed at in a page of its own, which --page writes to a file.

Usage:  GITHUB_TOKEN=... python3 contribution_stadium.py LOGIN [--page FILE.html]

Needs Chrome and the Python standard library.
"""

import datetime as dt
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from base64 import b64decode
from collections import Counter
from zoneinfo import ZoneInfo

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
MODULES = ("three/three.core.js", "three/three.module.js", "three/OrbitControls.js", "model.js", "studio.js", "view.js")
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


def ask(login, token, start, end):
    """Ask GitHub for LOGIN's contributions on the days from start to end, grouped by repository."""

    def midnight(day):
        return dt.datetime.combine(day, dt.time(), HOME).astimezone(dt.timezone.utc)

    period = {"from": midnight(start), "to": midnight(end + DAY) - dt.timedelta(seconds=1)}
    variables = {"login": login, **{name: f"{moment:%Y-%m-%dT%H:%M:%SZ}" for name, moment in period.items()}}
    request = urllib.request.Request(
        "https://api.github.com/graphql",
        data=json.dumps({"query": QUERY, "variables": variables}).encode(),
        headers={"Authorization": f"bearer {token}", "User-Agent": "contribution-orbit"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        reply = json.load(response)
    if reply.get("errors") or not reply["data"]["user"]:
        sys.exit(f"GitHub returned no contributions for {login}: {reply.get('errors')}")
    return reply["data"]["user"]["contributionsCollection"]


def contributions(login, token, start, end):
    """List every contribution to a visible repository as (kind, repository, day, count)."""
    found = ask(login, token, start, end)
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
    return days, f"**{days.total()} open-source contributions in the last year**\n\n{table}\n"


# Building


def bundle():
    """Join the model and Three.js into one script, so the page loads nothing else."""

    def pairs(names):
        return [(name.split(" as ")[0].strip(), name.split(" as ")[-1].strip()) for name in names.split(",") if name.strip()]

    def module(path):
        return f"modules['{'three.module.js' if path == 'three' else path.rsplit('/', 1)[-1]}']"

    script = "const modules = {};\n"
    for name in MODULES:
        source = (HERE / name).read_text(encoding="utf-8")
        for pattern, write in (
            (r"^import \* as (\w+) from '([^']+)';", lambda m: f"const {m[1]} = {module(m[2])};"),
            (r"^import \{([^}]*)\} from '([^']+)';", lambda m: f"const {{ {', '.join(f'{a}: {b}' for a, b in pairs(m[1]))} }} = {module(m[2])};"),
            (r"^export \{([^}]*)\} from '([^']+)';", lambda m: " ".join(f"out.{b} = {module(m[2])}.{a};" for a, b in pairs(m[1]))),
            (r"^export \{([^}]*)\};", lambda m: " ".join(f"out.{b} = {a};" for a, b in pairs(m[1]))),
        ):
            source = re.sub(pattern, write, source, flags=re.M)
        exported = re.findall(r"^export (?:const|function|class) (\w+)", source, flags=re.M)
        source = re.sub(r"^export (?=const |function |class )", "", source, flags=re.M)
        finish = " ".join(f"out.{item} = {item};" for item in exported)
        script += f"{module(name)} = (out => {{\n{source}\n{finish}\nreturn out;\n}})({{}});\n"
    return script


def page(data, still=False, photo=""):
    """The whole stadium in one HTML file: to photograph if still, otherwise to explore."""
    html = (HERE / "page.html").read_text(encoding="utf-8")
    for name, value in (("DATA", json.dumps(data)), ("PHOTO", photo), ("MODULES", bundle())):
        html = html.replace("{{%s}}" % name, value)
    return html.replace("<html ", "<html data-still ", 1) if still else html


def photograph(data):
    """Have Chrome render the stadium, and return the finished pictures by name."""
    browser = next(filter(None, map(shutil.which, ("google-chrome", "google-chrome-stable", "chromium"))), None)
    if not browser:
        sys.exit("Chrome is needed to photograph the stadium")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        file = pathlib.Path(folder, "still.html")
        file.write_text(page(data, still=True), encoding="utf-8")
        options = ["--headless=new", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        command = [browser, *options, f"--user-data-dir={folder}/profile", "--dump-dom", file.as_uri()]
        dom = subprocess.run(command, capture_output=True, text=True, timeout=900).stdout
    found = re.search(r'id="data">(\[\{"name".*?\])</script>', dom, re.S)
    photos = json.loads(found[1]) if found else []
    if not photos or any(photo["total"] != sum(data["days"].values()) for photo in photos):
        sys.exit("Chrome did not finish the photograph, so the last good one stays")
    return {photo["name"]: photo["url"] for photo in photos}


def long_date(date):
    return f"{date.day} {date:%b %Y}"


def readme(days, first, last):
    """Rewrite the part of README.md between the stadium markers."""
    total = f"{days.total():,} open-source contribution{'' if days.total() == 1 else 's'}"
    busiest = max(sorted(days), key=days.get, default=None)
    alt = f"A model stadium showing {total} from {long_date(first)} to {long_date(last)}, with a tower for each active day."
    if busiest:
        alt += f" The busiest was {busiest.day} {busiest:%b}, with {days[busiest]}."
    rows = "\n".join(f"| {date:%a} {long_date(date)} | {days[date]} |" for date in sorted(days, reverse=True))
    block = f"""<a href="https://github.com/search?q=author%3Aryrk1020+is%3Apr&type=pullrequests">
  <picture>
    <source media="(max-width: 600px)" srcset="./contribution-stadium-phone.webp">
    <img src="./contribution-stadium.webp" alt="{alt}">
  </picture>
</a>

<details>
<summary>{total}, day by day</summary>

| Day | Contributions |
| :-- | --: |
{rows}

</details>
"""
    file = ROOT / "README.md"
    text, found = re.subn(r"(<!-- stadium[^>]*-->\n).*?(<!-- /stadium -->)", lambda m: m[1] + block + m[2], file.read_text(encoding="utf-8"), flags=re.S)
    if found != 1:
        sys.exit("README.md needs one <!-- stadium --> ... <!-- /stadium --> block")
    file.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    login = sys.argv[1]
    last = dt.datetime.now(HOME).date()
    first = last - 364 * DAY
    days, summary = tally(contributions(login, os.environ["GITHUB_TOKEN"], first, last))
    data = {"first": str(first), "last": str(last), "days": {str(day): days[day] for day in sorted(days)}}
    photos = photograph(data)
    for name, url in photos.items():
        (ROOT / f"{name}.webp").write_bytes(b64decode(url.split(",", 1)[1]))
    readme(days, first, last)
    if "--page" in sys.argv:
        photo = f'<img id="flat" src="{photos["contribution-stadium"]}" alt="Photograph of the contribution stadium">'
        pathlib.Path(sys.argv[sys.argv.index("--page") + 1]).write_text(page(data, photo=photo), encoding="utf-8")
    print(summary)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write(summary)
