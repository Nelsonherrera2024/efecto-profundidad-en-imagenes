# img-auto-parallax-cdn

A prebundled build of [img-auto-parallax](https://github.com/antfu/img-auto-parallax) for direct use from a CDN, without a package install or bundler. It bundles vgpu and ONNX Runtime. The model weights and WebAssembly files ship alongside them and download only when an image needs depth estimation.

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/img-auto-parallax-cdn@0.1/dist/define.mjs"></script>

<img-auto-parallax src="/photo.jpg" alt="A mountain lake"></img-auto-parallax>
```

To configure options before registering the element, import from `dist/index.mjs` using the same API as `img-auto-parallax`:

```html
<script type="module">
  import { configure, defineImgAutoParallax } from 'https://cdn.jsdelivr.net/npm/img-auto-parallax-cdn@0.1/dist/index.mjs'

  configure({ model: 'fastdepth' })
  defineImgAutoParallax()
</script>
```

Keep the full `dist/` path in the URL because the scripts resolve their chunks, models, and WebAssembly files relative to their own URL. Pin an exact version in production.

If you use a bundler, install [`img-auto-parallax`](https://www.npmjs.com/package/img-auto-parallax) instead. **[Documentation & playground →](https://img-auto-parallax.vercel.app)**

## License

MIT. The bundled model is licensed under Apache-2.0. See [`models/NOTICE.md`](https://github.com/antfu/img-auto-parallax/blob/main/packages/img-auto-parallax/models/NOTICE.md).
