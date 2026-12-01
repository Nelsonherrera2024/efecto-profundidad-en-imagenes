# img-auto-parallax-cdn

[img-auto-parallax](https://github.com/antfu/img-auto-parallax), prebundled for CDNs: no install, no bundler, no import map. vgpu and ONNX Runtime are bundled in, and the models and wasm ship alongside, loaded only when an image needs depth.

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/img-auto-parallax-cdn@0.1/dist/define.mjs"></script>

<img-auto-parallax src="/photo.jpg" alt="A mountain lake"></img-auto-parallax>
```

Or configure first, with the same API as `img-auto-parallax`:

```html
<script type="module">
  import { configure, defineImgAutoParallax } from 'https://cdn.jsdelivr.net/npm/img-auto-parallax-cdn@0.1/dist/index.mjs'

  configure({ model: 'fastdepth' })
  defineImgAutoParallax()
</script>
```

Use the full `dist/` path: the scripts find their chunks, models and wasm relative to their own URL. Pin an exact version in production.

With a bundler, use [`img-auto-parallax`](https://www.npmjs.com/package/img-auto-parallax) instead. **[Documentation & playground →](https://img-auto-parallax.vercel.app)**

## License

MIT. The bundled model is Apache-2.0, see [`models/NOTICE.md`](https://github.com/antfu/img-auto-parallax/blob/main/packages/img-auto-parallax/models/NOTICE.md).
