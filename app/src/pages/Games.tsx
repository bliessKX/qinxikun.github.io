import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { ComponentType, LazyExoticComponent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useRise } from '../App'
import Leaderboard from '../components/Leaderboard'

/** 已接排行榜的自研游戏：key = 游戏 id，value = 分数后缀（扫雷按秒计时、赛车按米计距） */
const LB_GAMES: Record<string, string> = {
  snake: '', g2048: '', mines: 's',
  balloon: '', happy: '', platformer: '', racer3d: ' m',
  runner3d: '', shooter: '', slingshot: '', stack3d: ' 层',
}

/* /games 游戏大厅：每款游戏独立懒加载 chunk，
 * Phaser / Matter / Three 三大引擎只在玩对应游戏时才下发。 */

export interface GameMap {
  id: string
  name: string
  desc: string
}

export interface GameMeta {
  id: string
  name: string
  desc: string
  stack: string
  cat: '逻辑' | '街机' | '物理' | '3D' | '体感' | '模拟' | '棋牌' | '体育'
  glyph: string
  /** 开源游戏：public/ogames/ 下的目录名，用 iframe 内嵌原样运行 */
  embed?: string
  /** 标记为开源精选（来自 sausi-7/games，MIT） */
  open?: boolean
  /** 内嵌游戏的多地图选择（通过 URL query 传给被嵌入页面） */
  maps?: GameMap[]
  /** 自定义来源说明，替代开源精选的默认文案 */
  credit?: string
  /** 原生竖屏游戏（如保龄球 1080×1920）：不弹「请横屏」罩子。
      未标记的游戏会在运行时读 iframe 里 canvas 宽高比自动判定，双保险。 */
  portraitGame?: boolean
}

export const GAMES: GameMeta[] = [
  { id: 'og-naiwa', embed: 'big-nai-wa', name: '合成大奶娃', desc: '把水果一颗颗合成更大的水果：从葡萄一路合成到整只西瓜，落点与合成顺序是全部难点，水果堆太高就会塌。', stack: 'Canvas 2D · 开源项目', cat: '街机', glyph: '🍉', credit: <>来自 <a href="https://github.com/YHSome/BigNaiWa" target="_blank" rel="noreferrer">YHSome/BigNaiWa</a>（作者公开项目，原样内嵌运行）</> , portraitGame: true },
  /* ---- 第二批开源补充（同为 sausi-7/games，MIT，资源全部本地化，无 CDN 依赖） ---- */
  { id: 'cs3d', embed: 'cs3d', name: 'cs模拟', desc: '第一人称潜入射击（几猫国产3A内核）：潜入目标区域，切断三处通信中继，躲开机械守卫增援，抵达撤离点，按耗时与命中率评出行动评级。三张地图可切换。', stack: 'Three.js · 单文件 3D', cat: '3D', glyph: '🎯', credit: '几猫国产3A大作（jimao-3a）原生内核 · 注入式扩展地图', maps: [
    { id: 'port', name: '雨夜港区', desc: '原生主地图：码头堆场、仓库与龙门吊下的夜战，四号泊位撤离艇接应。' },
    { id: 'desert', name: '沙漠小镇', desc: '正午烈日下的土坯房小镇、加油棚与集市货堆，撤离车在镇口待命。' },
    { id: 'ship', name: '海上货轮', desc: '黄昏海面：一艘被劫持的远洋货轮，在集装箱堆、驾驶台与桅杆之间潜入。' },
  ] },
  { id: 'pool', embed: 'pool', name: '冲线台球', desc: '8 球台球：真实物理碰撞与库边反弹，向后拖拽蓄力并实时预览击球轨迹；白球固定开球点，全色/花色分组，先清台再打进黑八获胜。支持人机对战与双人轮流。', stack: 'Canvas 2D · 自研物理', cat: '体育', glyph: '🎱', credit: '原创实现：球-球弹性碰撞、库边反弹、滚动摩擦与轨迹预测均为自研' },
  { id: 'racer3d', name: '3D 赛车', desc: '地平线之夜：草坡河流环绕赛道，驶出路面即报废，撞车累积车损超 80% 车辆报废，氮气罐与漂移充能。', stack: 'Three.js', cat: '3D', glyph: '🏎️' },
  { id: 'platformer', name: '平台跳跃', desc: '横版闯关：99 关程序化生成，平台越来越窄、跳距越来越极限，进度自动保存下次接着玩；收集金币、躲开尖刺、抵达旗帜。手机有专属虚拟按键。', stack: 'Phaser 3', cat: '街机', glyph: '🧱' },
  { id: 'stardew', name: '星露谷 · 农场', desc: '纯前端农场模拟：操控像素农夫在网格田里走动，翻地 / 播种 / 浇水 / 收获，每天除草推进任务，还能捉蝴蝶、水边捞虾、钓鱼、下矿，四季轮回进度存本地。', stack: '原生 JS + CSS', cat: '模拟', glyph: '🌾' },
  { id: 'fishing', name: '钓鱼模拟器', desc: '按住蓄力甩竿、越远水越深，鱼群剪影游动，晴雨天气影响咬钩，12 种鱼四档稀有度全进图鉴，雨燕鱼只在雨天出没。', stack: 'Phaser 3', cat: '模拟', glyph: '🎣' },
  { id: 'shooter', name: '星河突击', desc: '太空射击：手指按住哪里战机就飞向哪里，按住自动开火，迎击俯冲敌机编队。', stack: 'Phaser 3', cat: '街机', glyph: '▲' },
  { id: 'slingshot', name: '弹弓堡垒', desc: '愤怒的小鸟式物理弹射：拉开弹弓轰塌木架，把据守的目标全部击落，三关难度递进。', stack: 'Matter.js', cat: '物理', glyph: '➤' },
  { id: 'stack3d', name: '3D 物理叠塔', desc: '吊臂来回摆动，看准时机放下方块；落点偏移的部分被真实刚体切成碎块掉落，塔越叠越窄，考验手稳。', stack: 'Rapier + Three.js', cat: '物理', glyph: '🗼' },
  { id: 'runner3d', name: '数据流跑酷', desc: '3D 无尽跑酷：在三条数据轨道间左右切换，躲避迎面而来的防火墙方块，越跑越快。', stack: 'Three.js', cat: '3D', glyph: '◱' },
  { id: 'balloon', name: '体感打气球', desc: '打开摄像头，用头部的移动控制飞针去顶飘起来的气球；没有摄像头时手指滑动同样能玩。', stack: 'MediaPipe + Canvas', cat: '体感', glyph: '◎' },
  /* ---- 开源精选（sausi-7/games，MIT License，iframe 原样内嵌） ---- */
  { id: 'snake', name: '贪吃蛇', desc: '经典贪吃蛇：方向键或滑动屏幕转向，吃苹果变长提速，撞墙咬尾即止。', stack: 'Canvas 2D', cat: '逻辑', glyph: '🐍' },
  { id: 'g2048', name: '2048', desc: '滑动合并数字，相同数字相遇翻倍，合成 2048 即胜利，还能继续冲分。', stack: 'Canvas 2D', cat: '逻辑', glyph: '🔢' },
  { id: 'mines', name: '扫雷', desc: '9×9 十颗雷：点按翻开、长按或右键插旗，首击必安全，计时挑战最快排雷。', stack: 'Canvas 2D', cat: '逻辑', glyph: '💣' },
  { id: 'happy', name: '开心消消乐', desc: '动物图片版三消：滑动或点选交换相邻动物，凑成三个相同即消除，连锁下落翻倍计分，卡死自动重排。', stack: '原生 JS + CSS', cat: '逻辑', glyph: '🐾' },
  { id: 'og-pacman', embed: 'pacman', open: true, name: '吃豆人', desc: '经典街机：在迷宫里吃掉全部豆子，躲开四只幽灵，吃到能量豆可以反杀。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🟡' },
  { id: 'og-tetris', embed: 'tetris', open: true, name: '俄罗斯方块', desc: '经典落块消除：旋转拼放七种方块填满整行，行的消除越快得分越高。', stack: 'HTML5 · 开源', cat: '逻辑', glyph: '▦' , portraitGame: true },
  { id: 'og-sudoku', embed: 'sudoku', open: true, name: '数独', desc: '9×9 数独填字：每行每列每宫 1-9 不重复，多难度可选，考验推理。', stack: 'HTML5 · 开源', cat: '逻辑', glyph: '9️⃣' , portraitGame: true },
  { id: 'og-chess', embed: 'chess', open: true, name: '国际象棋', desc: '和电脑对弈的国际象棋：完整规则（王车易位、吃过路兵、升变），多档棋力。', stack: 'Phaser 3 · 开源', cat: '棋牌', glyph: '♟️' , portraitGame: true },
  { id: 'og-ludo', embed: 'ludo', open: true, name: '飞行棋', desc: '四人对战的飞行棋：掷骰子起飞、撞子回家，最先全部抵达终点者胜。', stack: 'HTML5 · 开源', cat: '棋牌', glyph: '🎲' },
  { id: 'og-tictactoe', embed: 'tic-tac-toe', open: true, name: '井字棋', desc: '经典 X/O 三连：人机对战或双人同屏，简单但想赢 AI 也不容易。', stack: 'Phaser 3 · 开源', cat: '棋牌', glyph: '⭕' , portraitGame: true },
  { id: 'og-mario', embed: 'mario', open: true, name: '蘑菇冒险', desc: '马里奥式横版跳跃：跑跳踩怪、顶砖块吃蘑菇、跃过深坑抵达旗杆。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🍄' },
  { id: 'og-doodle', embed: 'doodle-jump', open: true, name: '涂鸦跳跃', desc: '不断向上弹跳：踩着弹簧与浮台一路攀升，掉落底部即结束，看你能跳多高。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '⬆️' , portraitGame: true },
  { id: 'og-flappy', embed: 'flappy', open: true, name: '飞翔小鸟', desc: '一点一飞：控制小鸟穿过管道缝隙，手感极简但极易上头。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🐤' , portraitGame: true },
  { id: 'og-cutrope', embed: 'cut-rope', open: true, name: '割绳子', desc: '物理益智：剪断绳索让糖果荡进小怪物的嘴里，利用摆动与机关精准投喂。', stack: 'Phaser 3 · 开源', cat: '逻辑', glyph: '✂️' , portraitGame: true },
  { id: 'og-candy', embed: 'candy-crush', open: true, name: '糖果消除', desc: '糖果版三消：交换相邻糖果凑成三连消除，连锁与特殊糖果带你拿高分。', stack: 'Phaser 3 · 开源', cat: '逻辑', glyph: '🍬' , portraitGame: true },
  { id: 'og-crossy', embed: 'crossy-road', open: true, name: '天天过马路', desc: '3D 过马路：一步一步往前跳，躲开车流、跳上浮木过河，走慢了会被老鹰抓走。', stack: 'Three.js · 开源', cat: '街机', glyph: '🐔' },
  { id: 'og-whack', embed: 'whack-a-bug', open: true, name: '打地虫', desc: '限时打地鼠：虫子从洞里冒头就敲，连击有加分，考验眼疾手快。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🔨' , portraitGame: true },
  { id: 'og-breakoid', embed: 'breakoid', open: true, name: '打砖块', desc: '街机打砖块：反弹板控制小球清空砖墙，接住掉落道具火力全开。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🕹️' , portraitGame: true },
  { id: 'og-penalty', embed: 'penalty', open: true, name: '点球大战', desc: '点球对决：选角度力度射门，再切换守门员扑救，五轮定胜负。', stack: 'Phaser 3 · 开源', cat: '体育', glyph: '⚽' , portraitGame: true },
  { id: 'og-bowling', embed: 'bowling', open: true, name: '保龄球', desc: '十瓶保龄球：瞄准、蓄力、旋转一气呵成，全中 STRIKE 的手感最爽。', stack: 'Phaser 3 · 开源', cat: '体育', glyph: '🎳', portraitGame: true },
  { id: 'og-6oct', embed: '6oct', open: true, name: '六角拼图', desc: '八边形瓷砖滑块：在有限的空位里挪动方块，把打乱的图案一步步复原，看着简单却极考验空间推理。', stack: 'Phaser 3 · 开源', cat: '逻辑', glyph: '⬡' },
  { id: 'og-alien', embed: 'alien-battle', open: true, name: '异星围城', desc: '俯视角生存射击：外星虫群从四面八方涌来，边走位边开火，撑过一波又一波进攻。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '👽' },
  { id: 'og-bubble', embed: 'bubble-shooter', open: true, name: '泡泡龙', desc: '经典泡泡射击：瞄准同色气泡射出去，三个连成一片就消除，别让气泡堆沉到底线。', stack: 'Phaser 3 · 开源', cat: '逻辑', glyph: '🫧' , portraitGame: true },
  { id: 'og-basketball', embed: 'basketball', open: true, name: '街头篮球', desc: '街机投篮：调整角度与力度把球投进篮筐，连中越多分越高，手感全靠手感。', stack: 'Phaser 3 · 开源', cat: '体育', glyph: '🏀' , portraitGame: true },
  { id: 'og-carrace', embed: 'car-race', open: true, name: '极速车流', desc: '3D 公路飙车：在车流里穿行超车，撞车即结束，挑战能跑多远。', stack: 'Three.js · 开源', cat: '3D', glyph: '🚗' },
  { id: 'og-pour', embed: 'colour-pour', open: true, name: '彩水分杯', desc: '把混在一起的彩色液体倒来倒去，同色归到同一杯即完成，是款越玩越上头的解压谜题。', stack: 'Phaser 3 · 开源', cat: '逻辑', glyph: '🧪' },
  { id: 'og-runner', embed: 'endless-runner', open: true, name: '无尽奔跑', desc: '横版无尽跑酷：跳过障碍、收集金币，速度越来越快，看你能撑到第几米。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🏃' },
  { id: 'og-veggie', embed: 'fruit-merge', open: true, name: '蔬菜合成', desc: '合成大西瓜的蔬菜版：从甜菜一路合成到大白菜，落点决定一切，堆出边界就结束。', stack: 'Phaser 3 · 开源', cat: '街机', glyph: '🥦' , portraitGame: true },
  { id: 'og-wordle', embed: 'wordle', open: true, name: '单词猜猜', desc: '六次机会猜出隐藏英文单词：绿色位置对、黄色字母对位置错，每天一题越猜越上瘾。', stack: 'Phaser 3 · 开源', cat: '逻辑', glyph: '🔤' , portraitGame: true },
  { id: 'og-pingpong', embed: 'table-tennis', open: true, name: '乒乓对决', desc: '经典 Pong 对决：上下移动球拍接住来球，把球打过对手防线得分，先到目标分获胜。', stack: 'Phaser 3 · 开源', cat: '体育', glyph: '🏓' },
]

const GAME_COMPONENTS: Record<string, LazyExoticComponent<ComponentType>> = {
  stardew: lazy(() => import('../games/stardew')),
  fishing: lazy(() => import('../games/fishing')),
  happy: lazy(() => import('../games/happy')),
  snake: lazy(() => import('../games/snake')),
  g2048: lazy(() => import('../games/g2048')),
  mines: lazy(() => import('../games/mines')),
  platformer: lazy(() => import('../games/platformer')),
  shooter: lazy(() => import('../games/shooter')),
  slingshot: lazy(() => import('../games/slingshot')),
  stack3d: lazy(() => import('../games/stack3d')),
  runner3d: lazy(() => import('../games/runner3d')),
  racer3d: lazy(() => import('../games/racer3d')),
  balloon: lazy(() => import('../games/balloon')),
}

/** 内嵌式游戏：可选带多地图选择，地图通过 URL query 传给被嵌入页面 */

/* 全屏 API 的 webkit 前缀兼容：Safari（macOS/iOS）用 webkitRequestFullscreen /
   webkitFullscreenElement / webkitfullscreenchange；部分国产内核只认前缀版。 */
type FsDoc = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
const getFsEl = (): Element | null => {
  const d = document as FsDoc
  return d.fullscreenElement || d.webkitFullscreenElement || null
}
type FsEl = HTMLDivElement & {
  webkitRequestFullscreen?: () => void
  msRequestFullscreen?: () => void
}

function EmbedGame({ meta }: { meta: GameMeta }) {
  const [map, setMap] = useState(meta.maps?.[0]?.id ?? '')
  /* 全屏状态：null 未全屏；'api' 走了 Fullscreen API（含 webkit 前缀）；
     'fake' 纯 CSS 全屏兜底。两种模式容器都挂 .og-fs-cover（fixed 铺满视口）——
     部分国产内核（微信 X5 等）会"全屏 documentElement 而非我们的容器"，
     只靠 :fullscreen 选择器会失效，统一 fixed 类保证任何内核都铺满。 */
  const [fsMode, setFsMode] = useState<null | 'api' | 'fake'>(null)
  /* 竖屏提示用 JS 实测视口判定，不依赖 CSS media query：
     部分手机浏览器（尤其 iframe / 全屏切换后）(orientation:portrait) 不会同步刷新。
     只信视口宽高 —— screen.orientation.type 在很多手机浏览器横屏后不刷新，
     之前用「视口 || orientation」取或，orientation 陈旧值会把罩子卡死在画面上。 */
  const [portrait, setPortrait] = useState(false)
  const [ignoreRotate, setIgnoreRotate] = useState(false)
  /* 旋转游玩模式：iPhone Safari 没有全屏 API 时的终极兜底——
     把横屏游戏画面旋转 90° 铺满竖持的手机，像原生横屏游戏一样玩。 */
  const [rotateMode, setRotateMode] = useState(false)
  const rotateRef = useRef(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  /* 运行时读取游戏画布真实宽高比（静态标记之外的兜底）：
     有些游戏目录里配置混乱，光看源码猜不准；直接读 iframe 内实际渲染的 canvas。
     null=还没读到；true=竖屏画布；false=横屏画布。 */
  const [detectedPortrait, setDetectedPortrait] = useState<boolean | null>(null)
  const isPortraitGame = meta.portraitGame || detectedPortrait === true
  const base = `${import.meta.env.BASE_URL}ogames/${meta.embed}/index.html`
  const src = meta.maps ? `${base}?map=${map}` : base

  /* iframe 同源，可直接读内部 canvas 的 CSS 显示尺寸判断画布方向。
     游戏初始化时机不定，加载后多次重试；只取面积最大的 canvas（排除图标等小画布）。 */
  const detectGameOrientation = () => {
    try {
      const doc = frameRef.current?.contentDocument
      if (!doc) return
      const canvases = Array.from(doc.querySelectorAll('canvas'))
      if (!canvases.length) return
      let best: HTMLCanvasElement | null = null
      let bestArea = 0
      for (const c of canvases) {
        const r = c.getBoundingClientRect()
        const area = r.width * r.height
        if (area > bestArea) { bestArea = area; best = c }
      }
      if (!best || bestArea < 1000) return
      const r = best.getBoundingClientRect()
      setDetectedPortrait(r.height > r.width * 1.15)
    } catch { /* 跨域或尚未就绪，忽略，下次重试 */ }
  }

  useEffect(() => {
    setDetectedPortrait(null)
    const tries = [400, 1200, 2500, 4000]
    const timers = tries.map((ms) => setTimeout(detectGameOrientation, ms))
    return () => timers.forEach(clearTimeout)
  }, [src])

  useEffect(() => {
    /* 方向判定：多信号投票 + 定时轮询，兼顾 iOS 与国产浏览器，且防误判。
       单点判定必然踩坑：国产浏览器 screen.orientation 横屏后不刷新；
       iPhone Safari 的 innerWidth/height 横屏后也可能不更新；而某些环境
       orientation.type 竖屏时竟报 landscape-primary（实测）。故四个信号
       投票：视口明确横屏即解除，否则≥2票才解除，避免单一陈旧/错误信号
       把罩子卡死或误撤。400ms 轮询兜底——浏览器不发事件也能自行纠正。 */
    const measure = () => {
      const coarse = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0
      if (!coarse || isPortraitGame) { setPortrait(false); return }
      const vv = window.visualViewport
      const vw = vv?.width || window.innerWidth
      const vh = vv?.height || window.innerHeight
      /* 注意：screen.orientation.type 不可信——部分浏览器竖屏时也报
         "landscape-primary"（实测），而 angle 仍正确为 0。所以只用 angle。 */
      const angle = (screen.orientation as { angle?: number } | undefined)?.angle
      const legacy = (window as unknown as { orientation?: number }).orientation
      const votes = [
        vw > vh * 1.05,                                   // 视口宽明显大于高（最强信号）
        angle === 90 || angle === -90 || angle === 270,   // 新 iOS
        legacy === 90 || legacy === -90,                  // 老 iOS window.orientation
        matchMedia('(orientation: landscape)').matches,   // CSS media query
      ].filter(Boolean).length
      /* 视口明确横屏直接判定；否则至少两个独立信号说横屏才解除罩子——
         避免单一信号（如iPhone未刷新的innerWidth）误判把罩子卡死。 */
      const landscape = vw > vh * 1.05 || votes >= 2
      setPortrait(!landscape)
      /* 真横屏了就自动退出旋转模式，否则画面会被多转 90° */
      if (landscape && rotateRef.current) {
        rotateRef.current = false
        setRotateMode(false)
      }
    }
    const measureSoon = () => {
      measure()
      ;[120, 350, 800, 1500].forEach((ms) => setTimeout(measure, ms))
    }
    const onFs = () => {
      if (getFsEl()) {
        setFsMode('api')
      } else {
        /* API 全屏退出后清状态；fake 模式不受 fullscreenchange 影响 */
        setFsMode((m) => (m === 'api' ? null : m))
      }
    }
    measure()
    const poll = setInterval(measure, 400)
    window.addEventListener('resize', measure)
    window.addEventListener('pageshow', measure)
    window.visualViewport?.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('scroll', measure)
    window.addEventListener('orientationchange', measureSoon)
    document.addEventListener('fullscreenchange', onFs)
    document.addEventListener('webkitfullscreenchange', onFs)
    return () => {
      clearInterval(poll)
      window.removeEventListener('resize', measure)
      window.removeEventListener('pageshow', measure)
      window.visualViewport?.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('scroll', measure)
      window.removeEventListener('orientationchange', measureSoon)
      document.removeEventListener('fullscreenchange', onFs)
      document.removeEventListener('webkitfullscreenchange', onFs)
    }
  }, [isPortraitGame])

  /* 全屏或旋转期间锁页面滚动；Escape 可退；CSS 全屏压一条历史——
     安卓返回键退出全屏而不是退出页面（视频类网站的标准做法）。 */
  const immersive = !!fsMode || rotateMode
  useEffect(() => {
    if (!immersive) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (rotateMode) { rotateRef.current = false; setRotateMode(false) }
      else setFsMode(null)
    }
    window.addEventListener('keydown', onKey)
    let onPop: (() => void) | null = null
    if (fsMode === 'fake') {
      try { history.pushState({ ogFs: 1 }, '') } catch { /* 隐私模式等异常忽略 */ }
      onPop = () => setFsMode(null)
      window.addEventListener('popstate', onPop)
    }
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
      if (onPop) window.removeEventListener('popstate', onPop)
    }
  }, [immersive, fsMode, rotateMode])

  /* 进入旋转模式：竖持手机也能横屏玩（iPhone Safari 无全屏 API 的终极解法） */
  const enterRotate = () => {
    setFsMode(null)
    rotateRef.current = true
    setRotateMode(true)
    setIgnoreRotate(true)
  }
  const exitAll = () => {
    if (rotateMode) { rotateRef.current = false; setRotateMode(false); return }
    if (getFsEl()) {
      const d = document as FsDoc
      try {
        const r = d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()
        if (r && typeof (r as Promise<void>).catch === 'function') {
          ;(r as Promise<void>).catch(() => setFsMode(null))
        }
      } catch { setFsMode(null) }
    } else {
      setFsMode(null)
      if ((history.state as { ogFs?: number } | null)?.ogFs) history.back()
    }
  }

  /* 全屏整个画面容器（含右下角按钮），全屏后按钮仍在、可再次点击退出，类似视频全屏。
     兜底链：requestFullscreen → webkit/ms 前缀 → CSS 全屏（.og-fs-cover）。
     API 被拒、抛错、或 800ms 内 fullscreenElement 仍未产生（X5 等伪全屏内核
     会 resolve 却不真全屏）都落回 CSS 全屏——iPhone Safari / 老内核没有 API，直接走 CSS。 */
  const toggleFs = () => {
    const el = stageRef.current as FsEl | null
    if (!el) return
    if (immersive) { exitAll(); return }
    /* iPhone Safari 竖屏握持 + 横屏游戏：直接进旋转模式才是真正能玩的解法，
       普通 CSS 全屏在竖屏下 16:9 画面只有一条，手指根本够不到虚拟摇杆。 */
    if (portrait && !isPortraitGame) { enterRotate(); return }
    const fallBack = () => setFsMode('fake')
    const req = el.requestFullscreen?.bind(el)
      ?? el.webkitRequestFullscreen?.bind(el)
      ?? el.msRequestFullscreen?.bind(el)
    if (req) {
      try {
        const p = req({ navigationUI: 'hide' }) as Promise<void> | undefined
        if (p && typeof p.catch === 'function') p.catch(fallBack)
        setTimeout(() => { if (!getFsEl()) setFsMode((m) => (m === null ? 'fake' : m)) }, 800)
      } catch {
        fallBack()
      }
    } else {
      fallBack()
    }
  }

  return (
    <>
      {meta.maps && (
        <div className="cs-maps">
          {meta.maps.map((m) => (
            <button
              key={m.id}
              type="button"
              className={'cs-map' + (m.id === map ? ' on' : '')}
              onClick={() => setMap(m.id)}
              aria-pressed={m.id === map}>
              <b>{m.name}</b>
              <span>{m.desc}</span>
            </button>
          ))}
        </div>
      )}
      {meta.maps && (
        <div className="cs-fsbar">
          <span className="mono">PC：点击画面锁定鼠标后用 WASD 移动、鼠标转向。手机：左下摇杆移动、右侧滑动转向；点左上角「操控」可在 自动匹配 / PC 键鼠 / 方向键 / 滑轮摇杆 之间切换</span>
        </div>
      )}
      <div
        ref={stageRef}
        className={(meta.maps ? 'cs-frame' : 'og-frame')
          + (portrait && !immersive && !ignoreRotate ? ' is-rotating' : '')
          + (fsMode ? ' og-fs-cover' : '')
          + (rotateMode ? ' og-rotate-mode' : '')}>
        <iframe
          key={map}
          ref={frameRef}
          src={src}
          title={meta.name}
          loading="lazy"
          onLoad={detectGameOrientation}
          allow="pointer-lock; fullscreen; gamepad; autoplay"
          allowFullScreen />
        {/* 手机竖屏提示：多信号+轮询判定，横屏/全屏/旋转后移除。
            iPhone Safari 无全屏 API，主推「旋转游玩」——竖着握也能横屏玩。 */}
        {portrait && !immersive && !ignoreRotate && (
          <div className="cs-rotate" role="note">
            <b>横屏游玩体验更佳</b>
            <span>点「旋转画面」可竖着手机横屏玩（iPhone 无全屏也适用）；或把手机横过来</span>
            <button
              type="button"
              className="cs-rotate-cta"
              onClick={(e) => { e.stopPropagation(); enterRotate() }}>
              🔄 旋转画面游玩
            </button>
            <button
              type="button"
              className="cs-rotate-skip"
              onClick={(e) => { e.stopPropagation(); setIgnoreRotate(true) }}>
              仍要竖屏游玩 →
            </button>
          </div>
        )}
        {/* 右下角按钮：全屏 / 旋转 / 退出。按钮在画面容器内，沉浸后仍在可退出。 */}
        <button
          type="button"
          className="og-fsbtn"
          onClick={toggleFs}
          title={immersive ? '退出全屏' : (portrait && !isPortraitGame ? '旋转画面游玩' : '全屏游玩')}
          aria-label={immersive ? '退出全屏' : (portrait && !isPortraitGame ? '旋转画面游玩' : '全屏游玩')}>
          <span className="og-fs-glyph">{rotateMode ? '↩' : '⛶'}</span>
          <span>{immersive ? '退出' : (portrait && !isPortraitGame ? '旋转' : '全屏')}</span>
        </button>
      </div>
    </>
  )
}

function GameShell() {
  const { id } = useParams()
  const meta = GAMES.find((g) => g.id === id)
  const Comp = meta?.embed ? undefined : GAME_COMPONENTS[id || '']
  if (!meta || (!Comp && !meta.embed)) {
    return (
      <div className="page">
        <div className="page-head">
          <h1><span className="slash">/</span>games</h1>
          <p className="mono">未找到这个游戏 · <Link to="/games">返回大厅</Link></p>
        </div>
      </div>
    )
  }
  const head = (
    <div className="game-top">
      <Link to="/games" className="game-back">← 大厅</Link>
      <h1><span className="game-glyph">{meta.glyph}</span>{meta.name}</h1>
      <span className="tag">{meta.stack}</span>
      <p className="game-sub">{meta.desc}</p>
    </div>
  )
  if (meta.embed) {
    return (
      <div className="page game-page">
        {head}
        <EmbedGame meta={meta} />
        <p className="og-credit mono">
          {meta.credit || (
            <>开源游戏 · 来自 <a href="https://github.com/sausi-7/games" target="_blank" rel="noreferrer">sausi-7/games</a>（MIT License），原样内嵌运行</>
          )}
        </p>
      </div>
    )
  }
  return (
    <div className="page game-page">
      {head}
      {Comp && <Comp />}
      {Comp && LB_GAMES[meta.id] !== undefined && (
        <Leaderboard gameId={meta.id} scoreSuffix={LB_GAMES[meta.id]} />
      )}
    </div>
  )
}

export default function Games() {
  useRise()
  const { id } = useParams()
  if (id) return <GameShell />

  return (
    <div className="page">
      <div className="page-head">
        <h1><span className="slash">/</span>games</h1>
        <p>游戏大厅 —— 农场模拟、钓鱼、三消、2D 物理弹射、3D 跑酷、摄像头体感，另有吃豆人 / 俄罗斯方块 / 国际象棋等开源精选，全部浏览器本地运行。</p>
      </div>
      <div className="gm-grid">
        {GAMES.map((g) => (
          <Link key={g.id} to={`/games/${g.id}`} className="card gm-card rise">
            <div className="gm-glyph" aria-hidden>{g.glyph}</div>
            <div className="gm-body">
              <div className="gm-name">{g.name}</div>
              <div className="gm-desc">{g.desc}</div>
              <div className="gm-meta">
                <span className="tag">{g.cat}</span>
                <span className="tag">{g.stack}</span>
                {g.open && <span className="tag og-tag">开源</span>}
              </div>
            </div>
            <div className="gm-play">PLAY ▸</div>
          </Link>
        ))}
      </div>
      <p className="muted" style={{ marginTop: 20, fontFamily: 'var(--mono)', fontSize: 11.5 }}>
        {GAMES.length} 款游戏 · 自研款独立分包点开才下载引擎 · 开源精选来自 sausi-7/games（MIT）
      </p>
    </div>
  )
}
