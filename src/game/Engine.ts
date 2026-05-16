/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface GameState {
  score: number;
  highScore: number;
  multiplier: number;
  isGameOver: boolean;
  isPlaying: boolean;
  distance: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
}

export interface Obstacle {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  type: 'spike' | 'block' | 'portal';
  scored: boolean;
}

export class Engine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width: number = 0;
  private height: number = 0;

  // Game properties
  private player = {
    x: 50,
    y: 100,
    size: 24,
    vy: 0,
    gravity: 0.6,
    rotation: 0,
    targetRotation: 0,
    color: '#00ffff',
    shape: 'square' as 'square' | 'circle' | 'triangle' | 'star'
  };

  public setPlayerSkin(skin: { color: string, shape?: 'square' | 'circle' | 'triangle' | 'star' }) {
    this.player.color = skin.color;
    if (skin.shape) this.player.shape = skin.shape;
  }

  private obstacles: Obstacle[] = [];
  private particles: Particle[] = [];
  private state: GameState;
  private onStateChange: (state: GameState) => void;

  private speed: number = 2.5;
  private maxSpeed: number = 7;
  private gravityDir: number = 1; // 1 for down, -1 for up
  private frameCount: number = 0;
  private lastTime: number = 0;
  private shakeTime: number = 0;
  private slowMoTime: number = 0;

  constructor(canvas: HTMLCanvasElement, onStateChange: (state: GameState) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not get canvas context');
    this.ctx = context;
    this.onStateChange = onStateChange;

    this.state = {
      score: 0,
      highScore: parseInt(localStorage.getItem('highScore') || '0'),
      multiplier: 1,
      isGameOver: false,
      isPlaying: false,
      distance: 0,
    };

    this.resize();
    this.reset();
  }

  public resize() {
    const parent = this.canvas.parentElement;
    if (parent) {
      this.width = parent.clientWidth;
      this.height = parent.clientHeight;
      this.canvas.width = this.width;
      this.canvas.height = this.height;
    }
  }

  public reset() {
    this.player.y = this.height / 2;
    this.player.vy = 0;
    this.player.rotation = 0;
    this.player.targetRotation = 0;
    this.obstacles = [];
    this.particles = [];
    this.speed = 2.5;
    this.gravityDir = 1;
    this.frameCount = 0;
    this.shakeTime = 0;
    this.slowMoTime = 0;
    
    this.state = {
      ...this.state,
      score: 0,
      multiplier: 1,
      isGameOver: false,
      isPlaying: false,
      distance: 0,
    };
    this.onStateChange(this.state);
  }

  public start() {
    this.state.isPlaying = true;
    this.onStateChange(this.state);
  }

  public tap() {
    if (!this.state.isPlaying) {
      if (this.state.isGameOver) {
        this.reset();
        this.start();
      } else {
        this.start();
      }
      return;
    }

    // Flip gravity
    this.gravityDir *= -1;
    this.player.targetRotation += Math.PI;
    
    // Add feedback particles
    this.createBurst(this.player.x, this.player.y, this.player.color, 5);
  }

  private createBurst(x: number, y: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 10,
        vy: (Math.random() - 0.5) * 10,
        life: 1.0,
        color,
        size: Math.random() * 4 + 2,
      });
    }
  }

  private update(deltaTime: number) {
    if (!this.state.isPlaying || this.state.isGameOver) return;

    // Adjust delta for slow motion
    const adjustedDelta = this.slowMoTime > 0 ? deltaTime * 0.3 : deltaTime;
    if (this.slowMoTime > 0) this.slowMoTime -= deltaTime;

    this.frameCount++;
    this.state.distance += this.speed * adjustedDelta;

    // Player physics
    this.player.vy += this.player.gravity * this.gravityDir * adjustedDelta;
    this.player.y += this.player.vy * adjustedDelta;
    
    // Smooth rotation
    this.player.rotation += (this.player.targetRotation - this.player.rotation) * 0.15;

    // Bounds check
    if (this.player.y < 0 || this.player.y > this.height) {
      this.gameOver();
    }

    // Obstacle generation
    if (this.frameCount % Math.max(30, Math.floor(100 - this.speed * 4)) === 0) {
      this.spawnObstacle();
    }

    // Update obstacles
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.x -= this.speed * adjustedDelta;

      // Score detection
      if (!obs.scored && obs.x < this.player.x) {
        obs.scored = true;
        this.state.score += 1 * this.state.multiplier;
        this.speed = Math.min(this.maxSpeed, 2.5 + this.state.score / 50);
        this.onStateChange({...this.state});
      }

      // Collision detection
      if (this.checkCollision(this.player, obs)) {
        this.gameOver();
      }

      // Removal
      if (obs.x < -100) {
        this.obstacles.splice(i, 1);
      }
    }

    // Near miss detection (for slow mo)
    if (this.slowMoTime <= 0) {
      for (const obs of this.obstacles) {
        const dist = Math.sqrt(Math.pow(this.player.x - obs.x, 2) + Math.pow(this.player.y - obs.y, 2));
        if (dist < 80 && !this.checkCollision(this.player, obs)) {
          // Intense near miss
          // this.slowMoTime = 0.5; // Optional: triggers too often?
        }
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * adjustedDelta;
      p.y += p.vy * adjustedDelta;
      p.life -= 0.02 * adjustedDelta;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  private spawnObstacle() {
    const type = Math.random() > 0.8 ? 'block' : 'spike';
    const gap = 150 + Math.random() * 50;
    const h = 40 + Math.random() * 100;
    
    // Top or bottom
    const isTop = Math.random() > 0.5;
    const y = isTop ? 0 : this.height - h;

    this.obstacles.push({
      x: this.width + 50,
      y,
      width: 40,
      height: h,
      color: '#ff00ff',
      type: 'spike',
      scored: false,
    });
  }

  private checkCollision(player: any, obs: Obstacle): boolean {
    const px = player.x - player.size / 2;
    const py = player.y - player.size / 2;
    return (
      px < obs.x + obs.width &&
      px + player.size > obs.x &&
      py < obs.y + obs.height &&
      py + player.size > obs.y
    );
  }

  private gameOver() {
    if (this.state.isGameOver) return;
    
    this.state.isGameOver = true;
    this.state.isPlaying = false;
    this.shakeTime = 15;
    
    // Explosion particles
    this.createBurst(this.player.x, this.player.y, this.player.color, 20);
    this.createBurst(this.player.x, this.player.y, '#ffffff', 10);

    if (this.state.score > this.state.highScore) {
      this.state.highScore = this.state.score;
      localStorage.setItem('highScore', this.state.highScore.toString());
    }

    this.onStateChange(this.state);
  }

  private draw() {
    this.ctx.clearRect(0, 0, this.width, this.height);

    // Screen shake
    if (this.shakeTime > 0) {
      const dx = (Math.random() - 0.5) * this.shakeTime;
      const dy = (Math.random() - 0.5) * this.shakeTime;
      this.ctx.translate(dx, dy);
      this.shakeTime--;
    }

    // Grid background
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    this.ctx.lineWidth = 1;
    const gridSize = 50;
    const offsetX = -(this.state.distance % gridSize);
    for (let x = offsetX; x < this.width; x += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, this.height);
      this.ctx.stroke();
    }
    for (let y = 0; y < this.height; y += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(this.width, y);
      this.ctx.stroke();
    }

    // Particles
    this.particles.forEach(p => {
      this.ctx.globalAlpha = p.life;
      this.ctx.fillStyle = p.color;
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      this.ctx.fill();
    });
    this.ctx.globalAlpha = 1;

    // Obstacles
    this.obstacles.forEach(obs => {
      this.ctx.save();
      this.ctx.shadowBlur = 15;
      this.ctx.shadowColor = obs.color;
      this.ctx.fillStyle = obs.color;
      
      // Draw spike shape
      if (obs.type === 'spike') {
        this.ctx.beginPath();
        if (obs.y === 0) { // Top spike
          this.ctx.moveTo(obs.x, 0);
          this.ctx.lineTo(obs.x + obs.width, 0);
          this.ctx.lineTo(obs.x + obs.width / 2, obs.height);
        } else { // Bottom spike
          this.ctx.moveTo(obs.x, this.height);
          this.ctx.lineTo(obs.x + obs.width, this.height);
          this.ctx.lineTo(obs.x + obs.width / 2, obs.y);
        }
        this.ctx.closePath();
        this.ctx.fill();
      } else {
        this.ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
      }
      this.ctx.restore();
    });

    // Player
    if (!this.state.isGameOver) {
      this.ctx.save();
      this.ctx.translate(this.player.x, this.player.y);
      this.ctx.rotate(this.player.rotation);
      
      // Neon Glow
      this.ctx.shadowBlur = 20;
      this.ctx.shadowColor = this.player.color;
      this.ctx.fillStyle = this.player.color;
      
      const s = this.player.size;
      
      if (this.player.shape === 'square') {
        this.ctx.fillRect(-s / 2, -s / 2, s, s);
        this.ctx.fillStyle = '#fff';
        this.ctx.fillRect(-s / 4, -s / 4, s / 2, s / 2);
      } else if (this.player.shape === 'circle') {
        this.ctx.beginPath();
        this.ctx.arc(0, 0, s / 2, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.fillStyle = '#fff';
        this.ctx.beginPath();
        this.ctx.arc(0, 0, s / 4, 0, Math.PI * 2);
        this.ctx.fill();
      } else if (this.player.shape === 'triangle') {
        this.ctx.beginPath();
        this.ctx.moveTo(0, -s / 2);
        this.ctx.lineTo(s / 2, s / 2);
        this.ctx.lineTo(-s / 2, s / 2);
        this.ctx.closePath();
        this.ctx.fill();
        this.ctx.fillStyle = '#fff';
        this.ctx.beginPath();
        this.ctx.moveTo(0, -s / 4);
        this.ctx.lineTo(s / 4, s / 4);
        this.ctx.lineTo(-s / 4, s / 4);
        this.ctx.closePath();
        this.ctx.fill();
      } else if (this.player.shape === 'star') {
        this.drawStar(0, 0, 5, s / 2, s / 4);
        this.ctx.fill();
        this.ctx.fillStyle = '#fff';
        this.drawStar(0, 0, 5, s / 4, s / 8);
        this.ctx.fill();
      }
      
      this.ctx.restore();
    }

    if (this.shakeTime > 0) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  private drawStar(cx: number, cy: number, spikes: number, outerRadius: number, innerRadius: number) {
    let rot = Math.PI / 2 * 3;
    let x = cx;
    let y = cy;
    const step = Math.PI / spikes;

    this.ctx.beginPath();
    this.ctx.moveTo(cx, cy - outerRadius);
    for (let i = 0; i < spikes; i++) {
        x = cx + Math.cos(rot) * outerRadius;
        y = cy + Math.sin(rot) * outerRadius;
        this.ctx.lineTo(x, y);
        rot += step;

        x = cx + Math.cos(rot) * innerRadius;
        y = cy + Math.sin(rot) * innerRadius;
        this.ctx.lineTo(x, y);
        rot += step;
    }
    this.ctx.lineTo(cx, cy - outerRadius);
    this.ctx.closePath();
  }

  public loop(timestamp: number) {
    if (!this.lastTime) this.lastTime = timestamp;
    const deltaTime = (timestamp - this.lastTime) / 16.67; // Normalize to 60fps
    this.lastTime = timestamp;

    this.update(deltaTime);
    this.draw();

    requestAnimationFrame(this.loop.bind(this));
  }
}
