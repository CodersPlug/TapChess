// =============================================================
//  Tap Chess — v1.0
//  Pop-It de reacción sobre tablero 8×8. Solo tocá las casillas que brillan.
// =============================================================

const GW = 1024;
const GH = 576;
const VERSION = '1.1';
const GAME_ID = 'tapChess';
const PLAY_STORAGE_KEY = 'phaserlab_daily_plays';
const MAX_PLAYS_PER_DAY = 5;
const HINT_IDLE_MS = 3000;

const BOARD_SIZE = 8;
const HUD_H = 58;
const BOARD_TOP = HUD_H + 10;
const BOARD_PX = Math.min(GW - 40, GH - BOARD_TOP - 20);
const BOARD_LEFT = (GW - BOARD_PX) / 2;
const CELL_PX = BOARD_PX / BOARD_SIZE;

const C = {
  light: 0xe8e0f0,
  dark:  0x7b6a9e,
  lit:   0xffd700,
  litHot:0xffee66,
  frame: 0xffd700,
  bg1:   0x2d1b4e,
  bg2:   0x4a2f7a,
  pink:  0xff6eb4,
};

// 3 niveles: fácil / medio / difícil (como Star Sprint)
const LEVELS = [
  {
    num: 1, color: 0x44c767, colorDark: 0x2a8f45,
    mode: 'single',   // 1 casilla a la vez
    goal: 10,         // 10 taps correctos
    spawnDelay: 450,
  },
  {
    num: 2, color: 0xf5a623, colorDark: 0xc77d0a,
    mode: 'multi',    // varias casillas a la vez
    goal: 8,          // 8 oleadas limpias
    countMin: 2, countMax: 3,
    spawnDelay: 350,
  },
  {
    num: 3, color: 0xe8553c, colorDark: 0xb33a26,
    mode: 'sequence', // recordar el orden
    goal: 5,          // 5 secuencias
    seqStart: 3,      // largo inicial
    seqMax: 5,
    showMs: 520,
    gapMs: 180,
  },
];

// ── SFX ──────────────────────────────────────────────────────
const SFX = (() => {
  let ctx = null;
  const get = () => { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); return ctx; };
  const tone = (f, fe, type, dur, vol) => {
    try {
      const c = get(), o = c.createOscillator(), g = c.createGain();
      o.connect(g); g.connect(c.destination);
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, c.currentTime);
      if (fe) o.frequency.exponentialRampToValueAtTime(fe, c.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.22, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
      o.start(c.currentTime); o.stop(c.currentTime + dur + 0.01);
    } catch (_) {}
  };
  return {
    pop:     () => { tone(660, 990, 'sine', 0.07, 0.22); setTimeout(() => tone(880, 1320, 'sine', 0.09, 0.16), 50); },
    miss:    () => tone(160, 110, 'square', 0.09, 0.1),
    show:    (i) => tone(440 + i * 80, null, 'triangle', 0.12, 0.16),
    win:     () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, f, 'sine', 0.18, 0.28), i * 110)); },
    tap:     () => tone(520, 700, 'sine', 0.05, 0.12),
    hint:    () => tone(880, 1100, 'sine', 0.06, 0.1),
  };
})();

// ── Daily play limit ─────────────────────────────────────────
const DailyPlays = {
  today() { return new Date().toISOString().slice(0, 10); },
  load() {
    const empty = { date: this.today(), count: 0, versions: {} };
    try {
      const raw = localStorage.getItem(PLAY_STORAGE_KEY);
      if (!raw) return empty;
      const data = JSON.parse(raw);
      if (!data.versions) data.versions = {};
      let dirty = false;
      if (data.date !== this.today()) { data.date = this.today(); data.count = 0; dirty = true; }
      if (data.versions[GAME_ID] !== VERSION) { data.count = 0; data.versions[GAME_ID] = VERSION; dirty = true; }
      if (dirty) this.persist(data);
      return data;
    } catch (_) { return empty; }
  },
  persist(data) {
    if (!data.versions) data.versions = {};
    data.versions[GAME_ID] = VERSION;
    localStorage.setItem(PLAY_STORAGE_KEY, JSON.stringify(data));
  },
  remaining() { return Math.max(0, MAX_PLAYS_PER_DAY - this.load().count); },
  canPlay() { return this.remaining() > 0; },
  record() { const d = this.load(); d.count++; this.persist(d); },
  reset() { localStorage.removeItem(PLAY_STORAGE_KEY); },
};

function tryStartLevel(scene, levelIndex, stop = []) {
  if (!DailyPlays.canPlay()) {
    stop.forEach(k => scene.scene.stop(k));
    scene.scene.start('DailyLimitScene');
    return;
  }
  DailyPlays.record();
  stop.forEach(k => scene.scene.stop(k));
  scene.scene.start('GameScene', { levelIndex });
}

// ── Board helpers ────────────────────────────────────────────
function cellCenter(col, row) {
  return { x: BOARD_LEFT + (col + 0.5) * CELL_PX, y: BOARD_TOP + (row + 0.5) * CELL_PX };
}
function colRowFromPoint(x, y) {
  const col = Math.floor((x - BOARD_LEFT) / CELL_PX);
  const row = Math.floor((y - BOARD_TOP) / CELL_PX);
  if (col < 0 || col >= BOARD_SIZE || row < 0 || row >= BOARD_SIZE) return null;
  return { col, row };
}
function key(col, row) { return col + ',' + row; }
function randomEmptyCell(occupied) {
  const empties = [];
  for (let r = 0; r < BOARD_SIZE; r++)
    for (let c = 0; c < BOARD_SIZE; c++)
      if (!occupied.has(key(c, r))) empties.push({ col: c, row: r });
  if (!empties.length) return null;
  return Phaser.Utils.Array.GetRandom(empties);
}

function addBg(scene) {
  scene.add.rectangle(GW / 2, GH / 2, GW, GH, C.bg1).setDepth(-100);
  scene.add.rectangle(GW / 2, GH * 0.3, GW, GH * 0.55, C.bg2, 0.55).setDepth(-100);
}

function buildPlayButton(scene, x, y, radius, onTap) {
  const glow = scene.add.circle(x, y, radius + 16, C.pink, 0.25);
  scene.tweens.add({ targets: glow, scale: 1.18, alpha: 0.1, duration: 700, yoyo: true, repeat: -1 });
  scene.add.ellipse(x, y + radius * 0.55, radius * 1.6, radius * 0.35, 0x000000, 0.15);
  const btn = scene.add.circle(x, y, radius, C.pink).setInteractive({ useHandCursor: true });
  scene.add.circle(x, y - radius * 0.22, radius * 0.72, 0xffb3e0, 0.45);
  scene.add.text(x, y + 3, '▶', { fontSize: Math.floor(radius * 0.75) + 'px', color: '#ffffff' }).setOrigin(0.5);
  scene.tweens.add({ targets: btn, scale: 1.08, duration: 550, yoyo: true, repeat: -1 });
  btn.on('pointerdown', onTap);
  return btn;
}

function versionLabelWithReset(scene, onReset) {
  const vl = scene.add.text(8, GH - 6, 'v' + VERSION, {
    fontSize: '13px', fontFamily: 'monospace', color: '#ffffff55',
  }).setOrigin(0, 1).setInteractive();
  let hold = null;
  vl.on('pointerdown', () => { hold = scene.time.delayedCall(3000, onReset); });
  const cancel = () => { if (hold) { hold.remove(); hold = null; } };
  vl.on('pointerup', cancel); vl.on('pointerout', cancel);
  return vl;
}

// ── MENU ─────────────────────────────────────────────────────
class MenuScene extends Phaser.Scene {
  constructor() { super('MenuScene'); }
  create() {
    addBg(this);

    this.add.text(GW / 2, 48, 'Tap Chess', {
      fontSize: '44px', fontFamily: 'Arial Black, sans-serif',
      color: '#ffd700', stroke: '#ff6eb4', strokeThickness: 8,
    }).setOrigin(0.5);

    // Avatar badge (shared KidAvatar)
    if (typeof KidAvatar !== 'undefined') {
      const badge = this.add.circle(GW - 56, 56, 36, 0xffffff, 0.2)
        .setStrokeStyle(3, 0xffd700, 0.8);
      const ag = this.add.graphics().setDepth(20);
      KidAvatar.drawHead(ag, GW - 56, 56, 28, KidAvatar.load());
    }

    // Mini how-to: dark square → glowing square → tap
    const demoY = GH / 2 - 20;
    const sq = 70;
    const xs = [GW / 2 - sq - 20, GW / 2, GW / 2 + sq + 20];
    const fills = [C.dark, C.lit, C.dark];
    const icons = ['', '✨', '👆'];
    const caps = ['Casilla', '¡Brilla!', '¡Tocá!'];

    this.add.rectangle(GW / 2, demoY, sq * 3 + 80, sq + 58, 0x000000, 0.25)
      .setStrokeStyle(2, 0xffffff, 0.2);

    xs.forEach((x, i) => {
      this.add.rectangle(x, demoY, sq, sq, fills[i]).setStrokeStyle(3, i === 1 ? 0xcc9900 : 0xffffff44, 1);
      if (icons[i]) this.add.text(x, demoY, icons[i], { fontSize: '32px' }).setOrigin(0.5);
      this.add.text(x, demoY + sq / 2 + 14, caps[i], {
        fontSize: '12px', fontFamily: 'Arial Black', color: '#ffffff',
        stroke: '#000000', strokeThickness: 2,
      }).setOrigin(0.5);
      if (i < 2) {
        this.add.text(x + sq / 2 + 10, demoY, '→', {
          fontSize: '24px', color: '#ffd700', stroke: '#000000', strokeThickness: 3,
        }).setOrigin(0.5);
      }
    });

    this.add.text(GW / 2, GH / 2 + 100, '♟  tocá lo que brilla  ♟', {
      fontSize: '20px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 4,
    }).setOrigin(0.5);

    const rem = DailyPlays.remaining();
    const sx = GW / 2 - (MAX_PLAYS_PER_DAY - 1) * 22;
    for (let i = 0; i < MAX_PLAYS_PER_DAY; i++) {
      this.add.text(sx + i * 44, GH - 52, i < rem ? '⭐' : '☆', {
        fontSize: '28px', color: i < rem ? '#ffd700' : '#ffffff44',
      }).setOrigin(0.5);
    }

    buildPlayButton(this, GW / 2, GH - 80, 52, () => {
      if (!DailyPlays.canPlay()) { this.scene.start('DailyLimitScene'); return; }
      this.scene.start('LevelSelectScene');
    });

    versionLabelWithReset(this, () => { DailyPlays.reset(); this.scene.restart(); });
  }
}

// ── LEVEL SELECT ─────────────────────────────────────────────
class LevelSelectScene extends Phaser.Scene {
  constructor() { super('LevelSelectScene'); }
  create() {
    addBg(this);

    this.add.text(GW / 2, 56, '✨ ¡Tocá las luces!', {
      fontSize: '34px', fontFamily: 'Arial Black, sans-serif',
      color: '#ffd700', stroke: '#4a2f7a', strokeThickness: 7,
    }).setOrigin(0.5);

    this.add.text(GW / 2, 100, 'Elegí un nivel', {
      fontSize: '18px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 3,
    }).setOrigin(0.5);

    const cy = GH / 2 + 10;
    const spacing = 150;
    const x0 = GW / 2 - spacing;

    LEVELS.forEach((lvl, idx) => {
      const cx = x0 + idx * spacing;
      const glow = this.add.circle(cx, cy, 68, lvl.color, 0.25);
      this.tweens.add({ targets: glow, scale: 1.12, alpha: 0.1, duration: 700, yoyo: true, repeat: -1 });
      const circle = this.add.circle(cx, cy, 56, lvl.color).setInteractive({ useHandCursor: true });
      circle.setStrokeStyle(5, lvl.colorDark, 1);
      this.add.circle(cx, cy - 14, 40, 0xffffff, 0.25);
      this.add.text(cx, cy + 2, String(lvl.num), {
        fontSize: '42px', fontFamily: 'Arial Black', color: '#ffffff', stroke: '#00000044', strokeThickness: 4,
      }).setOrigin(0.5);
      this.tweens.add({ targets: circle, scale: 1.06, duration: 550 + idx * 40, yoyo: true, repeat: -1 });
      circle.on('pointerdown', () => {
        SFX.tap();
        tryStartLevel(this, idx, ['LevelSelectScene']);
      });
    });

    const home = this.add.circle(56, 56, 34, 0xffffff, 0.55).setInteractive({ useHandCursor: true })
      .setStrokeStyle(2, 0xffd700, 0.5);
    this.add.text(56, 56, '🏠', { fontSize: '28px' }).setOrigin(0.5);
    home.on('pointerdown', () => this.scene.start('MenuScene'));

    versionLabelWithReset(this, () => { DailyPlays.reset(); this.scene.start('MenuScene'); });
  }
}

// ── GAME ─────────────────────────────────────────────────────
class GameScene extends Phaser.Scene {
  constructor() { super('GameScene'); }

  create(data) {
    addBg(this);
    this.levelIndex = data.levelIndex;
    this.level = LEVELS[this.levelIndex];
    this.score = 0;
    this.isOver = false;
    this.isBusy = false;          // showing a sequence / between rounds
    this.lit = new Map();         // key -> {col,row,gfx,tween}
    this.seq = [];                // sequence cells for mode 'sequence'
    this.seqIdx = 0;              // next expected index
    this.idleTimer = null;
    this.hintTweens = [];

    this._buildBoard();
    this._buildHUD();

    this.input.on('pointerdown', (p) => this._onTap(p.x, p.y));

    this.hintText = this.add.text(GW / 2, BOARD_TOP + BOARD_PX + 14, '👆 ¡Tocá lo que brilla!', {
      fontSize: '18px', fontFamily: 'Arial Black, sans-serif',
      color: '#ffd700', stroke: '#000000', strokeThickness: 4,
    }).setOrigin(0.5).setDepth(50);
    this.tweens.add({ targets: this.hintText, alpha: { from: 0.5, to: 1 }, duration: 400, yoyo: true, repeat: -1 });
    this.time.delayedCall(3200, () => {
      if (this.hintText) this.tweens.add({
        targets: this.hintText, alpha: 0, duration: 500,
        onComplete: () => { if (this.hintText) { this.hintText.destroy(); this.hintText = null; } },
      });
    });

    this.time.delayedCall(500, () => this._startRound());
  }

  _buildBoard() {
    const g = this.add.graphics().setDepth(1);
    g.lineStyle(5, C.frame, 0.9);
    g.strokeRoundedRect(BOARD_LEFT - 6, BOARD_TOP - 6, BOARD_PX + 12, BOARD_PX + 12, 12);

    this.cellRects = [];
    for (let row = 0; row < BOARD_SIZE; row++) {
      for (let col = 0; col < BOARD_SIZE; col++) {
        const light = (col + row) % 2 === 0;
        const { x, y } = cellCenter(col, row);
        const r = this.add.rectangle(x, y, CELL_PX - 1, CELL_PX - 1, light ? C.light : C.dark).setDepth(2);
        this.cellRects.push(r);
      }
    }
  }

  _buildHUD() {
    this.add.text(20, HUD_H / 2, '✨', { fontSize: '28px' }).setOrigin(0, 0.5).setDepth(30);
    this.scoreText = this.add.text(54, HUD_H / 2, '0', {
      fontSize: '32px', fontFamily: 'Arial Black', color: '#ffd700',
      stroke: '#4a2f7a', strokeThickness: 4,
    }).setOrigin(0, 0.5).setDepth(30);

    this.add.text(GW / 2, HUD_H / 2, `Nivel ${this.level.num}`, {
      fontSize: '20px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(30);

    // Progress dots
    this.dots = [];
    const n = this.level.goal;
    const spacing = Math.min(22, 280 / n);
    const x0 = GW - 50 - n * spacing;
    for (let i = 0; i < n; i++) {
      const d = this.add.circle(x0 + i * spacing, HUD_H / 2, 7, C.lit, 0.2)
        .setStrokeStyle(2, C.lit, 0.7).setDepth(30);
      this.dots.push(d);
    }

    const home = this.add.circle(GW - 28, HUD_H / 2, 22, 0xffffff, 0.55)
      .setInteractive({ useHandCursor: true }).setStrokeStyle(2, 0xffd700, 0.45).setDepth(30);
    this.add.text(GW - 28, HUD_H / 2, '🏠', { fontSize: '18px' }).setOrigin(0.5).setDepth(31);
    home.on('pointerdown', () => this.scene.start('LevelSelectScene'));
  }

  _updateProgress() {
    this.scoreText.setText(String(this.score));
    this.dots.forEach((d, i) => {
      if (i < this.score) { d.setFillStyle(C.lit, 1); d.setStrokeStyle(2, 0xcc9900, 1); }
    });
    this.tweens.add({ targets: this.scoreText, scaleX: 1.3, scaleY: 1.3, duration: 90, yoyo: true });
  }

  // ── Round control ──────────────────────────────────────────
  _startRound() {
    if (this.isOver) return;
    this._clearLit();
    this._clearHints();

    if (this.level.mode === 'single') this._spawnSingle();
    else if (this.level.mode === 'multi') this._spawnMulti();
    else this._startSequence();
  }

  _spawnSingle() {
    const cell = randomEmptyCell(new Set());
    if (!cell) return;
    this._lightCell(cell.col, cell.row);
    this._armIdleHint();
  }

  _spawnMulti() {
    const n = Phaser.Math.Between(this.level.countMin, this.level.countMax);
    const occupied = new Set();
    for (let i = 0; i < n; i++) {
      const cell = randomEmptyCell(occupied);
      if (!cell) break;
      occupied.add(key(cell.col, cell.row));
      this._lightCell(cell.col, cell.row);
    }
    this._armIdleHint();
  }

  _startSequence() {
    this.isBusy = true;
    this.seqIdx = 0;
    const len = Math.min(this.level.seqMax, this.level.seqStart + Math.floor(this.score / 2));
    this.seq = [];
    const occupied = new Set();
    for (let i = 0; i < len; i++) {
      const cell = randomEmptyCell(occupied);
      if (!cell) break;
      // allow reuse across sequence steps? better unique for clarity
      occupied.add(key(cell.col, cell.row));
      this.seq.push(cell);
    }

    // Show sequence one by one, then enable input
    let i = 0;
    const showNext = () => {
      if (this.isOver) return;
      if (i >= this.seq.length) {
        this.time.delayedCall(280, () => {
          this.isBusy = false;
          // light all expected? No — for Simon, cells are dark until player taps.
          // Instead mark them as "waiting" invisibly; first tap must be seq[0].
          // Visual aid: briefly pulse the whole board edge? Keep clean — player remembers.
          this._armIdleHint();
        });
        return;
      }
      const cell = this.seq[i];
      SFX.show(i);
      this._flashCell(cell.col, cell.row, this.level.showMs, () => {
        i++;
        this.time.delayedCall(this.level.gapMs, showNext);
      });
    };
    showNext();
  }

  _lightCell(col, row) {
    const k = key(col, row);
    if (this.lit.has(k)) return;
    const { x, y } = cellCenter(col, row);
    const gfx = this.add.rectangle(x, y, CELL_PX - 4, CELL_PX - 4, C.lit, 0.92)
      .setStrokeStyle(4, 0xcc9900, 1).setDepth(10);
    const spark = this.add.text(x, y, '✨', { fontSize: Math.floor(CELL_PX * 0.45) + 'px' })
      .setOrigin(0.5).setDepth(11);
    const tw = this.tweens.add({
      targets: [gfx, spark],
      scale: { from: 0.92, to: 1.06 },
      alpha: { from: 0.85, to: 1 },
      duration: 420,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.inOut',
    });
    this.lit.set(k, { col, row, gfx, spark, tw });
  }

  _flashCell(col, row, ms, onDone) {
    const { x, y } = cellCenter(col, row);
    const gfx = this.add.rectangle(x, y, CELL_PX - 4, CELL_PX - 4, C.lit, 0.95)
      .setStrokeStyle(4, 0xcc9900, 1).setDepth(12);
    const spark = this.add.text(x, y, '✨', { fontSize: Math.floor(CELL_PX * 0.45) + 'px' })
      .setOrigin(0.5).setDepth(13);
    this.tweens.add({
      targets: [gfx, spark],
      scale: { from: 0.7, to: 1.1 },
      duration: ms * 0.45,
      yoyo: true,
      onComplete: () => {
        gfx.destroy(); spark.destroy();
        if (onDone) onDone();
      },
    });
  }

  _clearLit() {
    this.lit.forEach(o => {
      if (o.tw) o.tw.stop();
      if (o.gfx) o.gfx.destroy();
      if (o.spark) o.spark.destroy();
    });
    this.lit.clear();
  }

  // ── Idle hint ──────────────────────────────────────────────
  _armIdleHint() {
    if (this.idleTimer) { this.idleTimer.remove(); this.idleTimer = null; }
    this.idleTimer = this.time.delayedCall(HINT_IDLE_MS, () => this._showHint());
  }

  _clearHints() {
    this.hintTweens.forEach(t => t.stop());
    this.hintTweens = [];
    if (this._hintMarkers) {
      this._hintMarkers.forEach(o => o.destroy());
      this._hintMarkers = [];
    }
  }

  _showHint() {
    if (this.isOver || this.isBusy) { this._armIdleHint(); return; }
    this._clearHints();
    SFX.hint();
    this._hintMarkers = [];

    if (this.level.mode === 'sequence') {
      // Pulse + arrow on the next expected cell
      if (this.seqIdx < this.seq.length) {
        const cell = this.seq[this.seqIdx];
        const { x, y } = cellCenter(cell.col, cell.row);
        const ring = this.add.circle(x, y, CELL_PX * 0.42, 0x00e5ff, 0)
          .setStrokeStyle(5, 0x00e5ff, 1).setDepth(14);
        const arrow = this.add.text(x, y - CELL_PX * 0.7, '⬇️', {
          fontSize: Math.floor(CELL_PX * 0.4) + 'px',
        }).setOrigin(0.5).setDepth(15);
        this.hintTweens.push(
          this.tweens.add({ targets: ring, scale: { from: 0.85, to: 1.2 }, alpha: { from: 0.95, to: 0.3 }, duration: 450, yoyo: true, repeat: -1 }),
          this.tweens.add({ targets: arrow, y: y - CELL_PX * 0.48, duration: 400, yoyo: true, repeat: -1 }),
        );
        this._hintMarkers.push(ring, arrow);
      }
    } else {
      // Pulse harder on every currently lit cell
      this.lit.forEach(o => {
        const { x, y } = cellCenter(o.col, o.row);
        const ring = this.add.circle(x, y, CELL_PX * 0.42, 0x00e5ff, 0)
          .setStrokeStyle(5, 0x00e5ff, 1).setDepth(14);
        const hand = this.add.text(x, y - CELL_PX * 0.7, '👆', {
          fontSize: Math.floor(CELL_PX * 0.4) + 'px',
        }).setOrigin(0.5).setDepth(15);
        this.hintTweens.push(
          this.tweens.add({ targets: ring, scale: { from: 0.85, to: 1.2 }, alpha: { from: 0.95, to: 0.3 }, duration: 450, yoyo: true, repeat: -1 }),
          this.tweens.add({ targets: hand, y: y - CELL_PX * 0.48, duration: 400, yoyo: true, repeat: -1 }),
        );
        this._hintMarkers.push(ring, hand);
      });
    }
    this._armIdleHint();
  }

  // ── Input ──────────────────────────────────────────────────
  _onTap(x, y) {
    if (this.isOver || this.isBusy) return;
    this._clearHints();
    this._armIdleHint();

    const cell = colRowFromPoint(x, y);
    if (!cell) return;

    if (this.level.mode === 'sequence') {
      this._onSeqTap(cell);
      return;
    }

    const k = key(cell.col, cell.row);
    if (!this.lit.has(k)) {
      SFX.miss();
      // soft wiggle on a nearby lit cell if any
      const first = this.lit.values().next().value;
      if (first && first.gfx) {
        this.tweens.add({ targets: first.gfx, x: first.gfx.x + 5, duration: 45, yoyo: true, repeat: 3 });
      }
      return;
    }

    this._popCell(k);

    if (this.level.mode === 'single') {
      this.score++;
      this._updateProgress();
      if (this.score >= this.level.goal) { this._win(); return; }
      this.time.delayedCall(this.level.spawnDelay, () => this._startRound());
    } else {
      // multi: when all lit cleared, count as one wave
      if (this.lit.size === 0) {
        this.score++;
        this._updateProgress();
        if (this.score >= this.level.goal) { this._win(); return; }
        this.time.delayedCall(this.level.spawnDelay, () => this._startRound());
      }
    }
  }

  _onSeqTap(cell) {
    const expected = this.seq[this.seqIdx];
    if (!expected || cell.col !== expected.col || cell.row !== expected.row) {
      SFX.miss();
      // flash wrong briefly, then replay the same sequence
      this._flashCell(cell.col, cell.row, 180);
      this.isBusy = true;
      this.time.delayedCall(500, () => {
        this.seqIdx = 0;
        this._replaySequence();
      });
      return;
    }

    SFX.pop();
    this._flashCell(cell.col, cell.row, 200);
    this.seqIdx++;

    if (this.seqIdx >= this.seq.length) {
      this.score++;
      this._updateProgress();
      if (this.score >= this.level.goal) { this._win(); return; }
      this.isBusy = true;
      this.time.delayedCall(500, () => this._startRound());
    }
  }

  _replaySequence() {
    if (this.isOver) return;
    let i = 0;
    const showNext = () => {
      if (this.isOver) return;
      if (i >= this.seq.length) {
        this.time.delayedCall(250, () => {
          this.isBusy = false;
          this._armIdleHint();
        });
        return;
      }
      const cell = this.seq[i];
      SFX.show(i);
      this._flashCell(cell.col, cell.row, this.level.showMs, () => {
        i++;
        this.time.delayedCall(this.level.gapMs, showNext);
      });
    };
    showNext();
  }

  _popCell(k) {
    const o = this.lit.get(k);
    if (!o) return;
    this.lit.delete(k);
    if (o.tw) o.tw.stop();
    SFX.pop();
    const { x, y } = cellCenter(o.col, o.row);
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6;
      const dot = this.add.circle(x, y, 5, C.lit, 1).setDepth(20);
      this.tweens.add({
        targets: dot,
        x: x + Math.cos(a) * 36, y: y + Math.sin(a) * 36,
        alpha: 0, scale: 0.3, duration: 320,
        onComplete: () => dot.destroy(),
      });
    }
    this.tweens.add({
      targets: [o.gfx, o.spark].filter(Boolean),
      scale: 0, alpha: 0, duration: 160,
      onComplete: () => { if (o.gfx) o.gfx.destroy(); if (o.spark) o.spark.destroy(); },
    });
  }

  _win() {
    if (this.isOver) return;
    this.isOver = true;
    if (this.idleTimer) { this.idleTimer.remove(); this.idleTimer = null; }
    this._clearHints();
    this._clearLit();
    SFX.win();
    this.time.delayedCall(450, () => this.scene.start('EndScene', { levelIndex: this.levelIndex }));
  }
}

// ── END ──────────────────────────────────────────────────────
class EndScene extends Phaser.Scene {
  constructor() { super('EndScene'); }
  create(data) {
    addBg(this);
    this.add.rectangle(GW / 2, GH / 2, GW, GH, 0x000000, 0.3);
    this._confetti();

    this.add.text(GW / 2, GH / 2 - 140, '✨', { fontSize: '72px' }).setOrigin(0.5);
    this.add.text(GW / 2, GH / 2 - 40, '¡Lo lograste!', {
      fontSize: '46px', fontFamily: 'Arial Black', color: '#ffd700',
      stroke: '#4a2f7a', strokeThickness: 8,
    }).setOrigin(0.5);

    const lvl = LEVELS[data.levelIndex];
    this.add.text(GW / 2, GH / 2 + 20, `Nivel ${lvl.num}`, {
      fontSize: '22px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 3,
    }).setOrigin(0.5);

    for (let i = 0; i < 3; i++)
      this.add.text(GW / 2 - 44 + i * 44, GH / 2 + 70, '⭐', { fontSize: '36px' }).setOrigin(0.5);

    const nextIdx = data.levelIndex + 1 < LEVELS.length ? data.levelIndex + 1 : null;
    const btnY = GH / 2 + 160;

    if (nextIdx !== null) {
      const next = this.add.circle(GW / 2 - 80, btnY, 52, LEVELS[nextIdx].color)
        .setInteractive({ useHandCursor: true }).setStrokeStyle(3, LEVELS[nextIdx].colorDark, 1);
      this.add.text(GW / 2 - 80, btnY, '➜', { fontSize: '34px', color: '#ffffff' }).setOrigin(0.5);
      next.on('pointerdown', () => tryStartLevel(this, nextIdx, ['EndScene']));

      const home = this.add.circle(GW / 2 + 80, btnY, 48, 0x7b6a9e)
        .setInteractive({ useHandCursor: true }).setStrokeStyle(2, 0xffffff, 0.4);
      this.add.text(GW / 2 + 80, btnY, '🏠', { fontSize: '28px' }).setOrigin(0.5);
      home.on('pointerdown', () => this.scene.start('LevelSelectScene'));
    } else {
      buildPlayButton(this, GW / 2 - 80, btnY, 48, () => tryStartLevel(this, data.levelIndex, ['EndScene']));
      const home = this.add.circle(GW / 2 + 80, btnY, 48, 0x7b6a9e)
        .setInteractive({ useHandCursor: true }).setStrokeStyle(2, 0xffffff, 0.4);
      this.add.text(GW / 2 + 80, btnY, '🏠', { fontSize: '28px' }).setOrigin(0.5);
      home.on('pointerdown', () => this.scene.start('LevelSelectScene'));
    }
  }

  _confetti() {
    const colors = [0xffd700, 0xff6eb4, 0xffffff, 0x7b6a9e, 0xffee88];
    for (let i = 0; i < 28; i++) {
      const p = this.add.circle(
        Phaser.Math.Between(40, GW - 40), -20,
        Phaser.Math.Between(4, 10), colors[i % colors.length], 0.9,
      );
      this.tweens.add({
        targets: p, y: GH + 30, angle: Phaser.Math.Between(-360, 360),
        duration: Phaser.Math.Between(2000, 4000), delay: Phaser.Math.Between(0, 1000),
        onComplete: () => p.destroy(),
      });
    }
  }
}

// ── DAILY LIMIT ──────────────────────────────────────────────
class DailyLimitScene extends Phaser.Scene {
  constructor() { super('DailyLimitScene'); }
  create() {
    addBg(this);
    this.add.rectangle(GW / 2, GH / 2, GW, GH, 0x000000, 0.4);
    const moon = this.add.text(GW / 2, GH / 2 - 100, '🌙', { fontSize: '96px' })
      .setOrigin(0.5).setInteractive();
    this.add.text(GW / 2, GH / 2 + 10, '¡Hasta mañana!', {
      fontSize: '44px', fontFamily: 'Arial Black', color: '#ffd700',
      stroke: '#4a2f7a', strokeThickness: 6,
    }).setOrigin(0.5);
    this.add.text(GW / 2, GH / 2 + 80, '😴', { fontSize: '48px' }).setOrigin(0.5);

    let hold = null;
    moon.on('pointerdown', () => {
      hold = this.time.delayedCall(3000, () => { DailyPlays.reset(); this.scene.start('MenuScene'); });
    });
    const cancel = () => { if (hold) { hold.remove(); hold = null; } };
    moon.on('pointerup', cancel); moon.on('pointerout', cancel);

    const home = this.add.circle(GW / 2, GH / 2 + 170, 52, C.pink).setInteractive({ useHandCursor: true });
    this.add.text(GW / 2, GH / 2 + 170, '⭐', { fontSize: '36px' }).setOrigin(0.5);
    home.on('pointerdown', () => this.scene.start('MenuScene'));

    this.add.text(8, GH - 6, 'v' + VERSION, {
      fontSize: '13px', fontFamily: 'monospace', color: '#ffffff44',
    }).setOrigin(0, 1);
  }
}

class BootScene extends Phaser.Scene {
  constructor() { super('BootScene'); }
  create() { this.scene.start('MenuScene'); }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#2d1b4e',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: GW, height: GH },
  scene: [BootScene, MenuScene, LevelSelectScene, GameScene, EndScene, DailyLimitScene],
  input: { activePointers: 1 },
});
