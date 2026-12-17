# Buckyball Lines

A 3D rotation puzzle played on a buckyball (truncated icosahedron): 12 pentagons and 20 hexagons, each carrying pieces of colored lines. The faces start randomly rotated — turn them until every line connects across every edge.

**Play:** https://algirdasrascius.github.io/buckyball/

## How to play

- **Tap / click** a face to rotate it clockwise.
- **Right-click** or **Shift+click** rotates counter-clockwise.
- **Drag** to spin the ball; **pinch / scroll** to zoom.
- The puzzle is solved when the *mismatched* counter reaches 0: along every edge, both neighbouring faces show the same line color (or both show none).

Choose **3–6 colors** and a line density (**Sparse**, **Medium**, **Dense**, **Full**) from the bottom bar. *Show solved faces* tints faces whose edges all match.

## Rules of the line drawing

- Each of the 90 edges is crossed at its midpoint by at most one line.
- A hexagon holds at most 3 lines, all of different colors, each joining two of its edges.
- A pentagon holds exactly one line end (drawn as a dot) plus up to two lines of different colors passing through its other four edges.
- Every line is either a loop or a path running from one pentagon to another — so there are always exactly 6 open paths.

## How puzzles are generated

A solution is an edge coloring where, per face, each color appears on 0 or 2 edges — except that each pentagon has exactly one color appearing once (its line end). This guarantees all the rules above.

The generator ([src/generator.ts](src/generator.ts)) pairs the 12 pentagons with 6 random shortest paths, then grows the drawing with moves that preserve validity — detours around a vertex, small new loops, whole-line recoloring — using simulated annealing to reach high densities. Faces are then randomly rotated; the generated coloring is always a valid solution.

With 3 colors, *Full* density typically reaches ~80–87 of 90 edges (a complete 3-color cover is very constrained); with 4 colors ~90, with 5–6 colors always 90.

## Development

Requires Node.js 20+.

```bash
npm install
npm run dev        # dev server at http://localhost:5173
npm run build      # type-check and build dist/index.html (single self-contained file)
npm run test:gen   # validate generated puzzles for all colors and densities
```

| File | Purpose |
| --- | --- |
| [src/geometry.ts](src/geometry.ts) | Buckyball topology and geometry |
| [src/generator.ts](src/generator.ts) | Puzzle generation and rule validation |
| [src/view.ts](src/view.ts) | three.js rendering of faces and lines |
| [src/main.ts](src/main.ts) | Game state, input handling, UI |

Pushing to `main` builds and deploys to GitHub Pages via [.github/workflows/pages.yml](.github/workflows/pages.yml).
