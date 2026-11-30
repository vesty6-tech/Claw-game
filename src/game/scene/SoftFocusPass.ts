import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

// A gentle camera-lens softness for the studio look. One gather pass over the scene's own
// depth buffer (no second scene render like BokehPass): pixels near the focus distance stay
// crisp, the back wall and the front frame soften by a pixel or two. Samples that are much
// sharper than the pixel being blurred get little weight, so in-focus balls do not bleed a
// halo into the softened wall behind them.

const TAPS = 16

const fragmentShader = `
  #include <packing>
  uniform sampler2D tDiffuse; uniform sampler2D tDepth;
  uniform float cameraNear; uniform float cameraFar;
  uniform float focus; uniform float farRange; uniform float nearRange;
  uniform float maxBlur; uniform vec2 texel;
  uniform vec2 disk[${TAPS}];
  varying vec2 vUv;

  float viewDist(vec2 uv) {
    return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar);
  }
  float coc(float z) {
    float d = z - focus;
    return clamp(d > 0.0 ? d / farRange : -d / nearRange, 0.0, 1.0) * maxBlur;
  }
  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    float c = coc(viewDist(vUv));
    if (c < 0.3) { gl_FragColor = base; return; }
    vec3 sum = base.rgb; float wsum = 1.0;
    for (int i = 0; i < ${TAPS}; i++) {
      vec2 uv = vUv + disk[i] * c * texel;
      float cs = coc(viewDist(uv));
      float w = smoothstep(0.0, 1.0, cs / c + 0.15);
      sum += texture2D(tDiffuse, uv).rgb * w; wsum += w;
    }
    gl_FragColor = vec4(sum / wsum, base.a);
  }`

function vogelDisk(n: number) {
  const pts: THREE.Vector2[] = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n)
    pts.push(new THREE.Vector2(Math.cos(i * golden) * r, Math.sin(i * golden) * r))
  }
  return pts
}

export class SoftFocusPass extends Pass {
  depthTexture: THREE.Texture | null = null
  private material: THREE.ShaderMaterial
  private quad: FullScreenQuad

  /**
   * @param maxBlur blur radius in pixels at 1080 lines (scaled with the render height)
   * @param farRange distance behind focus at which the blur reaches maxBlur
   * @param nearRange distance in front of focus at which the blur reaches maxBlur
   */
  constructor(private camera: THREE.PerspectiveCamera, private maxBlur = 2, farRange = 30, nearRange = 40) {
    super()
    this.material = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader,
      uniforms: {
        tDiffuse: { value: null }, tDepth: { value: null },
        cameraNear: { value: 0.1 }, cameraFar: { value: 100 },
        focus: { value: 30 }, farRange: { value: farRange }, nearRange: { value: nearRange },
        maxBlur: { value: maxBlur }, texel: { value: new THREE.Vector2() },
        disk: { value: vogelDisk(TAPS) },
      },
    })
    this.quad = new FullScreenQuad(this.material)
  }

  set focus(d: number) { this.material.uniforms.focus.value = d }

  setSize(width: number, height: number) {
    this.material.uniforms.texel.value.set(1 / width, 1 / height)
    this.material.uniforms.maxBlur.value = this.maxBlur * height / 1080
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const u = this.material.uniforms
    u.tDiffuse.value = readBuffer.texture
    u.tDepth.value = this.depthTexture
    u.cameraNear.value = this.camera.near
    u.cameraFar.value = this.camera.far
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)
  }

  dispose() {
    this.material.dispose()
    this.quad.dispose()
  }
}
