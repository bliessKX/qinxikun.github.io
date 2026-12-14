/* ---------- 共享背景乐：非 2.0 页面通用 ----------
   引入方式：<script src="assets/bgm.js"></script>（tools/ 子目录用 ../assets/bgm.js）
   - 音频路径基于脚本自身位置解析，任意深度目录可用
   - 与水墨主页共用 localStorage 键 nice-bgm（关了就都关，开了就都开）
   - 页面自带 #bgmBtn 时自动跳过（避免与主页侧栏按钮重复）
   - 悬浮按钮可拖动、可隐藏：位置与隐藏状态存 nice-bgm-ui，跨页一致
*/
(function(){
  if(document.getElementById('bgmBtn')) return;

  var script = document.currentScript;
  if(!script) return;
  var base = script.src.replace(/[^\/]*$/, '');

  var TRACKS = [
    { src: '/music/周杰伦-稻香.mp3', name: '稻香' },
    { src: base + 'summer-field.mp3', name: '夏夜稻田' }
  ];
  var idx = 0;
  var BG_KEY = 'nice-bgm';
  var UI_KEY = 'nice-bgm-ui';

  /* 样式：圆形浮窗按钮（可拖动）+ 关闭角标 + 隐藏后的边缘唤回条 */
  var css = ''
    + '.bgm-fab{position:fixed;left:18px;bottom:18px;z-index:98;width:40px;height:40px;'
    + 'border-radius:50%;border:1px solid var(--line,#e6e2d9);background:rgba(255,255,255,.88);'
    + 'color:var(--muted,#857f74);display:flex;align-items:center;justify-content:center;'
    + 'cursor:grab;box-shadow:0 2px 8px rgba(27,26,24,.08);'
    + 'transition:color .25s,border-color .25s,box-shadow .25s;padding:0;'
    + 'touch-action:none;-webkit-tap-highlight-color:transparent;'
    + '-webkit-user-select:none;user-select:none}'
    + '.bgm-fab:hover{color:var(--accent,#9c3b2a);border-color:var(--accent,#9c3b2a);box-shadow:0 4px 14px rgba(27,26,24,.16)}'
    + '.bgm-fab:focus-visible{outline:2px solid var(--accent,#9c3b2a);outline-offset:2px}'
    + '.bgm-fab.dragging{cursor:grabbing;box-shadow:0 6px 20px rgba(27,26,24,.24);transition:none}'
    + '.bgm-fab svg{width:17px;height:17px;display:block;pointer-events:none}'
    + '.bgm-fab .bgm-wave{display:none}'
    + '.bgm-fab.on{color:var(--accent,#9c3b2a);border-color:var(--accent,#9c3b2a)}'
    + '.bgm-fab.on .bgm-note{display:none}'
    + '.bgm-fab.on .bgm-wave{display:block;animation:bgmPulse 1.6s ease-in-out infinite}'
    + '@keyframes bgmPulse{0%,100%{opacity:1}50%{opacity:.45}}'
    + '@media (prefers-reduced-motion: reduce){.bgm-fab.on .bgm-wave{animation:none}}'
    /* 关闭角标：桌面 hover 显形，触屏常显 */
    + '.bgm-x{position:absolute;right:-5px;top:-5px;width:16px;height:16px;border-radius:50%;'
    + 'background:var(--accent,#9c3b2a);color:#fff;font:700 11px/16px system-ui,sans-serif;'
    + 'text-align:center;cursor:pointer;opacity:0;transition:opacity .2s;pointer-events:none}'
    + '.bgm-fab:hover .bgm-x,.bgm-fab:focus-within .bgm-x{opacity:1;pointer-events:auto}'
    + '@media (hover:none){.bgm-fab .bgm-x{opacity:1;pointer-events:auto}}'
    /* 隐藏后的边缘唤回条 */
    + '.bgm-tab{position:fixed;z-index:98;width:7px;height:46px;top:50%;transform:translateY(-50%);'
    + 'background:var(--accent,#9c3b2a);opacity:.28;border:0;padding:0;cursor:pointer;'
    + 'transition:opacity .2s;-webkit-tap-highlight-color:transparent}'
    + '.bgm-tab:hover,.bgm-tab:focus-visible{opacity:.85}'
    + '.bgm-tab.left{left:0;border-radius:0 6px 6px 0}'
    + '.bgm-tab.right{right:0;border-radius:6px 0 0 6px}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  /* 音符图标（静默态）与声波图标（播放态） */
  var NOTE = '<svg class="bgm-note" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  var WAVE = '<svg class="bgm-wave" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 10v4"/><path d="M9 7v10"/><path d="M14 4v16"/><path d="M19 8v8"/></svg>';

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bgm-fab';
  btn.setAttribute('aria-label', '播放背景音乐');
  btn.innerHTML = NOTE + WAVE + '<span class="bgm-x" role="button" aria-label="隐藏音乐按钮" title="隐藏（可在屏幕边缘唤回）">×</span>';
  document.body.appendChild(btn);

  var tab = document.createElement('button');
  tab.type = 'button';
  tab.className = 'bgm-tab';
  tab.setAttribute('aria-label', '显示音乐按钮');
  tab.title = '显示音乐按钮';
  tab.hidden = true;
  document.body.appendChild(tab);

  var audio = document.createElement('audio');
  audio.loop = true;
  audio.preload = 'auto';
  audio.setAttribute('aria-hidden', 'true');
  document.body.appendChild(audio);

  /* ---------- 悬浮按钮：位置 / 隐藏状态 ---------- */
  function readUI(){
    try{ return JSON.parse(localStorage.getItem(UI_KEY) || 'null') || {}; }
    catch(e){ return {}; }
  }
  function writeUI(){
    try{ localStorage.setItem(UI_KEY, JSON.stringify(ui)); }catch(e){}
  }
  var ui = readUI();

  function clamp(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); }

  function place(x, y){
    var w = btn.offsetWidth || 40, h = btn.offsetHeight || 40;
    ui.x = clamp(Math.round(x), 0, Math.max(0, innerWidth - w));
    ui.y = clamp(Math.round(y), 0, Math.max(0, innerHeight - h));
    btn.style.left = ui.x + 'px';
    btn.style.top = ui.y + 'px';
    btn.style.right = 'auto';
    btn.style.bottom = 'auto';
  }

  function sideOf(){
    var w = btn.offsetWidth || 40;
    var cx = (typeof ui.x === 'number' ? ui.x : 18) + w / 2;
    return cx < innerWidth / 2 ? 'left' : 'right';
  }

  function applyUI(){
    if(typeof ui.x === 'number' && typeof ui.y === 'number') place(ui.x, ui.y);
    if(ui.hidden){
      btn.hidden = true;
      tab.hidden = false;
      tab.className = 'bgm-tab ' + (ui.side === 'right' ? 'right' : 'left');
    } else {
      btn.hidden = false;
      tab.hidden = true;
    }
  }

  /* 拖动：位移超过 5px 才算拖，否则当点击（切换播放） */
  var drag = null, lastDragEnd = 0;
  btn.addEventListener('pointerdown', function(e){
    if(e.button && e.button !== 0) return;
    if(e.target && e.target.classList && e.target.classList.contains('bgm-x')) return;
    var r = btn.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false, x: r.left, y: r.top };
    try{ btn.setPointerCapture(e.pointerId); }catch(err){}
  });
  btn.addEventListener('pointermove', function(e){
    if(!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if(!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    if(!drag.moved){ drag.moved = true; btn.classList.add('dragging'); }
    e.preventDefault();
    place(drag.ox + dx, drag.oy + dy);
    drag.x = ui.x; drag.y = ui.y;
  });
  function endDrag(e){
    if(!drag || (e && e.pointerId !== drag.id)) return;
    if(drag.moved){
      btn.classList.remove('dragging');
      ui.side = sideOf();
      writeUI();
      lastDragEnd = Date.now();
    }
    drag = null;
  }
  btn.addEventListener('pointerup', endDrag);
  btn.addEventListener('pointercancel', endDrag);
  btn.addEventListener('contextmenu', function(e){ e.preventDefault(); });

  /* 隐藏 / 唤回 */
  btn.querySelector('.bgm-x').addEventListener('click', function(e){
    e.stopPropagation();
    e.preventDefault();
    ui.side = sideOf();
    ui.hidden = true;
    writeUI();
    applyUI();
  });
  tab.addEventListener('click', function(){
    ui.hidden = false;
    writeUI();
    applyUI();
  });

  /* 视口变化（转屏/地址栏伸缩）后把按钮拉回可视区 */
  addEventListener('resize', function(){
    if(typeof ui.x === 'number' && typeof ui.y === 'number') place(ui.x, ui.y);
  });

  var userPaused = false;
  function loadTrack(){
    if(idx >= TRACKS.length) return;
    audio.src = TRACKS[idx].src;
    audio.volume = 0.34;
    audio.load();
  }
  audio.addEventListener('error', function(){
    idx++;
    loadTrack();
    /* 首曲加载失败换备用曲后，自动重试播放（用户主动暂停过则不打扰） */
    if(!userPaused){ play(); }
  });
  loadTrack();

  /* ---------- 跨页续播：记录进度，跳转新页面后从上次位置接着放，不从头再来 ---------- */
  var POS_KEY = 'nice-bgm-pos';
  var lastSave = 0;
  function trackId(){
    var n = (audio.currentSrc || audio.src || '').split('/').pop() || '';
    try{ return decodeURIComponent(n); }catch(e){ return n; }
  }
  function savePos(){
    if(!audio.src || !audio.currentTime) return;
    try{ localStorage.setItem(POS_KEY, JSON.stringify({ f: trackId(), t: audio.currentTime, ts: Date.now() })); }catch(e){}
  }
  audio.addEventListener('timeupdate', function(){
    var now = Date.now();
    if(now - lastSave > 1000){ lastSave = now; savePos(); }
  });
  addEventListener('pagehide', savePos);
  addEventListener('beforeunload', savePos);
  audio.addEventListener('loadedmetadata', function(){
    try{
      var p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      /* 同一首歌、10 分钟内离开过，且进度不在头尾——恢复到上次位置 */
      if(p && p.f === trackId() && Date.now() - p.ts < 10 * 60 * 1000 &&
         audio.duration && p.t > 3 && p.t < audio.duration - 5){
        audio.currentTime = p.t;
      }
    }catch(e){}
  });

  function setUI(on){
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-label', on ? ('暂停背景音乐 · ' + TRACKS[idx].name) : '播放背景音乐');
    btn.title = on ? ('正在播放 · ' + TRACKS[idx].name) : '播放背景音乐（可拖动）';
  }
  function remember(on){ try{ localStorage.setItem(BG_KEY, on ? '1' : '0'); }catch(e){} }
  function play(){
    userPaused = false;
    var p = audio.play();
    if(p && p.then){
      p.then(function(){ setUI(true); remember(true); })
       .catch(function(){ setUI(false); });
    } else { setUI(true); remember(true); }
  }
  function pause(){
    userPaused = true;
    audio.pause();
    setUI(false);
    remember(false);
  }
  function armFallback(){
    var events = ['pointerdown','keydown','touchstart'];
    var once = function(){
      events.forEach(function(e){ document.removeEventListener(e, once); });
      if(!audio.paused) return; /* 已经在响就不重复触发 */
      audio.muted = false;
      var p = audio.play();
      if(p && p.then){ p.then(function(){ setUI(true); remember(true); }); }
      else { setUI(true); remember(true); }
    };
    events.forEach(function(e){ document.addEventListener(e, once, {once:false, passive:true}); });
  }
  btn.addEventListener('click', function(e){
    if(e.target && e.target.classList && e.target.classList.contains('bgm-x')) return;
    if(Date.now() - lastDragEnd < 350) return;   /* 刚拖完，不触发播放切换 */
    if(audio.paused){ play(); } else { pause(); }
  });

  /* 自动播放：进页面直接尝试出声；被拦截不搞静音戏法，等首次任意点击/按键出声 */
  var dismissed = false;
  try{ dismissed = localStorage.getItem(BG_KEY) === '0'; }catch(e){}
  function tryAutoPlay(){
    var p = audio.play();
    if(p && p.then){
      p.then(function(){ setUI(true); remember(true); })
       .catch(function(){ setUI(false); });
    }
  }

  applyUI();
  if(!dismissed){
    tryAutoPlay();
    /* 兜底：只要用户没关掉音乐，在站内任意页面点击/按键都会自动开播 */
    armFallback();
  }
})();
