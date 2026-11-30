// n8ao ships no type declarations; only the post-pass used by ClawScene is described.
declare module 'n8ao' {
  import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'

  export class N8AOPostPass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number)
    configuration: Record<string, unknown>
    renderToScreen: boolean
    setSize(width: number, height: number): void
    setDepthTexture(depthTexture: import('three').DepthTexture | null): void
    setQualityMode(mode: string): void
    setDisplayMode(mode: string): void
    render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget, outputBuffer: WebGLRenderTarget | null): void
    dispose(): void
  }
}
