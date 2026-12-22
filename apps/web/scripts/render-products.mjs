import { chromium } from 'playwright'
import { build } from 'esbuild'
import sharp from 'sharp'
import { mkdirSync } from 'node:fs'
const products = ['Academy', 'Checkup', 'Architect', 'Hub']
const selected = process.argv.length > 2 ? process.argv.slice(2) : products
if (selected.some((name) => !products.includes(name))) {
  throw new Error('Expected product names from ' + products.join(', '))
}

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './evolutionGlass';export * from './academyModel'",
    resolveDir: process.cwd() + '/src/features/landing/components/home',
  },
  bundle: true,
  write: false,
  globalName: 'glass',
})
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  mkdirSync('public/products', { recursive: true })
  for (const name of selected) {
    if (name === 'Hub') {
      await sharp('public/evolution-glass.webp')
        .trim()
        .resize(256, 256, { fit: 'contain', background: 'transparent' })
        .png()
        .toFile('public/products/hub.png')
      continue
    }
    const page = await browser.newPage({
      deviceScaleFactor: name === 'Academy' ? 1 : 2,
      viewport: { width: 1200, height: 1200 },
    })
    await page.route('http://model.local/**', (route) =>
      route.request().url().endsWith('.glb')
        ? route.fulfill({
            path: 'public/soflia3d.web.glb',
            contentType: 'model/gltf-binary',
          })
        : route.fulfill({
            contentType: 'text/html',
            body: '<style>body{margin:0}canvas{width:100%;height:100%}</style><canvas></canvas>',
          }),
    )
    await page.goto('http://model.local/')
    await page.addScriptTag({ content: outputFiles[0].text })
    await page.evaluate(async (name) => {
      const canvas = document.querySelector('canvas')
      window.requestAnimationFrame = (cb) => {
        if (!window.rendered)
          return window.setTimeout(() => {
            if (!window.rendered) {
              window.rendered = true
              cb(50)
            }
          }, 80)
        return 0
      }
      if (name === 'Academy') await glass.mountAcademy(canvas)
      else {
        canvas.getContext('webgl2', { alpha: true, antialias: true })
        glass.mountGlass(canvas, name, { maxSize: 2400 })
      }
    }, name)
    await page.waitForFunction(() => window.rendered === true, undefined, {
      polling: 100,
      timeout: 5000,
    })
    const png = await page.screenshot({ omitBackground: true })
    const base = 'public/products/' + name.toLowerCase()
    await sharp(png)
      .resize(1200, 1200)
      .webp({ quality: 96, smartSubsample: name !== 'Academy' })
      .toFile(base + '.webp')
    await sharp(png)
      .trim()
      .resize(256, 256, { fit: 'contain', background: 'transparent' })
      .png()
      .toFile(base + '.png')
    await page.close()
  }
} finally {
  await browser.close()
}
