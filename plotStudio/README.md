# plotStudio

A browser-based, fully client-side tool for composing multi-panel scientific figures.

Make your raw plots in MATLAB, Python/matplotlib, Julia or R. Arrange them on a grid, then add vector annotations: arrows, LaTeX callouts, legend swatches and panel badges. The layout and all annotations are saved as a human-readable YAML spec. When your simulation script overwrites a PNG, the figure updates and every arrow, label and alignment stays where it was.

- **No backend.** It runs entirely in your browser, with no telemetry, accounts or uploads.
- **Direct disk access.** It reads plots, writes YAML specs and exports high-DPI PNGs straight into your project folder, using the File System Access API.
- **Reproducible.** Plots stay as PNGs and annotations live in YAML, so the same spec always renders the same figure.

---

## Quick start

1. Open the app. Use the hosted GitHub Pages URL (`https://dhimanroy.github.io/tools/plotStudio/`), or run a local static server in Chrome or Edge.
2. Click **📂 Open Folder** and pick your project folder (or drag & drop PNGs directly onto the canvas).
3. Arrange the panels, add annotations, then click **Save YAML** and **Export PNG**.

<!-- Demo GIF placeholder: add ./demo.gif when ready -->
<!-- ![plotStudio demo](./demo.gif) -->

To serve locally from the `plotStudio/` directory:

```bash
npx serve .
```

Or from the `tools/` root directory:

```bash
npx serve .
```

Then browse to `http://localhost:3000/` (or `http://localhost:3000/plotStudio/` when serving from `tools/`).

---

## Project folder layout

When you link a folder, the app reads and writes this structure. It creates `annotations/` and `output/` if they don't exist.

```text
my_simulation_project/
├── panels/            ← raw plots from MATLAB / Python (also searched: raw/ and other subfolders)
│   ├── u_stress.png
│   └── v_stress.png
├── annotations/       ← YAML layout specs, one per figure
│   └── figure_09_stresses.yaml
└── output/            ← exported figures
    └── figure_09_stresses_final_2x.png
```

Supported image formats are `.png`, `.jpg`, `.jpeg` and `.webp`. If the same filename appears in several folders, the copy in `panels/` wins.

---

## Features

### Grid and layout
- Presets: 1×1, 1×2, 2×1, 2×2 and 3×2, or any custom grid up to 6×6.
- Canvas width and height, outer margin, separate column and row gaps, and background colour (hex or `transparent`).
- Each slot has an image picker, a fit mode (`contain`, `cover` or `stretch`) and a **⇄ Swap PNG** button that replaces the plot without touching annotations.
- You can drag thumbnails from the PNG Library onto grid cells, or drop image and YAML files from your desktop onto the canvas.

### Annotations
All positions are stored in normalized figure units (0–1), so figures scale cleanly to any resolution.

| Type | Purpose | Key properties |
| --- | --- | --- |
| `arrow` | Point at a feature | `x1,y1` (tail) → `x2,y2` (tip), `color`, `width`, `dash`, `headSize` (px), `headAngle` (half-angle, 5°–85°) |
| `callout` | Text and LaTeX label | `text`, `x,y` (top-left), font family/size/bold/italic, `color`, optional box (`boxEnabled`, `boxColor`, `boxBorderColor`, `boxBorderWidth`, `boxRadius`, `boxPadding`) |
| `swatch` | Legend line sample | `x1,y1` → `x2,y2`, `color`, `width`, `dash` |
| `badge` | Panel label box, e.g. "a) Streamwise" | `label`, `x,y,w,h`, `fillColor`, `strokeColor`, `strokeWidth`, `textColor`, font settings, `padding`, `radius` |

Dash styles: `solid`, `dashed`, `dotted`, `dashdot`.

### LaTeX
- Inline math with `$…$`, display math with `$$…$$` or `\[…\]`. Use `\$` for a literal dollar sign.
- Formulas are rendered by MathJax 3 as SVG in the annotation's colour, cached, and drawn onto the canvas.
- Until MathJax finishes loading, or if it can't load, a built-in fallback renders subscripts and superscripts, Greek letters, overlines and accents, `\frac`, `\sqrt` and common symbols.

### Selection and editing
- Click to select. **Shift**- or **Ctrl/Cmd**-click adds to or removes from the selection. Drag across empty canvas for a marquee selection.
- Drag objects to move them (hold **Shift** to lock to one axis).
- Handles: drag arrow and swatch endpoints (hold **Shift** to snap to 15°), or a badge's bottom-right corner to resize it.
- Double-click an object to jump to its text field in the Inspector.
- The Layers panel lets you select objects and change their stacking order.

### Align and distribute (PowerPoint-style)
- **Align** left, center, right, top, middle or bottom, relative to the bounding box of the whole selection (2 or more objects).
- **Distribute** horizontally or vertically (3 or more objects). The outer objects stay put and the gaps between the rest become equal.

### Live YAML spec
The **Live YAML Spec** tab shows the current spec and edits work both ways. Changes apply about 0.6 seconds after you stop typing, and parse errors appear in the panel. You can also apply, copy, load or download the spec there.

### Disk I/O and batch export
| Action | What it does |
| --- | --- |
| **Open Folder** | Gets read/write access to a folder, finds images, and lists specs in `annotations/` |
| **Reload Images** | Re-scans the folder and refreshes any PNG that changed on disk |
| **Auto-watch** | Checks the disk every 1.5 s and refreshes changed plots automatically |
| **Save YAML** | Writes `annotations/<figure>.yaml` (Ctrl/Cmd+S) |
| **Export PNG** | Writes `output/<figure>_final_<N>x.png` at 1×, 2×, 3× or 4× |
| **Batch Export** | Renders every spec in `annotations/` into `output/` at the selected scale |

Without a linked folder (memory mode), saves and exports download as files instead.

---

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `A` / `T` / `S` / `B` | Add arrow / callout / swatch / badge |
| Arrow keys | Nudge 0.4% (with `Shift`: 2%) |
| `Ctrl/Cmd + A` | Select all |
| `Ctrl/Cmd + D` | Duplicate |
| `Ctrl/Cmd + C` / `V` | Copy / paste |
| `Delete` / `Backspace` | Delete selection |
| `Esc` | Clear selection |
| `Ctrl/Cmd + Z` / `Ctrl/Cmd + Shift + Z` (or `Ctrl + Y`) | Undo / redo |
| `Ctrl/Cmd + S` | Save YAML |
| `Ctrl/Cmd + wheel`, `+`, `-`, `0` | Zoom in, zoom out, fit to view |

---

## YAML spec reference

```yaml
version: "1.0"
layout:
  rows: 2
  cols: 2
  width: 1200
  height: 980
  margin: 34
  colGap: 26
  rowGap: 28
  backgroundColor: "#ffffff"

slots:
  - slotIndex: 0            # row-major: 0 = R1C1, 1 = R1C2, ...
    filename: "u_stress.png"
    fitMode: "contain"      # contain | cover | stretch

annotations:
  - id: "ann_badge_a"
    type: "badge"
    label: "a) Streamwise ($\\overline{\\rho u'' u''}/\\tau_w$)"
    x: 0.093
    y: 0.05
    w: 0.215
    h: 0.034
    fillColor: "#ffffff"
    strokeColor: "#cbd5e1"
    strokeWidth: 1
    textColor: "#0f172a"
    fontSize: 15
    bold: true

  - id: "ann_arr_peak"
    type: "arrow"
    x1: 0.33
    y1: 0.20
    x2: 0.262
    y2: 0.135
    color: "#dc2626"
    width: 2.2
    headSize: 20
    headAngle: 15
    dash: "solid"

  - id: "ann_callout_peak"
    type: "callout"
    text: "Inner peak ($z^* \\approx 15$)"
    x: 0.333
    y: 0.195
    fontSize: 14
    color: "#991b1b"
    bold: true
    boxEnabled: true
    boxColor: "#fef2f2"
    boxBorderColor: "#fca5a5"

  - id: "ann_swatch_180"
    type: "swatch"
    x1: 0.25
    y1: 0.981
    x2: 0.295
    y2: 0.981
    color: "#2563eb"
    width: 3
    dash: "solid"
```

Notes:
- Any property you leave out gets its default, so short hand-written specs are fine.
- Coordinates are fractions of figure width and height. Sizes (`width`, `fontSize`, `headSize`, padding) are in pixels at 1× and scale with the export factor.
- In double-quoted YAML strings, write LaTeX backslashes twice (`\\tau`). In unquoted or single-quoted strings, write them once.
- Plain JSON is valid YAML, so `.json` specs load too.

---

## Typical workflow

1. Your script writes `panels/*.png`.
2. In plotStudio, link the project folder, arrange the panels, annotate, and **Save YAML**.
3. Re-run the simulation and overwrite the PNGs.
4. Click **Reload Images** (or turn on Auto-watch). The annotations stay in place.
5. **Export PNG** for one figure, or **Batch Export** for all figures in `annotations/`.

---

## Browser support

| Browser | Status |
| --- | --- |
| Chrome / Edge (desktop) | Full support, including direct disk read/write |
| Firefox / Safari | Works in memory mode: read-only folder import, and saves/exports download as files |

The File System Access API needs a secure context: HTTPS (GitHub Pages qualifies) or `localhost`.

---

## Deploying to GitHub Pages

The app is a static HTML/CSS/JS bundle with no build step.

```text
tools/
└── plotStudio/
    ├── index.html
    ├── styles.css
    ├── app.js
    ├── favicon.svg
    └── README.md
```

When pushed to the `tools` repository, GitHub Pages serves it at `https://dhimanroy.github.io/tools/plotStudio/`.

---

## Dependencies

All loaded from CDNs at runtime. Nothing to install.

| Library | Use |
| --- | --- |
| [MathJax 3](https://www.mathjax.org/) (`tex-svg`) | LaTeX → SVG rendering |
| [js-yaml 4.1.0](https://github.com/nodeca/js-yaml) | YAML parse/dump (falls back to JSON if unavailable) |
| [Tailwind CSS](https://tailwindcss.com/) (Play CDN) | Utility classes; the core UI styling is plain CSS |
| Google Fonts: Inter, JetBrains Mono | UI and monospace typography |

Without internet access the app still runs. LaTeX uses the built-in fallback renderer and specs are read and written as JSON.

---

## Privacy

Everything happens locally in your browser. Images, specs and exports never leave your machine. The only network requests load the libraries and fonts listed above.
