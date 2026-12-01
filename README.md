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

- **HTTPS**: WebGPU (and motion events) only exist in secure contexts. Serve over `https://`, or `localhost` in development; otherwise images stay plain.
- **Gyro permission**: iOS Safari asks before sharing device motion, and only from a user gesture. A tap on an image asks automatically; to ask yourself, use `getGyroPermission()` and `requestGyroPermission()` from a click handler.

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

The bundled model is Apache-2.0, see [`models/NOTICE.md`](https://github.com/antfu/img-auto-parallax/blob/main/packages/img-auto-parallax/models/NOTICE.md).
