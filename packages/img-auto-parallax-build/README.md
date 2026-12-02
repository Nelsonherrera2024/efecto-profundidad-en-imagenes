# img-auto-parallax-build

Build-time depth map generation for [img-auto-parallax](https://github.com/antfu/img-auto-parallax). Run the depth model once during your build instead of in every visitor's browser. Pages then load the photo and a small grayscale PNG without downloading the model, ONNX Runtime, or WebAssembly.

```sh
pnpm add -D img-auto-parallax-build
```

```html
<img-auto-parallax src="/photo.jpg" src-depth="/photo.depth.png"></img-auto-parallax>
```

## Vite plugin

```ts
import { depthMaps } from 'img-auto-parallax-build/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    depthMaps({ include: 'public/images/*.{jpg,png}' }),
  ],
})
```

## CLI

```sh
npx img-auto-parallax-build precompute "public/images/*.jpg"
```

## Node (22+)

```ts
import { generateDepthMap, precompute } from 'img-auto-parallax-build'

const { generated, cached } = await precompute('public/images/*.jpg')
```

**[Documentation & options →](https://img-auto-parallax.vercel.app/#precompile)**

## License

MIT. The bundled model is licensed under Apache-2.0. See [`models/NOTICE.md`](https://github.com/antfu/img-auto-parallax/blob/main/packages/img-auto-parallax/models/NOTICE.md).
