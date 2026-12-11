# Ground3R Project Page

Static GitHub Pages site for **Ground3R: Streaming 3D Referring Expression Segmentation with Recurrent Multimodal Memory**, deployed at <https://ground3r-project.github.io/>.

## Highlights of this build

- **Editorial visual system**: Inspired by SuperMimic and LoopViM (`Inter Tight` + `Inter` typography, light gallery palette, floating glass navigation pill with `Explore` menu, conservative hero with title & authors, scroll-scaled device-framed video stage, segmented controls, smooth `.rv` reveals, and reduced-motion support).
- **Performance for GitHub Pages**:
  - Zero legacy frameworks (removed Bulma, jQuery, and the 1.1 MB FontAwesome bundle; replaced with lightweight inline SVGs and a single ~20 KB stylesheet).
  - Pre-compressed `.bin.gz` 3D point clouds and body meshes decoded via native browser `DecompressionStream('gzip')` with live download progress bars and automatic CDN-decoding detection.
  - Target-preserving background subsampling on oversized streams (`app_*`, `nav_*`, 6-room gallery `g_*`), reducing total 3D binary payload from **160.8 MB to 41.6 MB** (-74%).
  - Lazy WebGL context creation and visibility-gated `requestAnimationFrame` loops (renderers sleep automatically when scrolled off-screen).
  - `architecture.webp` (260 KB vs. 1.57 MB PNG) and `faststart`-muxed 720p video with `preload="none"`.
  - Hover prefetching for instant room switching in the Live 3D Demo and Qualitative Comparison.

## Preview locally

```sh
python3 website/tools/serve.py 8765
# Open http://127.0.0.1:8765
```

## Deploy to `ground3r-project.github.io`

```sh
cd website
git push -u origin main
```

Then enable GitHub Pages on `ground3r-project/ground3r-project.github.io` (`Settings -> Pages -> Source: Deploy from a branch -> main / (root)`). `.nojekyll` is already included.

## Re-running asset optimization

The pre-redesign snapshot is preserved in `backups/website_20261211_orig/`. To re-run point-cloud compression and image optimization:

```sh
python3 website/tools/optimize_assets.py
```
