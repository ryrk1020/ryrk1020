# Temporary interactivity test

## 1 SVG used as an image

![svg as image](./hover.svg)

## 2 Inline SVG

<svg id="inline" width="200" height="40"><rect width="200" height="40" fill="red"><title>inline title</title></rect></svg>

## 3 Image map

<img id="mapped" src="./hover.svg" usemap="#m" width="600"><map name="m"><area shape="rect" coords="240,40,360,180" href="https://github.com/ryrk1020" title="23 Dec: 34"></map>

## 4 Embeds, scripts, handlers

<iframe src="./hover.svg"></iframe><object data="./hover.svg" type="image/svg+xml"></object><embed src="./hover.svg"><canvas></canvas>
<script>window.readmeScriptRan = true</script><style>h2 { color: red }</style>

<p align="center" onclick="window.clicked=1" onmouseover="window.hovered=1">handlers here</p>

## 5 Tooltip on a whole image

<a href="https://github.com/ryrk1020" title="link tooltip"><img src="./hover.svg" title="image tooltip: 34 on 23 Dec" width="300"></a>

## 6 Native disclosure

<details><summary>Day by day</summary>

| Day | Count |
| :-- | --: |
| 23 Dec | 34 |

</details>

## 7 Picture with a width query

<picture><source media="(max-width: 600px)" srcset="./phone.svg"><img src="./hover.svg" width="300"></picture>

## 8 WebP

![webp](./sample.webp)

## 9 STL

```stl
solid towers
facet normal 0 0 0
outer loop
vertex 0 0 0
vertex 60 30 0
vertex 60 0 0
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 0 0
vertex 0 30 0
vertex 60 30 0
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 0 3
vertex 60 0 3
vertex 60 30 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 0 3
vertex 60 30 3
vertex 0 30 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 0 0
vertex 60 0 0
vertex 60 0 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 0 0
vertex 60 0 3
vertex 0 0 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 60 0 0
vertex 60 30 0
vertex 60 30 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 60 0 0
vertex 60 30 3
vertex 60 0 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 60 30 0
vertex 0 30 0
vertex 0 30 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 60 30 0
vertex 0 30 3
vertex 60 30 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 30 0
vertex 0 0 0
vertex 0 0 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 0 30 0
vertex 0 0 3
vertex 0 30 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 10 3
vertex 15 20 3
vertex 15 10 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 10 3
vertex 5 20 3
vertex 15 20 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 10 18
vertex 15 10 18
vertex 15 20 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 10 18
vertex 15 20 18
vertex 5 20 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 10 3
vertex 15 10 3
vertex 15 10 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 10 3
vertex 15 10 18
vertex 5 10 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 15 10 3
vertex 15 20 3
vertex 15 20 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 15 10 3
vertex 15 20 18
vertex 15 10 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 15 20 3
vertex 5 20 3
vertex 5 20 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 15 20 3
vertex 5 20 18
vertex 15 20 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 20 3
vertex 5 10 3
vertex 5 10 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 5 20 3
vertex 5 10 18
vertex 5 20 18
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 10 3
vertex 32 20 3
vertex 32 10 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 10 3
vertex 22 20 3
vertex 32 20 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 10 36
vertex 32 10 36
vertex 32 20 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 10 36
vertex 32 20 36
vertex 22 20 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 10 3
vertex 32 10 3
vertex 32 10 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 10 3
vertex 32 10 36
vertex 22 10 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 32 10 3
vertex 32 20 3
vertex 32 20 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 32 10 3
vertex 32 20 36
vertex 32 10 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 32 20 3
vertex 22 20 3
vertex 22 20 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 32 20 3
vertex 22 20 36
vertex 32 20 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 20 3
vertex 22 10 3
vertex 22 10 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 22 20 3
vertex 22 10 36
vertex 22 20 36
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 10 3
vertex 49 20 3
vertex 49 10 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 10 3
vertex 39 20 3
vertex 49 20 3
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 10 12
vertex 49 10 12
vertex 49 20 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 10 12
vertex 49 20 12
vertex 39 20 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 10 3
vertex 49 10 3
vertex 49 10 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 10 3
vertex 49 10 12
vertex 39 10 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 49 10 3
vertex 49 20 3
vertex 49 20 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 49 10 3
vertex 49 20 12
vertex 49 10 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 49 20 3
vertex 39 20 3
vertex 39 20 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 49 20 3
vertex 39 20 12
vertex 49 20 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 20 3
vertex 39 10 3
vertex 39 10 12
endloop
endfacet
facet normal 0 0 0
outer loop
vertex 39 20 3
vertex 39 10 12
vertex 39 20 12
endloop
endfacet
endsolid towers
```
