/* IsrBox Modern Klondike Solitaire — Drag & Drop, Draw 1/3, Hints, Undo, Auto-Complete & Stats */
(function () {
  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    if (l === 'en') return en;
    if (l === 'es') return es || en;
    return fr;
  }

  const SUITS = [
    { key: 'S', sym: '♠', color: 'black' },
    { key: 'H', sym: '♥', color: 'red' },
    { key: 'D', sym: '♦', color: 'red' },
    { key: 'C', sym: '♣', color: 'black' }
  ];
  const SUIT_MAP = Object.fromEntries(SUITS.map(s => [s.key, s]));
  const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const COURT_GLYPH = { 11: '⚔️', 12: '♛', 13: '♚' };

  const USER_TAG = (typeof CUR_USER !== 'undefined' && CUR_USER) ? CUR_USER : 'user';
  const SAVE_KEY = 'isrbox_solitaire_state_' + USER_TAG;
  const STATS_KEY = 'isrbox_solitaire_stats_' + USER_TAG;
  const PREFS_KEY = 'isrbox_solitaire_prefs_' + USER_TAG;

  /* ── Synthesized Subtle Card Sound Effects (Web Audio API, zero assets) ─ */
  let _audioCtx = null;
  function playSfx(kind, enabled) {
    if (!enabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!_audioCtx) _audioCtx = new AC();
      if (_audioCtx.state === 'suspended') _audioCtx.resume();
      const now = _audioCtx.currentTime;
      const playTone = (freq, dur, type = 'sine', gainVal = 0.05, delay = 0) => {
        const osc = _audioCtx.createOscillator();
        const g = _audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + delay);
        g.gain.setValueAtTime(gainVal, now + delay);
        g.gain.exponentialRampToValueAtTime(0.0008, now + delay + dur);
        osc.connect(g);
        g.connect(_audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur);
      };
      if (kind === 'deal') {
        playTone(320, 0.05, 'triangle', 0.035);
      } else if (kind === 'move') {
        playTone(440, 0.06, 'sine', 0.04);
      } else if (kind === 'foundation') {
        playTone(587.3, 0.09, 'sine', 0.05, 0);
        playTone(880, 0.14, 'sine', 0.045, 0.055);
      } else if (kind === 'undo') {
        playTone(360, 0.06, 'sine', 0.03);
        playTone(280, 0.07, 'sine', 0.025, 0.04);
      } else if (kind === 'win') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.28, 'triangle', 0.06, i * 0.09));
      }
    } catch (_) {}
  }

  /* ── Pure Klondike Rules Engine ───────────────────────────────────────── */
  function createShuffledDeck() {
    const deck = [];
    let id = 1;
    for (const s of SUITS) {
      for (let r = 1; r <= 13; r++) {
        deck.push({ id: id++, suit: s.key, rank: r, faceUp: false });
      }
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  const SUIT_INDEX = Object.fromEntries(SUITS.map((s, i) => [s.key, i]));

  function canPlaceOnFoundation(card, pile, fIdx = -1) {
    if (!card || !Array.isArray(pile)) return false;
    if (fIdx >= 0 && fIdx < 4 && SUITS[fIdx] && card.suit !== SUITS[fIdx].key) {
      return false;
    }
    if (!pile.length) return card.rank === 1;
    const top = pile[pile.length - 1];
    return top.suit === card.suit && card.rank === top.rank + 1;
  }

  function realignFoundations(g) {
    if (!g || !Array.isArray(g.foundations) || g.foundations.length !== 4) return;
    const aligned = [[], [], [], []];
    for (const pile of g.foundations) {
      if (Array.isArray(pile) && pile.length && pile[0] && SUIT_INDEX[pile[0].suit] !== undefined) {
        const targetIdx = SUIT_INDEX[pile[0].suit];
        if (!aligned[targetIdx].length) {
          aligned[targetIdx] = pile;
        }
      }
    }
    g.foundations = aligned;
  }

  function canPlaceOnTableau(card, col) {
    if (!card) return false;
    if (!col.length) return card.rank === 13;
    const top = col[col.length - 1];
    if (!top.faceUp) return false;
    return SUIT_MAP[top.suit].color !== SUIT_MAP[card.suit].color && card.rank === top.rank - 1;
  }

  function cloneState(g) {
    return {
      drawMode: g.drawMode,
      stock: g.stock.map(c => ({ ...c })),
      waste: g.waste.map(c => ({ ...c })),
      foundations: g.foundations.map(f => f.map(c => ({ ...c }))),
      tableau: g.tableau.map(col => col.map(c => ({ ...c }))),
      score: g.score,
      moves: g.moves,
      elapsed: g.elapsed,
      started: g.started,
      won: g.won
    };
  }

  function dealNewGame(drawMode = 1) {
    const deck = createShuffledDeck();
    const tableau = Array.from({ length: 7 }, () => []);
    for (let c = 0; c < 7; c++) {
      for (let r = 0; r <= c; r++) {
        const card = deck.pop();
        card.faceUp = (r === c);
        tableau[c].push(card);
      }
    }
    return {
      drawMode: drawMode === 3 ? 3 : 1,
      stock: deck, // face-down remaining 24 cards
      waste: [],
      foundations: [[], [], [], []],
      tableau,
      score: 0,
      moves: 0,
      elapsed: 0,
      started: false,
      won: false
    };
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function loadStats() {
    try {
      const s = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
      return {
        played: Number(s.played) || 0,
        wins: Number(s.wins) || 0,
        bestScore: Number(s.bestScore) || 0,
        bestTime: Number(s.bestTime) || 0,
        streak: Number(s.streak) || 0,
        bestStreak: Number(s.bestStreak) || 0
      };
    } catch (_) {
      return { played: 0, wins: 0, bestScore: 0, bestTime: 0, streak: 0, bestStreak: 0 };
    }
  }

  function saveStats(st) {
    try { localStorage.setItem(STATS_KEY, JSON.stringify(st)); } catch (_) {}
  }

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return {
        felt: ['emerald', 'ocean', 'burgundy', 'slate'].includes(p.felt) ? p.felt : 'emerald',
        drawMode: p.drawMode === 3 ? 3 : 1,
        sound: p.sound !== false
      };
    } catch (_) {
      return { felt: 'emerald', drawMode: 1, sound: true };
    }
  }

  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (_) {}
  }

  function loadSavedGame() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const g = JSON.parse(raw);
      if (!g || !Array.isArray(g.tableau) || g.tableau.length !== 7 || !Array.isArray(g.foundations) || g.foundations.length !== 4) {
        return null;
      }
      realignFoundations(g);
      return g;
    } catch (_) {
      return null;
    }
  }

  function saveGame(g) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(g)); } catch (_) {}
  }

  /* ── Smart Hint Finder ────────────────────────────────────────────────── */
  function findBestHint(g) {
    // 1. Waste -> Foundation
    if (g.waste.length) {
      const wc = g.waste[g.waste.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(wc, g.foundations[f], f)) {
          return { src: { zone: 'waste' }, dst: { zone: 'foundation', idx: f }, cardId: wc.id };
        }
      }
    }
    // 2. Tableau top -> Foundation
    for (let c = 0; c < 7; c++) {
      const col = g.tableau[c];
      if (!col.length) continue;
      const top = col[col.length - 1];
      for (let f = 0; f < 4; f++) {
        if (canPlaceOnFoundation(top, g.foundations[f], f)) {
          return { src: { zone: 'tableau', idx: c, cardIdx: col.length - 1 }, dst: { zone: 'foundation', idx: f }, cardId: top.id };
        }
      }
    }
    // 3. Tableau -> Tableau that reveals a face-down card or clears a column for a King
    for (let c = 0; c < 7; c++) {
      const col = g.tableau[c];
      const firstUp = col.findIndex(x => x.faceUp);
      if (firstUp === -1) continue;
      const movingCard = col[firstUp];
      // Avoid pointlessly moving a King from bottom of a column to another empty column
      const isBaseKing = (firstUp === 0 && movingCard.rank === 13);
      for (let tc = 0; tc < 7; tc++) {
        if (tc === c) continue;
        if (isBaseKing && g.tableau[tc].length === 0) continue;
        if (canPlaceOnTableau(movingCard, g.tableau[tc])) {
          // Only suggest moving a base stack without face-down beneath if destination is non-empty or frees space meaningfully
          if (firstUp > 0 || g.tableau[tc].length > 0) {
            return { src: { zone: 'tableau', idx: c, cardIdx: firstUp }, dst: { zone: 'tableau', idx: tc }, cardId: movingCard.id };
          }
        }
      }
    }
    // 4. Waste -> Tableau
    if (g.waste.length) {
      const wc = g.waste[g.waste.length - 1];
      for (let tc = 0; tc < 7; tc++) {
        if (canPlaceOnTableau(wc, g.tableau[tc])) {
          return { src: { zone: 'waste' }, dst: { zone: 'tableau', idx: tc }, cardId: wc.id };
        }
      }
    }
    // 5. Draw from Stock / Recycle Waste
    if (g.stock.length || g.waste.length) {
      return { src: { zone: 'stock' }, dst: { zone: 'stock' }, cardId: null };
    }
    return null;
  }

  function canAutoComplete(g) {
    if (g.won) return false;
    if (g.stock.length > 0 || g.waste.length > 0) return false;
    const totalFound = g.foundations.reduce((s, f) => s + f.length, 0);
    if (totalFound >= 52) return false;
    return g.tableau.every(col => col.every(c => c.faceUp));
  }

  // Classic playing-card pip coordinates [x%, y%, flipped] for ranks 2..10
  const PIP_LAYOUTS = {
    2:  [[50,18,0],[50,82,1]],
    3:  [[50,18,0],[50,50,0],[50,82,1]],
    4:  [[28,18,0],[72,18,0],[28,82,1],[72,82,1]],
    5:  [[28,18,0],[72,18,0],[50,50,0],[28,82,1],[72,82,1]],
    6:  [[28,18,0],[72,18,0],[28,50,0],[72,50,0],[28,82,1],[72,82,1]],
    7:  [[28,18,0],[72,18,0],[50,34,0],[28,50,0],[72,50,0],[28,82,1],[72,82,1]],
    8:  [[28,18,0],[72,18,0],[50,34,0],[28,50,0],[72,50,0],[50,66,1],[28,82,1],[72,82,1]],
    9:  [[28,15,0],[72,15,0],[28,38,0],[72,38,0],[50,50,0],[28,62,1],[72,62,1],[28,85,1],[72,85,1]],
    10: [[28,15,0],[72,15,0],[50,27,0],[28,38,0],[72,38,0],[28,62,1],[72,62,1],[50,73,1],[28,85,1],[72,85,1]],
  };

  function renderCardInner(card) {
    const s = SUIT_MAP[card.suit];
    const rLbl = RANKS[card.rank];
    let centerHtml = '';
    if (card.rank >= 11) {
      centerHtml = `<div class="sol-c-court"><span class="sol-crown">${COURT_GLYPH[card.rank]}</span><span>${rLbl}${s.sym}</span></div>`;
    } else if (card.rank === 1) {
      centerHtml = `<span class="sol-c-suit-lg">${s.sym}</span>`;
    } else {
      const pts = PIP_LAYOUTS[card.rank] || [];
      centerHtml = `<div class="sol-c-pips">${pts.map(([x, y, fl]) => `<span class="sol-pip${fl ? ' flip' : ''}" style="left:${x}%;top:${y}%">${s.sym}</span>`).join('')}</div>`;
    }
    return `
      <div class="sol-c-top"><span class="sol-c-rank">${rLbl}</span><span class="sol-c-suit-sm">${s.sym}</span></div>
      <div class="sol-c-center">${centerHtml}</div>
      <div class="sol-c-bot"><span class="sol-c-rank">${rLbl}</span><span class="sol-c-suit-sm">${s.sym}</span></div>
    `;
  }

  /* ── Window Launcher ──────────────────────────────────────────────────── */
  window.openSolitaireWindow = function () {
    const meta = createOSWindow({
      title: tr('Solitaire', 'Solitaire', 'Solitario'),
      icon: '🃏',
      width: 960,
      height: 690,
      type: 'solitaire',
      singletonKey: 'solitaire-app'
    });
    if (meta._solInitialized) return meta;
    meta._solInitialized = true;

    const prefs = loadPrefs();
    let game = loadSavedGame() || dealNewGame(prefs.drawMode);
    if (game.won) game = dealNewGame(prefs.drawMode);
    let undoStack = [];
    let selectedSrc = null; // click-to-select + click-to-move support
    let autoTimer = null;
    let hintTimer = null;
    let confettiRaf = null;
    let gameCountedAsPlayed = game.started;

    meta.bodyEl.innerHTML = `
      <div class="sol-shell" data-felt="${escHtml(prefs.felt)}">
        <div class="sol-topbar">
          <div class="sol-bar-group">
            <button type="button" class="sol-btn primary act-new">🃏 ${tr('New Game', 'Nouvelle partie', 'Nueva partida')}</button>
            <div class="sol-seg" title="${tr('Draw mode', 'Mode de pioche')}">
              <button type="button" class="act-draw" data-d="1">${tr('Draw 1', '1 carte', '1 carta')}</button>
              <button type="button" class="act-draw" data-d="3">${tr('Draw 3', '3 cartes', '3 cartas')}</button>
            </div>
            <button type="button" class="sol-btn act-undo" disabled title="Ctrl+Z">↩️ ${tr('Undo', 'Annuler', 'Deshacer')}</button>
            <button type="button" class="sol-btn act-hint" title="H">💡 ${tr('Hint', 'Indice', 'Pista')}</button>
            <button type="button" class="sol-btn glow act-auto" style="display:none">✨ ${tr('Auto-Finish', 'Terminer', 'Autocompletar')}</button>
          </div>

          <div class="sol-bar-group">
            <div class="sol-hud">
              <span class="sol-stat-pill"><small>${tr('Score', 'Score')}</small><strong class="sol-v-score">0</strong></span>
              <span class="sol-stat-pill"><small>${tr('Moves', 'Coups')}</small><strong class="sol-v-moves">0</strong></span>
              <span class="sol-stat-pill"><small>⏱️</small><strong class="sol-v-time">00:00</strong></span>
            </div>
            <div class="sol-felt-dots" title="${tr('Table theme', 'Couleur du tapis')}">
              <button type="button" class="sol-fdot" data-f="emerald" title="${tr('Royal Emerald', 'Émeraude')}"></button>
              <button type="button" class="sol-fdot" data-f="ocean" title="${tr('Midnight Ocean', 'Océan')}"></button>
              <button type="button" class="sol-fdot" data-f="burgundy" title="${tr('Velvet Burgundy', 'Bordeaux')}"></button>
              <button type="button" class="sol-fdot" data-f="slate" title="${tr('Modern Slate', 'Ardoise')}"></button>
            </div>
            <button type="button" class="sol-btn act-sound" title="${tr('Sound', 'Son')}">🔊</button>
            <button type="button" class="sol-btn act-stats" title="${tr('Statistics', 'Statistiques')}">🏆</button>
          </div>
        </div>

        <div class="sol-board">
          <div class="sol-top-row">
            <div class="sol-slot sol-stock-slot" data-zone="stock"></div>
            <div class="sol-slot sol-waste-slot" data-zone="waste"></div>
            <div></div>
            <div class="sol-slot sol-found-slot" data-zone="foundation" data-idx="0"><span class="sol-slot-glyph">♠</span></div>
            <div class="sol-slot sol-found-slot" data-zone="foundation" data-idx="1"><span class="sol-slot-glyph">♥</span></div>
            <div class="sol-slot sol-found-slot" data-zone="foundation" data-idx="2"><span class="sol-slot-glyph">♦</span></div>
            <div class="sol-slot sol-found-slot" data-zone="foundation" data-idx="3"><span class="sol-slot-glyph">♣</span></div>
          </div>
          <div class="sol-tableau-row">
            <div class="sol-col" data-zone="tableau" data-idx="0"></div>
            <div class="sol-col" data-zone="tableau" data-idx="1"></div>
            <div class="sol-col" data-zone="tableau" data-idx="2"></div>
            <div class="sol-col" data-zone="tableau" data-idx="3"></div>
            <div class="sol-col" data-zone="tableau" data-idx="4"></div>
            <div class="sol-col" data-zone="tableau" data-idx="5"></div>
            <div class="sol-col" data-zone="tableau" data-idx="6"></div>
          </div>
        </div>

        <canvas class="sol-win-canvas"></canvas>

        <div class="sol-win-overlay">
          <div class="sol-win-card">
            <div style="font-size:2.6rem;line-height:1">🏆</div>
            <h3>${tr('Victory!', 'Victoire !', '¡Victoria!')}</h3>
            <p class="sol-win-sub"></p>
            <div class="sol-win-stats">
              <div class="sol-win-stat"><small>${tr('Score', 'Score')}</small><strong class="sol-w-score">0</strong></div>
              <div class="sol-win-stat"><small>${tr('Time', 'Temps')}</small><strong class="sol-w-time">00:00</strong></div>
              <div class="sol-win-stat"><small>${tr('Moves', 'Coups')}</small><strong class="sol-w-moves">0</strong></div>
            </div>
            <button type="button" class="sol-btn primary act-win-replay" style="width:100%;padding:10px;font-size:.9rem">🃏 ${tr('Play Again', 'Rejouer', 'Jugar de nuevo')}</button>
          </div>
        </div>

        <div class="sol-stats-modal">
          <div class="sol-win-card" style="max-width:360px">
            <h3>🏆 ${tr('Your Solitaire Stats', 'Statistiques Solitaire', 'Estadísticas')}</h3>
            <div class="sol-stats-grid"></div>
            <div style="display:flex;gap:8px;justify-content:flex-end">
              <button type="button" class="sol-btn act-stats-reset">${tr('Reset', 'Réinitialiser')}</button>
              <button type="button" class="sol-btn primary act-stats-close">${tr('Close', 'Fermer')}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const shell = meta.bodyEl.querySelector('.sol-shell');
    const board = shell.querySelector('.sol-board');
    const stockEl = shell.querySelector('.sol-stock-slot');
    const wasteEl = shell.querySelector('.sol-waste-slot');
    const foundEls = Array.from(shell.querySelectorAll('.sol-found-slot'));
    const colEls = Array.from(shell.querySelectorAll('.sol-col'));
    const scoreEl = shell.querySelector('.sol-v-score');
    const movesEl = shell.querySelector('.sol-v-moves');
    const timeEl = shell.querySelector('.sol-v-time');
    const undoBtn = shell.querySelector('.act-undo');
    const autoBtn = shell.querySelector('.act-auto');
    const soundBtn = shell.querySelector('.act-sound');
    const winCanvas = shell.querySelector('.sol-win-canvas');
    const winOverlay = shell.querySelector('.sol-win-overlay');
    const statsModal = shell.querySelector('.sol-stats-modal');

    function syncControls() {
      shell.setAttribute('data-felt', prefs.felt);
      shell.querySelectorAll('.sol-fdot').forEach(b => b.classList.toggle('active', b.dataset.f === prefs.felt));
      shell.querySelectorAll('.act-draw').forEach(b => b.classList.toggle('active', Number(b.dataset.d) === game.drawMode));
      soundBtn.textContent = prefs.sound ? '🔊' : '🔇';
      undoBtn.disabled = undoStack.length === 0 || !!autoTimer;
      autoBtn.style.display = (canAutoComplete(game) && !autoTimer) ? 'inline-flex' : 'none';
      scoreEl.textContent = String(game.score);
      movesEl.textContent = String(game.moves);
      timeEl.textContent = fmtTime(game.elapsed);
    }

    function clearHints() {
      if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; }
      shell.querySelectorAll('.sol-hint-src, .sol-hint-dst').forEach(el => {
        el.classList.remove('sol-hint-src', 'sol-hint-dst');
      });
    }

    function markStarted() {
      if (!game.started) {
        game.started = true;
        if (!gameCountedAsPlayed) {
          gameCountedAsPlayed = true;
          const st = loadStats();
          st.played += 1;
          saveStats(st);
        }
      }
    }

    function pushUndo() {
      undoStack.push(cloneState(game));
      if (undoStack.length > 200) undoStack.shift();
    }

    function checkWin() {
      const total = game.foundations.reduce((s, f) => s + f.length, 0);
      if (total < 52 || game.won) return;
      game.won = true;
      stopAutoComplete();
      // Time bonus
      const timeBonus = game.elapsed > 0 ? Math.max(0, Math.round(700000 / Math.max(30, game.elapsed) / 100)) : 0;
      game.score += timeBonus;
      saveGame(game);

      const st = loadStats();
      st.wins += 1;
      st.streak += 1;
      if (st.streak > st.bestStreak) st.bestStreak = st.streak;
      const isNewBest = game.score > st.bestScore;
      if (isNewBest) st.bestScore = game.score;
      if (!st.bestTime || game.elapsed < st.bestTime) st.bestTime = game.elapsed;
      saveStats(st);

      playSfx('win', prefs.sound);
      shell.querySelector('.sol-w-score').textContent = String(game.score);
      shell.querySelector('.sol-w-time').textContent = fmtTime(game.elapsed);
      shell.querySelector('.sol-w-moves').textContent = String(game.moves);
      shell.querySelector('.sol-win-sub').textContent = isNewBest
        ? ('⭐ ' + tr('New personal best score!', 'Nouveau record personnel !', '¡Nuevo récord personal!'))
        : (timeBonus ? (`+${timeBonus} ` + tr('time bonus pts', 'pts bonus temps', 'pts bonus tiempo')) : tr('Well played!', 'Bien joué !', '¡Bien jugado!'));
      winOverlay.classList.add('show');
      startVictoryConfetti();
      syncControls();
    }

    function startVictoryConfetti() {
      stopVictoryConfetti();
      winCanvas.classList.add('show');
      const rect = shell.getBoundingClientRect();
      winCanvas.width = Math.max(300, Math.floor(rect.width));
      winCanvas.height = Math.max(300, Math.floor(rect.height));
      const ctx = winCanvas.getContext('2d');
      const glyphs = ['♠', '♥', '♦', '♣', '★'];
      const colors = ['#fbbf24', '#38bdf8', '#f87171', '#4ade80', '#e879f9', '#ffffff'];
      const parts = Array.from({ length: 75 }, () => ({
        x: Math.random() * winCanvas.width,
        y: -20 - Math.random() * winCanvas.height * 0.6,
        vx: (Math.random() - 0.5) * 2.8,
        vy: 2.2 + Math.random() * 3.6,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.14,
        sz: 12 + Math.random() * 14,
        g: glyphs[Math.floor(Math.random() * glyphs.length)],
        c: colors[Math.floor(Math.random() * colors.length)]
      }));

      const tick = () => {
        ctx.clearRect(0, 0, winCanvas.width, winCanvas.height);
        for (const p of parts) {
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vr;
          if (p.y > winCanvas.height + 24) {
            p.y = -18;
            p.x = Math.random() * winCanvas.width;
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.c;
          ctx.font = `bold ${p.sz}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.g, 0, 0);
          ctx.restore();
        }
        confettiRaf = requestAnimationFrame(tick);
      };
      confettiRaf = requestAnimationFrame(tick);
    }

    function stopVictoryConfetti() {
      if (confettiRaf) { cancelAnimationFrame(confettiRaf); confettiRaf = null; }
      winCanvas.classList.remove('show');
    }

    function stopAutoComplete() {
      if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    }

    /* ── Game Actions ─────────────────────────────────────────────────── */
    function drawFromStock() {
      if (game.won || autoTimer) return;
      clearHints();
      if (!game.stock.length && !game.waste.length) return;
      markStarted();
      pushUndo();

      if (game.stock.length) {
        const count = Math.min(game.drawMode, game.stock.length);
        for (let i = 0; i < count; i++) {
          const c = game.stock.pop();
          c.faceUp = true;
          game.waste.push(c);
        }
      } else {
        // Recycle waste back to stock
        while (game.waste.length) {
          const c = game.waste.pop();
          c.faceUp = false;
          game.stock.push(c);
        }
        if (game.drawMode === 1) game.score = Math.max(0, game.score - 20);
      }
      game.moves += 1;
      playSfx('deal', prefs.sound);
      saveGame(game);
      render();
    }

    function clearSelection() {
      selectedSrc = null;
      shell.querySelectorAll('.sol-selected').forEach(el => el.classList.remove('sol-selected'));
    }

    function sameSrc(a, b) {
      if (!a || !b || a.zone !== b.zone) return false;
      if (a.zone === 'waste') return true;
      if (a.zone === 'foundation') return a.idx === b.idx;
      if (a.zone === 'tableau') return a.idx === b.idx && a.cardIdx === b.cardIdx;
      return false;
    }

    function applySelectionVisual() {
      shell.querySelectorAll('.sol-selected').forEach(el => el.classList.remove('sol-selected'));
      if (!selectedSrc) return;
      if (selectedSrc.zone === 'waste') {
        const wCards = wasteEl.querySelectorAll('.sol-card');
        if (wCards.length) wCards[wCards.length - 1].classList.add('sol-selected');
      } else if (selectedSrc.zone === 'foundation') {
        const fCards = foundEls[selectedSrc.idx]?.querySelectorAll('.sol-card');
        if (fCards && fCards.length) fCards[fCards.length - 1].classList.add('sol-selected');
      } else if (selectedSrc.zone === 'tableau') {
        const cCards = colEls[selectedSrc.idx]?.querySelectorAll('.sol-card');
        if (cCards) {
          for (let i = selectedSrc.cardIdx; i < cCards.length; i++) {
            cCards[i].classList.add('sol-selected');
          }
        }
      }
    }

    function executeMove(src, dst) {
      if (game.won) return false;
      clearHints();
      clearSelection();

      // Extract moving card(s)
      let cards = [];
      if (src.zone === 'waste') {
        if (!game.waste.length) return false;
        cards = [game.waste[game.waste.length - 1]];
      } else if (src.zone === 'foundation') {
        const fp = game.foundations[src.idx];
        if (!fp || !fp.length) return false;
        cards = [fp[fp.length - 1]];
      } else if (src.zone === 'tableau') {
        const col = game.tableau[src.idx];
        if (!col || src.cardIdx < 0 || src.cardIdx >= col.length || !col[src.cardIdx].faceUp) return false;
        cards = col.slice(src.cardIdx);
      } else {
        return false;
      }

      // Validate target (foundations strictly match their suit slot ♠ ♥ ♦ ♣)
      if (dst.zone === 'foundation') {
        if (cards.length !== 1) return false;
        if (src.zone === 'foundation' && src.idx === dst.idx) return false;
        if (!canPlaceOnFoundation(cards[0], game.foundations[dst.idx], dst.idx)) return false;
      } else if (dst.zone === 'tableau') {
        if (src.zone === 'tableau' && src.idx === dst.idx) return false;
        if (!canPlaceOnTableau(cards[0], game.tableau[dst.idx])) return false;
      } else {
        return false;
      }

      markStarted();
      pushUndo();

      // Remove from source
      if (src.zone === 'waste') {
        game.waste.pop();
      } else if (src.zone === 'foundation') {
        game.foundations[src.idx].pop();
      } else if (src.zone === 'tableau') {
        const col = game.tableau[src.idx];
        col.splice(src.cardIdx);
        if (col.length && !col[col.length - 1].faceUp) {
          col[col.length - 1].faceUp = true;
          game.score += 5;
        }
      }

      // Add to destination & score
      if (dst.zone === 'foundation') {
        game.foundations[dst.idx].push(cards[0]);
        game.score += 10;
        playSfx('foundation', prefs.sound);
      } else {
        game.tableau[dst.idx].push(...cards);
        if (src.zone === 'waste') game.score += 5;
        else if (src.zone === 'foundation') game.score = Math.max(0, game.score - 15);
        playSfx('move', prefs.sound);
      }

      game.moves += 1;
      saveGame(game);
      render();
      checkWin();
      return true;
    }

    function tryAutoSend(src, foundationOnly = false) {
      if (game.won || autoTimer) return false;
      let cards = [];
      if (src.zone === 'waste' && game.waste.length) cards = [game.waste[game.waste.length - 1]];
      else if (src.zone === 'tableau') {
        const col = game.tableau[src.idx];
        if (col && src.cardIdx >= 0 && src.cardIdx < col.length && col[src.cardIdx].faceUp) {
          cards = col.slice(src.cardIdx);
        }
      } else if (src.zone === 'foundation') {
        const fp = game.foundations[src.idx];
        if (fp && fp.length) cards = [fp[fp.length - 1]];
      }
      if (!cards.length) return false;

      // Priority 1: Matching Suit Foundation (single card)
      if (cards.length === 1 && src.zone !== 'foundation') {
        const fIdx = SUIT_INDEX[cards[0].suit];
        if (fIdx !== undefined && canPlaceOnFoundation(cards[0], game.foundations[fIdx], fIdx)) {
          return executeMove(src, { zone: 'foundation', idx: fIdx });
        }
      }
      if (foundationOnly) return false;

      // Priority 2: Best Tableau column (prefer non-empty column first for non-Kings)
      for (let c = 0; c < 7; c++) {
        if (src.zone === 'tableau' && src.idx === c) continue;
        if (game.tableau[c].length > 0 && canPlaceOnTableau(cards[0], game.tableau[c])) {
          return executeMove(src, { zone: 'tableau', idx: c });
        }
      }
      // Avoid shuffling a King already sitting at the base of a tableau column to another empty column
      const isBaseKing = (src.zone === 'tableau' && src.cardIdx === 0 && cards[0].rank === 13);
      if (!isBaseKing) {
        for (let c = 0; c < 7; c++) {
          if (src.zone === 'tableau' && src.idx === c) continue;
          if (game.tableau[c].length === 0 && canPlaceOnTableau(cards[0], game.tableau[c])) {
            return executeMove(src, { zone: 'tableau', idx: c });
          }
        }
      }
      return false;
    }

    function runAutoComplete() {
      if (!canAutoComplete(game) || autoTimer) return;
      clearSelection();
      syncControls();
      autoTimer = setInterval(() => {
        if (game.won) { stopAutoComplete(); return; }
        // Find lowest rank available on tableau top that fits its suit foundation
        let best = null;
        for (let c = 0; c < 7; c++) {
          const col = game.tableau[c];
          if (!col.length) continue;
          const top = col[col.length - 1];
          const f = SUIT_INDEX[top.suit];
          if (f !== undefined && canPlaceOnFoundation(top, game.foundations[f], f)) {
            if (!best || top.rank < best.rank) {
              best = { rank: top.rank, src: { zone: 'tableau', idx: c, cardIdx: col.length - 1 }, dst: { zone: 'foundation', idx: f } };
            }
          }
        }
        if (best) {
          executeMove(best.src, best.dst);
        } else {
          stopAutoComplete();
          syncControls();
        }
      }, 78);
    }

    function startNewGame(drawMode = game.drawMode) {
      stopAutoComplete();
      stopVictoryConfetti();
      clearHints();
      clearSelection();
      winOverlay.classList.remove('show');
      if (game.started && !game.won) {
        const st = loadStats();
        st.streak = 0;
        saveStats(st);
      }
      prefs.drawMode = drawMode === 3 ? 3 : 1;
      savePrefs(prefs);
      game = dealNewGame(prefs.drawMode);
      gameCountedAsPlayed = false;
      undoStack = [];
      saveGame(game);
      playSfx('deal', prefs.sound);
      render();
    }

    function doUndo() {
      if (!undoStack.length || autoTimer) return;
      clearHints();
      clearSelection();
      winOverlay.classList.remove('show');
      stopVictoryConfetti();
      const prev = undoStack.pop();
      prev.elapsed = game.elapsed;
      game = prev;
      playSfx('undo', prefs.sound);
      saveGame(game);
      render();
    }

    function showHint() {
      if (game.won || autoTimer) return;
      clearHints();
      clearSelection();
      const h = findBestHint(game);
      if (!h) {
        if (typeof showToast === 'function') showToast(tr('No legal moves left.', 'Aucun coup légal disponible.', 'No quedan movimientos.'), 'warn');
        return;
      }
      if (h.src.zone === 'stock') {
        stockEl.classList.add('sol-hint-dst');
      } else {
        const srcCardEl = shell.querySelector(`.sol-card[data-cid="${h.cardId}"]`);
        if (srcCardEl) srcCardEl.classList.add('sol-hint-src');
        if (h.dst.zone === 'foundation') {
          foundEls[h.dst.idx]?.classList.add('sol-hint-dst');
        } else if (h.dst.zone === 'tableau') {
          const colEl = colEls[h.dst.idx];
          const colCards = colEl ? colEl.querySelectorAll('.sol-card') : [];
          if (colCards.length) colCards[colCards.length - 1].classList.add('sol-hint-src');
          else colEl?.classList.add('sol-hint-dst');
        }
      }
      hintTimer = setTimeout(clearHints, 2200);
    }

    /* ── Pointer Drag & Drop + Click-to-Select/Move ──────────────────── */
    function bindCardInteractions(cardEl, src) {
      cardEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        clearSelection();
        tryAutoSend(src, true);
      });

      cardEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || game.won || autoTimer) return;
        e.preventDefault();
        e.stopPropagation();
        if (typeof focusOSWindow === 'function') focusOSWindow(meta.id);

        // Gather cards in stack
        let cards = [];
        let domCards = [];
        if (src.zone === 'waste') {
          if (!game.waste.length) return;
          cards = [game.waste[game.waste.length - 1]];
          domCards = [cardEl];
        } else if (src.zone === 'foundation') {
          const fp = game.foundations[src.idx];
          if (!fp || !fp.length) return;
          cards = [fp[fp.length - 1]];
          domCards = [cardEl];
        } else if (src.zone === 'tableau') {
          const col = game.tableau[src.idx];
          if (!col || src.cardIdx < 0 || src.cardIdx >= col.length) return;
          cards = col.slice(src.cardIdx);
          const allInCol = Array.from(colEls[src.idx].querySelectorAll('.sol-card'));
          domCards = allInCol.slice(src.cardIdx);
        }
        if (!cards.length) return;

        const startX = e.clientX;
        const startY = e.clientY;
        const rect0 = cardEl.getBoundingClientRect();
        const offX = startX - rect0.left;
        const offY = startY - rect0.top;

        let dragging = false;
        let dragLayer = null;
        let dragStack = null;
        let activeTarget = null;

        const clearTargetHighlight = () => {
          shell.querySelectorAll('.sol-drop-ok').forEach(el => el.classList.remove('sol-drop-ok'));
        };

        const findDropTarget = (x, y, w, h, px, py) => {
          const cRect = { left: x, top: y, right: x + w, bottom: y + h };
          let best = null;
          let bestScore = 0;

          const calcScore = (r) => {
            const dx = Math.max(0, Math.min(cRect.right, r.right) - Math.max(cRect.left, r.left));
            const dy = Math.max(0, Math.min(cRect.bottom, r.bottom) - Math.max(cRect.top, r.top));
            const area = dx * dy;
            const inside = (px >= r.left - 8 && px <= r.right + 8 && py >= r.top - 8 && py <= r.bottom + 8);
            return area + (inside ? 1200 : 0);
          };

          if (cards.length === 1) {
            foundEls.forEach((fEl, idx) => {
              if (src.zone === 'foundation' && src.idx === idx) return;
              if (!canPlaceOnFoundation(cards[0], game.foundations[idx], idx)) return;
              const sc = calcScore(fEl.getBoundingClientRect());
              if (sc > bestScore) { bestScore = sc; best = { zone: 'foundation', idx, el: fEl }; }
            });
          }

          colEls.forEach((cEl, idx) => {
            if (src.zone === 'tableau' && src.idx === idx) return;
            if (!canPlaceOnTableau(cards[0], game.tableau[idx])) return;
            const cCards = cEl.querySelectorAll('.sol-card');
            const targetEl = cCards.length ? cCards[cCards.length - 1] : cEl.querySelector('.sol-col-base');
            if (!targetEl) return;
            const sc = calcScore(targetEl.getBoundingClientRect());
            if (sc > bestScore) { bestScore = sc; best = { zone: 'tableau', idx, el: cCards.length ? targetEl : cEl }; }
          });

          return bestScore > 150 ? best : null;
        };

        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (!dragging && Math.hypot(dx, dy) < 7) return;
          if (!dragging) {
            dragging = true;
            clearHints();
            clearSelection();
            dragLayer = document.createElement('div');
            dragLayer.className = 'sol-drag-layer';
            dragStack = document.createElement('div');
            dragStack.className = 'sol-drag-stack';
            dragStack.style.width = rect0.width + 'px';
            dragStack.style.height = rect0.height + 'px';
            cards.forEach((c, i) => {
              const s = SUIT_MAP[c.suit];
              const clone = document.createElement('div');
              clone.className = 'sol-card face-up ' + s.color;
              clone.style.width = rect0.width + 'px';
              clone.style.height = rect0.height + 'px';
              clone.style.top = (i * 26) + 'px';
              clone.style.left = '0px';
              clone.innerHTML = renderCardInner(c);
              dragStack.appendChild(clone);
            });
            dragLayer.appendChild(dragStack);
            document.body.appendChild(dragLayer);
            domCards.forEach(d => d.classList.add('is-hidden-drag'));
          }

          const nx = ev.clientX - offX;
          const ny = ev.clientY - offY;
          dragStack.style.left = nx + 'px';
          dragStack.style.top = ny + 'px';

          clearTargetHighlight();
          activeTarget = findDropTarget(nx, ny, rect0.width, rect0.height, ev.clientX, ev.clientY);
          if (activeTarget && activeTarget.el) activeTarget.el.classList.add('sol-drop-ok');
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          if (dragging) {
            clearTargetHighlight();
            if (dragLayer) dragLayer.remove();
            domCards.forEach(d => d.classList.remove('is-hidden-drag'));
            if (activeTarget) {
              executeMove(src, { zone: activeTarget.zone, idx: activeTarget.idx });
            }
            return;
          }

          // Click interaction (no drag):
          // 1) Clicking the already-selected card auto-sends it (foundation first, then best tableau column)
          if (selectedSrc && sameSrc(selectedSrc, src)) {
            clearSelection();
            tryAutoSend(src, false);
            return;
          }
          // 2) Clicking another card while a card/stack is selected attempts to place onto this card's pile
          if (selectedSrc) {
            const targetDst = src.zone === 'tableau'
              ? { zone: 'tableau', idx: src.idx }
              : (src.zone === 'foundation' ? { zone: 'foundation', idx: src.idx } : null);
            if (targetDst && executeMove(selectedSrc, targetDst)) {
              return;
            }
          }
          // 3) Otherwise select this card/stack (ready to click destination or click again to auto-send)
          selectedSrc = { ...src };
          applySelectionVisual();
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });
    }

    /* ── Render Board ─────────────────────────────────────────────────── */
    function render() {
      // 1. Stock
      stockEl.innerHTML = '';
      if (game.stock.length) {
        const cardEl = document.createElement('div');
        cardEl.className = 'sol-card face-down';
        cardEl.style.cursor = 'pointer';
        stockEl.appendChild(cardEl);
        const badge = document.createElement('span');
        badge.className = 'sol-stock-badge';
        badge.textContent = String(game.stock.length);
        stockEl.appendChild(badge);
      } else {
        stockEl.innerHTML = `<span class="sol-slot-glyph" style="opacity:0.48">${game.waste.length ? '↻' : '✓'}</span>`;
      }

      // 2. Waste (fan last up to 3 cards in Draw 3 mode)
      wasteEl.innerHTML = '';
      if (game.waste.length) {
        const fanCount = game.drawMode === 3 ? Math.min(3, game.waste.length) : 1;
        const startIdx = game.waste.length - fanCount;
        for (let i = startIdx; i < game.waste.length; i++) {
          const c = game.waste[i];
          const s = SUIT_MAP[c.suit];
          const el = document.createElement('div');
          el.className = 'sol-card face-up ' + s.color;
          el.dataset.cid = String(c.id);
          el.style.left = ((i - startIdx) * 22) + 'px';
          el.style.zIndex = String(2 + i - startIdx);
          el.innerHTML = renderCardInner(c);
          if (i === game.waste.length - 1) {
            bindCardInteractions(el, { zone: 'waste' });
          } else {
            el.style.cursor = 'default';
          }
          wasteEl.appendChild(el);
        }
      }

      // 3. Foundations (strictly matched to ♠ ♥ ♦ ♣)
      foundEls.forEach((fEl, fIdx) => {
        const suitDef = SUITS[fIdx];
        fEl.innerHTML = `<span class="sol-slot-glyph ${suitDef.color}">${suitDef.sym}</span>`;
        const pile = game.foundations[fIdx];
        if (pile.length) {
          const c = pile[pile.length - 1];
          const s = SUIT_MAP[c.suit];
          const el = document.createElement('div');
          el.className = 'sol-card face-up ' + s.color;
          el.dataset.cid = String(c.id);
          el.innerHTML = renderCardInner(c);
          bindCardInteractions(el, { zone: 'foundation', idx: fIdx });
          fEl.appendChild(el);
        }
      });

      // 4. Tableau columns
      colEls.forEach((cEl, cIdx) => {
        cEl.innerHTML = `<div class="sol-col-base">K</div>`;
        const col = game.tableau[cIdx];
        const downGap = col.length > 12 ? 9 : 13;
        const upGap = col.length > 13 ? 20 : 27;
        let topPx = 0;

        col.forEach((c, cardIdx) => {
          const el = document.createElement('div');
          el.dataset.cid = String(c.id);
          el.style.top = topPx + 'px';
          el.style.zIndex = String(2 + cardIdx);
          if (c.faceUp) {
            const s = SUIT_MAP[c.suit];
            el.className = 'sol-card face-up ' + s.color;
            el.innerHTML = renderCardInner(c);
            bindCardInteractions(el, { zone: 'tableau', idx: cIdx, cardIdx });
            topPx += upGap;
          } else {
            el.className = 'sol-card face-down';
            topPx += downGap;
          }
          cEl.appendChild(el);
        });
        cEl.style.minHeight = Math.max(160, topPx + 145) + 'px';
      });

      applySelectionVisual();
      syncControls();
    }

    /* ── Wire Empty Slot Clicks, Toolbar & Modals ─────────────────────── */
    stockEl.onclick = () => { clearSelection(); drawFromStock(); };

    foundEls.forEach((fEl, fIdx) => {
      fEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !selectedSrc) return;
        e.stopPropagation();
        if (!executeMove(selectedSrc, { zone: 'foundation', idx: fIdx })) {
          clearSelection();
        }
      });
    });

    colEls.forEach((cEl, cIdx) => {
      cEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !selectedSrc) return;
        if (e.target.closest('.sol-card')) return;
        e.stopPropagation();
        if (!executeMove(selectedSrc, { zone: 'tableau', idx: cIdx })) {
          clearSelection();
        }
      });
    });

    board.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.sol-card, .sol-found-slot, .sol-col')) {
        clearSelection();
      }
    });

    shell.querySelector('.act-new').onclick = () => {
      if (game.started && !game.won && game.moves > 2) {
        if (!confirm(tr('Start a new game?', 'Commencer une nouvelle partie ?', '¿Empezar una nueva partida?'))) return;
      }
      startNewGame(game.drawMode);
    };
    shell.querySelector('.act-win-replay').onclick = () => startNewGame(game.drawMode);

    shell.querySelectorAll('.act-draw').forEach(btn => {
      btn.onclick = () => {
        const d = Number(btn.dataset.d) === 3 ? 3 : 1;
        if (d === game.drawMode) return;
        if (game.started && !game.won && game.moves > 1) {
          if (!confirm(tr('Switching draw mode starts a new game. Continue?', 'Changer le mode de pioche lance une nouvelle partie. Continuer ?'))) return;
        }
        startNewGame(d);
      };
    });

    undoBtn.onclick = doUndo;
    shell.querySelector('.act-hint').onclick = showHint;
    autoBtn.onclick = runAutoComplete;

    shell.querySelectorAll('.sol-fdot').forEach(btn => {
      btn.onclick = () => {
        prefs.felt = btn.dataset.f;
        savePrefs(prefs);
        syncControls();
      };
    });

    soundBtn.onclick = () => {
      prefs.sound = !prefs.sound;
      savePrefs(prefs);
      syncControls();
      if (prefs.sound) playSfx('move', true);
    };

    function openStatsModal() {
      const st = loadStats();
      const rate = st.played ? Math.round((st.wins / st.played) * 100) : 0;
      const grid = statsModal.querySelector('.sol-stats-grid');
      grid.innerHTML = `
        <div class="sol-win-stat"><small>${tr('Games Played', 'Parties jouées')}</small><strong>${st.played}</strong></div>
        <div class="sol-win-stat"><small>${tr('Wins', 'Victoires')}</small><strong>${st.wins} (${rate}%)</strong></div>
        <div class="sol-win-stat"><small>${tr('Best Score', 'Meilleur score')}</small><strong>${st.bestScore}</strong></div>
        <div class="sol-win-stat"><small>${tr('Best Time', 'Meilleur temps')}</small><strong>${st.bestTime ? fmtTime(st.bestTime) : '—'}</strong></div>
        <div class="sol-win-stat"><small>${tr('Win Streak', 'Série en cours')}</small><strong>${st.streak}</strong></div>
        <div class="sol-win-stat"><small>${tr('Best Streak', 'Meilleure série')}</small><strong>${st.bestStreak}</strong></div>
      `;
      statsModal.classList.add('show');
    }

    shell.querySelector('.act-stats').onclick = openStatsModal;
    statsModal.querySelector('.act-stats-close').onclick = () => statsModal.classList.remove('show');
    statsModal.onclick = (e) => { if (e.target === statsModal) statsModal.classList.remove('show'); };
    statsModal.querySelector('.act-stats-reset').onclick = () => {
      if (!confirm(tr('Reset all Solitaire statistics?', 'Réinitialiser toutes les statistiques Solitaire ?'))) return;
      saveStats({ played: 0, wins: 0, bestScore: 0, bestTime: 0, streak: 0, bestStreak: 0 });
      openStatsModal();
    };

    // Keyboard shortcuts when Solitaire window is focused
    const onKeyDown = (e) => {
      if (typeof focusedWindowId !== 'undefined' && focusedWindowId !== meta.id) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        doUndo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'h' || e.key === 'H') { e.preventDefault(); showHint(); }
        else if (e.key === ' ') { e.preventDefault(); drawFromStock(); }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // 1s live game timer
    const clockInterval = setInterval(() => {
      if (!meta.el.isConnected) return;
      if (game.started && !game.won && !meta.el.classList.contains('minimized')) {
        game.elapsed += 1;
        timeEl.textContent = fmtTime(game.elapsed);
      }
    }, 1000);

    meta.cleanups.push(() => {
      clearInterval(clockInterval);
      stopAutoComplete();
      stopVictoryConfetti();
      clearHints();
      window.removeEventListener('keydown', onKeyDown);
      saveGame(game);
    });

    render();
    return meta;
  };
})();
