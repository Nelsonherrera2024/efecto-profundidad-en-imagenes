# img-auto-parallax

A drop-in `<img>` replacement that estimates depth on the GPU and shifts the scene's layers as you hover, or as you tilt your phone. Without WebGPU, or with `disabled`, it is simply the image.

- **Drop-in**: forwards every `<img>` attribute (`src`, `srcset`, `alt`, `loading`, `width`/`height`…), sizes like an image, and honours `object-fit` (`fill` · `contain` · `cover`).
- **Graceful**: plain image until depth is ready; stays a plain image without WebGPU or for non-CORS images.
- **Self-contained**: ships Depth Anything V2 small and FastDepth, so no third-party model host is needed by default.
- **GPU-resident**: ONNX Runtime Web on WebGPU; depth never round-trips through the CPU ([vgpu](https://vgpu.sh) wraps the output buffer).
- **Configurable**: strength, focus depth, depth-of-field, smoothing, trigger (self-hover / page-hover / gyro / manual), idle sway, invert, resolution, three built-in models or your own.

## Install

```sh
pnpm add img-auto-parallax
```

```ts
import 'img-auto-parallax/define'
```

```html
<img-auto-parallax src="/photo.jpg" alt="A mountain lake" width="1280" height="960"></img-auto-parallax>
```

With Vite, keep the package out of dependency pre-bundling so the bundled model and ONNX Runtime's `.wasm` resolve:

```ts
export default defineConfig({
  optimizeDeps: {
    exclude: ['img-auto-parallax', 'onnxruntime-web']
  },
})
```

## Attributes

| Attribute | Default | Description |
| --- | --- | --- |
| `disabled` | `false` | Behave exactly like `<img>`. |
| `strength` | `0.03` | Max displacement, fraction of image height (0–0.3). |
| `focus-depth` | `0.5` | Depth that stays still: 0 background … 1 foreground. |
| `smoothing` | `150` | Easing time constant in ms. |
| `trigger` | `auto` | `self-hover` (pointer over the image) · `page-hover` (pointer anywhere on the page) · `gyro` · `both` (self-hover + gyro) · `manual` · `auto` (gyro on touch, else self-hover). |
| `idle` | `none` | `sway` drifts gently while idle. |
| `invert` | `false` | Reverse the motion. |
| `resolution` | `518` | Long side of the model input in px. |
| `src-depth` | — | Precompiled depth map; skips the model entirely. |
| `model` | `configure()` | `depth-anything` (bundled), `midas` (on demand), `fastdepth` (bundled), or a `registerModel()` name. |
| `view` | `image` | `depth` shows the depth map. |
| `defocus` | `0` | Depth of field (0–1); focus follows what is under the pointer. |
| `refocus` | `false` | With `defocus`, bring the whole image back into focus while the pointer is not over it. |

The smoothed pointer is exposed as `--img-auto-parallax-x` / `--img-auto-parallax-y` (−1…1) for custom effects, plus `data-active` while someone is steering. Style the inner image and canvas with `::part(img | canvas)`.

Methods: `setPointer(x, y)` / `setPointer(null)`, `refresh()`. State: `state` / `data-state` (`static` · `loading` · `ready` · `unsupported` · `error`). Events: `load`, `error`, `parallax-ready`, `parallax-error`.

## Precompiled depth maps

Skip the model in the browser entirely: generate depth maps at build time and point each image at its map. Nothing but the photo and a small PNG is downloaded, and no ONNX Runtime or wasm loads.

```html
<img-auto-parallax src="/fox.jpg" src-depth="/fox.depth.png"></img-auto-parallax>
```

Generate them with the Vite plugin (runs at dev and build start, cached by content):

```ts
import { depthMaps } from 'img-auto-parallax/vite'

export default defineConfig({
  plugins: [
    depthMaps({ include: 'public/images/*.jpg' })
  ],
})
```

or the CLI, or the Node API (`img-auto-parallax/node`: `precompute()`, `generateDepthMap()`):

```sh
npx img-auto-parallax precompute "public/images/*.jpg" [--model depth-anything] [--resolution 518] [--force]
```

Each `photo.jpg` gets a `photo.depth.png` (grayscale, near = bright), 1:1 with the photo up to 2048 px, with depth edges snapped to the photo's edges by joint bilateral upsampling (the same refinement the GPU applies live). Maps of other sizes also work; they are upsampled on the GPU. Inference runs on the CPU in Node (≈4 s per image); JPEG and PNG inputs are supported. Requires Node 22+.

## Configuration

```ts
import { configure, defineImgAutoParallax, preload } from 'img-auto-parallax'

configure({
  model: 'depth-anything', // default for elements without `model`; can change any time
  onProgress: ({ loaded, total }) => {},
})
defineImgAutoParallax() // or defineImgAutoParallax('my-tag')
preload() // optional: start loading before an image is visible
```

Built-in models:

| Name | Model | Size | Source |
| --- | --- | --- | --- |
| `depth-anything` | Depth Anything V2 small (Apache-2.0) | 19 MB | bundled (q4f16); GPUs without `shader-f16` load the 27 MB q4 build from Hugging Face |
| `midas` | MiDaS v2.1 small (MIT) | 64 MB | loaded on demand from vgpu.sh |
| `fastdepth` | FastDepth (MIT) | 5 MB | bundled |

## Development

```sh
pnpm install
pnpm dev        # docs + playground, using the library source
pnpm run ci     # lint, typecheck, knip, build, test
```

## License

[MIT](./LICENSE.md). The bundled model is Apache-2.0, see [`models/NOTICE.md`](./models/NOTICE.md).
