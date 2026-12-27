#!/usr/bin/env python3
"""Draw a GitHub contribution calendar as a tilted ring of days.

One lap is the last year and one tile is one day. The seven lanes are the
weekdays, with Sunday on the inside. A tower's colour is GitHub's own intensity
level. Its height is the square root of that day's count, so one very busy day
does not flatten the rest of the year.

Usage:  GITHUB_TOKEN=... python3 contribution_orbit.py LOGIN OUTPUT.svg

Standard library only.
"""

import datetime as dt
import json
import os
import sys
import urllib.request
from math import cos, hypot, pi, radians, sin, sqrt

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

# Colours, taken from profile-signal.svg
LEVELS = {
    "FIRST_QUARTILE": "#1f6f68",
    "SECOND_QUARTILE": "#2fa08f",
    "THIRD_QUARTILE": "#5fd0b5",
    "FOURTH_QUARTILE": "#a7f4dc",
}
INK, SOFT, FAINT = "#f1f7f3", "#c3d5d9", "#90aeb9"
NIGHT = "#081120"
LIGHT = (-0.78, 0.62)  # where the light comes from, on the ground
SHADOW = 0.5  # shadow length for each unit of tower height

QUERY = """query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date weekday contributionCount contributionLevel } }
      }
    }
  }
}"""


def fetch(login, token):
    """Return LOGIN's contribution calendar for the last year."""
    request = urllib.request.Request(
        "https://api.github.com/graphql",
        data=json.dumps({"query": QUERY, "variables": {"login": login}}).encode(),
        headers={"Authorization": f"bearer {token}", "User-Agent": "contribution-orbit"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        reply = json.load(response)
    if reply.get("errors") or not reply["data"]["user"]:
        sys.exit(f"GitHub returned no calendar for {login}: {reply.get('errors')}")
    return reply["data"]["user"]["contributionsCollection"]["contributionCalendar"]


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


def render(calendar):
    weeks = [week["contributionDays"] for week in calendar["weeks"]]
    days = [day for week in weeks for day in week]
    first, last = (dt.date.fromisoformat(days[i]["date"]) for i in (0, -1))
    total = f'{calendar["totalContributions"]:,}'
    peak = max(days, key=lambda day: day["contributionCount"])
    step, end = SWEEP / len(weeks), START + SWEEP

    # One tile per day, and a tower on every day with a contribution
    tiles, shadows, towers, months, summit = [], [], [], {}, None
    top = screen(ground(ORBIT, -pi / 2))[1]
    for i, week in enumerate(weeks):
        a, b = START + i * step, START + (i + 1) * step
        for day in week:
            date, count = dt.date.fromisoformat(day["date"]), day["contributionCount"]
            r = INNER + day["weekday"] * LANE + INSET
            s = r + LANE - 2 * INSET
            tile = [ground(r, a + INSET / r), ground(s, a + INSET / s)]
            tile += [ground(s, b - INSET / s), ground(r, b - INSET / r)]
            tiles.append(path([screen(p) for p in tile]))
            months.setdefault((date.year, date.month), []).append((a + b) / 2)
            if not count:
                continue
            tall = TOWER * sqrt(count / max(peak["contributionCount"], FULL))
            middle = ground((r + s) / 2, (a + b) / 2)
            (x, roof), (_, foot) = screen(middle, tall), screen(middle)
            block = tower(tile, tall, list(LEVELS).index(day["contributionLevel"]) + 1)
            if abs(x) < 170 and roof < 80 < foot:  # in front of the total: turn it to glass
                block = f'<g opacity=".4">{block}</g>'
            shadows.append(shadow(tile, tall))
            towers.append((middle[1], block))
            top = min(top, roof - 8)
            if day is peak:
                summit = (x, roof, foot)
    towers.sort(key=lambda item: item[0])  # far ones first

    # Words around the ring
    text, taken = [], []
    if summit:
        x, roof, foot = summit
        taken.append((x, (roof + foot) / 2, 40, (foot - roof) / 2))
        y, clear, style = roof - 17, 30 * len(total) + 75, "peak"
        if -80 < y < 50 and abs(x) < clear:  # step aside for the total; phones have no room to
            x, style = clear if x > 0 else -clear, "peak desk"
        taken.append((x, y - 7, 92, 26))
        when = day_month(dt.date.fromisoformat(peak["date"]))
        text.append(label(x, y, f'{peak["contributionCount"]:,} on {when}', style))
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
    fills = "".join(f".l{n}{{fill:{colour}}}" for n, colour in enumerate(LEVELS.values(), 1))
    shades = "".join(
        f'<linearGradient id="{side}{n}" x2="0" y2="1"><stop stop-color="{mix(colour, NIGHT, lean)}"/>'
        f'<stop offset="1" stop-color="{mix(colour, NIGHT, lean + 0.24)}"/></linearGradient>'
        for n, colour in enumerate(LEVELS.values(), 1)
        for side, lean in (("a", 0.62), ("b", 0.42), ("c", 0.22))
    )
    deck = path(arc(OUTER, START, end) + arc(INNER, end, START))
    edge = [(INNER, 0), (OUTER, 0), (OUTER, -SLAB), (INNER, -SLAB)]
    walls = [
        ("#0e2832", path(arc(INNER, pi, 2 * pi) + arc(INNER, 2 * pi, pi, -SLAB))),
        ("#184750", path(arc(OUTER, START, pi) + arc(OUTER, pi, START, -SLAB))),
        ("#184750", path(arc(OUTER, 2 * pi, end) + arc(OUTER, end, 2 * pi, -SLAB))),
        ("#1f5a60", path([screen(ground(r, end), h) for r, h in edge])),
    ]

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {height}" width="{WIDTH}" height="{height}">
<title>{total} contributions, {day_month(first)} {first.year} to {day_month(last)} {last.year}</title>
<style>
text{{font:21px Arial,Helvetica,sans-serif;fill:{FAINT}}}
.far{{font-size:18px;fill:#7a9fa8}}
.total{{font-size:110px;font-weight:700;letter-spacing:-3px;fill:{INK}}}
.unit{{font-size:25px;fill:{SOFT}}}
.peak{{font-size:22px;font-weight:700;fill:{INK};stroke:{NIGHT};stroke-width:5px;stroke-linejoin:round;paint-order:stroke}}
.phone{{display:none}}
.l0{{fill:#8de6ca;fill-opacity:.14}}{fills}
@media (max-width:520px){{.month,.date,.desk{{display:none}}.phone{{display:inline}}.unit,.peak{{font-size:42px}}}}
@media (prefers-reduced-motion:reduce){{.lap{{display:none}}}}
</style>
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#101c2c"/><stop offset=".55" stop-color="#0b1321"/><stop offset="1" stop-color="#13283a"/></linearGradient>
<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#a0c7cf" stroke-opacity=".08"/></pattern>
<radialGradient id="glow"><stop stop-color="#51c7c0" stop-opacity=".22"/><stop offset="1" stop-color="#51c7c0" stop-opacity="0"/></radialGradient>
<linearGradient id="day" gradientUnits="userSpaceOnUse" x1="0" y1="-190" x2="0" y2="250"><stop stop-color="#8de6ca" stop-opacity=".07"/><stop offset="1" stop-color="#8de6ca" stop-opacity=".17"/></linearGradient>
{shades}
<path id="deck" d="{deck}"/><clipPath id="on-deck"><use href="#deck"/></clipPath>
</defs>
<rect width="{WIDTH}" height="{height}" fill="url(#bg)"/><rect width="{WIDTH}" height="{height}" fill="url(#grid)"/>
<g transform="translate({WIDTH // 2} {-top:.0f})">
<ellipse rx="560" ry="280" fill="url(#glow)"/>
<path id="orbit" d="{path(arc(ORBIT, START, end), "")}" fill="none" stroke="#8de6ca" stroke-opacity=".4"/>
<circle cx="{ax:.1f}" cy="{ay:.1f}" r="4" fill="#94ead0"/><circle cx="{bx:.1f}" cy="{by:.1f}" r="8" fill="#ffca80"/>
<circle class="lap" r="5" fill="#ffca80" visibility="hidden"><set attributeName="visibility" to="visible" dur="4s"/><animateMotion dur="4s" calcMode="spline" keyTimes="0;1" keySplines=".4 0 .2 1"><mpath href="#orbit"/></animateMotion></circle>
{"".join(f'<path fill="{colour}" d="{d}"/>' for colour, d in walls)}
<use href="#deck" fill="#0f2431"/>
<path fill="url(#day)" d="{"".join(tiles)}"/>
<path fill="#050b14" fill-opacity=".45" clip-path="url(#on-deck)" d="{"".join(shadows)}"/>
{"".join(block for _, block in towers)}
{"".join(text)}
{label(0, 24, total, "total")}
{label(0, 66, "contributions in the last year", "unit desk")}
{label(0, 70, "contributions", "unit phone")}{label(0, 116, "in the last year", "unit phone")}
<g class="desk">{label(-544, base, "Less", "", "start")}{key}{label(-364, base, "More", "", "start")}{label(544, base, "Height = √ of the day’s count", "", "end")}</g>
</g>
</svg>
"""


if __name__ == "__main__":
    login, output = sys.argv[1:3]
    svg = render(fetch(login, os.environ["GITHUB_TOKEN"]))
    with open(output, "w", encoding="utf-8") as file:
        file.write(svg)
