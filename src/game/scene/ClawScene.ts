import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { N8AOPostPass } from 'n8ao'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { GlintBloomPass } from './GlintBloomPass'
import { SoftFocusPass } from './SoftFocusPass'
import { BallWorld, Sphere } from './physics'

export interface PlayerView {
  slot: 1 | 2 | 3
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  score: number
  timeLeft: number
  name?: string
}
export interface PrizeView { id: number; color: string; kind?: string; grabbed: boolean }
export interface TimerAnchor { slot: number; x: number; y: number; timeLeft: number }

// Jewel tones: rubis, saphir, émeraude.
export const PLAYER_COLORS: Record<number, string> = { 1: '#A8343A', 2: '#2C5491', 3: '#2B7457' }

const BALL_CAP = 720
const EXPECTED_BALLS = 560
// Share of the box height the pile fills; lower leaves the claw a longer drop.
const PILE_FILL = 0.34
const FRAME_DEPTH = 1.2
// Width of machine frame left visible around the opening, in world units.
const MACHINE_BORDER = 0.42
const LOGO_URL = '/brand/logo.png'
const PLAQUE_COLOR = '#0f0a1b'
const INK = '#1c1a17'
const BRASS = '#d6b97f'


// Final grade after tone mapping: soft vignette and fine film grain.
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: 0.84 }, grain: { value: 0.022 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform float vignette; uniform float grain; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      c.rgb *= mix(vignette, 1.0, smoothstep(0.78, 0.2, length(d)));
      c.rgb += (hash(vUv * 1024.0 + fract(time)) - 0.5) * grain;
      gl_FragColor = c;
    }`,
}
const GRASP_Y = -1.55
const OPEN_ANGLE = 0.62

interface ClawRig {
  root: THREE.Group
  swing: THREE.Group
  cable: THREE.Mesh
  head: THREE.Group
  arms: THREE.Group[]
  colliderPoints: { obj: THREE.Object3D; r: number }[]
  grasp: THREE.Object3D
  x: number
  prevX: number
  swingAngle: number
  swingVel: number
  openness: number
  bottomY: number | null
  attachedId: number | null
  attachFrom: THREE.Vector3
  attachT: number
}

// What the balls reflect: a lavender light box with bright white strips on its edges,
// a magenta panel on one side and a cyan glow underneath, like the cabinet they sit in.
function lightboxEnvironment() {
  const env = new THREE.Scene()
  const basic = (c: THREE.Color) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 14, 20), basic(new THREE.Color(0.72, 0.62, 0.95)))
  room.position.y = 5
  env.add(room)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), basic(new THREE.Color(0.1, 0.07, 0.16)))
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.9
  env.add(floor)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), basic(new THREE.Color(3.2, 3.1, 3.6)))
  ceiling.rotation.x = Math.PI / 2; ceiling.position.y = 11.8
  env.add(ceiling)
  for (const [x, z] of [[-9.7, -9.7], [9.7, -9.7], [-9.7, 9.7], [9.7, 9.7]]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.6, 14, 0.6), basic(new THREE.Color(2.6, 2.4, 3.2)))
    strip.position.set(x, 5, z)
    env.add(strip)
  }
  const magenta = new THREE.Mesh(new THREE.PlaneGeometry(8, 6), basic(new THREE.Color(1.6, 0.35, 1.3)))
  magenta.position.set(-9.8, 4, 0); magenta.rotation.y = Math.PI / 2
  env.add(magenta)
  const cyan = new THREE.Mesh(new THREE.PlaneGeometry(14, 3), basic(new THREE.Color(0.25, 0.9, 1.6)))
  cyan.position.set(0, -1, 9.8); cyan.rotation.y = Math.PI
  env.add(cyan)
  return env
}

// Photo-studio environment for the studio look: a warm ivory room lit by one big softbox
// up front and above the camera, a dimmer ceiling box, a narrow side strip for a rim and a
// darker warm floor. Satin balls pick up one large soft window highlight each, like a
// product render, rather than the hard bands a mirror shows.
function luxeEnvironment() {
  const env = new THREE.Scene()
  const basic = (r: number, g: number, b: number) =>
    new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide })
  const panel = (w: number, h: number, mat: THREE.Material, pos: [number, number, number], look?: [number, number, number], rotY = 0, rotX = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
    m.position.set(...pos)
    if (look) m.lookAt(...look); else m.rotation.set(rotX, rotY, 0)
    env.add(m)
  }
  const room = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 22), basic(0.74, 0.69, 0.61))
  room.position.y = 5
  env.add(room)
  panel(22, 22, basic(0.3, 0.26, 0.22), [0, -2.9, 0], undefined, 0, -Math.PI / 2)
  // Key: the big front softbox, with a softer halo panel behind it
  panel(15, 9, basic(1.6, 1.52, 1.38), [0, 9.2, 9.6], [0, 1, 0])
  panel(11, 6, basic(5.2, 4.95, 4.5), [0, 9, 9.3], [0, 1, 0])
  // Ceiling box and a warm bounce behind
  panel(12, 10, basic(2.0, 1.92, 1.75), [0, 12.8, -1], undefined, 0, Math.PI / 2)
  panel(16, 6, basic(1.15, 1.0, 0.8), [0, 3, -10.8])
  // Rim strip on the left, a soft dark card low on the right for shape
  panel(1.6, 11, basic(2.6, 2.45, 2.2), [-10.8, 5, 2], undefined, Math.PI / 2)
  panel(7, 6, basic(0.22, 0.2, 0.18), [10.8, 1.5, 3], undefined, -Math.PI / 2)
  return env
}

export type Look = 'studio' | 'neon'

const CHROME_KINDS = new Set(['ridged', 'bubble'])

// Studio ball finishes, keyed by the colours the server's studio mix uses.
type Finish = 'pearl' | 'gold' | 'chrome' | 'satin' | 'onyx'
const LUXE_FINISHES: Record<string, Finish> = {
  '#f1ebdf': 'pearl', '#c8a46a': 'gold', '#dcdde0': 'chrome', '#cdbb98': 'satin', '#24211d': 'onyx',
}

function luxeBallMaterial(finish: Finish, vertexColors: boolean) {
  switch (finish) {
    case 'pearl':
      // Ivory satin plastic under a soft clear coat, with a faint rosé sheen at the edges.
      return new THREE.MeshPhysicalMaterial({
        color: '#eee5d7', roughness: 0.46, metalness: 0, vertexColors,
        clearcoat: 0.65, clearcoatRoughness: 0.16,
        sheen: 0.3, sheenColor: new THREE.Color('#f6dcd6'), sheenRoughness: 0.6,
      })
    case 'gold':
      // Soft-polished gold: one broad warm highlight, no mirror bands.
      return new THREE.MeshPhysicalMaterial({ color: '#e2c48e', metalness: 1, roughness: 0.27, vertexColors })
    case 'chrome':
      // Satin silver rather than mirror chrome.
      return new THREE.MeshPhysicalMaterial({ color: '#dcdcd9', metalness: 1, roughness: 0.31, vertexColors })
    case 'satin':
      // Brushed champagne: the softest of the metals.
      return new THREE.MeshPhysicalMaterial({ color: '#dcc6a2', metalness: 1, roughness: 0.42, vertexColors })
    case 'onyx':
      // Ink lacquer: dark body, one soft window reflection in the coat.
      return new THREE.MeshPhysicalMaterial({
        color: '#15130f', metalness: 0, roughness: 0.4, vertexColors,
        clearcoat: 1, clearcoatRoughness: 0.12,
      })
  }
}

function ballMaterial(hex: string, kind: string, look: Look) {
  const finish = look === 'studio' ? LUXE_FINISHES[hex.toLowerCase()] : undefined
  if (finish) return luxeBallMaterial(finish, kind !== 'ball')
  const c = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  if (CHROME_KINDS.has(kind)) {
    return new THREE.MeshPhysicalMaterial({
      color: '#e4e6ec', metalness: 1, roughness: 0.14, vertexColors: true,
    })
  }
  if (kind === 'ball' && hsl.s < 0.12 && hsl.l < 0.8) {
    // Grey plain balls render as satin silver, like anodised plastic rather than chrome.
    return new THREE.MeshPhysicalMaterial({
      color: '#cfd2d6', metalness: 0.7, roughness: 0.4,
      clearcoat: 0.4, clearcoatRoughness: 0.2,
    })
  }
  // Studio: soft satin plastic like the product shot. Neon: high-gloss injected plastic.
  const studio = look === 'studio'
  return new THREE.MeshPhysicalMaterial({
    color: c, metalness: 0, roughness: studio ? 0.42 : 0.26,
    clearcoat: studio ? 0.35 : 1, clearcoatRoughness: studio ? 0.3 : 0.05,
    vertexColors: kind !== 'ball',
  })
}

// Displace a dense sphere radially and colour it per vertex, so special balls are
// real geometry rather than textures.
function shapedSphere(
  shape: (x: number, y: number, z: number) => { r: number; shade: number },
  widthSegments = 144, heightSegments = 96,
) {
  const geo = new THREE.SphereGeometry(1, widthSegments, heightSegments)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const { r, shade } = shape(x, y, z)
    pos.setXYZ(i, x * r, y * r, z * r)
    colors.set([shade, shade, shade], i * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

const SHAPES: Record<string, () => THREE.BufferGeometry> = {
  // Deep rounded lobes from pole to pole, like a citrus press.
  fluted: () => shapedSphere((x, y, z) => {
    const lobe = Math.pow(0.5 + 0.5 * Math.cos(10 * (Math.atan2(z, x) + y * 0.1)), 0.22)
    return { r: 1 - 0.26 * (1 - lobe) * Math.sqrt(Math.max(0, 1 - y * y)), shade: 0.68 + 0.32 * lobe }
  }),
  // Black and white wedges, with a shallow groove where they meet.
  striped: () => shapedSphere((x, y, z) => {
    const w = ((Math.atan2(z, x) / (2 * Math.PI)) + 1) * 14
    const f = w - Math.floor(w)
    const seam = Math.pow(1 - Math.min(f, 1 - f) * 2, 8)
    const white = Math.floor(w) % 2 === 0
    return { r: 1 - 0.05 * seam * Math.sqrt(Math.max(0, 1 - y * y)), shade: white ? 0.95 : 0.06 }
  }),
  // Chrome ball wrapped in fine raised rings.
  ridged: () => shapedSphere((_x, y) => {
    const ring = Math.pow(0.5 + 0.5 * Math.cos(Math.acos(Math.max(-1, Math.min(1, y))) * 30), 0.35)
    return { r: 0.94 + 0.06 * ring, shade: 0.72 + 0.28 * ring }
  }),
  // Chrome cluster of small domes, like a bunch of bubbles.
  bubble: () => {
    const pts: THREE.Vector3[] = []
    const n = 28
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n
      const rr = Math.sqrt(1 - y * y)
      const a = i * Math.PI * (3 - Math.sqrt(5))
      pts.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr))
    }
    return shapedSphere((x, y, z) => {
      let m = -1
      for (const p of pts) m = Math.max(m, p.x * x + p.y * y + p.z * z)
      const s = Math.max(0, Math.min(1, (m - 0.93) / 0.07))
      const dome = Math.sqrt(1 - (1 - s) * (1 - s))
      return { r: 0.76 + 0.24 * dome, shade: 0.55 + 0.45 * dome }
    }, 160, 120)
  },
}

// Flat claw arm in its local frame (x outward from the hub, y up): upper link,
// elbow, long finger and an inward-hooked tip, extruded into a bevelled plate.
function makeArmGeometry() {
  const s = new THREE.Shape()
  const pts: [number, number][] = [
    [0, 0.1], [0.92, -0.2], [1.08, -0.42], [1.03, -2.02], [0.52, -2.42], [0.44, -2.26],
    [0.85, -1.98], [0.87, -0.54], [0.78, -0.42], [0, -0.14],
  ]
  s.moveTo(...pts[0])
  for (const p of pts.slice(1)) s.lineTo(...p)
  s.closePath()
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 6 })
  geo.translate(0, 0, -0.09)
  return geo
}

// Roughness map for the glass: polished almost everywhere, a few soft hand smudges.
// Three.js reads roughness from the green channel.
function makeSmudgeTexture() {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = 'rgb(8,8,8)'
  g.fillRect(0, 0, 512, 512)
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 14; i++) {
    const x = 60 + rand() * 392, y = 200 + rand() * 300, r = 18 + rand() * 46
    const blob = g.createRadialGradient(x, y, 0, x, y, r)
    blob.addColorStop(0, 'rgba(90,90,90,0.55)')
    blob.addColorStop(1, 'rgba(90,90,90,0)')
    g.fillStyle = blob
    g.beginPath(); g.ellipse(x, y, r, r * 0.7, rand() * Math.PI, 0, Math.PI * 2); g.fill()
  }
  return new THREE.CanvasTexture(c)
}

// Two soft diagonal light streaks, the classic cue that there is a pane in front.
function makeGlareTexture() {
  const c = document.createElement('canvas')
  c.width = 1024; c.height = 512
  const g = c.getContext('2d')!
  g.translate(512, 256); g.rotate(-0.95); g.translate(-512, -256)
  for (const [x, w, a] of [[260, 120, 0.13], [420, 30, 0.2], [500, 12, 0.16], [840, 170, 0.07]] as const) {
    const grad = g.createLinearGradient(x - w, 0, x + w, 0)
    grad.addColorStop(0, 'rgba(255,255,255,0)')
    grad.addColorStop(0.5, `rgba(255,255,255,${a})`)
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(x - w, -600, w * 2, 1800)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// Clean display-case glass: a faint brighter band at the top where the pane catches the
// room, and two soft diagonal streaks. Drawn additively over the finished frame.
function makeVitrineGlareTexture() {
  const c = document.createElement('canvas')
  c.width = 2048; c.height = 1024
  const g = c.getContext('2d')!
  g.scale(2, 2)
  const top = g.createLinearGradient(0, 0, 0, 512)
  top.addColorStop(0, 'rgba(255,248,236,0.05)')
  top.addColorStop(0.22, 'rgba(255,248,236,0)')
  g.fillStyle = top
  g.fillRect(0, 0, 1024, 512)
  g.save()
  g.translate(512, 256); g.rotate(-0.85); g.translate(-512, -256)
  for (const [x, w, a] of [[300, 150, 0.008], [470, 24, 0.018], [515, 8, 0.012], [880, 200, 0.006]] as const) {
    const grad = g.createLinearGradient(x - w, 0, x + w, 0)
    grad.addColorStop(0, 'rgba(255,250,240,0)')
    grad.addColorStop(0.5, `rgba(255,250,240,${a})`)
    grad.addColorStop(1, 'rgba(255,250,240,0)')
    g.fillStyle = grad
    g.fillRect(x - w, -600, w * 2, 1800)
  }
  g.restore()
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// Fine vertical reeding for the back panel, as a tangent-space normal map.
function makeReedNormalTexture() {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 4
  const g = c.getContext('2d')!
  const img = g.createImageData(256, 4)
  const flutes = 8
  for (let x = 0; x < 256; x++) {
    const t = ((x / 256) * flutes) % 1
    const nx = -Math.cos(t * Math.PI) * 0.55
    const nz = Math.sqrt(1 - nx * nx)
    for (let y = 0; y < 4; y++) {
      const i = (y * 256 + x) * 4
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255)
      img.data[i + 1] = 128
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

// Enlarge a small bitmap in ~1.75x steps with high-quality smoothing (one big step blurs
// more), then apply a light unsharp mask to restore edge crispness.
function upscaleSharp(img: HTMLImageElement, factor: number) {
  let src: HTMLCanvasElement | HTMLImageElement = img
  let w = img.width, h = img.height
  const tw = Math.round(img.width * factor), th = Math.round(img.height * factor)
  while (w < tw) {
    const nw = Math.min(tw, Math.round(w * 1.75)), nh = Math.min(th, Math.round(h * 1.75))
    const c = document.createElement('canvas')
    c.width = nw; c.height = nh
    const g = c.getContext('2d')!
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(src, 0, 0, nw, nh)
    src = c; w = nw; h = nh
  }
  const out = src as HTMLCanvasElement
  const g = out.getContext('2d', { willReadFrequently: true })!
  const blurred = document.createElement('canvas')
  blurred.width = w; blurred.height = h
  const bg = blurred.getContext('2d', { willReadFrequently: true })!
  bg.filter = `blur(${(factor * 0.45).toFixed(2)}px)`
  bg.drawImage(out, 0, 0)
  const a = g.getImageData(0, 0, w, h), b = bg.getImageData(0, 0, w, h)
  const amount = 0.7
  for (let i = 0; i < a.data.length; i += 4) {
    for (let k = 0; k < 4; k++) {
      const v = a.data[i + k] + (a.data[i + k] - b.data[i + k]) * amount
      a.data[i + k] = v < 0 ? 0 : v > 255 ? 255 : v
    }
  }
  g.putImageData(a, 0, 0)
  return out
}

// A turned part: a cylinder (or cone) whose two ends have small rounded fillets, so its
// edges catch a thin highlight like machined metal instead of a razor-sharp CG edge.
function turned(rTop: number, rBottom: number, h: number, fillet = 0.03, segments = 64) {
  const f = Math.min(fillet, rTop * 0.5, rBottom * 0.5, h * 0.25)
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, -h / 2)]
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    for (let i = 0; i <= 5; i++) {
      const a = a0 + (a1 - a0) * (i / 5)
      pts.push(new THREE.Vector2(cx + Math.cos(a) * f, cy + Math.sin(a) * f))
    }
  }
  arc(rBottom - f, -h / 2 + f, -Math.PI / 2, 0)
  arc(rTop - f, h / 2 - f, 0, Math.PI / 2)
  pts.push(new THREE.Vector2(0, h / 2))
  return new THREE.LatheGeometry(pts, segments)
}

// Studio scene render + ambient occlusion in one composer step. The scene goes into its own
// 4x MSAA target with a depth texture; N8AO reads that (colour and depth) and writes the
// occluded image into the composer's plain buffer. Only this one target is multisampled:
// MSAA on every post buffer costs a resolve per pass for nothing.
// (N8AOPostPass follows pmndrs/postprocessing's (renderer, input, output) signature,
// three's composer passes (renderer, write, read), hence the explicit call.)
class SceneAOPass extends Pass {
  readonly target: THREE.WebGLRenderTarget
  aoEnabled = true
  private copy = new FullScreenQuad(new THREE.MeshBasicMaterial())
  constructor(private scene: THREE.Scene, private camera: THREE.Camera, readonly ao: N8AOPostPass) {
    super()
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, samples: 4,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    })
    ao.setDepthTexture(this.target.depthTexture)
  }
  setSize(width: number, height: number) {
    this.target.setSize(width, height)
    this.ao.setSize(width, height)
  }
  // Fewer MSAA samples on the lowest tiers (the multisampled HDR target is the costliest
  // part of the scene render), but never none.
  set samples(n: number) {
    if (this.target.samples === n) return
    this.target.samples = n
    this.target.dispose()
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(this.scene, this.camera)
    if (this.aoEnabled) {
      this.ao.renderToScreen = this.renderToScreen
      this.ao.render(renderer, this.target, writeBuffer)
    } else {
      ;(this.copy.material as THREE.MeshBasicMaterial).map = this.target.texture
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
      this.copy.render(renderer)
    }
  }
  dispose() { this.target.dispose(); this.copy.dispose() }
}

function capsuleBetween(a: [number, number], b: [number, number], r: number, mat: THREE.Material) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 10, 28), mat)
  mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0)
  mesh.rotation.z = Math.atan2(dy, dx) - Math.PI / 2
  mesh.castShadow = true
  return mesh
}

export class ClawScene {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400)
  private world = new BallWorld(BALL_CAP)
  private box = new THREE.Group()
  private sun: THREE.DirectionalLight
  private lamp: THREE.PointLight
  private magenta: THREE.PointLight
  private cyan: THREE.PointLight
  // Dense enough for clean silhouettes on a 4K panel; the lower tiers swap in a lighter
  // sphere that is still smooth at 1080p.
  private ballGeoHigh = new THREE.SphereGeometry(1, 64, 48)
  private ballGeoLow = new THREE.SphereGeometry(1, 48, 36)
  private ballGeo = this.ballGeoHigh
  private depth = 12
  private lights = new Float32Array(BALL_CAP).fill(1)
  private frame = 0
  private palette: string[] = []
  private styleRotated: boolean[] = []
  private shapeGeos = new Map<string, THREE.BufferGeometry>()
  private quat = new THREE.Quaternion()
  private euler = new THREE.Euler()
  private one = new THREE.Vector3(1, 1, 1)
  private pos = new THREE.Vector3()
  private ballMeshes: THREE.InstancedMesh[] = []
  private rigs = new Map<number, ClawRig>()
  private ao: N8AOPostPass | null = null
  private clawMat = new THREE.MeshStandardMaterial({ color: '#d8dadd', metalness: 0.8, roughness: 0.36 })
  private darkMetal = new THREE.MeshStandardMaterial({ color: '#8d9198', metalness: 0.95, roughness: 0.35 })
  private paintMat = new THREE.MeshStandardMaterial({ color: '#2a2236', metalness: 0.5, roughness: 0.35 })
  private armGeo = makeArmGeometry()
  private composer: EffectComposer
  private bokeh: BokehPass
  private bloom: Pass
  private finish: ShaderPass
  private glass: THREE.Mesh | null = null
  private glare: THREE.Mesh | null = null
  private glareTex = makeGlareTexture()
  // Studio glass reflection, drawn after post-processing so AO and bloom ignore it.
  private overlay = new THREE.Scene()
  private vitrineGlare: THREE.Mesh | null = null
  private vitrineGlareTex = makeVitrineGlareTexture()
  private glassMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', metalness: 0, roughness: 1, roughnessMap: makeSmudgeTexture(),
    transmission: 1, thickness: 0.04, ior: 1.5, envMapIntensity: 0.8,
    attenuationColor: new THREE.Color('#f4f0ff'), attenuationDistance: 8,
  })
  private focus = 30
  private time = 0
  private camBase = new THREE.Vector3()
  private camTarget = new THREE.Vector3()
  private frameTimes: number[] = []
  // 3: everything, supersampled on 1x screens, 4096 shadows. 2: native resolution, 2048
  // shadows, SMAA on 1x screens. 1: half-res AO, 2x MSAA, no bloom, lens softness or SMAA.
  // 0: no AO. MSAA stays on throughout, and resolution never drops below the display's own.
  private quality = 3
  private slowWindows = 0
  private warmup = 150
  private hiddenAt = -1
  private nativeRatio = Math.min(window.devicePixelRatio || 1, 2)
  // Extra render scale on low-density screens (a 1080p TV): 1.5x, then filtered down.
  private supersample = 1
  private viewW = 1; private viewH = 1
  private sceneAO: SceneAOPass | null = null
  private softFocus: SoftFocusPass | null = null
  private smaa: SMAAPass | null = null
  // Shadow maps re-render only while something moves (the 4096 map is the costliest pass).
  private shadowHold = 0
  private shadowFrame = -100
  private shadowRef = new Float32Array(0)
  private probed = false
  private shade = new THREE.Color()
  private prizes = new Map<number, number>()
  private pendingPrizes: PrizeView[] | null = null
  private players: PlayerView[] = []
  private bw = 20; private bh = 12
  private raf = 0
  private last = performance.now()
  private tmp = new THREE.Vector3()
  private mat4 = new THREE.Matrix4()
  onFrame: ((anchors: TimerAnchor[]) => void) | null = null

  constructor(private canvas: HTMLCanvasElement, private brand = '', private look: Look = 'studio') {
    const studio = look === 'studio'
    if (studio && this.nativeRatio < 1.5) this.supersample = 1.5
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(this.nativeRatio)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // Neutral keeps the ivory creamy and the gold warm; AgX greyed the walls and ACES
    // turned them a cold white.
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.VSMShadowMap

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(studio ? luxeEnvironment() : lightboxEnvironment(), studio ? 0.02 : 0.04).texture
    this.scene.environmentIntensity = studio ? 1.0 : 0.9
    this.scene.background = new THREE.Color(studio ? '#f6f1e7' : '#0c0814')
    pmrem.dispose()

    this.scene.add(studio
      ? new THREE.HemisphereLight('#fffaf3', '#c9b9a2', 0.45)
      : new THREE.HemisphereLight('#e2d4ff', '#2c1c40', 0.55))
    this.sun = new THREE.DirectionalLight(studio ? '#fff8ee' : '#ffffff', studio ? 1.8 : 2.4)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(studio ? 4096 : 2048, studio ? 4096 : 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.02
    this.sun.shadow.radius = studio ? 30 : 10
    this.sun.shadow.blurSamples = studio ? 12 : 24
    this.scene.add(this.sun, this.sun.target)
    this.lamp = new THREE.PointLight(studio ? '#ffd7a3' : '#cdb4ff', 60, 0, 1.6)
    this.magenta = new THREE.PointLight('#ff4fd0', studio ? 0 : 40, 0, 1.6)
    this.cyan = new THREE.PointLight('#3fc8ff', studio ? 0 : 40, 0, 1.8)
    this.scene.add(this.lamp, this.magenta, this.cyan, this.box)

    if (studio) {
      // Polished champagne brass for the claw and rail, ink lacquer for the carriage and
      // spring, dark bronze for the cable and hinges.
      // Machined brass: satin rather than mirror, like a turned part.
      this.clawMat = new THREE.MeshPhysicalMaterial({ color: BRASS, metalness: 1, roughness: 0.24 })
      this.darkMetal = new THREE.MeshStandardMaterial({ color: '#3a3128', metalness: 0.85, roughness: 0.34 })
      this.paintMat = new THREE.MeshPhysicalMaterial({ color: INK, metalness: 0, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 })
    }

    // 4x MSAA HDR target with a depth texture, so AO and lens softness can reuse the
    // scene's own depth instead of rendering it again.
    // Neon: a 4x MSAA HDR composer as before. Studio: plain HDR post buffers; the scene
    // itself is multisampled inside SceneAOPass.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: studio ? 0 : 4 })
    this.composer = new EffectComposer(this.renderer, target)
    if (!studio) this.composer.addPass(new RenderPass(this.scene, this.camera))
    if (studio) {
      // Full-resolution screen-space AO: the deep, soft contact shadows between balls
      // that make a pile read like a product photo.
      this.ao = new N8AOPostPass(this.scene, this.camera, 1, 1)
      Object.assign(this.ao.configuration, {
        aoRadius: 1.15, distanceFalloff: 0.45, intensity: 3.8, aoSamples: 16, denoiseSamples: 8, denoiseRadius: 10,
        color: new THREE.Color('#3b2a18'), gammaCorrection: false, halfRes: false,
      })
      this.sceneAO = new SceneAOPass(this.scene, this.camera, this.ao)
      this.composer.addPass(this.sceneAO)
      this.softFocus = new SoftFocusPass(this.camera, 1.6, 26, 34)
      this.softFocus.depthTexture = this.sceneAO.target.depthTexture
      this.composer.addPass(this.softFocus)
    }
    // Shallow enough that the logo on the back wall stays legible.
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 30, aperture: 0.00018, maxblur: 0.0028 })
    this.bokeh.enabled = !studio
    this.composer.addPass(this.bokeh)
    // The glass must not count as the nearest surface in the depth pass, or everything
    // behind it would be treated as out of focus.
    const renderBokeh = this.bokeh.render.bind(this.bokeh)
    this.bokeh.render = (...args: Parameters<BokehPass['render']>) => {
      const hidden = [this.glass, this.glare].filter((m): m is THREE.Mesh => m !== null)
      hidden.forEach(m => { m.visible = false })
      renderBokeh(...args)
      hidden.forEach(m => { m.visible = true })
    }
    // Only the neon edges and specular glints exceed the threshold, so only they glow.
    // Studio: a whisper of bloom on the brightest specular glints only.
    this.bloom = studio
      ? new GlintBloomPass(0.35, 2.2)
      : new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.25, 1.3)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.finish = new ShaderPass(FinishShader)
    if (studio) {
      ;(this.finish.uniforms.vignette as THREE.IUniform<number>).value = 0.9
      ;(this.finish.uniforms.grain as THREE.IUniform<number>).value = 0
    }
    this.composer.addPass(this.finish)
    if (studio) {
      // Catches what MSAA misses: shading edges and thin specular lines.
      this.smaa = new SMAAPass()
      this.composer.addPass(this.smaa)
    }
    this.applyQuality()
  }

  start() {
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      const now = performance.now()
      const raw = now - this.last
      const dt = Math.min(0.05, raw / 1000)
      this.last = now
      this.tick(dt, raw)
    }
    this.raf = requestAnimationFrame(loop)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.composer.dispose()
    this.renderer.dispose()
  }

  // Effective render scale: the display's own density, times the supersample factor at
  // the top quality tier. Never below native.
  private renderScale() {
    return this.nativeRatio * (this.quality >= 3 ? this.supersample : 1)
  }

  resize(width: number, height: number) {
    this.viewW = width; this.viewH = height
    this.renderer.setPixelRatio(this.nativeRatio)
    this.renderer.setSize(width, height, false)
    this.composer.setPixelRatio(this.renderScale())
    this.composer.setSize(width, height)
    this.camera.aspect = width / height
    // A box shaped like the screen, deep enough to read in 3D, sized so the
    // expected balls fill a bit under half of it.
    const aspect = width / height
    const volume = 7 * EXPECTED_BALLS * aspect / PILE_FILL
    const depth = THREE.MathUtils.clamp(Math.cbrt(volume / 0.6) * 0.6, 9, 18)
    const bw = Math.max(12, Math.sqrt(volume / depth))
    const bh = Math.max(12, bw / aspect)
    if (Math.abs(bw - this.bw) > 0.3 || Math.abs(bh - this.bh) > 0.3 || this.box.children.length === 0) {
      this.bw = bw; this.bh = bh; this.depth = depth
      this.buildBox()
      this.world.setBounds(bw, bh, depth)
      if (this.world.n > 0) this.refill()
    }
    this.fitCamera()
  }

  setPrizes(list: PrizeView[]) { this.pendingPrizes = list }

  // The claw rail sits toward the glass so the claw is not hidden behind the front balls.
  private clawZ() { return this.depth * 0.18 }
  setPlayers(list: PlayerView[]) { this.players = list }

  // ---------- layout ----------

  // Straight-on shot of the cabinet, slightly above centre, framing the lit opening
  // plus a strip of the dark frame around it. Depth reads from the converging edges.
  private fitCamera() {
    if (this.look === 'studio') this.fitFramedCamera(this.camera.aspect < 1 ? 26 : 22, 0.6)
    else this.fitFramedCamera(this.camera.aspect < 1 ? 46 : 38, 0.56)
  }

  // The opening fills the screen with only a thin band of the machine around it: the
  // distance and aim are solved so the frame's outer corners land just inside the
  // viewport edges, with the slight downward tilt compensated so the band is even.
  private fitFramedCamera(fov: number, heightRatio: number) {
    const cam = this.camera
    cam.fov = fov
    cam.updateProjectionMatrix()
    const front = this.depth / 2 + FRAME_DEPTH
    const m = MACHINE_BORDER
    const corners = [
      new THREE.Vector3(-this.bw / 2 - m, -m, front), new THREE.Vector3(this.bw / 2 + m, -m, front),
      new THREE.Vector3(this.bw / 2 + m, this.bh + m, front), new THREE.Vector3(-this.bw / 2 - m, this.bh + m, front),
    ]
    const camY = this.bh * heightRatio
    const halfTan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))
    let dist = (this.bh / 2 + m) / halfTan
    let targetY = this.bh * 0.47
    const p = new THREE.Vector3()
    for (let i = 0; i < 8; i++) {
      cam.position.set(0, camY, front + dist)
      cam.lookAt(0, targetY, 0)
      cam.updateMatrixWorld()
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      for (const c of corners) {
        p.copy(c).project(cam)
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
      }
      // Projected size scales with 1 / distance to the front plane; fit the tighter axis.
      dist *= Math.max((maxX - minX) / 2, (maxY - minY) / 2)
      targetY += ((minY + maxY) / 2) * halfTan * (front + dist)
    }
    this.camBase.set(0, camY, front + dist)
    this.camTarget.set(0, targetY, 0)
    cam.position.copy(this.camBase)
    cam.lookAt(this.camTarget)
    cam.updateProjectionMatrix()
  }

  // Slow, small drift so the shot feels filmed rather than static.
  private breatheCamera() {
    const t = this.time
    // The frame border is thin; a big drift would make its width visibly swing.
    const k = 0.25
    this.camera.position.set(
      this.camBase.x + Math.sin(t * 0.11) * 0.35 * k,
      this.camBase.y + Math.sin(t * 0.17 + 1) * 0.18 * k,
      this.camBase.z + Math.sin(t * 0.07) * 0.3,
    )
    this.camera.lookAt(this.camTarget)
  }

  // Self-lit lavender panel: brighter towards the top, optional brand text.
  private glowTexture(text = '') {
    const c = document.createElement('canvas')
    c.width = 512; c.height = 512
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, 0, 0, 512)
    grad.addColorStop(0, '#f4edff')
    grad.addColorStop(0.45, '#d6c2fa')
    grad.addColorStop(1, '#9d7ad9')
    g.fillStyle = grad
    g.fillRect(0, 0, 512, 512)
    const halo = g.createRadialGradient(256, 60, 10, 256, 60, 360)
    halo.addColorStop(0, 'rgba(255,255,255,0.55)')
    halo.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = halo
    g.fillRect(0, 0, 512, 512)
    if (text) {
      g.fillStyle = 'rgba(255,255,255,0.95)'
      g.font = '600 34px "Inter Tight", system-ui, sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.letterSpacing = '6px'
      g.fillText(text.toUpperCase(), 256, 180)
    }
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }

  // Sponsor logo set into the back wall: a dark recessed plaque with a neon rim, the logo
  // on it slightly over-exposed so its light parts glow like a backlit sign.
  private addLogoPlaque(bw: number, bh: number, d: number) {
    const w = Math.min(bw * 0.46, 14)
    const plaque = new THREE.Group()
    plaque.position.set(0, bh * 0.72, -d / 2 + 0.06)
    this.box.add(plaque)

    const img = new Image()
    img.onload = () => {
      // Flatten the logo onto the plaque colour: the glass in front only lets opaque
      // objects through, so a transparent logo would vanish behind it.
      const pad = 0.09
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * (1 + pad * 2))
      c.height = Math.round(img.height + img.width * pad * 2)
      const g = c.getContext('2d')!
      g.fillStyle = PLAQUE_COLOR
      g.fillRect(0, 0, c.width, c.height)
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, img.width * pad, img.width * pad)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy()

      const pw = w, ph = w * c.height / c.width
      const radius = Math.min(0.5, ph * 0.2)
      const rim = new THREE.Mesh(
        new RoundedBoxGeometry(pw + 0.32, ph + 0.32, 0.06, 4, radius + 0.16),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 2.1, 1.6) }),
      )
      rim.position.z = -0.03
      const face = new THREE.Mesh(
        new RoundedBoxGeometry(pw, ph, 0.12, 4, radius),
        new THREE.MeshStandardMaterial({ color: PLAQUE_COLOR, metalness: 0.6, roughness: 0.25 }),
      )
      // Inset by the corner radius so the square plane never pokes past the rounded plaque.
      const logo = new THREE.Mesh(
        new THREE.PlaneGeometry(pw - radius, ph - radius),
        new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.3, 1.3, 1.3) }),
      )
      logo.position.z = 0.065
      plaque.add(rim, face, logo)
    }
    img.src = LOGO_URL
  }

  // Studio sponsor plaque: the logo on an ink enamel plate with an engraved gold hairline,
  // held in a slim polished-brass bezel and lifted off the reeded wall on two brass pins.
  private addLuxePlaque(bw: number, bh: number, d: number) {
    const w = THREE.MathUtils.clamp(bw * 0.27, 4.4, 9.5)
    const plaque = new THREE.Group()
    plaque.position.set(0, bh * 0.72, -d / 2 + 0.22)
    this.box.add(plaque)

    const img = new Image()
    img.onload = () => {
      const padX = 0.15, padY = 0.5
      const logo = upscaleSharp(img, 3)
      const c = document.createElement('canvas')
      c.width = Math.round(logo.width * (1 + padX * 2))
      c.height = Math.round(logo.height * (1 + padY * 2))
      const g = c.getContext('2d')!
      const enamel = g.createLinearGradient(0, 0, 0, c.height)
      enamel.addColorStop(0, '#26231f')
      enamel.addColorStop(1, '#161412')
      g.fillStyle = enamel
      g.fillRect(0, 0, c.width, c.height)
      // Logo, with its pure white warmed to ivory so it sits with the cabinet.
      const l = logo
      const lg = l.getContext('2d')!
      const px = lg.getImageData(0, 0, l.width, l.height)
      for (let i = 0; i < px.data.length; i += 4) {
        const r = px.data[i], gg = px.data[i + 1], b = px.data[i + 2]
        if (r > 200 && gg > 200 && b > 200) { px.data[i] = 246; px.data[i + 1] = 239; px.data[i + 2] = 226 }
      }
      lg.putImageData(px, 0, 0)
      g.imageSmoothingQuality = 'high'
      g.drawImage(l, l.width * padX, l.height * padY)
      // Engraved double hairline inset from the edge
      const inset = c.height * 0.1
      g.strokeStyle = 'rgba(196, 160, 104, 0.85)'
      g.lineWidth = Math.max(1.5, c.height * 0.008)
      g.strokeRect(inset, inset, c.width - inset * 2, c.height - inset * 2)
      g.strokeStyle = 'rgba(196, 160, 104, 0.35)'
      g.lineWidth = Math.max(1, c.height * 0.004)
      const inset2 = inset + c.height * 0.03
      g.strokeRect(inset2, inset2, c.width - inset2 * 2, c.height - inset2 * 2)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
      tex.minFilter = THREE.LinearMipmapLinearFilter

      const pw = w, ph = w * c.height / c.width
      const bezel = new THREE.Mesh(new RoundedBoxGeometry(pw + 0.28, ph + 0.28, 0.16, 5, 0.1), this.clawMat)
      bezel.position.z = -0.02
      bezel.castShadow = true
      // The enamel face: textured lacquer with a glassy clear coat over the logo.
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(pw, ph),
        new THREE.MeshPhysicalMaterial({
          map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.7,
          roughness: 0.6, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.35, envMapIntensity: 0.3,
        }),
      )
      face.position.z = 0.065
      plaque.add(bezel, face)
      for (const x of [-1, 1]) {
        const pin = new THREE.Mesh(turned(0.07, 0.07, 0.3, 0.02, 32), this.clawMat)
        pin.rotation.x = Math.PI / 2
        pin.position.set(x * pw * 0.42, 0, -0.2)
        plaque.add(pin)
      }
    }
    img.src = LOGO_URL
  }

  // Wall gradient for the studio look: porcelain under the light, warm sand lower down.
  private warmWallTexture() {
    const c = document.createElement('canvas')
    c.width = 8; c.height = 2048
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, 0, 0, 2048)
    grad.addColorStop(0, '#fffefb')
    grad.addColorStop(0.35, '#f7f2e8')
    grad.addColorStop(0.7, '#e9e0cf')
    grad.addColorStop(1, '#d9ccb4')
    g.fillStyle = grad
    g.fillRect(0, 0, 8, 2048)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }

  // Luxury display case: porcelain walls with light falling off from a recessed cove, a
  // reeded back panel, a lacquered ivory surround with a polished brass bezel around the
  // opening, a slim brass rail and a clean front pane.
  private buildStudioBox() {
    const { bw, bh } = this
    const d = this.depth
    const wallTex = this.warmWallTexture()
    const wall = (intensity: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({
      color: '#ede9e1', roughness: 0.9, emissive: '#ffffff', emissiveMap: wallTex, emissiveIntensity: intensity, ...extra,
    })
    const plane = (w: number, h: number, mat: THREE.Material, pos: [number, number, number], rot: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
      m.position.set(...pos); m.rotation.set(...rot); m.receiveShadow = true
      this.box.add(m)
      return m
    }
    const reeds = makeReedNormalTexture()
    reeds.repeat.set(bw / 1.6, 1)
    reeds.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    plane(bw, bh, wall(0.42, { normalMap: reeds, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.75 }), [0, bh / 2, -d / 2], [0, 0, 0])
    plane(d, bh, wall(0.34), [-bw / 2, bh / 2, 0], [0, Math.PI / 2, 0])
    plane(d, bh, wall(0.34), [bw / 2, bh / 2, 0], [0, -Math.PI / 2, 0])
    plane(bw, d, new THREE.MeshStandardMaterial({ color: '#fbf8f2', roughness: 0.9, emissive: '#fffaf2', emissiveIntensity: 0.5 }), [0, bh, 0], [Math.PI / 2, 0, 0])
    plane(bw, d, new THREE.MeshStandardMaterial({ color: '#e6d9c3', roughness: 0.95 }), [0, 0, 0], [-Math.PI / 2, 0, 0])

    // Ceiling diffuser and the warm recessed light line along the front of the ceiling.
    const diffuser = new THREE.Mesh(
      new THREE.PlaneGeometry(bw * 0.78, d * 0.5),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.08, 1.04, 0.97) }),
    )
    diffuser.position.set(0, bh - 0.02, -d * 0.08); diffuser.rotation.x = Math.PI / 2
    this.box.add(diffuser)
    const cove = new THREE.Mesh(
      new THREE.BoxGeometry(bw - 0.3, 0.06, 0.16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.85, 1.35) }),
    )
    cove.position.set(0, bh - 0.04, d / 2 - 0.35)
    this.box.add(cove)

    // Lacquered ivory surround, square-edged; the brass bezel gives the opening its edge.
    const outer = new THREE.Shape()
    const big = Math.max(bw, bh) * 3
    outer.moveTo(-big, -big); outer.lineTo(big, -big); outer.lineTo(big, big); outer.lineTo(-big, big); outer.lineTo(-big, -big)
    const hole = new THREE.Path()
    hole.moveTo(-bw / 2, 0); hole.lineTo(-bw / 2, bh); hole.lineTo(bw / 2, bh); hole.lineTo(bw / 2, 0); hole.lineTo(-bw / 2, 0)
    outer.holes.push(hole)
    const frame = new THREE.Mesh(
      new THREE.ExtrudeGeometry(outer, { depth: FRAME_DEPTH, bevelEnabled: false, curveSegments: 1 }),
      new THREE.MeshPhysicalMaterial({
        color: '#f6f1e7', roughness: 0.5, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.3,
        emissive: '#f8f3ea', emissiveIntensity: 0.46,
      }),
    )
    frame.position.z = d / 2
    frame.receiveShadow = true
    this.box.add(frame)

    // Brass bezel: a rounded rectangular ring proud of the surround, inner edge flush with the opening.
    const t = 0.16
    const ring = new THREE.Shape()
    ring.moveTo(-bw / 2 - t, -t); ring.lineTo(bw / 2 + t, -t); ring.lineTo(bw / 2 + t, bh + t); ring.lineTo(-bw / 2 - t, bh + t); ring.lineTo(-bw / 2 - t, -t)
    const ringHole = new THREE.Path()
    const e = 0.05
    ringHole.moveTo(-bw / 2 + e, e); ringHole.lineTo(-bw / 2 + e, bh - e); ringHole.lineTo(bw / 2 - e, bh - e); ringHole.lineTo(bw / 2 - e, e); ringHole.lineTo(-bw / 2 + e, e)
    ring.holes.push(ringHole)
    const bezel = new THREE.Mesh(
      new THREE.ExtrudeGeometry(ring, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 4, curveSegments: 1 }),
      this.clawMat,
    )
    bezel.position.z = d / 2 + FRAME_DEPTH
    this.box.add(bezel)
    // A second, finer brass line set back inside the reveal.
    const fillet = new THREE.Shape()
    const f = 0.06
    fillet.moveTo(-bw / 2, 0); fillet.lineTo(bw / 2, 0); fillet.lineTo(bw / 2, bh); fillet.lineTo(-bw / 2, bh); fillet.lineTo(-bw / 2, 0)
    const filletHole = new THREE.Path()
    filletHole.moveTo(-bw / 2 + f, f); filletHole.lineTo(-bw / 2 + f, bh - f); filletHole.lineTo(bw / 2 - f, bh - f); filletHole.lineTo(bw / 2 - f, f); filletHole.lineTo(-bw / 2 + f, f)
    fillet.holes.push(filletHole)
    const line = new THREE.Mesh(new THREE.ExtrudeGeometry(fillet, { depth: 0.04, bevelEnabled: false, curveSegments: 1 }), this.clawMat)
    line.position.z = d / 2 + 0.02
    this.box.add(line)

    this.glass = null
    this.glare = null

    // Front pane: no geometry in the 3D passes (it would confuse AO), just its reflection
    // drawn over the finished image.
    if (this.vitrineGlare) this.vitrineGlare.geometry.dispose()
    this.overlay.clear()
    this.vitrineGlare = new THREE.Mesh(
      new THREE.PlaneGeometry(bw, bh),
      new THREE.MeshBasicMaterial({
        map: this.vitrineGlareTex, transparent: true, depthTest: false, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false,
      }),
    )
    this.vitrineGlare.position.set(0, bh / 2, d / 2 + FRAME_DEPTH * 0.5)
    this.overlay.add(this.vitrineGlare)

    this.addLuxePlaque(bw, bh, d)

    const rail = new THREE.Mesh(new RoundedBoxGeometry(bw - 0.4, 0.14, 0.3, 3, 0.06), this.clawMat)
    rail.position.set(0, bh - 0.5, this.clawZ()); rail.castShadow = true
    this.box.add(rail)
    for (const x of [-1, 1]) {
      const bracket = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.5, 0.3, 3, 0.05), this.clawMat)
      bracket.position.set(x * (bw / 2 - 0.15), bh - 0.3, this.clawZ())
      this.box.add(bracket)
    }

    // One broad light from straight above, slightly towards the glass: soft top-down shading.
    this.sun.position.set(bw * 0.05, bh * 3, d * 0.9)
    this.sun.target.position.set(0, 0, 0)
    const cam = this.sun.shadow.camera
    const ext = Math.max(bw, bh, d) * 0.75
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext
    cam.near = 1; cam.far = bh * 5 + d * 4
    cam.updateProjectionMatrix()
    // Low fill from behind the pile: lifts the back of the case without a hot glint on the brass.
    this.lamp.color.set('#ffeedb')
    this.lamp.position.set(0, bh * 0.45, -d * 0.3)
    this.lamp.intensity = 0.8 * bh
  }

  private buildBox() {
    this.shadowHold = 3
    this.box.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    this.box.clear()
    if (this.look === 'studio') { this.buildStudioBox(); return }
    const { bw, bh } = this
    const d = this.depth

    // Light-box walls: dark base lit mostly by their own emissive glow, kept under 1.0
    // so the bloom pass leaves them alone.
    const panel = (tex: THREE.Texture, intensity: number) => new THREE.MeshStandardMaterial({
      color: '#1d1529', roughness: 0.85, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: intensity,
    })
    const wallTex = this.glowTexture()
    const plane = (w: number, h: number, mat: THREE.Material, pos: [number, number, number], rot: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
      m.position.set(...pos); m.rotation.set(...rot); m.receiveShadow = true
      this.box.add(m)
    }
    plane(bw, bh, panel(this.glowTexture(this.brand), 0.82), [0, bh / 2, -d / 2], [0, 0, 0])
    plane(d, bh, panel(wallTex, 0.7), [-bw / 2, bh / 2, 0], [0, Math.PI / 2, 0])
    plane(d, bh, panel(wallTex, 0.7), [bw / 2, bh / 2, 0], [0, -Math.PI / 2, 0])
    plane(bw, d, panel(wallTex, 0.85), [0, bh, 0], [Math.PI / 2, 0, 0])
    plane(bw, d, new THREE.MeshStandardMaterial({ color: '#2a2040', roughness: 0.6, metalness: 0.2 }), [0, 0, 0], [-Math.PI / 2, 0, 0])

    // Neon strips along all twelve inner edges of the box
    const neon = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.3, 2.0, 3.0) })
    const s = 0.13
    const strip = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat = neon) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat)
      m.position.set(x, y, z)
      this.box.add(m)
    }
    for (const y of [s / 2, bh - s / 2]) for (const z of [-d / 2 + s / 2, d / 2 - s / 2]) strip(bw, s, s, 0, y, z)
    for (const x of [-bw / 2 + s / 2, bw / 2 - s / 2]) for (const z of [-d / 2 + s / 2, d / 2 - s / 2]) strip(s, bh, s, x, bh / 2, z)
    for (const x of [-bw / 2 + s / 2, bw / 2 - s / 2]) for (const y of [s / 2, bh - s / 2]) strip(s, s, d, x, y, 0)
    // Cyan glow along the front of the floor
    strip(bw, 0.18, 0.18, 0, 0.12, d / 2 - 0.2, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.5, 3.0) }))

    // Dark cabinet around the opening, with a deep reveal that catches the purple light
    const outer = new THREE.Shape()
    const big = Math.max(bw, bh) * 3
    outer.moveTo(-big, -big); outer.lineTo(big, -big); outer.lineTo(big, big); outer.lineTo(-big, big); outer.lineTo(-big, -big)
    const hole = new THREE.Path()
    hole.moveTo(-bw / 2, 0); hole.lineTo(-bw / 2, bh); hole.lineTo(bw / 2, bh); hole.lineTo(bw / 2, 0); hole.lineTo(-bw / 2, 0)
    outer.holes.push(hole)
    const frame = new THREE.Mesh(
      new THREE.ExtrudeGeometry(outer, { depth: FRAME_DEPTH, bevelEnabled: false, curveSegments: 1 }),
      new THREE.MeshStandardMaterial({ color: '#17111f', metalness: 0.5, roughness: 0.3 }),
    )
    frame.position.z = d / 2
    frame.receiveShadow = true
    this.box.add(frame)
    // Front glass: real transmission, so it bends nothing but reflects the neon and the
    // cyan floor light at grazing angles. Faint smudges break up the reflections.
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), this.glassMat)
    glass.position.set(0, bh / 2, d / 2 + 0.55)
    this.box.add(glass)
    this.glass = glass
    const glare = new THREE.Mesh(
      new THREE.PlaneGeometry(bw, bh),
      new THREE.MeshBasicMaterial({ map: this.glareTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    )
    glare.position.set(0, bh / 2, d / 2 + 0.56)
    glare.renderOrder = 10
    this.box.add(glare)
    this.glare = glare

    // Thin neon line on the outer lip of the frame
    const lip = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.35, 2.3) })
    const z = d / 2 + FRAME_DEPTH
    for (const y of [-0.05, bh + 0.05]) strip(bw + 0.2, 0.06, 0.06, 0, y, z, lip)
    for (const x of [-bw / 2 - 0.05, bw / 2 + 0.05]) strip(0.06, bh + 0.2, 0.06, x, bh / 2, z, lip)

    this.addLogoPlaque(bw, bh, d)

    // Slim dark rail the claws ride on
    const rail = new THREE.Mesh(new RoundedBoxGeometry(bw - 0.4, 0.22, 0.42, 3, 0.08), this.darkMetal)
    rail.position.set(0, bh - 0.55, this.clawZ()); rail.castShadow = true
    this.box.add(rail)

    // Lights follow the box size
    this.sun.position.set(bw * 0.15, bh * 2.6, d * 1.6)
    this.sun.target.position.set(0, 0, 0)
    const cam = this.sun.shadow.camera
    const ext = Math.max(bw, bh, d) * 0.75
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext
    cam.near = 1; cam.far = bh * 5 + d * 4
    cam.updateProjectionMatrix()
    this.lamp.position.set(0, bh - 0.8, -0.5)
    this.lamp.intensity = 2 * bh
    this.magenta.position.set(-bw / 2 + 2.5, bh * 0.45, -d * 0.1)
    this.magenta.intensity = 2 * bh
    this.cyan.position.set(0, 0.6, d / 2 - 0.4)
    this.cyan.intensity = 3 * bh
  }

  // ---------- balls ----------

  private geometryFor(kind: string) {
    const make = SHAPES[kind]
    if (!make) return this.ballGeo
    let geo = this.shapeGeos.get(kind)
    if (!geo) { geo = make(); this.shapeGeos.set(kind, geo) }
    return geo
  }

  // One instanced mesh per (colour, shape) style.
  private styleIndex(hex: string, kind: string) {
    const key = `${kind}|${hex}`
    let i = this.palette.indexOf(key)
    if (i !== -1) return i
    i = this.palette.length
    this.palette.push(key)
    this.styleRotated.push(kind !== 'ball')
    const geo = this.geometryFor(kind)
    const mesh = new THREE.InstancedMesh(geo, ballMaterial(hex, kind, this.look), BALL_CAP)
    mesh.castShadow = true; mesh.receiveShadow = true
    mesh.frustumCulled = false
    mesh.count = 0
    this.ballMeshes.push(mesh)
    this.scene.add(mesh)
    return i
  }

  private applyPrizes(list: PrizeView[]) {
    const next = new Map<number, number>()
    for (const p of list) next.set(p.id, this.styleIndex(p.color, p.kind ?? 'ball'))
    const w = this.world
    const firstFill = w.n === 0
    for (let i = w.n - 1; i >= 0; i--) if (!next.has(w.ids[i])) w.removeAt(i)
    const existing = new Set<number>()
    for (let i = 0; i < w.n; i++) existing.add(w.ids[i])
    for (const [id, color] of next) {
      if (existing.has(id)) continue
      const x = (Math.random() - 0.5) * (this.bw - 2.5)
      const z = (Math.random() - 0.5) * (this.depth - 2.5)
      const y = firstFill ? 1 : this.bh - 2 - Math.random() * 3
      w.add(id, color, x, y, z)
    }
    this.prizes = next
    if (firstFill) this.refill()
  }

  // Scatter balls loosely through the lower box and let them tumble into a natural pile.
  private refill() {
    const w = this.world
    const ids = Array.from(w.ids.subarray(0, w.n))
    const colors = Array.from(w.color.subarray(0, w.n))
    const order = ids.map((_, i) => i).sort(() => Math.random() - 0.5)
    w.clear()
    const step = 2.35
    const nx = Math.max(1, Math.floor((this.bw - 2) / step))
    const nz = Math.max(1, Math.floor((this.depth - 2) / step))
    const jitter = () => (Math.random() - 0.5) * 0.9
    order.forEach((k, idx) => {
      const layer = Math.floor(idx / (nx * nz))
      const rem = idx % (nx * nz)
      const x = -this.bw / 2 + 1.2 + (rem % nx) * step + jitter()
      const z = -this.depth / 2 + 1.2 + Math.floor(rem / nx) * step + jitter()
      const i = w.add(ids[k], colors[k], x, 1.2 + layer * step + Math.random() * 0.6, z)
      w.vx[i] = jitter() * 4; w.vz[i] = jitter() * 4
    })
    for (let i = 0; i < 420; i++) w.step(1 / 60, [])
  }

  // ---------- claws ----------

  private makeRig(slot: number): ClawRig {
    const root = new THREE.Group()
    const swing = new THREE.Group()
    root.add(swing)

    // Carriage on the rail with the player's colour
    const carriage = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.5, 0.9, 4, 0.18), this.paintMat)
    carriage.castShadow = true
    root.add(carriage)
    // Light strip in the player's colour
    const studio = this.look === 'studio'
    // Studio: a slim jewel-tone light line, lit just past white so it reads as a gem glow.
    const jewel = new THREE.Color(PLAYER_COLORS[slot])
    const led = new THREE.Mesh(
      new RoundedBoxGeometry(studio ? 0.7 : 0.9, studio ? 0.06 : 0.1, 0.04, 2, 0.02),
      new THREE.MeshBasicMaterial({ color: studio ? jewel.clone().multiplyScalar(2.6) : jewel }),
    )
    led.position.set(0, -0.05, 0.46)
    root.add(led)
    if (studio) {
      // Brass caps on the carriage ends
      for (const x of [-0.66, 0.66]) {
        const cap = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.54, 0.94, 2, 0.03), this.clawMat)
        cap.position.x = x
        root.add(cap)
      }
    }

    const cableGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 20)
    cableGeo.translate(0, -0.5, 0)
    const cable = new THREE.Mesh(cableGeo, this.darkMetal)
    cable.castShadow = true
    swing.add(cable)

    const head = new THREE.Group()
    head.scale.setScalar(1.18)
    swing.add(head)

    // Top collar, centre rod and coil spring (spring tinted with the player colour)
    const collar = new THREE.Mesh(turned(0.55, 0.55, 0.12, 0.035), this.clawMat)
    collar.position.y = 2.45
    const rod = new THREE.Mesh(turned(0.14, 0.14, 2.4, 0.03, 40), this.clawMat)
    rod.position.y = 1.25
    head.add(collar, rod)
    if (studio) {
      // Jewel ring under the collar: the player's colour as a lit gemstone band.
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.5, 0.06, 20, 96),
        new THREE.MeshStandardMaterial({ color: jewel, emissive: jewel, emissiveIntensity: 2.4, roughness: 0.2 }),
      )
      band.rotation.x = Math.PI / 2
      band.position.y = 2.36
      head.add(band)
    }
    const springColor = new THREE.Color(PLAYER_COLORS[slot]).lerp(new THREE.Color('#ffffff'), 0.45)
    // Studio: a slimmer satin-brass coil, a shade deeper than the polished parts.
    const springMat = studio
      ? new THREE.MeshPhysicalMaterial({ color: '#b8965c', metalness: 1, roughness: 0.32 })
      : new THREE.MeshPhysicalMaterial({ color: springColor, roughness: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.5 })
    const ringGeo = new THREE.TorusGeometry(0.34, studio ? 0.08 : 0.16, 18, 64)
    for (let i = 0; i < 8; i++) {
      const ring = new THREE.Mesh(ringGeo, springMat)
      ring.rotation.x = Math.PI / 2
      ring.position.y = 0.5 + i * 0.25
      ring.castShadow = true
      head.add(ring)
    }

    // Hub
    const hub = new THREE.Mesh(turned(0.5, 0.4, 0.55, 0.06), this.clawMat)
    hub.position.y = 0.05
    hub.castShadow = true
    const pin = new THREE.Mesh(turned(0.07, 0.07, 1.4, 0.03, 32), this.clawMat)
    pin.position.y = -0.7
    head.add(hub, pin)

    // Three arms, two in front-left/front-right and one at the back
    const arms: THREE.Group[] = []
    const colliderPoints: { obj: THREE.Object3D; r: number }[] = []
    const dirs = [[-0.866, 0.5], [0.866, 0.5], [0, -1]]
    for (const [dx, dz] of dirs) {
      const pivot = new THREE.Group()
      pivot.position.set(dx * 0.42, -0.12, dz * 0.42)
      pivot.rotation.y = Math.atan2(-dz, dx)
      const arm = new THREE.Group()
      pivot.add(arm)
      const plate = new THREE.Mesh(this.armGeo, this.clawMat)
      plate.castShadow = true
      arm.add(plate)
      const hinge = new THREE.Mesh(turned(0.14, 0.14, 0.34, 0.035, 48), this.darkMetal)
      hinge.rotation.x = Math.PI / 2
      hinge.position.set(0.95, -0.34, 0)
      arm.add(hinge, capsuleBetween([0.1, -0.78], [0.87, -0.86], 0.06, this.clawMat))
      for (const [px, py] of [[0.95, -0.34], [0.95, -1.2], [0.94, -2.0], [0.5, -2.3]]) {
        const m = new THREE.Object3D(); m.position.set(px, py, 0); arm.add(m)
        colliderPoints.push({ obj: m, r: 0.2 })
      }
      head.add(pivot)
      arms.push(arm)
    }
    const hubMarker = new THREE.Object3D(); hubMarker.position.y = 0
    const springMarker = new THREE.Object3D(); springMarker.position.y = 1.3
    head.add(hubMarker, springMarker)
    colliderPoints.push({ obj: hubMarker, r: 0.55 }, { obj: springMarker, r: 0.5 })

    const grasp = new THREE.Object3D(); grasp.position.y = GRASP_Y
    head.add(grasp)

    this.scene.add(root)
    root.traverse(o => { if (o instanceof THREE.Mesh) o.castShadow = true })
    return {
      root, swing, cable, head, arms, colliderPoints, grasp,
      x: 0, prevX: NaN, swingAngle: 0, swingVel: 0, openness: 0.35,
      bottomY: null, attachedId: null, attachFrom: new THREE.Vector3(), attachT: 1,
    }
  }

  private clawWorldX(clawX: number) {
    const span = this.bw / 2 - 2
    return ((clawX - 3) / 94 - 0.5) * 2 * span
  }

  private updateRigs(dt: number) {
    const railY = this.bh - 0.55
    const topY = this.bh - 3.7
    const seen = new Set<number>()

    for (const p of this.players) {
      seen.add(p.slot)
      let rig = this.rigs.get(p.slot)
      if (!rig) { rig = this.makeRig(p.slot); this.rigs.set(p.slot, rig) }

      const targetX = this.clawWorldX(p.clawX)
      if (Number.isNaN(rig.prevX)) { rig.x = targetX; rig.prevX = targetX }
      rig.x += (targetX - rig.x) * Math.min(1, dt * 18)
      const vx = (rig.x - rig.prevX) / Math.max(dt, 1e-3)
      rig.prevX = rig.x

      // Pendulum swing driven by carriage acceleration
      rig.swingVel += (-vx * 0.035 - rig.swingAngle * 30 - rig.swingVel * 4) * dt
      rig.swingAngle = THREE.MathUtils.clamp(rig.swingAngle + rig.swingVel * dt, -0.2, 0.2)

      // Where the claw stops: just above the pile beneath it
      if (p.phase === 'descending') {
        const surface = this.world.surfaceUnder(rig.x, this.clawZ(), 1.6)
        const target = Math.min(topY - 0.5, surface + 1.25)
        rig.bottomY = rig.bottomY === null ? target : rig.bottomY + (target - rig.bottomY) * Math.min(1, dt * 6)
      } else if (p.phase === 'idle') {
        rig.bottomY = null
      }
      const bottom = rig.bottomY ?? topY
      const headY = topY - (p.clawY / 100) * (topY - bottom)

      rig.root.position.set(rig.x, railY, this.clawZ())
      rig.swing.rotation.z = rig.swingAngle
      rig.head.position.y = headY - railY
      const cableLen = railY - headY - 2.5 * 1.18
      rig.cable.scale.y = Math.max(0.01, cableLen)

      // Open while dropping, close at the bottom
      const holding = p.grabbedPrizeId !== null
      const targetOpen = p.phase === 'descending' ? 1 : p.phase === 'ascending' ? 0 : 0.35
      rig.openness += (targetOpen - rig.openness) * Math.min(1, dt * 7)
      const closed = holding ? -0.02 : -0.26
      const angle = closed + (OPEN_ANGLE - closed) * rig.openness
      for (const arm of rig.arms) arm.rotation.z = angle

      rig.root.updateMatrixWorld(true)
      this.syncGrab(rig, p, dt)
    }

    for (const [slot, rig] of this.rigs) {
      if (seen.has(slot)) continue
      this.dropAttached(rig)
      this.scene.remove(rig.root)
      this.rigs.delete(slot)
    }
  }

  private syncGrab(rig: ClawRig, p: PlayerView, dt: number) {
    const w = this.world
    if (p.grabbedPrizeId !== null && rig.attachedId === null) {
      const prizeId = p.grabbedPrizeId
      const target = this.prizes.get(prizeId)
      const g = rig.grasp.getWorldPosition(this.tmp)
      // Pick the physical ball under the claw, preferring one of the prize's colour so the swap is invisible.
      let best = -1, bestD = Infinity, bestAny = -1, bestAnyD = Infinity
      for (let i = 0; i < w.n; i++) {
        if (w.kinematic[i]) continue
        const d = (w.px[i] - g.x) ** 2 + (w.py[i] - g.y) ** 2 + (w.pz[i] - g.z) ** 2
        if (d < bestAnyD) { bestAnyD = d; bestAny = i }
        if (w.color[i] === target && d < bestD) { bestD = d; best = i }
      }
      const pick = best !== -1 && bestD < 9 ? best : bestAny
      const own = w.indexOf(prizeId)
      if (pick !== -1 && own !== -1 && pick !== own) w.swapIdentity(pick, own)
      const idx = w.indexOf(prizeId)
      if (idx !== -1) {
        w.kinematic[idx] = 1
        rig.attachedId = prizeId
        rig.attachFrom.set(w.px[idx], w.py[idx], w.pz[idx])
        rig.attachT = 0
      }
    } else if (p.grabbedPrizeId === null && rig.attachedId !== null) {
      this.dropAttached(rig)
    }

    if (rig.attachedId !== null) {
      const idx = w.indexOf(rig.attachedId)
      if (idx === -1) { rig.attachedId = null; return }
      rig.attachT = Math.min(1, rig.attachT + dt / 0.35)
      const k = rig.attachT * rig.attachT * (3 - 2 * rig.attachT)
      const g = rig.grasp.getWorldPosition(this.tmp)
      w.px[idx] = rig.attachFrom.x + (g.x - rig.attachFrom.x) * k
      w.py[idx] = rig.attachFrom.y + (g.y - rig.attachFrom.y) * k
      w.pz[idx] = rig.attachFrom.z + (g.z - rig.attachFrom.z) * k
    }
  }

  private dropAttached(rig: ClawRig) {
    if (rig.attachedId === null) return
    const idx = this.world.indexOf(rig.attachedId)
    if (idx !== -1) this.world.kinematic[idx] = 0
    rig.attachedId = null
  }

  private colliders(): Sphere[] {
    const out: Sphere[] = []
    for (const rig of this.rigs.values()) {
      for (const c of rig.colliderPoints) {
        const v = c.obj.getWorldPosition(this.tmp)
        out.push({ x: v.x, y: v.y, z: v.z, r: c.r })
      }
    }
    return out
  }

  // Cheap per-ball occlusion: balls buried under or behind neighbours receive less light.
  // Neighbours come from a coarse grid, so the cost grows with the ball count, not its square.
  private updateLights() {
    const w = this.world
    const reach = 3.2
    const cell = (v: number) => Math.floor(v / reach)
    const key = (cx: number, cy: number, cz: number) => ((cx + 512) * 1024 + (cy + 512)) * 1024 + (cz + 512)
    const grid = new Map<number, number[]>()
    for (let i = 0; i < w.n; i++) {
      const k = key(cell(w.px[i]), cell(w.py[i]), cell(w.pz[i]))
      const list = grid.get(k)
      if (list) list.push(i)
      else grid.set(k, [i])
    }
    for (let i = 0; i < w.n; i++) {
      if (w.kinematic[i]) { this.lights[i] = 1; continue }
      const x = w.px[i], y = w.py[i], z = w.pz[i]
      const cx = cell(x), cy = cell(y), cz = cell(z)
      let occ = 0
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) for (let oz = -1; oz <= 1; oz++) {
        const list = grid.get(key(cx + ox, cy + oy, cz + oz))
        if (!list) continue
        for (const j of list) {
          if (j === i) continue
          const dx = w.px[j] - x, dy = w.py[j] - y, dz = w.pz[j] - z
          const d2 = dx * dx + dy * dy + dz * dz
          if (d2 > reach * reach) continue
          const d = Math.sqrt(d2)
          occ += (1 - d / reach) * (Math.max(0, 0.3 + 0.7 * dy / d) + 0.3 * Math.max(0, dz / d))
        }
      }
      let light = Math.max(0.48, 1 - 0.18 * occ)
      light *= 0.85 + 0.15 * (z + this.depth / 2) / this.depth
      this.lights[i] = light
    }
  }

  // Focus on the active claw, or on the top of the pile when nobody plays.
  private updateFocus(dt: number) {
    let target: THREE.Vector3 | null = null
    for (const rig of this.rigs.values()) {
      target = rig.grasp.getWorldPosition(this.tmp)
      break
    }
    if (!target) target = this.tmp.set(0, this.bh * PILE_FILL, this.clawZ())
    const d = this.camera.position.distanceTo(target)
    this.focus += (d - this.focus) * Math.min(1, dt * 3)
    ;(this.bokeh.uniforms as Record<string, THREE.IUniform<number>>).focus.value = this.focus
    if (this.softFocus) this.softFocus.focus = this.focus
  }

  // Step quality down on slow devices, shedding effects in order of cost/benefit. The
  // render resolution never goes below the display's own: only the supersampling is shed.
  private adaptQuality(rawMs: number) {
    if (this.quality === 0) return
    // Ignore throttled or hidden frames (background tab, screen asleep) and the first
    // seconds while shaders compile; they say nothing about the GPU.
    if (document.hidden || rawMs > 250) { this.frameTimes = []; this.hiddenAt = this.frame; return }
    if (this.warmup > 0 || this.frame - this.hiddenAt < 60) { this.warmup--; return }
    this.frameTimes.push(rawMs)
    if (this.frameTimes.length < 120) return
    const sorted = this.frameTimes.sort((a, b) => a - b)
    this.frameTimes = []
    // Below ~50 fps for two windows in a row: step down one tier.
    if (sorted[Math.floor(sorted.length / 2)] < 20) { this.slowWindows = 0; return }
    if (++this.slowWindows < 2) return
    this.slowWindows = 0
    this.quality--
    this.applyQuality()
  }

  private applyQuality() {
    const q = this.quality
    // Exposed for diagnostics: which tier the screen settled on and its render scale.
    this.canvas.dataset.quality = String(q)
    this.canvas.dataset.renderScale = String(this.renderScale())
    this.composer.setPixelRatio(this.renderScale())
    this.composer.setSize(this.viewW, this.viewH)
    if (this.look === 'studio') {
      this.bloom.enabled = q >= 2
      if (this.softFocus) this.softFocus.enabled = q >= 2
      if (this.sceneAO) {
        this.sceneAO.aoEnabled = q >= 1
        this.sceneAO.samples = q >= 2 ? 4 : 2
      }
      const geo = q >= 2 ? this.ballGeoHigh : this.ballGeoLow
      if (geo !== this.ballGeo) {
        for (const m of this.ballMeshes) if (m.geometry === this.ballGeo) m.geometry = geo
        this.ballGeo = geo
      }
      if (this.ao) {
        Object.assign(this.ao.configuration, q >= 2
          ? { aoSamples: 16, denoiseSamples: 8, halfRes: false }
          : { aoSamples: 8, denoiseSamples: 4, halfRes: true })
      }
      this.sun.shadow.blurSamples = q >= 2 ? 12 : 8
      // 4096 shadow map on the top tier, 2048 below with half the blur radius (same softness
      // in world units); a soft, blurred shadow looks the same either way.
      const size = q >= 3 ? 4096 : 2048
      if (this.sun.shadow.mapSize.x !== size) {
        this.sun.shadow.mapSize.set(size, size)
        this.sun.shadow.map?.dispose()
        this.sun.shadow.map = null
        this.sun.shadow.mapPass?.dispose()
        this.sun.shadow.mapPass = null
      }
      this.sun.shadow.radius = size === 4096 ? 30 : 15
      // MSAA handles geometry; SMAA only earns its cost on a 1x screen without supersampling.
      if (this.smaa) this.smaa.enabled = q >= 2 && this.renderScale() < 1.5
      this.shadowHold = 2
    } else if (q <= 2) {
      this.bokeh.enabled = false
      // Transmission costs a second scene render; a faint transparent pane looks close enough.
      this.glassMat.transmission = 0
      this.glassMat.transparent = true
      this.glassMat.opacity = 0.1
      this.glassMat.needsUpdate = true
    }
  }

  // Re-render the shadow map only while the claw is out or balls are still moving.
  // Every frame while a claw is out; otherwise only when a ball has visibly shifted since
  // the last shadow render (the pile creeps slowly forever), and at most every 6th frame.
  private updateShadowMap() {
    if (this.look !== 'studio') return
    const sm = this.renderer.shadowMap
    sm.autoUpdate = false
    const w = this.world
    let update = this.rigs.size > 0 || this.shadowHold > 0
    if (!update && this.frame - this.shadowFrame >= 6) {
      if (this.shadowRef.length < w.n * 3) update = true
      else {
        for (let i = 0; i < w.n; i++) {
          const dx = w.px[i] - this.shadowRef[i * 3], dy = w.py[i] - this.shadowRef[i * 3 + 1], dz = w.pz[i] - this.shadowRef[i * 3 + 2]
          if (dx * dx + dy * dy + dz * dz > 0.0025) { update = true; break }
        }
      }
    }
    if (!update) return
    if (this.shadowHold > 0) this.shadowHold--
    sm.needsUpdate = true
    this.shadowFrame = this.frame
    if (this.shadowRef.length < w.n * 3) this.shadowRef = new Float32Array(w.cap * 3)
    for (let i = 0; i < w.n; i++) {
      this.shadowRef[i * 3] = w.px[i]; this.shadowRef[i * 3 + 1] = w.py[i]; this.shadowRef[i * 3 + 2] = w.pz[i]
    }
  }

  private renderFrame(dt: number) {
    // Studio always goes through the composer (its lowest tier just drops AO); neon's
    // lowest tier renders straight to the canvas.
    if (this.quality > 0 || this.sceneAO) {
      this.composer.render(dt)
    } else {
      this.renderer.render(this.scene, this.camera)
    }
  }

  // Once, shortly after start: time a few fully synchronised frames (worst case, shadows
  // re-rendered each time) and step down until a frame fits comfortably in 60 fps. rAF
  // timing cannot do this, because vsync hides any headroom.
  private probeGpu() {
    if (this.look !== 'studio') return
    const gl = this.renderer.getContext()
    const px = new Uint8Array(4)
    const time = (n: number) => {
      const t = performance.now()
      for (let i = 0; i < n; i++) {
        this.renderer.shadowMap.needsUpdate = true
        this.renderFrame(0.016)
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
      }
      return (performance.now() - t) / n
    }
    time(2)
    let ms = time(5)
    // Synchronised timing has no CPU/GPU overlap, so it reads high: a frame measured at
    // ~16 ms here still holds 60 fps in the normal pipelined loop.
    while (ms > 16 && this.quality > 1) {
      this.quality--
      this.applyQuality()
      time(2)
      ms = time(5)
    }
    this.canvas.dataset.probeMs = ms.toFixed(1)
  }

  // ---------- frame ----------

  private tick(dt: number, rawMs = dt * 1000) {
    if (this.pendingPrizes && this.box.children.length > 0) {
      this.applyPrizes(this.pendingPrizes)
      this.pendingPrizes = null
    }
    this.updateRigs(dt)
    this.world.step(dt, this.colliders())

    if (this.frame++ % 3 === 0) this.updateLights()
    const counts = new Array(this.ballMeshes.length).fill(0)
    const w = this.world
    for (let i = 0; i < w.n; i++) {
      const mesh = this.ballMeshes[w.color[i]]
      const slot = counts[w.color[i]]++
      if (this.styleRotated[w.color[i]]) {
        // Fixed per-ball orientation so each patterned ball shows a different side.
        const id = w.ids[i]
        this.euler.set(id * 1.7, id * 2.3, id * 0.9)
        this.mat4.compose(this.pos.set(w.px[i], w.py[i], w.pz[i]), this.quat.setFromEuler(this.euler), this.one)
      } else {
        this.mat4.makeTranslation(w.px[i], w.py[i], w.pz[i])
      }
      mesh.setMatrixAt(slot, this.mat4)
      mesh.setColorAt(slot, this.shade.setScalar(w.kinematic[i] ? 1 : this.lights[i]))
    }
    this.ballMeshes.forEach((m, i) => {
      m.count = counts[i]
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    })

    this.time += dt
    this.breatheCamera()
    this.updateFocus(dt)
    ;(this.finish.uniforms.time as THREE.IUniform<number>).value = this.time
    this.updateShadowMap()
    if (!this.probed && this.frame > 45 && !document.hidden && this.world.n > 0) {
      this.probed = true
      this.probeGpu()
    }
    this.renderFrame(dt)
    if (this.vitrineGlare) {
      this.renderer.autoClear = false
      this.renderer.render(this.overlay, this.camera)
      this.renderer.autoClear = true
    }
    this.adaptQuality(rawMs)

    if (this.onFrame) {
      const rect = this.canvas.getBoundingClientRect()
      const anchors: TimerAnchor[] = []
      for (const p of this.players) {
        const rig = this.rigs.get(p.slot)
        if (!rig) continue
        const side = rig.x > this.bw / 2 - 4 ? -1 : 1
        const v = rig.head.localToWorld(this.tmp.set(side * 1.9, 1.6, 0)).project(this.camera)
        anchors.push({
          slot: p.slot,
          x: (v.x * 0.5 + 0.5) * rect.width,
          y: (-v.y * 0.5 + 0.5) * rect.height,
          timeLeft: p.timeLeft,
        })
      }
      this.onFrame(anchors)
    }
  }
}
