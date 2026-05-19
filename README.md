# imgopt — local image optimizer

A CLI that aims to beat TinyPNG by combining best-in-class encoders
(`mozjpeg`, `pngquant`, `oxipng`, `libwebp`, `libaom-avif`) with a
**perceptual quality search**: for each candidate format it binary-searches
the encoder's quality knob until SSIM barely passes your threshold, then
picks the smallest result across formats.

Default output is **WebP** at the `balanced` preset. Typical reduction on a
4 MB photographic PNG: **~95%** (4 MB → 200 KB) with SSIM ≥ 0.97.

## Requirements

- **Node.js ≥ 20** (tested on v24)
- macOS / Linux / WSL

That's it for the core. PNG-specific extras (`pngquant`, `oxipng`) are
optional and unlock bigger wins on PNG inputs.

## Install

### 1. Clone and install dependencies

```bash
git clone <repo-url> imgopt
cd imgopt
npm install
```

This pulls in `sharp`, which bundles `mozjpeg`, `libwebp`, and `libheif`
(AVIF) — so JPEG / WebP / AVIF all work out of the box.

### 2. (Optional) Install native helpers for PNG

Sharp alone falls back to lossless libpng for PNG output. For TinyPNG-class
results on PNG inputs, install these:

```bash
# macOS
brew install pngquant oxipng

# Debian / Ubuntu / WSL
sudo apt install pngquant oxipng

# Arch
sudo pacman -S pngquant oxipng

# Verify
pngquant --version && oxipng --version
```

The tool auto-detects them at runtime and uses them when present — no config
needed.

### 3. Make `imgopt` available globally

`npm link` symlinks the CLI into your Node `bin/` so you can run `imgopt`
from anywhere. Live edits to `src/` go straight to the linked command.

```bash
cd imgopt
npm link

# Verify
which imgopt
imgopt --version    # → 0.1.0
imgopt --help
```

> Using **nvm**? `npm link` installs into the *currently active* Node
> version. After `nvm use <other-version>`, re-run `npm link` in this repo.
> To lock the default: `nvm alias default <version>`.

If you'd rather have a frozen copy (no live source edits), use:

```bash
npm install -g .
```

### 4. Uninstall

```bash
# If you used npm link:
npm unlink -g imgopt
# Or from inside the repo: npm unlink

# If you used npm install -g .:
npm uninstall -g imgopt
```

## Quick start

```bash
# Single file → WebP at the balanced preset, written as photo.opt.webp:
imgopt photo.jpg

# Whole folder (recursive), mirrored under ./out:
imgopt ./images -o ./out

# Parallel 8 workers, "quality" preset (near-lossless):
imgopt ./images -o ./out -j 8 -p quality
```

## Presets

Pick one with `-p <name>` (default: `balanced`). Each preset bundles a
sensible SSIM target + encoder effort.

| Preset      | SSIM target | Effort | Use for                                     |
|-------------|------------:|-------:|---------------------------------------------|
| `quality`   | 0.99        | 7      | Near-lossless, biggest files                |
| `balanced`  | 0.97        | 6      | **Default** — indistinguishable in practice |
| `size`      | 0.95        | 8      | Aggressive but still clean                  |
| `extreme`   | 0.92        | 9      | Tiny thumbnails, web-grade                  |
| `auto`      | 0.97        | 6      | Like balanced, but **shops all formats**    |

Measured on a 4.01 MB photographic PNG:

| Preset      | Output     | Reduction | SSIM   |
|-------------|-----------:|----------:|-------:|
| `quality`   | 472.5 KB   | −88.2%    | 0.9878 |
| `balanced`  | 196.1 KB   | −95.1%    | 0.9721 |
| `size`      | 100.3 KB   | −97.5%    | 0.9506 |
| `extreme`   |  92.8 KB   | −97.7%    | 0.9481 |

## Common recipes

```bash
# Drop-in TinyPNG replacement — keep input format:
imgopt logo.png --keep-format

# Restrict to a chosen set of formats:
imgopt photo.jpg --formats webp,avif

# Shop across all formats (usually picks AVIF for photos):
imgopt photo.jpg -p auto

# Override individual knobs (always wins over preset):
imgopt photo.jpg -p balanced -q 0.98 --effort 9

# Compute report without writing:
imgopt ./images --dry-run --json | jq .

# Preserve metadata (default is to strip):
imgopt photo.jpg --no-strip
```

## All options

```text
-o, --out <dir>          output directory; mirrors folder structure
-p, --preset <name>      balanced | quality | size | extreme | auto
-q, --quality <ssim>     min SSIM target (0..1) — overrides preset
-f, --formats <list>     comma-separated (jpeg,png,webp,avif) or "auto"
    --keep-format        don't change container format
    --lossless           lossless encodings only
    --strip / --no-strip strip metadata (default: strip)
-j, --concurrency <n>    parallel files (default: 4)
    --effort <n>         encoder effort 1..10 — overrides preset
    --dry-run            compute results, do not write files
    --json               emit JSON report to stdout
-v, --version            print version
-h, --help               print help
```

## How it beats TinyPNG

TinyPNG keeps your format and uses one fixed strategy. `imgopt`:

1. **Searches the quality curve** — finds the lowest q that still hits your
   visual-fidelity bar, not a hardcoded preset.
2. **Shops across formats** — a screenshot saved as PNG may be 5× smaller
   as AVIF or lossless WebP. Use `--keep-format` if you must preserve it.
3. **Stacks encoders** — for PNG it runs `pngquant` (palette) → `oxipng`
   (deflate). For JPEG it uses `mozjpeg` with trellis quantization.
4. **Tunable effort** — `--effort 9` produces smaller files; `--effort 3`
   is fast.

## Idempotency

`imgopt` skips its own `*.opt.*` outputs when expanding a folder, so
running it twice on the same directory won't compound. Safe to re-run.

## Roadmap

- Swap SSIM for **butteraugli** / **ssimulacra2** — much closer to human
  perception than SSIM, especially on chroma artifacts.
- Add **JPEG XL** via `cjxl`.
- Content classifier (graphic vs photo) to bias format choice.
- Persistent cache keyed by content hash + options.
- `--watch` mode for incremental folder optimization.

## Layout

```text
src/
  cli.js           # arg parsing + report
  optimize.js      # main pipeline + quality search
  quality.js       # SSIM via ssim.js
  encoders/
    jpeg.js        # mozjpeg via sharp
    png.js         # pngquant → oxipng (shelled out)
    webp.js        # libwebp via sharp
    avif.js        # libheif-avif via sharp
```

## Troubleshooting

**`imgopt: command not found` after `npm link`**
You're on a different Node version than where you ran `npm link`. Either
re-run `npm link` in this repo, or set a default: `nvm alias default
<version>`.

**`sharp` install fails on Linux**
Ensure you have a recent libc and `node-gyp` prerequisites:
`sudo apt install build-essential python3`. Then `rm -rf node_modules && npm install`.

**PNG output barely shrinks**
Install `pngquant` and `oxipng` (see step 2 above). Without them the PNG
path falls back to lossless libpng.

**Output looks identical to input size**
You may be hitting `--lossless` or a very high `-q`. Try `-p balanced` or
`-p size`.

## License

MIT
