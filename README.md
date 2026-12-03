# img-auto-parallax

An `<img>` drop-in WebComponent that brings any photo to life with depth and parallax effects, right on the device.

[![img-auto-parallax: a plain image beside the same photo with depth and parallax](https://img-auto-parallax.vercel.app/og.gif)](https://img-auto-parallax.vercel.app)

**[🌈 Playground & Documentation →](https://img-auto-parallax.vercel.app)**

```sh
pnpm add img-auto-parallax
```

```ts
// register WebComponent <img-auto-parallax>
import 'img-auto-parallax/define'
```

```html
<!-- use <img-auto-parallax> to replace a plain <img> -->
<img-auto-parallax src="/photo.jpg" alt="A mountain lake"></img-auto-parallax>
```

Powered by [vgpu](https://vgpu.sh) by Vercel.

## Requirements

- **HTTPS.** WebGPU and device motion events require a secure context. Serve the page over `https://`, or use `localhost` during development. Over plain `http://`, every element renders as a normal `<img>`.
- **WebGL fallback.** Live depth estimation requires WebGPU. On devices without a WebGPU adapter, provide a precompiled depth map with `src-depth` and the default image layer renders with WebGL. Depth of field and separate foreground/background layers require WebGPU.
- **Gyro permission.** iOS Safari requires a user gesture before sharing device motion. Tapping an image prompts automatically. To prompt from your own UI, call `getGyroPermission()` and `requestGyroPermission()` inside a click handler. With `trigger="auto"`, touch devices fall back to scroll position until valid tilt readings arrive (respecting reduced motion).

## Development

```sh
pnpm install
pnpm dev        # docs + playground, using the library source
pnpm run ci     # lint, typecheck, knip, build, test
```

## Sponsors

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/antfu/static/sponsors.svg">
    <img src="https://cdn.jsdelivr.net/gh/antfu/static/sponsors.svg" alt="Sponsors"/>
  </a>
</p>

## License

[MIT](./LICENSE.md).

The bundled model is licensed under Apache-2.0. See [`models/NOTICE.md`](https://github.com/antfu/img-auto-parallax/blob/main/packages/img-auto-parallax/models/NOTICE.md).
