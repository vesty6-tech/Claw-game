import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { BallWorld, Sphere } from './physics'

export interface PlayerView {
  slot: 1 | 2 | 3
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  score: number
  timeLeft: number
}
export interface PrizeView { id: number; color: string; kind?: string; grabbed: boolean }
export interface TimerAnchor { slot: number; x: number; y: number; timeLeft: number }

export const PLAYER_COLORS: Record<number, string> = { 1: '#e74c3c', 2: '#3498db', 3: '#2ecc71' }

const BALL_CAP = 420
const EXPECTED_BALLS = 300
const PILE_FILL = 0.38
const CORNER = 2.6

// Final grade after tone mapping: soft vignette and fine film grain.
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      c.rgb *= mix(0.84, 1.0, smoothstep(0.78, 0.2, length(d)));
      c.rgb += (hash(vUv * 1024.0 + fract(time)) - 0.5) * 0.022;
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

// A bright cream studio to reflect: satin balls should mirror a light room, never a dark one.
function studioEnvironment() {
  const env = new THREE.Scene()
  const basic = (c: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), basic('#efe6d6'))
  room.position.y = 4
  env.add(room)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), basic('#b8ad9b'))
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.9
  env.add(floor)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(12, 7), basic(new THREE.Color(4, 3.9, 3.6)))
  ceiling.rotation.x = Math.PI / 2; ceiling.position.y = 9.8
  env.add(ceiling)
  for (const s of [-1, 1]) {
    const box = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), basic(new THREE.Color(0.8, 0.78, 0.74)))
    box.position.set(s * 9.8, 4, -2); box.rotation.y = -s * Math.PI / 2
    env.add(box)
  }
  return env
}

function ballMaterial(hex: string, kind: string) {
  const c = new THREE.Color(hex)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  if (kind === 'ball' && hsl.s < 0.12 && hsl.l < 0.8) {
    // Grey plain balls render as satin silver, like anodised plastic rather than chrome.
    return new THREE.MeshPhysicalMaterial({
      color: '#cfd2d6', metalness: 0.7, roughness: 0.44,
      clearcoat: 0.3, clearcoatRoughness: 0.4,
    })
  }
  // Soft satin plastic: wide diffuse falloff, a thin glossy coat for the small sharp
  // highlight, and a light sheen that keeps the rim from going muddy.
  return new THREE.MeshPhysicalMaterial({
    color: c, metalness: 0, roughness: 0.48,
    clearcoat: 0.55, clearcoatRoughness: 0.12,
    sheen: 0.35, sheenRoughness: 0.75, sheenColor: new THREE.Color('#ffffff'),
    vertexColors: kind === 'fluted',
  })
}

// Ball with deep rounded lobes running pole to pole, like a citrus press.
// Vertex colours darken the grooves so they read even under flat light.
function makeFlutedGeometry() {
  const geo = new THREE.SphereGeometry(1, 144, 72)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const lobes = 10, depth = 0.26
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const phi = Math.atan2(z, x) + y * 0.1
    const lobe = Math.pow(0.5 + 0.5 * Math.cos(lobes * phi), 0.22)
    const r = 1 - depth * (1 - lobe) * Math.sqrt(Math.max(0, 1 - y * y))
    pos.setXYZ(i, x * r, y * r, z * r)
    const shade = 0.68 + 0.32 * lobe
    colors.set([shade, shade, shade], i * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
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
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 2 })
  geo.translate(0, 0, -0.09)
  return geo
}

function capsuleBetween(a: [number, number], b: [number, number], r: number, mat: THREE.Material) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat)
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
  private ballGeo = new THREE.SphereGeometry(1, 40, 28)
  private depth = 12
  private lights = new Float32Array(BALL_CAP).fill(1)
  private frame = 0
  private palette: string[] = []
  private styleFluted: boolean[] = []
  private flutedGeo: THREE.BufferGeometry | null = null
  private quat = new THREE.Quaternion()
  private euler = new THREE.Euler()
  private one = new THREE.Vector3(1, 1, 1)
  private pos = new THREE.Vector3()
  private ballMeshes: THREE.InstancedMesh[] = []
  private rigs = new Map<number, ClawRig>()
  private clawMat = new THREE.MeshStandardMaterial({ color: '#d8dadd', metalness: 0.8, roughness: 0.36 })
  private darkMetal = new THREE.MeshStandardMaterial({ color: '#8d9198', metalness: 0.95, roughness: 0.35 })
  private paintMat = new THREE.MeshStandardMaterial({ color: '#e6dfd2', metalness: 0.2, roughness: 0.55 })
  private armGeo = makeArmGeometry()
  private composer: EffectComposer
  private bokeh: BokehPass
  private finish: ShaderPass
  private focus = 30
  private time = 0
  private camBase = new THREE.Vector3()
  private camTarget = new THREE.Vector3()
  private frameTimes: number[] = []
  private quality = 2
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

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.VSMShadowMap

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(studioEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.6
    this.scene.background = new THREE.Color('#e9e3d8')
    pmrem.dispose()

    this.scene.add(new THREE.HemisphereLight('#fff7ea', '#b8a888', 0.22))
    this.sun = new THREE.DirectionalLight('#fffaf2', 2.9)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.02
    this.sun.shadow.radius = 12
    this.sun.shadow.blurSamples = 20
    this.scene.add(this.sun, this.sun.target)
    this.lamp = new THREE.PointLight('#fff3e4', 60, 0, 1.6)
    this.scene.add(this.lamp)
    this.scene.add(this.box)

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
    this.composer = new EffectComposer(this.renderer, target)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: 30, aperture: 0.0006, maxblur: 0.006 })
    this.composer.addPass(this.bokeh)
    this.composer.addPass(new OutputPass())
    this.finish = new ShaderPass(FinishShader)
    this.composer.addPass(this.finish)
  }

  start() {
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      const now = performance.now()
      const dt = Math.min(0.05, (now - this.last) / 1000)
      this.last = now
      this.tick(dt)
    }
    this.raf = requestAnimationFrame(loop)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.composer.dispose()
    this.renderer.dispose()
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height, false)
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.setSize(width, height)
    this.camera.aspect = width / height
    // Size a deep box so the expected balls fill part of its height. Portrait screens
    // get a square floor and a shorter box so the camera still looks down into the pile.
    const aspect = width / height
    const ballVolume = 7 * EXPECTED_BALLS
    let bw: number, depth: number, bh: number
    if (aspect < 1) {
      bw = Math.max(12, Math.cbrt(ballVolume * aspect / (0.8 * 0.5)))
      depth = bw
      bh = Math.max(12, 0.8 * bw / aspect)
    } else {
      const volume = ballVolume * aspect / PILE_FILL
      depth = THREE.MathUtils.clamp(Math.cbrt(volume / 0.6) * 0.6, 9, 16)
      bw = Math.max(12, Math.sqrt(volume / depth))
      bh = Math.max(12, bw / aspect)
    }
    if (Math.abs(bw - this.bw) > 0.3 || Math.abs(bh - this.bh) > 0.3 || this.box.children.length === 0) {
      this.bw = bw; this.bh = bh; this.depth = depth
      this.buildBox()
      this.world.setBounds(bw, bh, depth, CORNER)
      if (this.world.n > 0) this.refill()
    }
    this.fitCamera()
  }

  setPrizes(list: PrizeView[]) { this.pendingPrizes = list }

  // The claw rail sits toward the glass so the claw is not hidden behind the front balls.
  private clawZ() { return this.depth * 0.18 }
  setPlayers(list: PlayerView[]) { this.players = list }

  // ---------- layout ----------

  // Camera just under the ceiling, looking down into the box: tilted so the rail
  // stays at the top of the screen and the front edge of the floor at the bottom.
  private fitCamera() {
    const cam = this.camera
    cam.fov = cam.aspect < 1 ? 58 : 45
    const halfV = THREE.MathUtils.degToRad(cam.fov / 2)
    const halfH = Math.atan(Math.tan(halfV) * cam.aspect)
    const margin = THREE.MathUtils.degToRad(1.5)
    const front = this.depth / 2
    const camY = this.bh * 0.97
    const railY = this.bh - 0.3
    // Slightly narrower than the box so its side walls run off-screen and the shot feels immersive.
    let dist = (this.bw / 2 - 1.2) / Math.tan(halfH)
    const toFloor = () => Math.atan2(camY, dist)
    const toRail = () => Math.atan2(camY - railY, dist + front)
    while (toFloor() - toRail() > 2 * (halfV - margin)) dist *= 1.04
    const pitch = (toFloor() + toRail()) / 2
    this.camBase.set(0, camY, front + dist)
    this.camTarget.set(0, camY - Math.tan(pitch) * 10, front + dist - 10)
    cam.position.copy(this.camBase)
    cam.lookAt(this.camTarget)
    cam.updateProjectionMatrix()
  }

  // Slow, small drift so the shot feels filmed rather than static.
  private breatheCamera() {
    const t = this.time
    this.camera.position.set(
      this.camBase.x + Math.sin(t * 0.11) * 0.45,
      this.camBase.y + Math.sin(t * 0.17 + 1) * 0.2,
      this.camBase.z + Math.sin(t * 0.07) * 0.3,
    )
    this.camera.lookAt(this.camTarget)
  }

  private buildBox() {
    this.box.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    this.box.clear()
    const { bw, bh } = this
    const d = this.depth

    // Seamless studio interior with rounded corners. Rendered from the inside only,
    // so the face toward the camera disappears and the box reads as a cutaway.
    const shell = new THREE.Mesh(
      new RoundedBoxGeometry(bw, bh, d, 8, CORNER),
      new THREE.MeshStandardMaterial({ color: '#f1ece3', roughness: 0.9, envMapIntensity: 0.35, side: THREE.BackSide }),
    )
    shell.position.y = bh / 2
    shell.receiveShadow = true
    this.box.add(shell)

    // Glowing ceiling light strip
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(bw - 2 * CORNER - 1, d * 0.4),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.55, 1.45) }),
    )
    panel.position.set(0, bh - 0.03, -d * 0.1); panel.rotation.x = Math.PI / 2
    this.box.add(panel)

    // Slim rail the claws ride on, ending where the rounded top corners begin
    const railDrop = 0.55
    const inset = CORNER - Math.sqrt(CORNER * CORNER - (CORNER - railDrop) ** 2)
    const rail = new THREE.Mesh(new RoundedBoxGeometry(bw - 2 * inset - 0.1, 0.22, 0.42, 3, 0.08), this.paintMat)
    rail.position.set(0, bh - railDrop, this.clawZ()); rail.castShadow = true
    this.box.add(rail)

    // Lights follow the box size
    this.sun.position.set(-bw * 0.35, bh * 3, d * 1.1)
    this.sun.target.position.set(0, 0, 0)
    const cam = this.sun.shadow.camera
    const ext = Math.max(bw, bh, d) * 0.75
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext
    cam.near = 1; cam.far = bh * 5 + d * 4
    cam.updateProjectionMatrix()
    this.lamp.position.set(0, bh - 0.8, -0.5)
    this.lamp.intensity = 7 * bh
  }

  // ---------- balls ----------

  // One instanced mesh per (colour, shape) style.
  private styleIndex(hex: string, kind: string) {
    const key = `${kind}|${hex}`
    let i = this.palette.indexOf(key)
    if (i !== -1) return i
    i = this.palette.length
    this.palette.push(key)
    this.styleFluted.push(kind === 'fluted')
    const geo = kind === 'fluted' ? (this.flutedGeo ??= makeFlutedGeometry()) : this.ballGeo
    const mesh = new THREE.InstancedMesh(geo, ballMaterial(hex, kind), BALL_CAP)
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
    const led = new THREE.Mesh(
      new RoundedBoxGeometry(0.9, 0.1, 0.04, 2, 0.02),
      new THREE.MeshBasicMaterial({ color: PLAYER_COLORS[slot] }),
    )
    led.position.set(0, -0.05, 0.46)
    root.add(led)

    const cableGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 8)
    cableGeo.translate(0, -0.5, 0)
    const cable = new THREE.Mesh(cableGeo, this.darkMetal)
    cable.castShadow = true
    swing.add(cable)

    const head = new THREE.Group()
    head.scale.setScalar(1.18)
    swing.add(head)

    // Top collar, centre rod and coil spring (spring tinted with the player colour)
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 32), this.clawMat)
    collar.position.y = 2.45
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.4, 12), this.clawMat)
    rod.position.y = 1.25
    head.add(collar, rod)
    const springColor = new THREE.Color(PLAYER_COLORS[slot]).lerp(new THREE.Color('#ffffff'), 0.45)
    const springMat = new THREE.MeshPhysicalMaterial({ color: springColor, roughness: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.5 })
    const ringGeo = new THREE.TorusGeometry(0.34, 0.16, 14, 32)
    for (let i = 0; i < 8; i++) {
      const ring = new THREE.Mesh(ringGeo, springMat)
      ring.rotation.x = Math.PI / 2
      ring.position.y = 0.5 + i * 0.25
      ring.castShadow = true
      head.add(ring)
    }

    // Hub
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.4, 0.55, 32), this.clawMat)
    hub.position.y = 0.05
    hub.castShadow = true
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.4, 8), this.clawMat)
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
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 20), this.darkMetal)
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
  private ballLight(i: number) {
    const w = this.world
    if (w.kinematic[i]) return 1
    const x = w.px[i], y = w.py[i], z = w.pz[i]
    const reach = 3.2
    let occ = 0
    for (let j = 0; j < w.n; j++) {
      if (j === i) continue
      const dx = w.px[j] - x, dy = w.py[j] - y, dz = w.pz[j] - z
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 > reach * reach) continue
      const d = Math.sqrt(d2)
      const near = 1 - d / reach
      occ += near * (Math.max(0, 0.3 + 0.7 * dy / d) + 0.3 * Math.max(0, dz / d))
    }
    let light = Math.max(0.48, 1 - 0.18 * occ)
    light *= 0.85 + 0.15 * (z + this.depth / 2) / this.depth
    return light
  }

  private updateLights() {
    const w = this.world
    for (let i = 0; i < w.n; i++) this.lights[i] = this.ballLight(i)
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
  }

  // Step quality down on slow devices: first drop depth of field, then all post effects.
  private adaptQuality(dt: number) {
    if (this.quality === 0) return
    this.frameTimes.push(dt * 1000)
    if (this.frameTimes.length < 120) return
    const sorted = this.frameTimes.slice(20).sort((a, b) => a - b)
    this.frameTimes = []
    if (sorted[Math.floor(sorted.length / 2)] < 24) return
    this.quality--
    if (this.quality === 1) {
      this.bokeh.enabled = false
      this.renderer.setPixelRatio(1)
      this.composer.setPixelRatio(1)
    }
  }

  // ---------- frame ----------

  private tick(dt: number) {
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
      if (this.styleFluted[w.color[i]]) {
        // Fixed per-ball orientation so the lobes of each fluted ball point a different way.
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
    if (this.quality > 0) this.composer.render(dt)
    else this.renderer.render(this.scene, this.camera)
    this.adaptQuality(dt)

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
