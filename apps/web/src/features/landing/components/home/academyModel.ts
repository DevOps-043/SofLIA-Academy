import {
  Scene,
  AmbientLight,
  DirectionalLight,
  OrthographicCamera,
  WebGLRenderer,
  Mesh,
  Texture,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { MODEL_URL } from './logo-stage/ecosystem-tools.config'

export async function mountAcademy(canvas: HTMLCanvasElement) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const { scene: model } = await loader.loadAsync(MODEL_URL)
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  const camera = new OrthographicCamera(-1.04, 1.04, 1.04, -1.04, 0.1, 10)
  camera.position.z = 4
  const scene = new Scene()
  const key = new DirectionalLight('white', 2.1),
    rim = new DirectionalLight('rgb(60, 218, 213)', 1.4)
  key.position.set(4, 5, 5)
  rim.position.set(-4, -2, 3)
  scene.add(model, new AmbientLight('white', 0.85), key, rim)
  let frame = 0,
    last = 0,
    time = 0,
    x = 0,
    y = 0
  function resize() {
    const size = Math.min(
      1400,
      Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio)),
    )
    renderer.setSize(size, size, false)
    renderer.render(scene, camera)
  }
  function draw(now: number) {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    time += dt
    const ease = 1 - Math.exp(-dt * 4)
    model.rotation.y +=
      (0.34 * Math.sin(time * 0.42) + x - model.rotation.y) * ease
    model.rotation.x +=
      (0.07 * Math.sin(time * 0.36) + y - model.rotation.x) * ease
    renderer.render(scene, camera)
    frame = requestAnimationFrame(draw)
  }
  function move(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    x = ((event.clientX - rect.left) / rect.width - 0.5) * 0.78
    y = ((event.clientY - rect.top) / rect.height - 0.5) * 0.48
  }
  function reset() {
    x = y = 0
  }
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerleave', reset)
  const visibility = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame)
    if (entry.isIntersecting) frame = requestAnimationFrame(draw)
  })
  const sizing = new ResizeObserver(resize)
  resize()
  visibility.observe(canvas)
  sizing.observe(canvas)
  return {
    dispose() {
      visibility.disconnect()
      sizing.disconnect()
      cancelAnimationFrame(frame)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', reset)
      model.traverse((child) => {
        if (!(child instanceof Mesh)) return
        child.geometry.dispose()
        for (const material of [child.material].flat()) {
          for (const value of Object.values(material))
            if (value instanceof Texture) value.dispose()
          material.dispose()
        }
      })
      renderer.dispose()
    },
  }
}
