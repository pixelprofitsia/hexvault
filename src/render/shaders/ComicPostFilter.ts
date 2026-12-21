import type { VisualSettings } from '@sim/meta/SaveSchema';
import { CanvasSource, type Container, Filter, GlProgram, Sprite, Texture } from 'pixi.js';

const DEFAULT_FILTER_VERT = `
in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vMaxCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition( void )
{
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord( void )
{
    return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void)
{
    gl_Position = filterVertexPosition();
    vTextureCoord = filterTextureCoord();
    vMaxCoord = max(vec2(0.0), uOutputFrame.zw * uInputSize.zw - uInputSize.zw);
}
`;

const CHROMATIC_FRAG = `
in vec2 vTextureCoord;
in vec2 vMaxCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec2 uOffset;
uniform float uIntensity;

void main(void)
{
    vec4 base = texture(uTexture, vTextureCoord);
    vec2 shift = uOffset * uIntensity;
    vec2 uvR = clamp(vTextureCoord + shift, vec2(0.0), vMaxCoord);
    vec2 uvB = clamp(vTextureCoord - shift, vec2(0.0), vMaxCoord);
    float r = texture(uTexture, uvR).r;
    float b = texture(uTexture, uvB).b;
    finalColor = vec4(r, base.g, b, base.a);
}
`;

/**
 * Conditional Spider-Verse RGB/CMYK Chromatic Aberration Filter.
 * Attached to `worldContainer` ONLY during brief 70-110ms Dash / Crit / Hurt / Boss-Phase
 * impact bursts and immediately detached at idle for literal 0.0ms per-frame overhead.
 */
export class ComicPostController {
  private readonly filter: Filter;
  private readonly vignetteSprite: Sprite;
  private readonly vignetteSource: CanvasSource;

  private burstTimer = 0;
  private burstDuration = 0.09;
  private burstStrengthPx = 0;
  private filterAttached = false;
  private screenWidth = 1280;
  private screenHeight = 720;

  constructor() {
    const glProgram = GlProgram.from({
      vertex: DEFAULT_FILTER_VERT,
      fragment: CHROMATIC_FRAG,
      name: 'hexvault-comic-chromatic',
    });

    this.filter = new Filter({
      glProgram,
      resources: {
        comicUniforms: {
          uOffset: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
          uIntensity: { value: 0, type: 'f32' },
        },
      },
      padding: 0,
      clipToViewport: true,
      resolution: 'inherit',
      antialias: 'inherit',
    });

    // Bake static macro 45-degree Ben-Day dot screen-edge vignette (zero per-frame shader cost)
    const { sprite, source } = createBenDayVignette();
    this.vignetteSprite = sprite;
    this.vignetteSource = source;
  }

  getVignetteOverlay(): Sprite {
    return this.vignetteSprite;
  }

  resize(width: number, height: number): void {
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.vignetteSprite.width = this.screenWidth;
    this.vignetteSprite.height = this.screenHeight;
  }

  /**
   * Triggers a brief chromatic split burst. No-ops cleanly if `settings.reducedFlash` is enabled.
   */
  triggerBurst(strengthPx: number, durationSec: number, settings: VisualSettings): void {
    if (settings.reducedFlash) return;
    if (strengthPx >= this.burstStrengthPx || this.burstTimer <= 0) {
      this.burstStrengthPx = Math.min(8, strengthPx);
      this.burstDuration = Math.max(0.05, Math.min(0.14, durationSec));
      this.burstTimer = this.burstDuration;
    }
  }

  /**
   * Immediately cancels any active chromatic split burst and detaches the filter.
   */
  reset(worldContainer?: Container): void {
    this.burstTimer = 0;
    this.burstStrengthPx = 0;
    if (this.filterAttached && worldContainer) {
      worldContainer.filters = null;
      this.filterAttached = false;
    }
  }

  update(dt: number, worldContainer: Container, settings: VisualSettings): void {
    // 1. Update static macro Ben-Day vignette per settings.halftoneIntensity
    if (settings.halftoneIntensity === 'off') {
      this.vignetteSprite.visible = false;
    } else {
      this.vignetteSprite.visible = true;
      this.vignetteSprite.alpha = settings.halftoneIntensity === 'full' ? 0.24 : 0.11;
    }

    // 2. Conditional chromatic burst attachment (0.0ms idle cost)
    if (settings.reducedFlash || this.burstTimer <= 0) {
      this.burstTimer = 0;
      if (this.filterAttached) {
        worldContainer.filters = null;
        this.filterAttached = false;
      }
      return;
    }

    this.burstTimer = Math.max(0, this.burstTimer - dt);
    const t = this.burstDuration > 0 ? this.burstTimer / this.burstDuration : 0;
    // Snappy comic ease-out decay
    const intensity = t * t;

    const uniforms = this.filter.resources.comicUniforms.uniforms as {
      uOffset: Float32Array;
      uIntensity: number;
    };
    uniforms.uOffset[0] = this.burstStrengthPx / this.screenWidth;
    uniforms.uOffset[1] = (this.burstStrengthPx * 0.22) / this.screenHeight;
    uniforms.uIntensity = intensity;

    if (!this.filterAttached) {
      worldContainer.filters = [this.filter];
      this.filterAttached = true;
    }
  }

  destroy(): void {
    this.vignetteSprite.destroy();
    this.vignetteSource.destroy();
    this.filter.destroy();
  }
}

function createBenDayVignette(): { sprite: Sprite; source: CanvasSource } {
  const w = 640;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Soft dark comic corner shadow wash
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.34, w * 0.5, h * 0.5, w * 0.62);
  grad.addColorStop(0, 'rgba(11, 10, 20, 0)');
  grad.addColorStop(0.75, 'rgba(11, 10, 20, 0.35)');
  grad.addColorStop(1, 'rgba(11, 10, 20, 0.85)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Rotated 45-degree macro Ben-Day dot grid concentrated strictly around screen edges
  const pitch = 7;
  ctx.fillStyle = '#0B0A14';
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxDist = Math.hypot(cx, cy);

  let row = 0;
  for (let y = 0; y <= h; y += pitch * 0.72) {
    const offset = row % 2 === 0 ? 0 : pitch * 0.5;
    for (let x = offset; x <= w; x += pitch) {
      const nx = (x - cx) / cx;
      const ny = (y - cy) / cy;
      const edgeFactor = Math.hypot(nx, ny);
      if (edgeFactor > 0.72) {
        const dotR = Math.min(2.8, ((edgeFactor - 0.72) / (maxDist / cx - 0.55)) * 3.1);
        if (dotR > 0.45) {
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    row++;
  }

  const source = new CanvasSource({
    resource: canvas,
    scaleMode: 'linear',
    label: 'hexvault_benday_vignette',
  });
  const tex = new Texture({ source, label: 'hexvault_benday_vignette_tex' });
  const sprite = new Sprite(tex);
  sprite.eventMode = 'none';
  sprite.alpha = 0.24;

  return { sprite, source };
}
