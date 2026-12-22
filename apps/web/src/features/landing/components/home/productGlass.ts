import { Geometry, type OGLRenderingContext } from 'ogl'

export type Product = 'Academy' | 'Checkup' | 'Architect' | 'Hub'
type Point = [number, number, number]
const { cos, sin, PI } = Math

// Two straight strokes joined by a tangent arc. The section stays
// narrower than the bend radius to keep the inside edge smooth.
function checkPoint(t: number, v: number): Point {
  const start = -PI / 4,
    end = 0.88,
    radius = 0.86
  const short = 2.15,
    long = 4.58,
    arc = (end - start) * radius,
    cap = 0.51
  const length = short + long + arc
  const s = t * (length + 2 * cap) - cap
  const d = Math.max(0, Math.min(length, s))
  const angle = start + Math.min(arc, Math.max(0, d - short)) / radius
  const offset = d < short ? d - short : Math.max(0, d - short - arc)
  const x = -0.65 + radius * sin(angle) + offset * cos(angle)
  const y = -1.35 - radius * cos(angle) + offset * sin(angle)
  const a = Math.min(PI / 2, ((Math.abs(s - d) / cap) * PI) / 2)
  const extension = Math.sign(s - d) * cap * sin(a)
  const twist = 0.34 * sin(PI * 2 * t - 0.45)
  const width = 0.63 * cos(a) * sin(v),
    depth = 0.39 * cos(a) * cos(v)
  const lateral = width * cos(twist) - depth * sin(twist)
  return [
    x + extension * cos(angle) - lateral * sin(angle),
    y + extension * sin(angle) + lateral * cos(angle),
    width * sin(twist) + depth * cos(twist) + 0.23 * sin(t * 2 * PI),
  ]
}

export function productBuffers(product: 'Architect' | 'Checkup') {
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  // Parametric patches share one draw call. The second texture coordinate
  // carries the position across the bevel, the first controls the glass tint.
  function surface(
    rows: number,
    sides: number,
    point: (t: number, v: number) => Point,
    tint: number | ((t: number) => number),
  ) {
    const offset = positions.length / 3
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= sides; j++) {
        const t = i / rows,
          v = (j / sides) * 2 * PI
        const normalT =
          typeof tint === 'number' ? t : Math.max(0.0001, Math.min(0.9998, t))
        const p = point(normalT, v),
          a = point(normalT + 0.0001, v),
          b = point(normalT, v + 0.0001)
        const [x, y, z] = a.map((n, k) => n - p[k]),
          [u, w, q] = b.map((n, k) => n - p[k])
        const nx = y * q - z * w,
          ny = z * u - x * q,
          nz = x * w - y * u
        const len = Math.hypot(nx, ny, nz) || 1
        positions.push(...(normalT === t ? p : point(t, v)))
        normals.push(nx / len, ny / len, nz / len)
        if (typeof tint === 'number') uv.push(tint, v)
        else uv.push(tint(t), Math.abs(0.94 * sin(v)))
        const k = offset + i * (sides + 1) + j
        if (i < rows && j < sides)
          indices.push(
            k,
            k + 1,
            k + sides + 1,
            k + 1,
            k + sides + 2,
            k + sides + 1,
          )
      }
  }
  if (product === 'Checkup') {
    surface(360, 80, checkPoint, (t) => 0.5 - 0.48 * cos(t * PI))
  } else {
    // Three rounded structural frames in isometric projection.
    for (const layer of [-1, 0, 1]) {
      surface(
        256,
        64,
        (t, v) => {
          const u = t * 2 * PI,
            r =
              2.34 / Math.pow(cos(u) ** 6 + sin(u) ** 6, 1 / 6) + 0.42 * cos(v)
          const x = r * cos(u + PI / 4),
            y = r * sin(u + PI / 4)
          return [
            x,
            layer * 1.28 + y * 0.49 + 0.31 * sin(v),
            y * 0.72 - layer * 0.68 - 0.19 * sin(v),
          ]
        },
        0.52 + layer * 0.48,
      )
    }
  }
  return { positions, normals, uv, indices }
}
export function productGeometry(
  gl: OGLRenderingContext,
  product: 'Architect' | 'Checkup',
) {
  const { positions, normals, uv, indices } = productBuffers(product)
  return new Geometry(gl, {
    position: { size: 3, data: new Float32Array(positions) },
    normal: { size: 3, data: new Float32Array(normals) },
    uv: { size: 2, data: new Float32Array(uv) },
    index: { data: new Uint16Array(indices) },
  })
}

// Integrate the exponential highlight across one fragment. Even when its
// center falls between pixels, the strip contributes its share of the light.
const highlight = `
float highlight(float x, float width) {
  float span = max(.5 * fwidth(x), .001);
  float d = abs(x);
  if (d < span) {
    return width * (2. - exp(-(span-d)/width) - exp(-(span+d)/width)) / (2.*span);
  }
  return width * (exp(-(d-span)/width) - exp(-(d+span)/width)) / (2.*span);
}
`

export const architectFragment = `#version 300 es
precision highp float;
in vec3 n,p;
in vec2 st;
uniform float time;
out vec4 outputColor;
${highlight}
float line(float x,float w){return exp(-abs(x)/w);}
void main(){
 vec3 N=normalize(n);
 if(N.z<0.)N=-N;
 vec3 R=reflect(vec3(0.,0.,-1.),N);
 float u=st.x;
 vec3 glass=mix(vec3(.10,.36,.64),vec3(.01,.92,.82),u);
 vec3 ice=vec3(.80,.97,1.);
 float light=.64*R.y-.54*R.x+.18*R.z+.16*sin(1.15*p.x+.36*time);
 float arc=R.y+.26*R.x+.22*sin(p.y+time*.42);
 float edge=pow(1.-N.z,2.);
 float band=line(arc+.61,.21);
 vec3 color=vec3(.015,.043,.081)+glass*(.12+.52*band+.32*edge+.28*max(0.,light));
 color+=glass*(.71*line(arc+.65,.055)+.51*line(light-.24,.12));
 color+=ice*(.38*line(light-.62,.14)+.93*highlight(light-.63,.023)+.63*highlight(arc+.72,.021)+.78*edge);
 float groove=158.*N.z+6.*sin(p.x+p.y);
 color+=mix(glass,ice,.52)*.18*pow(.5+.5*cos(groove),4.)*(1.-smoothstep(1.,5.,fwidth(groove)));
 // Dark optical glass. Compress the midtones and preserve narrow highlights.
 color*=clamp(1.+.14*p.z,.53,1.08);
 outputColor=vec4(color*(.39+.37*smoothstep(.55,1.65,max(color.b,color.g))),1.);
}`

export const productFragment = `#version 300 es
precision highp float;
in vec3 n,p;
in vec2 st;
uniform float time;
out vec4 outputColor;
${highlight}
float line(float x,float w){return exp(-abs(x)/w);}
void main(){
 vec3 R=reflect(vec3(0.,0.,-1.),normalize(n));
 vec3 glass=mix(vec3(.055,.32,.61),vec3(.01,.83,.77),st.x);
 vec3 ice=vec3(.72,.95,1.);
 float light=.64*R.y-.54*R.x+.18*R.z+.16*sin(1.15*p.x+.36*time);
 float arc=R.y+.26*R.x+.22*sin(p.y+time*.42);
 float edge=line(1.-st.y,.022);
 float band=line(arc+.61,.21);
 vec3 color=vec3(.012,.032,.056)+glass*(.055+.31*band+.11*max(0.,light));
 color+=glass*(.69*line(arc+.65,.08)+.34*line(light-.24,.12));
 color+=glass*(.07+.28*line(abs(st.y)-.88,.06));
 color+=glass*(.48*line(st.y-.82,.11)+.08);
 color+=ice*(.36*line(st.y-.91,.025)+.31*line(light-.62,.09)+.87*highlight(light-.63,.016)+.47*highlight(arc+.72,.016)+.72*edge);
 float groove=145.*st.y;
 color+=mix(glass,ice,.35)*.20*pow(.5+.5*cos(groove),4.)*(1.-smoothstep(1.,5.,fwidth(groove)));
 outputColor=vec4(color*clamp(.94+.105*p.z,.68,1.),1.);
}`
