// =============================================================
//  Tap Chess — v2.1
//  Simon de saltos de caballo: cada casilla de la secuencia es un L legal.
// =============================================================

const GW = 1024;
const GH = 576;
const VERSION = '2.1';
const GAME_ID = 'tapChess';
const PLAY_STORAGE_KEY = 'phaserlab_daily_plays';
const MAX_PLAYS_PER_DAY = 5;
const HINT_IDLE_MS = 3500;

const BOARD_SIZE = 8;
const HUD_H = 58;
const BOARD_TOP = HUD_H + 10;
const BOARD_PX = Math.min(GW - 40, GH - BOARD_TOP - 20);
const BOARD_LEFT = (GW - BOARD_PX) / 2;
const CELL_PX = BOARD_PX / BOARD_SIZE;

// Classic Simon: start short, grow by 1 each success, win at WIN_LENGTH.
// Each step after the first is a legal knight jump from the previous cell.
const SEQ_START = 1;
const WIN_LENGTH = 8;
const SHOW_MS = 520;
const GAP_MS = 200;

const KNIGHT_DELTAS = [
  [1, 2], [1, -2], [-1, 2], [-1, -2],
  [2, 1], [2, -1], [-2, 1], [-2, -1],
];

const C = {
  light: 0xe8e0f0,
  dark:  0x7b6a9e,
  lit:   0xffd700,
  frame: 0xffd700,
  bg1:   0x2d1b4e,
  bg2:   0x4a2f7a,
  pink:  0xff6eb4,
};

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
    pop:  () => { tone(660, 990, 'sine', 0.07, 0.22); setTimeout(() => tone(880, 1320, 'sine', 0.09, 0.16), 50); },
    miss: () => tone(160, 110, 'square', 0.09, 0.1),
    show: (i) => tone(440 + (i % 8) * 70, null, 'triangle', 0.12, 0.16),
    win:  () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, f, 'sine', 0.18, 0.28), i * 110)); },
    tap:  () => tone(520, 700, 'sine', 0.05, 0.12),
    hint: () => tone(880, 1100, 'sine', 0.06, 0.1),
    grow: () => { tone(523, 784, 'sine', 0.12, 0.2); setTimeout(() => tone(784, 1046, 'sine', 0.14, 0.18), 90); },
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

function tryStartGame(scene, stop = []) {
  if (!DailyPlays.canPlay()) {
    stop.forEach(k => scene.scene.stop(k));
    scene.scene.start('DailyLimitScene');
    return;
  }
  DailyPlays.record();
  stop.forEach(k => scene.scene.stop(k));
  scene.scene.start('GameScene');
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
function onBoard(col, row) {
  return col >= 0 && col < BOARD_SIZE && row >= 0 && row < BOARD_SIZE;
}

function randomCell() {
  return {
    col: Phaser.Math.Between(0, BOARD_SIZE - 1),
    row: Phaser.Math.Between(0, BOARD_SIZE - 1),
  };
}

/** Legal knight landing squares from (col, row). */
function knightTargets(col, row) {
  const out = [];
  for (let i = 0; i < KNIGHT_DELTAS.length; i++) {
    const nc = col + KNIGHT_DELTAS[i][0];
    const nr = row + KNIGHT_DELTAS[i][1];
    if (onBoard(nc, nr)) out.push({ col: nc, row: nr });
  }
  return out;
}

/**
 * Next cell in the Simon path: a legal knight jump from `from`.
 * Prefers not reversing the last jump when other options exist (more variety).
 */
function nextKnightCell(from, prev) {
  let opts = knightTargets(from.col, from.row);
  if (!opts.length) return randomCell(); // unreachable on 8×8
  if (prev) {
    const forward = opts.filter(c => !(c.col === prev.col && c.row === prev.row));
    if (forward.length) opts = forward;
  }
  return opts[Phaser.Math.Between(0, opts.length - 1)];
}

/** Grow seq by one knight jump from its last cell. */
function extendKnightSeq(seq) {
  const last = seq[seq.length - 1];
  const prev = seq.length >= 2 ? seq[seq.length - 2] : null;
  seq.push(nextKnightCell(last, prev));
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

    if (typeof KidAvatar !== 'undefined') {
      this.add.circle(GW - 56, 56, 36, 0xffffff, 0.2).setStrokeStyle(3, 0xffd700, 0.8);
      const ag = this.add.graphics().setDepth(20);
      KidAvatar.drawHead(ag, GW - 56, 56, 28, KidAvatar.load());
    }

    // How-to: watch → remember → tap in order
    const demoY = GH / 2 - 10;
    const sq = 68;
    const xs = [GW / 2 - sq - 24, GW / 2, GW / 2 + sq + 24];
    const icons = ['👀', '✨✨', '👆'];
    const caps = ['Mirá', 'Orden', '¡Repetí!'];

    this.add.rectangle(GW / 2, demoY, sq * 3 + 90, sq + 58, 0x000000, 0.25)
      .setStrokeStyle(2, 0xffffff, 0.2);

    xs.forEach((x, i) => {
      this.add.rectangle(x, demoY, sq, sq, i === 1 ? C.lit : C.dark)
        .setStrokeStyle(3, i === 1 ? 0xcc9900 : 0xffffff44, 1);
      this.add.text(x, demoY, icons[i], { fontSize: '28px' }).setOrigin(0.5);
      this.add.text(x, demoY + sq / 2 + 14, caps[i], {
        fontSize: '12px', fontFamily: 'Arial Black', color: '#ffffff',
        stroke: '#000000', strokeThickness: 2,
      }).setOrigin(0.5);
      if (i < 2) {
        this.add.text(x + sq / 2 + 12, demoY, '→', {
          fontSize: '22px', color: '#ffd700', stroke: '#000000', strokeThickness: 3,
        }).setOrigin(0.5);
      }
    });

    this.add.text(GW / 2, GH / 2 + 105, '♞  Saltos de caballo · cada vez más largo  ♞', {
      fontSize: '18px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 4,
    }).setOrigin(0.5);

    const rem = DailyPlays.remaining();
    const sx = GW / 2 - (MAX_PLAYS_PER_DAY - 1) * 22;
    for (let i = 0; i < MAX_PLAYS_PER_DAY; i++) {
      this.add.text(sx + i * 44, GH - 52, i < rem ? '⭐' : '☆', {
        fontSize: '28px', color: i < rem ? '#ffd700' : '#ffffff44',
      }).setOrigin(0.5);
    }

    buildPlayButton(this, GW / 2, GH - 80, 52, () => tryStartGame(this));

    versionLabelWithReset(this, () => { DailyPlays.reset(); this.scene.restart(); });
  }
}

// ── GAME (single Simon run) ──────────────────────────────────
class GameScene extends Phaser.Scene {
  constructor() { super('GameScene'); }

  create() {
    addBg(this);
    this.isOver = false;
    this.isBusy = false;
    this.seq = [];
    this.seqIdx = 0;
    this.idleTimer = null;
    this.hintTweens = [];
    this._hintMarkers = [];

    this._buildBoard();
    this._buildHUD();

    this.input.on('pointerdown', (p) => this._onTap(p.x, p.y));

    this.hintText = this.add.text(GW / 2, BOARD_TOP + BOARD_PX + 14, '👀 Mirá… después tocá el mismo orden', {
      fontSize: '17px', fontFamily: 'Arial Black, sans-serif',
      color: '#ffd700', stroke: '#000000', strokeThickness: 4,
    }).setOrigin(0.5).setDepth(50);
    this.tweens.add({ targets: this.hintText, alpha: { from: 0.5, to: 1 }, duration: 400, yoyo: true, repeat: -1 });
    this.time.delayedCall(3500, () => {
      if (this.hintText) this.tweens.add({
        targets: this.hintText, alpha: 0, duration: 500,
        onComplete: () => { if (this.hintText) { this.hintText.destroy(); this.hintText = null; } },
      });
    });

    // Seed: random start, then knight jumps if SEQ_START > 1
    this.seq.push(randomCell());
    while (this.seq.length < SEQ_START) extendKnightSeq(this.seq);
    this._updateHUD();
    this.time.delayedCall(600, () => this._playSequence());
  }

  _buildBoard() {
    const g = this.add.graphics().setDepth(1);
    g.lineStyle(5, C.frame, 0.9);
    g.strokeRoundedRect(BOARD_LEFT - 6, BOARD_TOP - 6, BOARD_PX + 12, BOARD_PX + 12, 12);
    for (let row = 0; row < BOARD_SIZE; row++) {
      for (let col = 0; col < BOARD_SIZE; col++) {
        const light = (col + row) % 2 === 0;
        const { x, y } = cellCenter(col, row);
        this.add.rectangle(x, y, CELL_PX - 1, CELL_PX - 1, light ? C.light : C.dark).setDepth(2);
      }
    }
  }

  _buildHUD() {
    this.add.text(20, HUD_H / 2, '✨', { fontSize: '28px' }).setOrigin(0, 0.5).setDepth(30);
    this.lenText = this.add.text(54, HUD_H / 2, '1', {
      fontSize: '32px', fontFamily: 'Arial Black', color: '#ffd700',
      stroke: '#4a2f7a', strokeThickness: 4,
    }).setOrigin(0, 0.5).setDepth(30);
    this.add.text(GW / 2, HUD_H / 2, 'Simon', {
      fontSize: '20px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 3,
    }).setOrigin(0.5).setDepth(30);

    this.dots = [];
    const spacing = Math.min(22, 280 / WIN_LENGTH);
    const x0 = GW - 50 - WIN_LENGTH * spacing;
    for (let i = 0; i < WIN_LENGTH; i++) {
      const d = this.add.circle(x0 + i * spacing, HUD_H / 2, 7, C.lit, 0.2)
        .setStrokeStyle(2, C.lit, 0.7).setDepth(30);
      this.dots.push(d);
    }

    const home = this.add.circle(GW - 28, HUD_H / 2, 22, 0xffffff, 0.55)
      .setInteractive({ useHandCursor: true }).setStrokeStyle(2, 0xffd700, 0.45).setDepth(30);
    this.add.text(GW - 28, HUD_H / 2, '🏠', { fontSize: '18px' }).setOrigin(0.5).setDepth(31);
    home.on('pointerdown', () => this.scene.start('MenuScene'));
  }

  _updateHUD() {
    const len = this.seq.length;
    this.lenText.setText(String(len));
    // Fill dots for completed lengths (len-1 successes toward WIN_LENGTH)
    const filled = Math.min(WIN_LENGTH, Math.max(0, len - SEQ_START));
    this.dots.forEach((d, i) => {
      if (i < filled) { d.setFillStyle(C.lit, 1); d.setStrokeStyle(2, 0xcc9900, 1); }
      else { d.setFillStyle(C.lit, 0.2); d.setStrokeStyle(2, C.lit, 0.7); }
    });
    this.tweens.add({ targets: this.lenText, scaleX: 1.3, scaleY: 1.3, duration: 90, yoyo: true });
  }

  // Show speed eases slightly as sequence grows (still kid-friendly)
  _showMs() {
    return Math.max(320, SHOW_MS - (this.seq.length - 1) * 18);
  }
  _gapMs() {
    return Math.max(120, GAP_MS - (this.seq.length - 1) * 8);
  }

  _playSequence() {
    if (this.isOver) return;
    this.isBusy = true;
    this.seqIdx = 0;
    this._clearHints();
    let i = 0;
    const showNext = () => {
      if (this.isOver) return;
      if (i >= this.seq.length) {
        this.time.delayedCall(280, () => {
          this.isBusy = false;
          this._armIdleHint();
        });
        return;
      }
      const cell = this.seq[i];
      SFX.show(i);
      this._flashCell(cell.col, cell.row, this._showMs(), () => {
        i++;
        this.time.delayedCall(this._gapMs(), showNext);
      });
    };
    showNext();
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

  _armIdleHint() {
    if (this.idleTimer) { this.idleTimer.remove(); this.idleTimer = null; }
    this.idleTimer = this.time.delayedCall(HINT_IDLE_MS, () => this._showHint());
  }

  _clearHints() {
    this.hintTweens.forEach(t => t.stop());
    this.hintTweens = [];
    this._hintMarkers.forEach(o => o.destroy());
    this._hintMarkers = [];
  }

  _showHint() {
    if (this.isOver || this.isBusy) { this._armIdleHint(); return; }
    this._clearHints();
    if (this.seqIdx >= this.seq.length) return;
    SFX.hint();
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
    this._armIdleHint();
  }

  _onTap(x, y) {
    if (this.isOver || this.isBusy) return;
    this._clearHints();
    this._armIdleHint();

    const cell = colRowFromPoint(x, y);
    if (!cell) return;

    const expected = this.seq[this.seqIdx];
    if (!expected || cell.col !== expected.col || cell.row !== expected.row) {
      SFX.miss();
      this._flashCell(cell.col, cell.row, 180);
      this.isBusy = true;
      this.time.delayedCall(550, () => this._playSequence()); // replay same sequence
      return;
    }

    SFX.pop();
    this._flashCell(cell.col, cell.row, 200);
    this.seqIdx++;

    if (this.seqIdx < this.seq.length) return;

    // Round cleared
    if (this.seq.length >= WIN_LENGTH) {
      this._win();
      return;
    }

    // Grow sequence by 1 knight jump from the last cell
    SFX.grow();
    extendKnightSeq(this.seq);
    this._updateHUD();
    this.isBusy = true;
    this.time.delayedCall(700, () => this._playSequence());
  }

  _win() {
    if (this.isOver) return;
    this.isOver = true;
    if (this.idleTimer) { this.idleTimer.remove(); this.idleTimer = null; }
    this._clearHints();
    // Fill all dots
    this.dots.forEach(d => { d.setFillStyle(C.lit, 1); d.setStrokeStyle(2, 0xcc9900, 1); });
    SFX.win();
    this.time.delayedCall(450, () => this.scene.start('EndScene'));
  }
}

// ── END ──────────────────────────────────────────────────────
class EndScene extends Phaser.Scene {
  constructor() { super('EndScene'); }
  create() {
    addBg(this);
    this.add.rectangle(GW / 2, GH / 2, GW, GH, 0x000000, 0.3);
    this._confetti();

    this.add.text(GW / 2, GH / 2 - 140, '✨', { fontSize: '72px' }).setOrigin(0.5);
    this.add.text(GW / 2, GH / 2 - 40, '¡Lo lograste!', {
      fontSize: '46px', fontFamily: 'Arial Black', color: '#ffd700',
      stroke: '#4a2f7a', strokeThickness: 8,
    }).setOrigin(0.5);
    this.add.text(GW / 2, GH / 2 + 20, `Secuencia × ${WIN_LENGTH}`, {
      fontSize: '22px', fontFamily: 'Arial Black', color: '#ffffff',
      stroke: '#4a2f7a', strokeThickness: 3,
    }).setOrigin(0.5);

    for (let i = 0; i < 3; i++)
      this.add.text(GW / 2 - 44 + i * 44, GH / 2 + 70, '⭐', { fontSize: '36px' }).setOrigin(0.5);

    const btnY = GH / 2 + 160;
    buildPlayButton(this, GW / 2 - 80, btnY, 48, () => tryStartGame(this, ['EndScene']));
    const home = this.add.circle(GW / 2 + 80, btnY, 48, 0x7b6a9e)
      .setInteractive({ useHandCursor: true }).setStrokeStyle(2, 0xffffff, 0.4);
    this.add.text(GW / 2 + 80, btnY, '🏠', { fontSize: '28px' }).setOrigin(0.5);
    home.on('pointerdown', () => this.scene.start('MenuScene'));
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
  scene: [BootScene, MenuScene, GameScene, EndScene, DailyLimitScene],
  input: { activePointers: 1 },
});
