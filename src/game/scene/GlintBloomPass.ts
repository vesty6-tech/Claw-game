import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

// Lightweight highlight bloom for the studio look: a soft-threshold bright pass that also
// downsamples to quarter resolution, one separable gaussian blur, then an additive
// composite. Four cheap passes instead of UnrealBloomPass's five-level mip chain, which is
// all a whisper of glow on specular glints needs.

const vertexShader = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

const brightShader = `
  uniform sampler2D tDiffuse; uniform vec2 texel; uniform float threshold; uniform float knee;
  varying vec2 vUv;
  vec3 pick(vec2 o) {
    vec3 c = texture2D(tDiffuse, vUv + o * texel).rgb;
    float l = max(c.r, max(c.g, c.b));
    float s = clamp(l - threshold + knee, 0.0, 2.0 * knee);
    s = s * s / (4.0 * knee + 1e-4);
    return c * max(s, l - threshold) / max(l, 1e-4);
  }
  void main() {
    vec3 c = pick(vec2(-1.0, -1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, 1.0));
    gl_FragColor = vec4(c * 0.25, 1.0);
  }`

// 9-tap gaussian folded into 5 bilinear fetches.
const blurShader = `
  uniform sampler2D tDiffuse; uniform vec2 dir; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
    c += texture2D(tDiffuse, vUv + dir * 1.3846153846).rgb * 0.3162162162;
    c += texture2D(tDiffuse, vUv - dir * 1.3846153846).rgb * 0.3162162162;
    c += texture2D(tDiffuse, vUv + dir * 3.2307692308).rgb * 0.0702702703;
    c += texture2D(tDiffuse, vUv - dir * 3.2307692308).rgb * 0.0702702703;
    gl_FragColor = vec4(c, 1.0);
  }`

const compositeShader = `
  uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform float strength; varying vec2 vUv;
  void main() {
    vec4 c = texture2D(tDiffuse, vUv);
    c.rgb += texture2D(tBloom, vUv).rgb * strength;
    gl_FragColor = c;
  }`

export class GlintBloomPass extends Pass {
  private a = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })
  private b = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType })
  private bright = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: brightShader,
    uniforms: { tDiffuse: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1 }, knee: { value: 0.5 } },
  })
  private blur = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: blurShader,
    uniforms: { tDiffuse: { value: null }, dir: { value: new THREE.Vector2() } },
  })
  private composite = new THREE.ShaderMaterial({
    vertexShader, fragmentShader: compositeShader,
    uniforms: { tDiffuse: { value: null }, tBloom: { value: null }, strength: { value: 0.2 } },
  })
  private quad = new FullScreenQuad()
  private qw = 1; private qh = 1

  constructor(strength: number, threshold: number, private spread = 1.6) {
    super()
    this.composite.uniforms.strength.value = strength
    this.bright.uniforms.threshold.value = threshold
    this.bright.uniforms.knee.value = threshold * 0.4
  }

  setSize(width: number, height: number) {
    this.qw = Math.max(1, Math.round(width / 4))
    this.qh = Math.max(1, Math.round(height / 4))
    this.a.setSize(this.qw, this.qh)
    this.b.setSize(this.qw, this.qh)
    this.bright.uniforms.texel.value.set(1 / width, 1 / height)
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const blurDir = this.blur.uniforms.dir.value as THREE.Vector2
    this.bright.uniforms.tDiffuse.value = readBuffer.texture
    this.quad.material = this.bright
    renderer.setRenderTarget(this.a)
    this.quad.render(renderer)

    this.quad.material = this.blur
    this.blur.uniforms.tDiffuse.value = this.a.texture
    blurDir.set(this.spread / this.qw, 0)
    renderer.setRenderTarget(this.b)
    this.quad.render(renderer)
    this.blur.uniforms.tDiffuse.value = this.b.texture
    blurDir.set(0, this.spread / this.qh)
    renderer.setRenderTarget(this.a)
    this.quad.render(renderer)

    this.composite.uniforms.tDiffuse.value = readBuffer.texture
    this.composite.uniforms.tBloom.value = this.a.texture
    this.quad.material = this.composite
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)
  }

  dispose() {
    this.a.dispose(); this.b.dispose()
    this.bright.dispose(); this.blur.dispose(); this.composite.dispose()
    this.quad.dispose()
  }
}
