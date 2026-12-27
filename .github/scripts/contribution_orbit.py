#!/usr/bin/env python3
"""Draw a year of open-source contributions as a tilted ring of days.

What counts is a commit, pull request, issue or review in a public repository
that is not a fork and has an OSI-approved licence. Private activity is never
requested. Forks, unlicensed repositories and newly created repositories are
left out. Each run lists the public repositories it counted and the ones it
left out, with the reason.

One lap is the last year and one tile is one day. The seven lanes are the
weekdays, with Sunday on the inside. A tower's height is the square root of that
day's count, so one very busy day does not flatten the rest of the year. Its
colour shows which quarter of the active days it falls in.

Usage:  GITHUB_TOKEN=... python3 contribution_orbit.py LOGIN OUTPUT.svg

Standard library only.
"""

import datetime as dt
import json
import os
import sys
import urllib.request
from collections import Counter
from math import cos, hypot, pi, radians, sin, sqrt
from zoneinfo import ZoneInfo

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

# Camera
TILT = radians(25)  # how far it looks down on the ring
EYE = 1900  # its distance; smaller means stronger perspective

# Ring, in canvas units (the canvas is 1200 wide, like the banner)
WIDTH = 1200
INNER, LANE, INSET = 278, 29, 2.5  # first lane's radius, lane width, gap around a tile
OUTER = INNER + 7 * LANE
ORBIT = OUTER + 36  # the thin line that runs around the ring
SLAB = 14  # thickness of the base
START, SWEEP = radians(66), radians(338)  # the year begins and ends front right
TOWER, FULL = 165, 120  # tallest tower, and the daily count that is enough to reach it
WORDS = ((170, 62), (110, 110))  # half-width and bottom edge of each line under the total

# Colours. The night sky, text and orbit line match profile-signal.svg.
LEVELS = ("#9a5f2c", "#d98a3a", "#f8bd68", "#ffe9c4")
EMBER = "#2a1208"  # what the towers' sides darken towards
TILE, DECK, RIM, WELL, CUT = "#a9bfe8", "#121f36", "#2c4672", "#0f1b30", "#35548a"
GLOW, LINE, NOW = "#4f7fd0", "#8de6ca", "#a7f4dc"
INK, SOFT, FAINT, FAR, NIGHT = "#f1f7f3", "#c3d5d9", "#90aeb9", "#7f9cab", "#081120"
LIGHT = (-0.78, 0.62)  # where the light comes from, on the ground
SHADOW = 0.5  # shadow length for each unit of tower height


# Counting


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


# Geometry. Ground points are (x, z): x runs right, z runs towards the viewer.


def ground(radius, angle):
    return radius * cos(angle), radius * sin(angle)


def screen(point, height=0.0):
    """Project a ground point, raised by height, onto the canvas (ring centre = 0, 0)."""
    x, z = point
    scale = EYE / (EYE - height * sin(TILT) - z * cos(TILT))
    return x * scale, (z * sin(TILT) - height * cos(TILT)) * scale


def arc(radius, a, b, height=0.0):
    steps = max(1, round(abs(b - a) / radians(3)))
    return [screen(ground(radius, a + (b - a) * i / steps), height) for i in range(steps + 1)]


def path(points, end="z"):
    return "M" + " ".join(f"{x:.1f} {y:.1f}" for x, y in points) + end


def outline(points):
    """Convex outline of a few points."""

    def half(run):
        side = []
        for x, y in run:
            while len(side) > 1:
                (ax, ay), (bx, by) = side[-2:]
                if (bx - ax) * (y - ay) > (by - ay) * (x - ax):
                    break
                side.pop()
            side.append((x, y))
        return side[:-1]

    points = sorted(points)
    return half(points) + half(points[::-1])


# Drawing


def mix(a, b, t):
    """Blend two hex colours: 0 gives a, 1 gives b."""
    pairs = zip(bytes.fromhex(a[1:]), bytes.fromhex(b[1:]))
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in pairs)


def tower(tile, height, level):
    """A block standing on a tile: the sides that face the camera, then the top."""
    svg = ""
    for p, q in zip(tile, tile[1:] + tile[:1]):
        nx, nz = q[1] - p[1], p[0] - q[0]  # points out of the block
        if nx * -p[0] + nz * (EYE * cos(TILT) - p[1]) <= 0:
            continue
        lit = (nx * LIGHT[0] + nz * LIGHT[1]) / hypot(nx, nz)
        side = "c" if lit > 0.45 else "b" if lit > -0.25 else "a"
        face = path([screen(p), screen(q), screen(q, height), screen(p, height)])
        svg += f'<path fill="url(#{side}{level})" d="{face}"/>'
    return svg + f'<path class="l{level}" d="{path([screen(p, height) for p in tile])}"/>'


def shadow(tile, height):
    dx, dz = -LIGHT[0] * height * SHADOW, -LIGHT[1] * height * SHADOW
    return path([screen(p) for p in outline(tile + [(x + dx, z + dz) for x, z in tile])])


def label(x, y, words, style, anchor="middle"):
    return f'<text class="{style}" x="{x:.0f}" y="{y:.0f}" text-anchor="{anchor}">{words}</text>'


def day_month(date):
    return f"{date.day} {date:%b}"


def render(counts, first, last):
    """Draw the ring for the days from first to last. counts maps a date to its contributions."""
    weeks = []
    for i in range((last - first).days + 1):
        date = first + i * DAY
        if not weeks or date.weekday() == 6:
            weeks.append([])
        weeks[-1].append(date)
    total = f"{sum(counts.values()):,}"
    noun = "open-source contribution" + "s" * (total != "1")
    busy = sorted(count for count in counts.values() if count)
    quarters = [busy[len(busy) * q // 4] for q in (1, 2, 3)] if busy else []
    peak = max(busy, default=0)
    step, end = SWEEP / len(weeks), START + SWEEP

    # One tile per day, and a tower on every day with a contribution
    tiles, shadows, towers, months, summit = [], [], [], {}, None
    top = screen(ground(ORBIT, -pi / 2))[1]
    for i, week in enumerate(weeks):
        a, b = START + i * step, START + (i + 1) * step
        for date in week:
            count = counts.get(date, 0)
            r = INNER + (date.weekday() + 1) % 7 * LANE + INSET
            s = r + LANE - 2 * INSET
            tile = [ground(r, a + INSET / r), ground(s, a + INSET / s)]
            tile += [ground(s, b - INSET / s), ground(r, b - INSET / r)]
            tiles.append(path([screen(p) for p in tile]))
            months.setdefault((date.year, date.month), []).append((a + b) / 2)
            if not count:
                continue
            tall = TOWER * sqrt(count / max(peak, FULL))
            middle = ground((r + s) / 2, (a + b) / 2)
            (x, roof), (_, foot) = screen(middle, tall), screen(middle)
            block = tower(tile, tall, 1 + sum(count > quarter for quarter in quarters))
            if foot > 110 and any(abs(x) < half and roof < edge for half, edge in WORDS):  # in front of the words: glass
                block = f'<g opacity=".4">{block}</g>'
            shadows.append(shadow(tile, tall))
            towers.append((middle[1], block))
            top = min(top, roof - 8)
            if count == peak and not summit:
                summit = (x, roof, foot, date)
    towers.sort(key=lambda item: item[0])  # far ones first

    # Words around the ring
    text, taken = [], []
    if summit:
        x, roof, foot, date = summit
        taken.append((x, (roof + foot) / 2, 40, (foot - roof) / 2))
        y, clear, style = roof - 17, max(30 * len(total), WORDS[0][0]) + 75, "peak"
        if -80 < y < WORDS[1][1] + 20 and abs(x) < clear:  # step aside for the words; phones have no room to
            x, style = clear if x > 0 else -clear, "peak desk"
        taken.append((x, y - 7, 92, 26))
        text.append(label(x, y, f"{peak:,} on {day_month(date)}", style))
        top = min(top, y - 24)
    for (_, month), angles in months.items():
        a = sum(angles) / len(angles)
        far = sin(a) < -0.12  # far months go inside the ring, where towers cannot cover them
        x, y = screen(ground(INNER - 24 if far else ORBIT + 27, a))
        if any(abs(x - cx) < w and abs(y - cy) < h for cx, cy, w, h in taken):
            x, y = screen(ground(ORBIT + 27, a))  # unless the busiest day is in the way
        if len(angles) > 14:
            text.append(label(x, y + 7, f"{dt.date(2000, month, 1):%b}", "month far" if far else "month"))
    (ax, ay), (bx, by) = screen(ground(ORBIT, START)), screen(ground(ORBIT, end))
    text.append(label(ax + 16, ay + 8, f"{day_month(first)} {first.year}", "date", "start"))
    text.append(label(bx + 6, by + 36, f"{day_month(last)} {last.year}", "date"))

    top -= 34
    height = round(screen(ground(ORBIT, pi / 2))[1] + 84 - top)
    base = height + top - 34  # baseline of the bottom row
    key = "".join(
        f'<rect class="l{n}" x="{-488 + n * 23}" y="{base - 15:.0f}" width="18" height="18"/>' for n in range(5)
    )

    # Colours and the base the tiles sit on
    fills = "".join(f".l{n}{{fill:{colour}}}" for n, colour in enumerate(LEVELS, 1))
    shades = "".join(
        f'<linearGradient id="{side}{n}" x2="0" y2="1"><stop stop-color="{mix(colour, EMBER, lean)}"/>'
        f'<stop offset="1" stop-color="{mix(colour, EMBER, lean + 0.24)}"/></linearGradient>'
        for n, colour in enumerate(LEVELS, 1)
        for side, lean in (("a", 0.62), ("b", 0.42), ("c", 0.22))
    )
    deck = path(arc(OUTER, START, end) + arc(INNER, end, START))
    edge = [(INNER, 0), (OUTER, 0), (OUTER, -SLAB), (INNER, -SLAB)]
    walls = [
        (WELL, path(arc(INNER, pi, 2 * pi) + arc(INNER, 2 * pi, pi, -SLAB))),
        (RIM, path(arc(OUTER, START, pi) + arc(OUTER, pi, START, -SLAB))),
        (RIM, path(arc(OUTER, 2 * pi, end) + arc(OUTER, end, 2 * pi, -SLAB))),
        (CUT, path([screen(ground(r, end), h) for r, h in edge])),
    ]

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {height}" width="{WIDTH}" height="{height}">
<title>{total} {noun}, {day_month(first)} {first.year} to {day_month(last)} {last.year}</title>
<style>
text{{font:21px Arial,Helvetica,sans-serif;fill:{FAINT}}}
.far{{font-size:18px;fill:{FAR}}}
.total{{font-size:110px;font-weight:700;letter-spacing:-3px;fill:{INK}}}
.unit{{font-size:25px;fill:{SOFT}}}
.peak{{font-size:22px;font-weight:700;fill:{INK};stroke:{NIGHT};stroke-width:5px;stroke-linejoin:round;paint-order:stroke}}
.l0{{fill:{TILE};fill-opacity:.17}}{fills}
@media (max-width:520px){{.month,.date,.desk{{display:none}}.unit{{font-size:36px}}.peak{{font-size:42px}}}}
@media (prefers-reduced-motion:reduce){{.lap{{display:none}}}}
</style>
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#101c2c"/><stop offset=".55" stop-color="#0b1321"/><stop offset="1" stop-color="#13283a"/></linearGradient>
<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#a0c7cf" stroke-opacity=".08"/></pattern>
<radialGradient id="glow"><stop stop-color="{GLOW}" stop-opacity=".22"/><stop offset="1" stop-color="{GLOW}" stop-opacity="0"/></radialGradient>
<linearGradient id="day" gradientUnits="userSpaceOnUse" x1="0" y1="-190" x2="0" y2="250"><stop stop-color="{TILE}" stop-opacity=".08"/><stop offset="1" stop-color="{TILE}" stop-opacity=".19"/></linearGradient>
{shades}
<path id="deck" d="{deck}"/><clipPath id="on-deck"><use href="#deck"/></clipPath>
</defs>
<rect width="{WIDTH}" height="{height}" fill="url(#bg)"/><rect width="{WIDTH}" height="{height}" fill="url(#grid)"/>
<g transform="translate({WIDTH // 2} {-top:.0f})">
<ellipse rx="560" ry="280" fill="url(#glow)"/>
<path id="orbit" d="{path(arc(ORBIT, START, end), "")}" fill="none" stroke="{LINE}" stroke-opacity=".45"/>
<circle cx="{ax:.1f}" cy="{ay:.1f}" r="4" fill="{LINE}"/><circle cx="{bx:.1f}" cy="{by:.1f}" r="8" fill="{NOW}"/>
<circle class="lap" r="5" fill="{NOW}" visibility="hidden"><set attributeName="visibility" to="visible" dur="4s"/><animateMotion dur="4s" calcMode="spline" keyTimes="0;1" keySplines=".4 0 .2 1"><mpath href="#orbit"/></animateMotion></circle>
{"".join(f'<path fill="{colour}" d="{d}"/>' for colour, d in walls)}
<use href="#deck" fill="{DECK}"/>
<path fill="url(#day)" d="{"".join(tiles)}"/>
<path fill="#050b14" fill-opacity=".45" clip-path="url(#on-deck)" d="{"".join(shadows)}"/>
{"".join(block for _, block in towers)}
{"".join(text)}
{label(0, 14, total, "total")}
{label(0, 55, noun, "unit")}{label(0, 93, "in the last year", "unit")}
<g class="desk">{label(-544, base, "Less", "", "start")}{key}{label(-364, base, "More", "", "start")}</g>
</g>
</svg>
"""


if __name__ == "__main__":
    login, output = sys.argv[1:3]
    last = dt.datetime.now(HOME).date()
    first = last - 364 * DAY
    counts, summary = tally(contributions(login, os.environ["GITHUB_TOKEN"], first, last))
    with open(output, "w", encoding="utf-8") as file:
        file.write(render(counts, first, last))
    print(summary)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write(summary)
