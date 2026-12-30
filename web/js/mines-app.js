/* IsrBox Modern Mines (Démineur) — Safe First Click, Smart Hints, Chording, Themes, SFX & Stats */
(function () {
  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    if (l === 'en') return en;
    if (l === 'es') return es || en;
    return fr;
  }

  const USER_TAG = (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER : 'default';
  const SAVE_KEY = 'isrbox_mines_state_' + USER_TAG;
  const STATS_KEY = 'isrbox_mines_stats_' + USER_TAG;
  const PREFS_KEY = 'isrbox_mines_prefs_' + USER_TAG;

  const PRESETS = {
    easy:   { cols: 9,  rows: 9,  mines: 10 },
    medium: { cols: 16, rows: 16, mines: 40 },
    hard:   { cols: 30, rows: 16, mines: 99 },
  };

  function defaultStats() {
    return {
      played: 0,
      won: 0,
      streak: 0,
      bestStreak: 0,
      bestTime: { easy: null, medium: null, hard: null },
    };
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  /* ── Subtle Web Audio Synth SFX (no external audio assets) ─────────── */
  let audioCtx = null;
  function playTone(freq, dur, type = 'sine', gainVal = 0.06, delay = 0) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const t0 = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(gainVal, t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.01);
    } catch (e) {}
  }

  function playSfx(kind, enabled) {
    if (!enabled) return;
    if (kind === 'open') {
      playTone(520, 0.055, 'triangle', 0.045);
    } else if (kind === 'cascade') {
      playTone(440, 0.07, 'sine', 0.04, 0);
      playTone(620, 0.08, 'sine', 0.04, 0.04);
      playTone(780, 0.09, 'sine', 0.035, 0.08);
    } else if (kind === 'flag') {
      playTone(680, 0.05, 'square', 0.025);
    } else if (kind === 'unflag') {
      playTone(360, 0.05, 'square', 0.022);
    } else if (kind === 'hint') {
      playTone(740, 0.09, 'sine', 0.045, 0);
      playTone(980, 0.12, 'sine', 0.045, 0.07);
    } else if (kind === 'win') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.22, 'triangle', 0.06, i * 0.09));
    } else if (kind === 'boom') {
      playTone(130, 0.28, 'sawtooth', 0.08, 0);
      playTone(72, 0.36, 'triangle', 0.09, 0.05);
    }
  }

  /* ── Main Mines Window ──────────────────────────────────────────────── */
  window.openMinesWindow = function () {
    const meta = createOSWindow({
      title: tr('Mines', 'Démineur', 'Buscaminas'),
      icon: '💣',
      width: 780,
      height: 670,
      type: 'mines',
      singletonKey: 'mines-app'
    });
    if (meta._minesApi) {
      meta._minesApi.focus();
      return meta;
    }

    const prefs = Object.assign({
      diff: 'easy',
      theme: 'slate',
      sound: true,
      customCols: 14,
      customRows: 12,
      customMines: 28,
    }, loadJson(PREFS_KEY, {}));

    const stats = Object.assign(defaultStats(), loadJson(STATS_KEY, {}));
    stats.bestTime = Object.assign({ easy: null, medium: null, hard: null }, stats.bestTime || {});

    const g = {
      diff: prefs.diff || 'easy',
      cols: 9,
      rows: 9,
      mines: 10,
      status: 'ready', // ready | playing | paused | won | lost
      placed: false,
      elapsed: 0,
      flags: 0,
      revealed: 0,
      flagMode: false,
      usedHint: false,
      boomIdx: -1,
      hintIdx: -1,
      hintKind: '',
      cells: [], // { mine, adj, state: 0 closed | 1 open | 2 flag | 3 question }
    };

    meta.bodyEl.innerHTML = `
      <div class="mn-shell" data-theme="${escHtml(prefs.theme)}">
        <div class="mn-topbar">
          <div class="mn-group">
            <div class="mn-seg mn-diff-seg">
              <button type="button" data-diff="easy">${tr('Beginner', 'Débutant', 'Principiante')}</button>
              <button type="button" data-diff="medium">${tr('Medium', 'Intermédiaire', 'Medio')}</button>
              <button type="button" data-diff="hard">${tr('Expert', 'Expert', 'Experto')}</button>
              <button type="button" data-diff="custom">⚙️</button>
            </div>
          </div>

          <div class="mn-group">
            <button type="button" class="mn-btn act-flagmode" title="${tr('Toggle Flag Mode (F)', 'Mode Drapeau (F)', 'Modo Bandera (F)')}">⛏️ <span class="act-fm-lbl">${tr('Dig', 'Creuser', 'Cavar')}</span></button>
            <button type="button" class="mn-btn act-hint" title="${tr('Smart Hint (H)', 'Indice intelligent (H)', 'Pista inteligente (H)')}">💡 ${tr('Hint', 'Indice', 'Pista')}</button>
            <button type="button" class="mn-btn act-pause" title="${tr('Pause (P)', 'Pause (P)', 'Pausa (P)')}">⏸️</button>
            <button type="button" class="mn-btn act-sound" title="${tr('Toggle Sound (M)', 'Son (M)', 'Sonido (M)')}">${prefs.sound ? '🔊' : '🔇'}</button>
            <select class="mn-sel act-theme" title="${tr('Board Theme', 'Thème du plateau', 'Tema')}">
              <option value="slate">🌌 ${tr('Slate', 'Ardoise', 'Pizarra')}</option>
              <option value="ocean">🌊 ${tr('Ocean', 'Océan', 'Océano')}</option>
              <option value="emerald">🌿 ${tr('Emerald', 'Émeraude', 'Esmeralda')}</option>
              <option value="light">☀️ ${tr('Light', 'Clair', 'Claro')}</option>
            </select>
            <button type="button" class="mn-btn act-stats" title="${tr('Stats & Best Times', 'Statistiques & Records', 'Estadísticas')}">🏆</button>
          </div>
        </div>

        <div class="mn-hud">
          <div class="mn-pill mines" title="${tr('Remaining mines', 'Mines restantes', 'Minas restantes')}">
            <span class="mn-pill-ico">💣</span>
            <span class="mn-pill-val act-mines-left">010</span>
          </div>
          <button type="button" class="mn-face-btn act-new" title="${tr('New Game (N / F2)', 'Nouvelle partie (N / F2)', 'Nueva partida (N / F2)')}">😎</button>
          <div class="mn-pill timer" title="${tr('Elapsed time', 'Temps écoulé', 'Tiempo')}">
            <span class="mn-pill-ico">⏱️</span>
            <span class="mn-pill-val act-timer">00:00</span>
          </div>
        </div>

        <div class="mn-prog-wrap">
          <div class="mn-prog-track"><div class="mn-prog-fill"></div></div>
          <span class="mn-prog-pct">0%</span>
        </div>

        <div class="mn-stage">
          <div class="mn-board-wrap">
            <div class="mn-grid"></div>
            <div class="mn-pause-overlay">
              <div style="font-size:2.4rem">⏸️</div>
              <strong style="font-size:1.05rem">${tr('Game Paused', 'Partie en pause', 'Juego en pausa')}</strong>
              <button type="button" class="mn-btn primary act-resume">▶️ ${tr('Resume', 'Reprendre', 'Reanudar')}</button>
            </div>
          </div>
        </div>

        <canvas class="mn-confetti"></canvas>

        <div class="mn-banner">
          <div class="mn-banner-txt">
            <strong class="mn-banner-title"></strong>
            <small class="mn-banner-sub"></small>
          </div>
          <button type="button" class="mn-btn primary act-banner-new">🔄 ${tr('Play Again', 'Rejouer', 'Jugar de nuevo')}</button>
        </div>

        <div class="mn-foot">
          <span class="mn-foot-hint">${tr('Left click: Reveal · Right click: Flag · Click number: Fast Chord', 'Clic gauche : Révéler · Clic droit : Drapeau · Clic sur un chiffre : Ouverture rapide', 'Clic izq.: Revelar · Clic der.: Bandera · Clic en número: Apertura rápida')}</span>
          <span class="mn-foot-best"></span>
        </div>

        <!-- Custom Board Modal -->
        <div class="mn-modal-bg mn-custom-modal">
          <div class="mn-modal">
            <h3>⚙️ ${tr('Custom Grid', 'Grille personnalisée', 'Tablero personalizado')}</h3>
            <div class="mn-form-grid">
              <label class="mn-field">
                <span>${tr('Columns (6–36)', 'Colonnes (6–36)', 'Columnas')}</span>
                <input type="number" class="mn-in-cols" min="6" max="36" value="${prefs.customCols}">
              </label>
              <label class="mn-field">
                <span>${tr('Rows (6–24)', 'Lignes (6–24)', 'Filas')}</span>
                <input type="number" class="mn-in-rows" min="6" max="24" value="${prefs.customRows}">
              </label>
              <label class="mn-field">
                <span>${tr('Mines', 'Mines', 'Minas')}</span>
                <input type="number" class="mn-in-mines" min="1" max="400" value="${prefs.customMines}">
              </label>
            </div>
            <div class="mn-modal-acts">
              <button type="button" class="mn-btn act-cust-cancel">${tr('Cancel', 'Annuler', 'Cancelar')}</button>
              <button type="button" class="mn-btn primary act-cust-go">🚀 ${tr('Start', 'Lancer', 'Iniciar')}</button>
            </div>
          </div>
        </div>

        <!-- Stats Modal -->
        <div class="mn-modal-bg mn-stats-modal">
          <div class="mn-modal">
            <h3>🏆 ${tr('Mines Statistics', 'Statistiques Démineur', 'Estadísticas')}</h3>
            <div class="mn-stats-grid">
              <div class="mn-stat-card"><span>${tr('Games Played', 'Parties jouées', 'Jugadas')}</span><strong class="st-played">0</strong></div>
              <div class="mn-stat-card"><span>${tr('Win Rate', 'Taux de victoire', 'Victorias')}</span><strong class="st-rate">0%</strong></div>
              <div class="mn-stat-card"><span>${tr('Current Streak', 'Série en cours', 'Racha actual')}</span><strong class="st-streak">0</strong></div>
              <div class="mn-stat-card"><span>${tr('Best Streak', 'Meilleure série', 'Mejor racha')}</span><strong class="st-best-streak">0</strong></div>
            </div>
            <div class="mn-records-list">
              <div class="mn-rec-row"><span>🟢 ${tr('Beginner (9×9)', 'Débutant (9×9)', 'Principiante')}</span><strong class="st-rec-easy">—</strong></div>
              <div class="mn-rec-row"><span>🟡 ${tr('Medium (16×16)', 'Intermédiaire (16×16)', 'Medio')}</span><strong class="st-rec-medium">—</strong></div>
              <div class="mn-rec-row"><span>🔴 ${tr('Expert (30×16)', 'Expert (30×16)', 'Experto')}</span><strong class="st-rec-hard">—</strong></div>
            </div>
            <div class="mn-modal-acts">
              <button type="button" class="mn-btn act-stats-reset">🗑️ ${tr('Reset', 'Réinitialiser', 'Reiniciar')}</button>
              <button type="button" class="mn-btn primary act-stats-close">${tr('Close', 'Fermer', 'Cerrar')}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const shell = meta.bodyEl.querySelector('.mn-shell');
    const stageEl = shell.querySelector('.mn-stage');
    const gridEl = shell.querySelector('.mn-grid');
    const minesLeftEl = shell.querySelector('.act-mines-left');
    const timerEl = shell.querySelector('.act-timer');
    const faceBtn = shell.querySelector('.act-new');
    const progFill = shell.querySelector('.mn-prog-fill');
    const progPct = shell.querySelector('.mn-prog-pct');
    const pauseOverlay = shell.querySelector('.mn-pause-overlay');
    const bannerEl = shell.querySelector('.mn-banner');
    const bannerTitle = shell.querySelector('.mn-banner-title');
    const bannerSub = shell.querySelector('.mn-banner-sub');
    const footBestEl = shell.querySelector('.mn-foot-best');
    const confettiCanvas = shell.querySelector('.mn-confetti');
    const customModal = shell.querySelector('.mn-custom-modal');
    const statsModal = shell.querySelector('.mn-stats-modal');
    const themeSel = shell.querySelector('.act-theme');
    themeSel.value = prefs.theme;

    let timerHandle = null;
    let confettiRaf = null;
    let cellEls = [];
    let chordHighlightIdxs = [];

    function idxOf(r, c) { return r * g.cols + c; }
    function neighbors(idx) {
      const r = Math.floor(idx / g.cols);
      const c = idx % g.cols;
      const out = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < g.rows && nc >= 0 && nc < g.cols) out.push(nr * g.cols + nc);
        }
      }
      return out;
    }

    function stopTimer() {
      if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
    }

    function startTimer() {
      stopTimer();
      timerHandle = setInterval(() => {
        if (g.status === 'playing') {
          g.elapsed += 1;
          timerEl.textContent = fmtTime(g.elapsed);
          if (g.elapsed % 5 === 0) persistState();
        }
      }, 1000);
    }

    function stopConfetti() {
      if (confettiRaf) { cancelAnimationFrame(confettiRaf); confettiRaf = null; }
      const ctx = confettiCanvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }

    function launchConfetti() {
      stopConfetti();
      const rect = shell.getBoundingClientRect();
      confettiCanvas.width = Math.max(1, Math.floor(rect.width));
      confettiCanvas.height = Math.max(1, Math.floor(rect.height));
      const ctx = confettiCanvas.getContext('2d');
      const colors = ['#38bdf8', '#4ade80', '#fbbf24', '#f472b6', '#a78bfa', '#fb7185'];
      const parts = Array.from({ length: 85 }, () => ({
        x: Math.random() * confettiCanvas.width,
        y: -15 - Math.random() * 140,
        vx: (Math.random() - 0.5) * 3.8,
        vy: 2.2 + Math.random() * 3.6,
        sz: 5 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.2,
        col: colors[Math.floor(Math.random() * colors.length)],
      }));
      let frames = 0;
      function tick() {
        frames++;
        ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        let alive = 0;
        for (const p of parts) {
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.04;
          p.rot += p.vr;
          if (p.y < confettiCanvas.height + 24) alive++;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.col;
          ctx.fillRect(-p.sz / 2, -p.sz / 2, p.sz, p.sz * 0.65);
          ctx.restore();
        }
        if (alive > 0 && frames < 220) {
          confettiRaf = requestAnimationFrame(tick);
        } else {
          ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
          confettiRaf = null;
        }
      }
      confettiRaf = requestAnimationFrame(tick);
    }

    function fitCellSize() {
      const sw = Math.max(260, stageEl.clientWidth - 56);
      const sh = Math.max(220, stageEl.clientHeight - 48);
      const byW = Math.floor((sw - (g.cols - 1) * 3) / g.cols);
      const byH = Math.floor((sh - (g.rows - 1) * 3) / g.rows);
      const px = Math.max(22, Math.min(42, Math.min(byW, byH)));
      shell.style.setProperty('--mn-cell', px + 'px');
    }

    function clearHint() {
      if (g.hintIdx >= 0 && cellEls[g.hintIdx]) {
        cellEls[g.hintIdx].classList.remove('hint-safe', 'hint-mine');
      }
      g.hintIdx = -1;
      g.hintKind = '';
    }

    function clearChordHighlight() {
      chordHighlightIdxs.forEach(i => { if (cellEls[i]) cellEls[i].classList.remove('chord-hl'); });
      chordHighlightIdxs = [];
    }

    function persistState() {
      if (g.status === 'won' || g.status === 'lost' || !g.placed) {
        try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
        return;
      }
      saveJson(SAVE_KEY, {
        diff: g.diff,
        cols: g.cols,
        rows: g.rows,
        mines: g.mines,
        elapsed: g.elapsed,
        usedHint: g.usedHint,
        cells: g.cells.map(c => [c.mine ? 1 : 0, c.adj, c.state]),
      });
    }

    function updateHud() {
      const left = g.mines - g.flags;
      const sign = left < 0 ? '-' : '';
      minesLeftEl.textContent = sign + String(Math.abs(left)).padStart(3, '0');
      timerEl.textContent = fmtTime(g.elapsed);

      const safeTotal = Math.max(1, g.cols * g.rows - g.mines);
      const pct = Math.min(100, Math.round((g.revealed / safeTotal) * 100));
      progFill.style.width = pct + '%';
      progPct.textContent = pct + '%';

      if (g.status === 'won') faceBtn.textContent = '🏆';
      else if (g.status === 'lost') faceBtn.textContent = '💥';
      else if (g.status === 'paused') faceBtn.textContent = '😴';
      else faceBtn.textContent = '😎';

      pauseOverlay.classList.toggle('show', g.status === 'paused');
      shell.querySelector('.act-pause').classList.toggle('is-on', g.status === 'paused');

      // Difficulty buttons
      shell.querySelectorAll('.mn-diff-seg button').forEach(b => {
        b.classList.toggle('active', b.dataset.diff === g.diff);
      });

      // Best time footer
      const bt = stats.bestTime && stats.bestTime[g.diff];
      footBestEl.textContent = bt != null
        ? `🏅 ${tr('Best:', 'Record :', 'Récord:')} ${fmtTime(bt)}`
        : `${g.cols}×${g.rows} · ${g.mines} 💣`;
    }

    function renderCell(i) {
      const el = cellEls[i];
      const c = g.cells[i];
      if (!el || !c) return;
      el.className = 'mn-cell';
      el.textContent = '';

      if (c.state === 0) {
        el.classList.add('closed');
        if (g.status === 'lost' && c.mine) {
          el.classList.remove('closed');
          el.classList.add('open', 'mine');
          el.textContent = '💣';
        }
      } else if (c.state === 2) {
        if (g.status === 'lost' && !c.mine) {
          el.classList.add('open', 'mine-wrong');
          el.textContent = '❌';
        } else {
          el.classList.add('closed', 'flagged');
          el.textContent = '🚩';
        }
      } else if (c.state === 3) {
        el.classList.add('closed', 'question');
        el.textContent = '?';
      } else if (c.state === 1) {
        el.classList.add('open');
        if (c.mine) {
          el.classList.add(i === g.boomIdx ? 'mine-boom' : 'mine');
          el.textContent = i === g.boomIdx ? '💥' : '💣';
        } else if (c.adj > 0) {
          el.classList.add('has-num', 'mn-n' + c.adj);
          el.textContent = String(c.adj);
        }
      }

      if (i === g.hintIdx && c.state !== 1) {
        el.classList.add(g.hintKind === 'mine' ? 'hint-mine' : 'hint-safe');
      }
    }

    function buildGridDom() {
      gridEl.innerHTML = '';
      gridEl.style.gridTemplateColumns = `repeat(${g.cols}, var(--mn-cell))`;
      cellEls = new Array(g.cols * g.rows);
      const frag = document.createDocumentFragment();
      for (let i = 0; i < g.cols * g.rows; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mn-cell closed';
        btn.dataset.i = String(i);
        cellEls[i] = btn;
        frag.appendChild(btn);
      }
      gridEl.appendChild(frag);
      fitCellSize();
      for (let i = 0; i < g.cells.length; i++) renderCell(i);
    }

    function placeMinesSafe(firstIdx) {
      const total = g.cols * g.rows;
      const forbidden = new Set([firstIdx]);
      if (total - 9 >= g.mines) {
        neighbors(firstIdx).forEach(n => forbidden.add(n));
      }
      const pool = [];
      for (let i = 0; i < total; i++) {
        if (!forbidden.has(i)) pool.push(i);
      }
      // Fisher-Yates shuffle
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const count = Math.min(g.mines, pool.length);
      for (let k = 0; k < count; k++) {
        g.cells[pool[k]].mine = true;
      }
      // Compute adjacent mine counts
      for (let i = 0; i < total; i++) {
        if (g.cells[i].mine) continue;
        let cnt = 0;
        for (const n of neighbors(i)) {
          if (g.cells[n].mine) cnt++;
        }
        g.cells[i].adj = cnt;
      }
      g.placed = true;
    }

    function finishGame(won) {
      stopTimer();
      g.status = won ? 'won' : 'lost';
      clearHint();
      clearChordHighlight();
      try { localStorage.removeItem(SAVE_KEY); } catch (e) {}

      if (won) {
        // Auto-flag any unflagged mines
        for (let i = 0; i < g.cells.length; i++) {
          if (g.cells[i].mine && g.cells[i].state !== 2) {
            g.cells[i].state = 2;
            g.flags++;
          }
          renderCell(i);
        }
        stats.played++;
        stats.won++;
        stats.streak++;
        if (stats.streak > stats.bestStreak) stats.bestStreak = stats.streak;
        let isRecord = false;
        if (g.diff in stats.bestTime && !g.usedHint) {
          if (stats.bestTime[g.diff] === null || g.elapsed < stats.bestTime[g.diff]) {
            stats.bestTime[g.diff] = g.elapsed;
            isRecord = true;
          }
        }
        saveJson(STATS_KEY, stats);
        playSfx('win', prefs.sound);
        launchConfetti();
        bannerEl.className = 'mn-banner show win';
        bannerTitle.textContent = isRecord
          ? `🏅 ${tr('Victory — New Record!', 'Victoire — Nouveau record !', '¡Victoria — Nuevo récord!')}`
          : `🎉 ${tr('Field Cleared!', 'Champ déminé avec succès !', '¡Campo despejado!')}`;
        bannerSub.textContent = `${tr('Time:', 'Temps :', 'Tiempo:')} ${fmtTime(g.elapsed)} · ${tr('Streak:', 'Série :', 'Racha:')} ${stats.streak}${g.usedHint ? ' · 💡 ' + tr('Hint used', 'Indice utilisé') : ''}`;
      } else {
        for (let i = 0; i < g.cells.length; i++) renderCell(i);
        stats.played++;
        stats.streak = 0;
        saveJson(STATS_KEY, stats);
        playSfx('boom', prefs.sound);
        bannerEl.className = 'mn-banner show lose';
        bannerTitle.textContent = `💥 ${tr('Boom! You hit a mine.', 'Boum ! Vous avez touché une mine.', '¡Bum! Tocaste una mina.')}`;
        bannerSub.textContent = `${tr('Cleared', 'Dégagé')} ${progPct.textContent} · ${fmtTime(g.elapsed)}`;
      }
      updateHud();
    }

    function revealCell(idx) {
      if (g.status === 'won' || g.status === 'lost' || g.status === 'paused') return;
      const cell = g.cells[idx];
      if (!cell || cell.state === 2 || cell.state === 1) return;

      clearHint();
      if (!g.placed) {
        placeMinesSafe(idx);
        g.status = 'playing';
        startTimer();
      }

      if (cell.mine) {
        cell.state = 1;
        g.boomIdx = idx;
        finishGame(false);
        return;
      }

      // Iterative BFS flood-fill for 0-adjacent pockets
      const queue = [idx];
      let openedNow = 0;
      while (queue.length) {
        const cur = queue.shift();
        const cc = g.cells[cur];
        if (!cc || cc.state === 1 || cc.state === 2 || cc.mine) continue;
        cc.state = 1;
        g.revealed++;
        openedNow++;
        renderCell(cur);
        if (cc.adj === 0) {
          for (const nb of neighbors(cur)) {
            if (g.cells[nb].state === 0 || g.cells[nb].state === 3) {
              queue.push(nb);
            }
          }
        }
      }

      if (openedNow > 3) playSfx('cascade', prefs.sound);
      else if (openedNow > 0) playSfx('open', prefs.sound);

      const safeTotal = g.cols * g.rows - g.mines;
      if (g.revealed >= safeTotal) {
        finishGame(true);
      } else {
        updateHud();
        persistState();
      }
    }

    function toggleFlag(idx) {
      if (g.status === 'won' || g.status === 'lost' || g.status === 'paused') return;
      const cell = g.cells[idx];
      if (!cell || cell.state === 1) return;
      clearHint();
      if (cell.state === 0) {
        cell.state = 2;
        g.flags++;
        playSfx('flag', prefs.sound);
      } else if (cell.state === 2) {
        cell.state = 0;
        g.flags--;
        playSfx('unflag', prefs.sound);
      } else {
        cell.state = 0;
      }
      renderCell(idx);
      updateHud();
      if (g.placed) persistState();
    }

    function chordCell(idx) {
      if (g.status !== 'playing') return;
      const cell = g.cells[idx];
      if (!cell || cell.state !== 1 || cell.adj <= 0) return;
      const nbs = neighbors(idx);
      let flagCnt = 0;
      const closed = [];
      for (const n of nbs) {
        if (g.cells[n].state === 2) flagCnt++;
        else if (g.cells[n].state === 0 || g.cells[n].state === 3) closed.push(n);
      }
      if (flagCnt === cell.adj && closed.length) {
        for (const n of closed) {
          if (g.status !== 'playing') break;
          revealCell(n);
        }
      }
    }

    function findSmartHint() {
      if (g.status === 'won' || g.status === 'lost' || g.status === 'paused') return;
      if (!g.placed) {
        const mid = idxOf(Math.floor(g.rows / 2), Math.floor(g.cols / 2));
        return { idx: mid, kind: 'safe' };
      }
      // 1. Deterministic safe move (open number already satisfied by flags)
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c.state !== 1 || c.adj <= 0) continue;
        const nbs = neighbors(i);
        const flagged = nbs.filter(n => g.cells[n].state === 2);
        const closed = nbs.filter(n => g.cells[n].state === 0 || g.cells[n].state === 3);
        if (flagged.length === c.adj && closed.length) {
          const safeNb = closed.find(n => !g.cells[n].mine);
          if (safeNb !== undefined) return { idx: safeNb, kind: 'safe' };
        }
      }
      // 2. Deterministic mine to flag (closed + flagged === adj)
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c.state !== 1 || c.adj <= 0) continue;
        const nbs = neighbors(i);
        const flagged = nbs.filter(n => g.cells[n].state === 2);
        const closed = nbs.filter(n => g.cells[n].state === 0 || g.cells[n].state === 3);
        if (flagged.length + closed.length === c.adj && closed.length) {
          const mineNb = closed.find(n => g.cells[n].mine);
          if (mineNb !== undefined) return { idx: mineNb, kind: 'mine' };
        }
      }
      // 3. Safe frontier fallback
      const frontierSafe = [];
      const anySafe = [];
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (!c.mine && (c.state === 0 || c.state === 3)) {
          anySafe.push(i);
          if (neighbors(i).some(n => g.cells[n].state === 1)) frontierSafe.push(i);
        }
      }
      const pickList = frontierSafe.length ? frontierSafe : anySafe;
      if (!pickList.length) return null;
      return { idx: pickList[Math.floor(Math.random() * pickList.length)], kind: 'safe' };
    }

    function startNewGame(diffKey, customOpts) {
      stopTimer();
      stopConfetti();
      clearHint();
      clearChordHighlight();
      bannerEl.className = 'mn-banner';

      const d = diffKey || g.diff || 'easy';
      g.diff = d;
      if (d === 'custom' && customOpts) {
        g.cols = Math.max(6, Math.min(36, parseInt(customOpts.cols, 10) || 14));
        g.rows = Math.max(6, Math.min(24, parseInt(customOpts.rows, 10) || 12));
        const maxM = Math.max(1, g.cols * g.rows - 9);
        g.mines = Math.max(1, Math.min(maxM, parseInt(customOpts.mines, 10) || 28));
        prefs.customCols = g.cols;
        prefs.customRows = g.rows;
        prefs.customMines = g.mines;
      } else if (PRESETS[d]) {
        g.cols = PRESETS[d].cols;
        g.rows = PRESETS[d].rows;
        g.mines = PRESETS[d].mines;
      } else {
        g.cols = prefs.customCols;
        g.rows = prefs.customRows;
        g.mines = Math.min(prefs.customMines, Math.max(1, g.cols * g.rows - 9));
      }
      prefs.diff = g.diff;
      saveJson(PREFS_KEY, prefs);

      g.status = 'ready';
      g.placed = false;
      g.elapsed = 0;
      g.flags = 0;
      g.revealed = 0;
      g.usedHint = false;
      g.boomIdx = -1;
      g.cells = Array.from({ length: g.cols * g.rows }, () => ({ mine: false, adj: 0, state: 0 }));

      try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
      buildGridDom();
      updateHud();
    }

    function tryRestoreGame() {
      const saved = loadJson(SAVE_KEY, null);
      if (!saved || !Array.isArray(saved.cells) || !saved.cols || !saved.rows) return false;
      if (saved.cells.length !== saved.cols * saved.rows) return false;
      g.diff = saved.diff || 'easy';
      g.cols = saved.cols;
      g.rows = saved.rows;
      g.mines = saved.mines;
      g.elapsed = saved.elapsed || 0;
      g.usedHint = !!saved.usedHint;
      g.placed = true;
      g.status = 'playing';
      g.boomIdx = -1;
      g.flags = 0;
      g.revealed = 0;
      g.cells = saved.cells.map(tuple => {
        const st = Number(tuple[2] || 0);
        if (st === 2) g.flags++;
        if (st === 1) g.revealed++;
        return { mine: !!tuple[0], adj: Number(tuple[1] || 0), state: st };
      });
      buildGridDom();
      updateHud();
      startTimer();
      return true;
    }

    function setFlagMode(on) {
      g.flagMode = !!on;
      const btn = shell.querySelector('.act-flagmode');
      btn.classList.toggle('is-on', g.flagMode);
      btn.innerHTML = g.flagMode
        ? `🚩 <span class="act-fm-lbl">${tr('Flag', 'Drapeau', 'Bandera')}</span>`
        : `⛏️ <span class="act-fm-lbl">${tr('Dig', 'Creuser', 'Cavar')}</span>`;
    }

    function togglePause() {
      if (g.status === 'playing') {
        g.status = 'paused';
        stopTimer();
        updateHud();
      } else if (g.status === 'paused') {
        g.status = 'playing';
        startTimer();
        updateHud();
      }
    }

    function openStatsModal() {
      const rate = stats.played ? Math.round((stats.won / stats.played) * 100) : 0;
      statsModal.querySelector('.st-played').textContent = String(stats.played);
      statsModal.querySelector('.st-rate').textContent = rate + '%';
      statsModal.querySelector('.st-streak').textContent = String(stats.streak);
      statsModal.querySelector('.st-best-streak').textContent = String(stats.bestStreak);
      statsModal.querySelector('.st-rec-easy').textContent = stats.bestTime.easy != null ? fmtTime(stats.bestTime.easy) : '—';
      statsModal.querySelector('.st-rec-medium').textContent = stats.bestTime.medium != null ? fmtTime(stats.bestTime.medium) : '—';
      statsModal.querySelector('.st-rec-hard').textContent = stats.bestTime.hard != null ? fmtTime(stats.bestTime.hard) : '—';
      statsModal.classList.add('open');
    }

    /* ── Grid Mouse / Touch Interaction ───────────────────────────────── */
    let longPressTimer = null;
    let longPressFired = false;

    gridEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const btn = e.target.closest('.mn-cell');
      if (!btn) return;
      toggleFlag(Number(btn.dataset.i));
    });

    gridEl.addEventListener('mousedown', (e) => {
      if (g.status === 'won' || g.status === 'lost' || g.status === 'paused') return;
      const btn = e.target.closest('.mn-cell');
      if (!btn) return;
      const idx = Number(btn.dataset.i);
      const cell = g.cells[idx];
      if (e.button === 0 || e.button === 1) {
        faceBtn.textContent = '😮';
        if (cell && cell.state === 1 && cell.adj > 0) {
          clearChordHighlight();
          neighbors(idx).forEach(n => {
            if (g.cells[n].state === 0 || g.cells[n].state === 3) {
              chordHighlightIdxs.push(n);
              if (cellEls[n]) cellEls[n].classList.add('chord-hl');
            }
          });
        }
      }
      if (e.button === 1) {
        e.preventDefault();
        chordCell(idx);
      }
    });

    const onMouseUp = () => {
      clearChordHighlight();
      if (g.status === 'ready' || g.status === 'playing') faceBtn.textContent = '😎';
    };
    window.addEventListener('mouseup', onMouseUp);

    gridEl.addEventListener('click', (e) => {
      if (longPressFired) { longPressFired = false; return; }
      const btn = e.target.closest('.mn-cell');
      if (!btn) return;
      const idx = Number(btn.dataset.i);
      const cell = g.cells[idx];
      if (!cell) return;
      if (cell.state === 1 && cell.adj > 0) {
        chordCell(idx);
        return;
      }
      if (g.flagMode || e.shiftKey) toggleFlag(idx);
      else revealCell(idx);
    });

    // Touch long-press to place flag effortlessly on mobile/tablet
    gridEl.addEventListener('touchstart', (e) => {
      const btn = e.target.closest('.mn-cell');
      if (!btn) return;
      longPressFired = false;
      const idx = Number(btn.dataset.i);
      longPressTimer = setTimeout(() => {
        longPressFired = true;
        toggleFlag(idx);
      }, 420);
    }, { passive: true });
    gridEl.addEventListener('touchend', () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } });
    gridEl.addEventListener('touchmove', () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } });

    /* ── Toolbar & Modal Wiring ───────────────────────────────────────── */
    shell.querySelectorAll('.mn-diff-seg button').forEach(btn => {
      btn.onclick = () => {
        const d = btn.dataset.diff;
        if (d === 'custom') {
          shell.querySelector('.mn-in-cols').value = prefs.customCols;
          shell.querySelector('.mn-in-rows').value = prefs.customRows;
          shell.querySelector('.mn-in-mines').value = prefs.customMines;
          customModal.classList.add('open');
        } else {
          startNewGame(d);
        }
      };
    });

    customModal.onclick = (e) => { if (e.target === customModal) customModal.classList.remove('open'); };
    shell.querySelector('.act-cust-cancel').onclick = () => customModal.classList.remove('open');
    shell.querySelector('.act-cust-go').onclick = () => {
      const cols = parseInt(shell.querySelector('.mn-in-cols').value, 10) || 14;
      const rows = parseInt(shell.querySelector('.mn-in-rows').value, 10) || 12;
      const mines = parseInt(shell.querySelector('.mn-in-mines').value, 10) || 28;
      customModal.classList.remove('open');
      startNewGame('custom', { cols, rows, mines });
    };

    faceBtn.onclick = () => startNewGame(g.diff);
    shell.querySelector('.act-banner-new').onclick = () => startNewGame(g.diff);
    shell.querySelector('.act-flagmode').onclick = () => setFlagMode(!g.flagMode);
    shell.querySelector('.act-pause').onclick = togglePause;
    shell.querySelector('.act-resume').onclick = togglePause;

    shell.querySelector('.act-hint').onclick = () => {
      const h = findSmartHint();
      if (!h) return;
      clearHint();
      g.hintIdx = h.idx;
      g.hintKind = h.kind;
      g.usedHint = true;
      renderCell(h.idx);
      playSfx('hint', prefs.sound);
      if (typeof showToast === 'function') {
        showToast(
          h.kind === 'mine'
            ? '💡 ' + tr('Red cell is a mine — place a flag!', 'Case rouge = mine certaine, posez un drapeau !', '¡Casilla roja = mina segura!')
            : '💡 ' + tr('Green cell is safe to reveal!', 'Case verte = sûre à révéler !', '¡Casilla verde = segura!'),
          'ok'
        );
      }
    };

    shell.querySelector('.act-sound').onclick = (e) => {
      prefs.sound = !prefs.sound;
      saveJson(PREFS_KEY, prefs);
      e.currentTarget.textContent = prefs.sound ? '🔊' : '🔇';
    };

    themeSel.onchange = () => {
      prefs.theme = themeSel.value;
      shell.dataset.theme = prefs.theme;
      saveJson(PREFS_KEY, prefs);
    };

    shell.querySelector('.act-stats').onclick = openStatsModal;
    statsModal.onclick = (e) => { if (e.target === statsModal) statsModal.classList.remove('open'); };
    shell.querySelector('.act-stats-close').onclick = () => statsModal.classList.remove('open');
    shell.querySelector('.act-stats-reset').onclick = () => {
      if (!confirm(tr('Reset all Mines statistics and records?', 'Réinitialiser toutes les statistiques et records du Démineur ?'))) return;
      Object.assign(stats, defaultStats());
      saveJson(STATS_KEY, stats);
      openStatsModal();
      updateHud();
    };

    // Keyboard shortcuts when Mines window is focused
    const onKey = (e) => {
      if (typeof focusedWindowId !== 'undefined' && focusedWindowId !== meta.id) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'F2' || e.key === 'n' || e.key === 'N') { e.preventDefault(); startNewGame(g.diff); }
      else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); shell.querySelector('.act-hint').click(); }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); setFlagMode(!g.flagMode); }
      else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); togglePause(); }
      else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); shell.querySelector('.act-sound').click(); }
    };
    window.addEventListener('keydown', onKey);

    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => fitCellSize());
      ro.observe(stageEl);
    }

    meta.cleanups.push(() => {
      stopTimer();
      stopConfetti();
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKey);
      if (ro) ro.disconnect();
    });

    meta._minesApi = {
      focus: () => fitCellSize(),
      newGame: (d) => startNewGame(d),
    };

    if (!tryRestoreGame()) {
      startNewGame(prefs.diff || 'easy');
    }
    return meta;
  };
})();
