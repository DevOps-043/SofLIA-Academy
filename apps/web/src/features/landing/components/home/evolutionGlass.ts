import {
  Geometry,
  Mesh,
  Program,
  Renderer,
  Vec3,
  type OGLRenderingContext,
} from 'ogl'

import {
  architectFragment,
  productGeometry,
  productFragment,
  type Product,
} from './productGlass'

// Sweep an elliptical section in a rotating frame along a trefoil.
function ribbon(gl: OGLRenderingContext) {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const { sin, cos, PI } = Math
  const rows = 420,
    sides = 96
  function path(t: number) {
    return new Vec3(
      sin(t) + 2 * sin(2 * t),
      cos(t) - 2 * cos(2 * t),
      -1.04 * sin(3 * t),
    )
  }
  for (let i = 0; i <= rows; i++) {
    const t = (i / rows) * 2 * PI,
      center = path(t)
    const tangent = path(t + 0.001)
      .sub(path(t - 0.001))
      .normalize()
    const a = new Vec3().cross(tangent, new Vec3(0, 0, 1)).normalize()
    const b = new Vec3().cross(tangent, a)
    const twist = 0.69 * sin(3 * t + 0.6) + 0.33
    const x = new Vec3()
      .copy(a)
      .scale(cos(twist))
      .add(new Vec3().copy(b).scale(sin(twist)))
    const y = new Vec3().cross(tangent, x)
    for (let j = 0; j <= sides; j++) {
      const v = (j / sides) * 2 * PI
      for (let k = 0; k < 3; k++) {
        positions.push(center[k] + 0.91 * cos(v) * x[k] + 0.29 * sin(v) * y[k])
        normals.push((cos(v) * x[k]) / 0.91 + (sin(v) * y[k]) / 0.29)
      }
      uv.push(t, v)
      const p = i * (sides + 1) + j,
        q = p + sides + 1
      if (i < rows && j < sides) indices.push(p, q, p + 1, q, q + 1, p + 1)
    }
  }
  return new Geometry(gl, {
    position: { size: 3, data: new Float32Array(positions) },
    normal: { size: 3, data: new Float32Array(normals) },
    uv: { size: 2, data: new Float32Array(uv) },
    index: { data: new Uint16Array(indices) },
  })
}

const vertex = `#version 300 es
in vec3 position,normal;
in vec2 uv;
uniform vec3 angles;

out vec3 n,p;
out vec2 st;
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
vec3 turn(vec3 v){
  v.yz=rot(angles.x)*v.yz;
  v.xz=rot(angles.y)*v.xz;
  v.xy=rot(angles.z)*v.xy;
  return v;
}
void main(){
  st=uv;
  p=turn(position);
  n=turn(normal);

  gl_Position=vec4(p.xy*.255,-p.z*.18,1.);
}`

const fragment = `#version 300 es
precision highp float;
in vec3 n,p;
in vec2 st;
uniform float time;
out vec4 outputColor;
float glow(float x,float width){return exp(-abs(x)/width);}
void main(){
  vec3 N=normalize(n);
  float face=abs(N.z);
  vec3 R=reflect(vec3(0.,0.,-1.),N);

  // Studio strip lights reflected across fluted optical glass.
  float u=st.x, v=st.y;
  float sweep=sin(3.*u+.21*time);
  float bend=sin(2.*v+.63*sweep+.46*N.x);
  float studio=dot(R,normalize(vec3(.55,.81,-.12)))+.21*sin(p.x*1.7+time*.13);
  vec3 ink=vec3(.012,.036,.068);
  vec3 azure=vec3(.064,.34,.49);
  vec3 jade=vec3(.025,.81,.71);
  vec3 crystal=vec3(.86,.986,1.);
  vec3 tint=mix(azure,jade,.5+.48*sin(2.*u+.74*v+.4));
  float band=smoothstep(-.76,.94,bend);
  vec3 color=ink+tint*(.035+.55*band*band)*(.62+.36*R.y);
  color+=tint*(.58*glow(bend-.94,.10)+.39*glow(bend+.77,.075));
  color+=crystal*(.46*glow(studio-.64,.095)+.68*glow(studio-.65,.012));
  color+=vec3(.57,.76,1.)*(.47*glow(studio+.72,.052)+.38*glow(bend-.77,.025));
  float groove=136.*v+.33*sweep;
  float lines=pow(.5+.5*cos(groove),6.)*(1.-smoothstep(1.5,5.,fwidth(groove)));
  color+=lines*(.08+.31*band)*mix(tint,crystal,.52);
  color*=clamp(.8+.29*p.z,.24,1.);
  float edge=glow(face-.07,.053);
  color+=crystal*(edge*.91+.18*glow(face-.29,.09));
  color+=tint*glow(sin(3.*v+.2),.026)*(.45+.36*sin(u*2.-time*.47));
  outputColor=vec4(color,1.);
}`

export function mountGlass(
  canvas: HTMLCanvasElement,
  product: Exclude<Product, 'Academy'> = 'Hub',
  { maxSize = 1400 } = {},
) {
  const renderer = new Renderer({ canvas, alpha: true, antialias: true })
  canvas.style.width = canvas.style.height = '100%'
  const { gl } = renderer
  const hub = product === 'Hub'
  const geometry = hub ? ribbon(gl) : productGeometry(gl, product)
  const angles = new Vec3()
  const time = { value: 0 }
  const program = new Program(gl, {
    vertex,
    fragment: hub
      ? fragment
      : product === 'Architect'
        ? architectFragment
        : productFragment,
    cullFace: null,
    uniforms: {
      angles: { value: angles },
      time,
    },
  })
  if (!gl.getProgramParameter(program.program, gl.LINK_STATUS)) {
    geometry.remove()
    program.remove()
    throw new Error('Glass shader failed to link')
  }
  const mesh = new Mesh(gl, { geometry, program })
  mesh.frustumCulled = false
  let frame = 0,
    last = 0,
    visible = false,
    x = 0,
    y = 0
  let scrollTilt = 0
  function draw(now: number) {
    scrollTilt +=
      (Math.min(document.body.scrollTop / window.innerHeight, 1) * 0.55 -
        scrollTilt) *
      0.08
    frame = 0
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    time.value += dt
    const t = time.value,
      ease = 1 - Math.exp(-dt * 4)
    if (hub) {
      angles.x += (0.12 + 0.19 * Math.sin(t * 0.26) + y - angles.x) * ease
      angles.y += (-0.32 + 0.18 * Math.sin(t * 0.22) + x - angles.y) * ease
      angles.z = 0.54 + 0.16 * Math.sin(t * 0.17) + scrollTilt
    } else {
      angles.x += (0.09 * Math.sin(t * 0.39) + y * 0.6 - angles.x) * ease
      angles.y += (0.24 * Math.sin(t * 0.33) + x - angles.y) * ease
      angles.z = 0.032 * Math.sin(t * 0.46) + scrollTilt * 0.14
    }
    renderer.render({ scene: mesh })
    if (visible) frame = requestAnimationFrame(draw)
  }
  if (hub) angles.set(0.12, -0.32, 0.27)
  function refresh() {
    cancelAnimationFrame(frame)
    if (visible) frame = requestAnimationFrame(draw)
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  })
  observer.observe(canvas)
  const resize = new ResizeObserver(() => {
    // Supersample thin glass reflections while bounding GPU work on dense displays.
    const size = Math.min(
      maxSize,
      Math.round(canvas.clientWidth * window.devicePixelRatio) * (hub ? 1 : 2),
    )
    if (size) {
      renderer.setSize(size, size)
      canvas.style.width = canvas.style.height = '100%'
      refresh()
    }
  })
  resize.observe(canvas)
  function move(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    x = (0.5 - (e.clientX - rect.left) / rect.width) * 0.45
    y = (0.5 - (e.clientY - rect.top) / rect.height) * 0.45
  }
  function reset() {
    x = y = 0
  }
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerleave', reset)
  return {
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      resize.disconnect()
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', reset)
      geometry.remove()
      program.remove()
    },
  }
}
