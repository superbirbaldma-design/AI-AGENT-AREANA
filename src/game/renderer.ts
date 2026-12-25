import { ARENA_BG_URL } from './presets';
import type { FighterState, SimulationState } from './types';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const PARTICLE_POOL_SIZE = 180;

export class ArenaRenderer {
  private bgImage: HTMLImageElement | null = null;
  private bgLoaded = false;
  private bgCache: HTMLCanvasElement | null = null;
  private bgCacheW = 0;
  private bgCacheH = 0;
  private particles: Particle[] = [];
  private particleCursor = 0;
  private lastEffectIds = new Set<number>();

  constructor() {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 3,
        color: '#D9480F',
      });
    }

    if (typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        this.bgLoaded = true;
        this.bgCacheW = 0; // force cache rebuild with loaded image
      };
      img.src = ARENA_BG_URL;
      this.bgImage = img;
    }
  }

  private ensureBgCache(cssWidth: number, cssHeight: number, arenaWidth: number, arenaHeight: number) {
    if (typeof document === 'undefined') return null;
    const w = Math.max(1, Math.round(cssWidth));
    const h = Math.max(1, Math.round(cssHeight));
    if (this.bgCache && this.bgCacheW === w && this.bgCacheH === h) {
      return this.bgCache;
    }
    const off = this.bgCache ?? document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) return null;

    octx.fillStyle = '#EAE6DD';
    octx.fillRect(0, 0, w, h);

    const scale = Math.max(w / arenaWidth, h / arenaHeight);
    const fitScale = Math.min(w / arenaWidth, h / arenaHeight);

    if (this.bgLoaded && this.bgImage) {
      const imgW = arenaWidth * scale;
      const imgH = arenaHeight * scale;
      const ix = (w - imgW) * 0.5;
      const iy = (h - imgH) * 0.5;
      octx.globalAlpha = 0.88;
      octx.drawImage(this.bgImage, ix, iy, imgW, imgH);
      octx.globalAlpha = 1;
      const grad = octx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        fitScale * 80,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.65
      );
      grad.addColorStop(0, 'rgba(248, 246, 240, 0.24)');
      grad.addColorStop(1, 'rgba(222, 217, 206, 0.45)');
      octx.fillStyle = grad;
      octx.fillRect(0, 0, w, h);
    }

    this.bgCache = off;
    this.bgCacheW = w;
    this.bgCacheH = h;
    return off;
  }

  public resetEffects() {
    this.lastEffectIds.clear();
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles[i].active = false;
    }
  }

  private spawnBurst(x: number, y: number, color: string, count: number, speed = 150) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const mag = speed * (0.45 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * mag;
      p.vy = Math.sin(angle) * mag;
      p.life = 0.3 + Math.random() * 0.35;
      p.maxLife = p.life;
      p.size = 2.5 + Math.random() * 4;
      p.color = color;
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    sim: SimulationState,
    cssWidth: number,
    cssHeight: number,
    dt: number
  ) {
    // Emit pooled particle bursts when new VFX events enter simulation
    for (const fx of sim.effects) {
      if (!this.lastEffectIds.has(fx.id)) {
        this.lastEffectIds.add(fx.id);
        if (fx.type === 'nova' || fx.type === 'ko') {
          this.spawnBurst(fx.x1, fx.y1, fx.color, 26, fx.type === 'ko' ? 240 : 190);
        } else if (fx.type === 'beam') {
          this.spawnBurst(fx.x2, fx.y2, fx.color, 16, 175);
        } else if (fx.type === 'surge') {
          this.spawnBurst(fx.x1, fx.y1, fx.color, 14, 130);
        } else if (fx.type === 'tether' || fx.type === 'drain') {
          this.spawnBurst(fx.x2, fx.y2, fx.color, 10, 110);
        } else if (fx.type === 'shield') {
          this.spawnBurst(fx.x1, fx.y1, fx.color, 8, 90);
        }
      }
    }
    if (this.lastEffectIds.size > 120) {
      this.lastEffectIds.clear();
      for (const fx of sim.effects) this.lastEffectIds.add(fx.id);
    }

    // Update particles in place (zero GC)
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }

    ctx.save();
    const fitScale = Math.min(cssWidth / sim.arenaWidth, cssHeight / sim.arenaHeight);

    const cache = this.ensureBgCache(cssWidth, cssHeight, sim.arenaWidth, sim.arenaHeight);
    if (cache) {
      ctx.drawImage(cache, 0, 0, cssWidth, cssHeight);
    } else {
      ctx.fillStyle = '#EAE6DD';
      ctx.fillRect(0, 0, cssWidth, cssHeight);
    }

    // Apply trauma shake in arena space
    const shakeMag = sim.trauma * sim.trauma * 10;
    const shakeX = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    const shakeY = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;

    const offsetX = (cssWidth - sim.arenaWidth * fitScale) * 0.5 + shakeX;
    const offsetY = (cssHeight - sim.arenaHeight * fitScale) * 0.5 + shakeY;

    ctx.translate(offsetX, offsetY);
    ctx.scale(fitScale, fitScale);

    this.drawArenaRings(ctx, sim);
    this.drawDashTrails(ctx, sim.fighters.solaris);
    this.drawDashTrails(ctx, sim.fighters.vesper);
    this.drawEffects(ctx, sim);
    this.drawTelegraphs(ctx, sim.fighters.solaris, sim.powersById);
    this.drawTelegraphs(ctx, sim.fighters.vesper, sim.powersById);
    this.drawProjectiles(ctx, sim);
    this.drawFighter(ctx, sim.fighters.solaris, sim);
    this.drawFighter(ctx, sim.fighters.vesper, sim);
    this.drawParticles(ctx);
    this.drawCallouts(ctx, sim);

    ctx.restore();
  }

  private drawArenaRings(ctx: CanvasRenderingContext2D, sim: SimulationState) {
    const cx = sim.centerX;
    const cy = sim.centerY;
    const r = sim.arenaRadius;

    ctx.save();
    // Subtle recessed combat boundary ring
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(23, 23, 26, 0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner tactical reference ring
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = 'rgba(23, 23, 26, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    // Center dividing axis
    ctx.beginPath();
    ctx.moveTo(cx, cy - r + 14);
    ctx.lineTo(cx, cy + r - 14);
    ctx.strokeStyle = 'rgba(23, 23, 26, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Faction arc indicators on opposite rim sides
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, Math.PI * 0.72, Math.PI * 1.28);
    ctx.strokeStyle = 'rgba(217, 72, 15, 0.55)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, -Math.PI * 0.28, Math.PI * 0.28);
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.55)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.restore();
  }

  private drawDashTrails(ctx: CanvasRenderingContext2D, fighter: FighterState) {
    for (const trail of fighter.dashTrail) {
      ctx.save();
      ctx.globalAlpha = trail.alpha * 0.45;
      ctx.fillStyle = fighter.color;
      ctx.beginPath();
      ctx.arc(trail.x, trail.y, fighter.radius * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawTelegraphs(
    ctx: CanvasRenderingContext2D,
    fighter: FighterState,
    powersById: SimulationState['powersById']
  ) {
    const cast = fighter.activeCast;
    if (!cast || cast.resolved) return;

    const progress = Math.min(1, cast.elapsed / Math.max(0.01, cast.windup));
    const power = powersById[cast.powerId];

    ctx.save();
    if (cast.effectType === 'nova' && power) {
      ctx.beginPath();
      ctx.arc(fighter.x, fighter.y, power.aoeRadius * progress, 0, Math.PI * 2);
      ctx.fillStyle = `${cast.color}1A`;
      ctx.fill();
      ctx.strokeStyle = `${cast.color}99`;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (cast.effectType === 'beam') {
      ctx.beginPath();
      ctx.moveTo(fighter.x, fighter.y);
      ctx.lineTo(cast.targetX, cast.targetY);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = `${cast.color}AA`;
      ctx.lineWidth = 2 + progress * 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Windup charge halo around fighter
    ctx.beginPath();
    ctx.arc(fighter.x, fighter.y, fighter.radius + 10 + (1 - progress) * 14, 0, Math.PI * 2);
    ctx.strokeStyle = cast.color;
    ctx.globalAlpha = 0.35 + progress * 0.5;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  private drawEffects(ctx: CanvasRenderingContext2D, sim: SimulationState) {
    for (const fx of sim.effects) {
      const t = Math.max(0, fx.life / fx.maxLife);
      ctx.save();

      if (fx.type === 'beam') {
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = t;
        ctx.lineWidth = 20 * t + 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = t * 0.9;
        ctx.lineWidth = 7 * t + 2;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
      } else if (fx.type === 'nova' || fx.type === 'ko' || fx.type === 'surge') {
        const expand = 1 - t;
        ctx.beginPath();
        ctx.arc(fx.x1, fx.y1, fx.radius * (0.25 + expand * 0.85), 0, Math.PI * 2);
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = t * 0.9;
        ctx.lineWidth = fx.type === 'ko' ? 14 * t : 9 * t;
        ctx.stroke();

        ctx.fillStyle = fx.color;
        ctx.globalAlpha = t * 0.16;
        ctx.fill();
      } else if (fx.type === 'tether' || fx.type === 'drain') {
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = t;
        ctx.lineWidth = fx.type === 'tether' ? 5 : 4;
        ctx.setLineDash(fx.type === 'tether' ? [10, 6] : [5, 5]);
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (fx.type === 'shield') {
        ctx.beginPath();
        ctx.arc(fx.x1, fx.y1, fx.radius * (1.1 - t * 0.2), 0, Math.PI * 2);
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = t * 0.8;
        ctx.lineWidth = 5;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, sim: SimulationState) {
    for (const p of sim.projectiles) {
      ctx.save();
      const angle = Math.atan2(p.vy, p.vx);
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);

      // Soft ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.ellipse(-2, 7, p.radius * 1.4, p.radius * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main projectile body
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 1.6, p.radius * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crisp specular highlight
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(p.radius * 0.35, -p.radius * 0.15, p.radius * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFighter(ctx: CanvasRenderingContext2D, fighter: FighterState, sim: SimulationState) {
    const scale = 1 - fighter.koProgress * 0.45;
    const alpha = 1 - fighter.koProgress * 0.85;
    const config = sim.configs[fighter.id];

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(fighter.x, fighter.y);

    // Ambient ground drop shadow
    ctx.fillStyle = 'rgba(23, 23, 26, 0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 12, fighter.radius * 1.05 * scale, fighter.radius * 0.52 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(scale, scale);

    // Orbiting pips representing the 3 equipped powers (bright = ready, faded = on cooldown)
    config.powerIds.forEach((pid, idx) => {
      const cd = fighter.cooldowns[pid] ?? 0;
      const pDef = sim.powersById[pid];
      const orbitAngle = sim.elapsed * 1.3 + (idx * Math.PI * 2) / 3;
      const ox = Math.cos(orbitAngle) * (fighter.radius + 14);
      const oy = Math.sin(orbitAngle) * (fighter.radius + 14);

      ctx.beginPath();
      ctx.arc(ox, oy, cd <= 0 ? 5.2 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = cd <= 0 ? pDef?.color ?? fighter.color : 'rgba(23,23,26,0.22)';
      ctx.fill();
      if (cd <= 0) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });

    // Active shield dome
    if (fighter.shield > 0) {
      const shieldAlpha = Math.min(0.85, 0.25 + (fighter.shield / fighter.maxShield) * 0.6);
      ctx.beginPath();
      ctx.arc(0, 0, fighter.radius + 10, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(2, 132, 199, ${shieldAlpha * 0.18})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(2, 132, 199, ${shieldAlpha})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Surge aura ring
    if (fighter.surgeTimer > 0) {
      ctx.beginPath();
      ctx.arc(0, 0, fighter.radius + 18 + Math.sin(sim.elapsed * 12) * 3, 0, Math.PI * 2);
      ctx.strokeStyle = fighter.color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Directional rotating fighter chassis
    ctx.save();
    ctx.rotate(fighter.angle);

    // Outer metallic armored bezel
    ctx.beginPath();
    ctx.arc(0, 0, fighter.radius, 0, Math.PI * 2);
    ctx.fillStyle = fighter.hitFlashTimer > 0 ? '#FFFFFF' : '#1E2024';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = fighter.hitFlashTimer > 0 ? '#FFFFFF' : '#F4F3EF';
    ctx.stroke();

    // Inner faction hull plate
    ctx.beginPath();
    ctx.arc(0, 0, fighter.radius - 5, 0, Math.PI * 2);
    ctx.fillStyle = fighter.hitFlashTimer > 0 ? '#FFFFFF' : fighter.color;
    ctx.fill();

    // Forward directional crest/visor (clear silhouette distinction)
    ctx.beginPath();
    if (fighter.id === 'solaris') {
      // Angular falcon spearhead
      ctx.moveTo(fighter.radius + 8, 0);
      ctx.lineTo(10, -11);
      ctx.lineTo(14, 0);
      ctx.lineTo(10, 11);
      ctx.closePath();
    } else {
      // Broad glacial bastion shield-beak
      ctx.moveTo(fighter.radius + 6, 0);
      ctx.lineTo(12, -14);
      ctx.lineTo(6, -14);
      ctx.lineTo(10, 0);
      ctx.lineTo(6, 14);
      ctx.lineTo(12, 14);
      ctx.closePath();
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#17171A';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Core specular dot
    ctx.beginPath();
    ctx.arc(-2, 0, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.restore();

    // Stun ring indicator
    if (fighter.stunTimer > 0) {
      ctx.strokeStyle = '#6D28D9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, fighter.radius + 6, sim.elapsed * 6, sim.elapsed * 6 + Math.PI * 1.3);
      ctx.stroke();
    }

    // Compact diegetic overhead HP bar + name (hidden during ambient title sparring)
    if (sim.phase !== 'ready') {
      const barW = 58;
      const barH = 6;
      const bx = -barW * 0.5;
      const by = -fighter.radius - 20;

      ctx.fillStyle = 'rgba(23, 23, 26, 0.72)';
      ctx.beginPath();
      ctx.roundRect(bx - 1, by - 1, barW + 2, barH + 2, 4);
      ctx.fill();

      // Ghost HP trailing drain bar
      const ghostPct = Math.max(0, fighter.ghostHp / fighter.maxHp);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.roundRect(bx, by, barW * ghostPct, barH, 3);
      ctx.fill();

      // Active HP fill
      const hpPct = Math.max(0, fighter.hp / fighter.maxHp);
      ctx.fillStyle = fighter.color;
      ctx.beginPath();
      ctx.roundRect(bx, by, barW * hpPct, barH, 3);
      ctx.fill();

      // Cast name tag while winding up
      if (fighter.activeCast && !fighter.activeCast.resolved) {
        ctx.font = '600 11px "DM Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#17171A';
        ctx.fillText(fighter.activeCast.powerName, 0, by - 6);
      }
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D) {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + alpha * 0.6), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawCallouts(ctx: CanvasRenderingContext2D, sim: SimulationState) {
    for (const c of sim.callouts) {
      const alpha = Math.max(0, c.life / c.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(14 * c.scale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(c.text, c.x, c.y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }
  }
}
