/* TimeBoard 掛機戰鬥畫面：只負責表演與掛機擊敗數，不影響 XP。
   數值由 plus.js 算好後傳入；擊敗數先存在裝置，再由 plus.js 同步到試算表。 */
const TimeBattle = (() => {
  const H = 78;            // 邏輯高度（像素畫的 1 格）
  const GROUND = 62;       // 腳底的位置
  const FRAME = 64;
  const STORE = 'timeboard-idle';
  // partners.png：每列一種型態，欄位依序是各動作的影格
  const PARTNER = { w: 52, h: 60, foot: 58 };
  const ACTS = { idle: [0, 16, 110], move: [16, 8, 83], attack: [24, 11, 58], special: [35, 9, 80], hurt: [44, 5, 90], victory: [49, 9, 95] };
  const HIT_DELAY = 260; // 出手到命中的毫秒數
  const ROWS = { idle: 0, attack: 1, hit: 2, death: 3 };
  // foot：影格內腳底的 y 座標；hp：血量倍率
  const MONSTERS = [
    { name: '風元素', foot: 48, hp: 1, frames: { idle: 6, attack: 6, hit: 4, death: 6 } },
    { name: '暗影火', foot: 50, hp: 1.3, frames: { idle: 6, attack: 6, hit: 4, death: 6 } },
    { name: '岩石巨像', foot: 49, hp: 2, frames: { idle: 6, attack: 4, hit: 4, death: 4 } }
  ];
  const AVERAGE_HP = MONSTERS.reduce((n, m) => n + m.hp, 0) / MONSTERS.length;
  // 每個階級一種場景：天空上、天空下、遠山、近山、地面、地面深色
  const SCENES = {
    E: ['#7dd3fc', '#e0f2fe', '#86c5a4', '#5aa67c', '#65a30d', '#4d7c0f'],
    D: ['#5eead4', '#ccfbf1', '#3f8f7a', '#27695a', '#3f7d3a', '#2c5e2a'],
    C: ['#fdba74', '#ffedd5', '#d08a5b', '#a9643c', '#c98f4e', '#9a6732'],
    B: ['#1e3a8a', '#93c5fd', '#7f9cc9', '#56729f', '#cbd5e1', '#94a3b8'],
    A: ['#450a0a', '#f97316', '#7f1d1d', '#521414', '#57413c', '#3b2a27'],
    S: ['#1e1b4b', '#a78bfa', '#6d5bb5', '#46398a', '#d6b85a', '#a3832f']
  };
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  let root = null, canvas, ctx, floats, W = 160;
  let stats = null;
  let mode = 'fight', modeAt = 0, scroll = 0;
  let foe = null, nextHit = 0, nextFoeHit = 0, hits = 0, heroAct = 'idle', heroAt = 0, pending = null, hurtAt = 0;
  let last = 0, record = load();
  const sheet = new Image();
  sheet.src = 'battle.png';
  const partners = new Image();
  partners.src = 'partners.png';

  function load() {
    try {
      const r = JSON.parse(localStorage.getItem(STORE));
      if (r && r.kills >= 0 && r.at > 0) return { kills: r.kills, at: Math.min(r.at, Date.now()) };
    } catch (_) { /* 無法使用儲存空間時，從零開始 */ }
    return { kills: 0, at: Date.now() };
  }
  function save() {
    record.at = Date.now();
    try { localStorage.setItem(STORE, JSON.stringify(record)); } catch (_) { /* 同上 */ }
  }

  const foeHp = kind => stats.foeHp * MONSTERS[kind].hp;
  /** 平均幾秒擊敗一隻，包含倒下與前進的時間 */
  const secondsPerKill = s => s.foeHp * AVERAGE_HP / s.dps + 2;

  /** 離開期間的擊敗數，有上限 */
  function settleIdle() {
    const away = (Date.now() - record.at) / 1000;
    if (away < 60) return;
    const counted = Math.min(away, stats.capHours * 3600);
    const kills = Math.floor(counted / secondsPerKill(stats));
    record.kills += kills;
    save();
    const minutes = Math.floor(counted / 60);
    const text = minutes >= 60 ? `${Math.floor(minutes / 60)} 小時${minutes % 60 ? ` ${minutes % 60} 分` : ''}` : `${minutes} 分鐘`;
    root.querySelector('.battle-idle').textContent = `💤 掛機 ${text}${away > counted ? '（已達上限）' : ''}，擊敗 ${kills.toLocaleString()} 隻`;
    showKills();
  }
  const showKills = () => { root.querySelector('.battle-kills').textContent = `累計擊敗 ${record.kills.toLocaleString()} 隻`; };

  function spawn(now) {
    const kind = record.kills % MONSTERS.length;
    foe = { kind, hp: foeHp(kind), max: foeHp(kind), act: 'idle', at: now };
  }
  function start(name, now) { mode = name; modeAt = now; }
  function act(name, now) { heroAct = name; heroAt = now; }

  function float(text, kind, onHero) {
    if (still.matches) return;
    const el = document.createElement('span');
    el.className = `battle-float ${kind}`;
    el.textContent = text;
    el.style.left = `${onHero ? 26 : 70 + Math.random() * 8}%`;
    el.addEventListener('animationend', () => el.remove());
    floats.append(el);
  }

  function damage(amount, kind, now) {
    foe.hp = Math.max(0, foe.hp - amount);
    float(Math.round(amount).toLocaleString(), kind);
    [foe.act, foe.at] = [foe.hp ? 'hit' : 'death', now];
    if (foe.hp) return;
    record.kills++;
    save();
    showKills();
    start('win', now);
  }

  function update(now, dt) {
    if (mode === 'win' && now - modeAt > 900) { start('walk', now); act('move', now); foe = null; }
    if (mode === 'win' && heroAct !== 'victory' && now - modeAt > 300) act('victory', now);
    if (mode === 'walk') {
      scroll += dt * 0.045;
      if (!foe && now - modeAt > 500) spawn(now);
      if (now - modeAt > 1250) { start('fight', now); act('idle', now); nextHit = now + 250; nextFoeHit = now + 1600; }
    }
    if (mode !== 'fight') return;
    if (pending && now >= pending.at) {
      const hit = pending;
      pending = null;
      damage(hit.amount, hit.kind, now);
    } else if (!pending && now >= nextHit) {
      nextHit = now + stats.interval * 1000;
      hits++;
      const skill = hits % 4 === 0, crit = Math.random() < stats.crit;
      act(skill ? 'special' : 'attack', now);
      pending = {
        at: now + HIT_DELAY, kind: crit ? 'crit' : skill ? 'skill' : '',
        amount: stats.atk * (skill ? stats.skill : 1) * (crit ? 2 : 1) * (0.9 + Math.random() * 0.2)
      };
    } else if (now >= nextFoeHit && foe.act === 'idle') {
      nextFoeHit = now + 2600;
      [foe.act, foe.at] = ['attack', now];
      hurtAt = now + 270;
    }
    if (hurtAt && now >= hurtAt) {
      hurtAt = 0;
      if (heroAct === 'idle') act('hurt', now);
    }
  }

  function scenery() {
    const [top, low, far, near, ground, dark] = SCENES[stats.rank];
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, top); sky.addColorStop(1, low);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    for (const [color, speed, base, size] of [[far, .25, 38, 11], [near, .5, 48, 7]]) {
      ctx.fillStyle = color;
      for (let x = 0; x < W; x++) {
        const s = x + Math.floor(scroll * speed);
        const y = Math.round(base - size * (Math.sin(s / 17) * .6 + Math.sin(s / 7.3) * .25));
        ctx.fillRect(x, y, 1, GROUND - y);
      }
    }
    ctx.fillStyle = ground;
    ctx.fillRect(0, GROUND - 5, W, H);
    ctx.fillStyle = dark;
    for (let i = -1; i < W / 14 + 1; i++) {
      const x = Math.round(i * 14 - Math.floor(scroll) % 14);
      ctx.fillRect(x, GROUND - 3, 5, 1);
      ctx.fillRect(x + 7, GROUND + 5, 7, 1);
      ctx.fillRect(x + 2, GROUND + 11, 4, 1);
    }
  }

  const shadow = (x, w) => { ctx.fillStyle = 'rgba(15,23,42,.28)'; ctx.fillRect(x - w / 2, GROUND, w, 2); ctx.fillRect(x - w / 2 + 3, GROUND + 2, w - 6, 1); };

  function draw(now) {
    ctx.imageSmoothingEnabled = false;
    scenery();
    const heroX = Math.round(W * .27), foeX = Math.round(W * .74);
    // 夥伴：攻擊時往前衝，動作播完回到待機
    let [first, count, ms] = ACTS[heroAct];
    let step = Math.floor((now - heroAt) / ms);
    if (step >= count && !['idle', 'move', 'victory'].includes(heroAct)) { act('idle', now); [first, count, ms] = ACTS.idle; step = 0; }
    const t = now - heroAt;
    const lunge = (heroAct === 'attack' || heroAct === 'special') && t < 520;
    const dx = lunge ? Math.round(Math.sin(t / 520 * Math.PI) * W * .17) : 0;
    const x0 = heroX + dx, size = [16, 24, 36][stats.form];
    if (stats.aura) { // 同型態的第二階級有光環
      const pulse = still.matches ? 0 : Math.round(Math.sin(now / 300) * 1.5);
      for (const [r, a] of [[size * .75 + 6, .18], [size * .75, .22]]) {
        ctx.fillStyle = `rgba(254,240,138,${a})`;
        ctx.beginPath(); ctx.arc(x0, GROUND - size * .42, r + pulse, 0, 7); ctx.fill();
      }
    }
    shadow(x0, size);
    if (partners.complete && partners.naturalWidth) {
      ctx.drawImage(partners, (first + step % count) * PARTNER.w, (stats.partner * 3 + stats.form) * PARTNER.h, PARTNER.w, PARTNER.h,
        x0 - PARTNER.w / 2, GROUND + 3 - PARTNER.foot, PARTNER.w, PARTNER.h);
    }
    if (stats.tired && mode === 'fight') { // 汗滴
      const y = GROUND - size - 5 + (still.matches ? 0 : Math.floor(now / 200) % 5);
      ctx.fillStyle = '#1e3a8a'; ctx.fillRect(x0 - size / 2 - 4, y - 1, 4, 5);
      ctx.fillStyle = '#7dd3fc'; ctx.fillRect(x0 - size / 2 - 3, y, 2, 3);
    }
    if (foe && sheet.complete && sheet.naturalWidth) {
      const m = MONSTERS[foe.kind], count = m.frames[foe.act], age = now - foe.at;
      let frame = Math.floor(age / (foe.act === 'idle' ? 140 : 90));
      if (foe.act === 'idle') frame %= count;
      else if (frame >= count) {
        if (foe.act === 'death') frame = count - 1;
        else { [foe.act, foe.at] = ['idle', now]; frame = 0; }
      }
      const x = foeX + (mode === 'walk' ? Math.round(Math.max(0, 1 - (now - modeAt - 500) / 700) * W * .4) : 0);
      if (foe.act !== 'death') shadow(x, 24);
      ctx.drawImage(sheet, frame * FRAME, (foe.kind * 4 + ROWS[foe.act]) * FRAME, FRAME, FRAME, x - 32, GROUND + 2 - m.foot, FRAME, FRAME);
      if (foe.hp && mode === 'fight') {
        ctx.fillStyle = '#1e1b2e'; ctx.fillRect(x - 16, 12, 32, 4);
        ctx.fillStyle = '#ef4444'; ctx.fillRect(x - 15, 13, Math.ceil(30 * foe.hp / foe.max), 2);
      }
    }
    // 命中的弧光
    if (lunge && t > 180 && t < 340) {
      const special = heroAct === 'special', turn = (t - 180) / 150;
      ctx.strokeStyle = special ? '#fde047' : '#fff';
      ctx.lineWidth = special ? 4 : 2;
      ctx.beginPath();
      ctx.arc(foeX - 14, GROUND - 16, special ? 18 : 14, -1.2 + turn, .3 + turn);
      ctx.stroke();
    }
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (still.matches || now - last < 45 || !root?.isConnected || !root.offsetParent) return;
    // 分頁切走或回來時，中斷的時間算掛機
    if (now - last > 2000) { settleIdle(); nextHit = now + 400; nextFoeHit = now + 1500; }
    const dt = Math.min(100, now - last);
    last = now;
    update(now, dt);
    draw(now);
  }

  /** 一格像素約 2 CSS px，且對齊螢幕像素，避免粗細不一 */
  function resize() {
    const dpr = devicePixelRatio || 1;
    const width = root.clientWidth;
    if (!width) return;
    const unit = Math.max(1, Math.round(2 * dpr));
    W = Math.ceil(width * dpr / unit);
    if (canvas.width !== W) [canvas.width, canvas.height] = [W, H];
    canvas.style.width = `${W * unit / dpr}px`;
    canvas.style.height = `${H * unit / dpr}px`;
    if (foe) draw(performance.now());
  }

  /** 放進畫面。重繪時沿用同一個元素，戰鬥不會重來 */
  function mount(slot, next) {
    stats = next;
    record.kills = Math.max(record.kills, next.kills); // 其他裝置的紀錄較多時，以較多的為準
    if (!root) {
      root = document.createElement('div');
      root.className = 'battle';
      root.innerHTML = '<canvas role="img"></canvas><div class="battle-floats" aria-hidden="true"></div><b class="battle-stage"></b><span class="battle-kills"></span><span class="battle-idle"></span>';
      canvas = root.querySelector('canvas');
      floats = root.querySelector('.battle-floats');
      canvas.height = H;
      ctx = canvas.getContext('2d');
      last = performance.now();
      spawn(last);
      nextHit = last + 800;
      nextFoeHit = last + 2000;
      new ResizeObserver(resize).observe(root);
      for (const image of [sheet, partners]) image.addEventListener('load', () => { if (still.matches) draw(performance.now()); });
      requestAnimationFrame(loop);
      settleIdle();
    }
    floats.replaceChildren(); // 重新插入會讓動畫重播，先清掉
    slot.replaceWith(root);
    canvas.setAttribute('aria-label', next.label);
    root.querySelector('.battle-stage').textContent = `第 ${next.stage} 關・敵人血量 ${Math.round(next.foeHp).toLocaleString()} 起`;
    showKills();
    resize();
  }

  /** 完成任務：必殺一擊，直接擊敗眼前的怪物 */
  function strike(xp, levelUp) {
    if (!root || still.matches) return;
    const now = performance.now();
    if (!foe || foe.act === 'death') spawn(now);
    act('special', now);
    pending = null;
    root.classList.remove('flash');
    void root.offsetWidth; // 重新播放閃光
    root.classList.add('flash');
    float(`必殺！+${xp} XP`, 'ultimate', true);
    if (levelUp) float('LEVEL UP!', 'levelup', true);
    damage(Math.max(foe.hp, stats.atk * 10), 'crit', now);
  }

  return { mount, strike, kills: () => record.kills };
})();
