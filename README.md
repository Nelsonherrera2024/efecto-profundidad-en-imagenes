# img-auto-parallax

A drop-in `<img>` that estimates depth on the GPU and gives any photo parallax as you hover or tilt your phone. Without WebGPU, it is simply the image.

**[Documentation & playground →](https://img-auto-parallax.vercel.app)**

```sh
pnpm add img-auto-parallax
```

```ts
import 'img-auto-parallax/define'
```

```html
<img-auto-parallax src="/photo.jpg" alt="A mountain lake"></img-auto-parallax>
```

Powered by [vgpu](https://vgpu.sh) by Vercel.

## Development

```sh
pnpm install
pnpm dev        # docs + playground, using the library source
pnpm run ci     # lint, typecheck, knip, build, test
```

## License

[MIT](./LICENSE.md). The bundled model is Apache-2.0, see [`models/NOTICE.md`](./models/NOTICE.md).
