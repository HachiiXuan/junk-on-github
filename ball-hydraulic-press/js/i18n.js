/* ============================================================================
   BHP · i18n
   All UI copy and every speech-bubble line, stored as aligned [zh, en] pairs so
   the simulation can remember *which line* a ball said and the renderers can
   re-localise it live when the language changes.
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});

  /* --------------------------------------------------------------------------
     UI copy
     ------------------------------------------------------------------------ */
  var UI = {
    en: {
      'meta.title': 'Ball Hydraulic Press · 2D / 3D',
      'meta.desc': 'A multi-ball hydraulic press experiment, in flat 2D or inside a transparent 3D glass chamber.',

      'brand': 'BALL HYDRAULIC PRESS',
      'brand.sub': 'MULTI-BALL CRUSH LAB',
      'top.langAria': 'Language',
      'top.homeAria': 'Back to the lab selection',

      'chooser.kicker': 'SELECT CHAMBER',
      'chooser.title': 'Start the hydraulic test.',
      'chooser.lead': 'Same simulation, two chambers. Pick one to load the press.',
      'chooser.tag2d': 'CANVAS',
      'chooser.2dName': 'FLAT LAB',
      'chooser.2dDesc': 'Original canvas crush chamber with the desktop side console.',
      'chooser.enter2d': 'RUN 2D',
      'chooser.tag3d': 'THREE.JS',
      'chooser.3dName': 'GLASS CHAMBER',
      'chooser.3dDesc': 'True 3D machine, glass containment and orbitable camera.',
      'chooser.enter3d': 'RUN 3D',
      'chooser.current': 'CURRENT',
      'chooser.resume': 'Resume current run',
      'chooser.note': 'Same physics · same speech · same aftermath',
      'chooser.statusStandby': 'STANDBY',
      'chooser.statusPaused': 'PAUSED',

      'menu.kicker': 'SELECT A LAB',
      'menu.title': 'Same experiment.\nTwo ways to watch.',
      'menu.lead': 'Load the original flat lab, or step into the glass chamber. Balls wander, panic, talk, bruise and burst in exactly the same way in both — one shared simulation drives the press, the speed modes, the manual slider and every single injury.',
      'menu.chip1': 'Up to 12 balls',
      'menu.chip2': 'Shared physics',
      'menu.chip3': 'EN / 中文',
      'menu.chip4': 'Live language switch',

      'card2d.tag': 'CANVAS · CLASSIC',
      'card2d.name': '2D Flat Lab',
      'card2d.desc': 'The original hand-drawn crush chamber, re-fitted for desktop with a side console, keyboard controls and a much larger stage.',
      'card2d.enter': 'Enter 2D',
      'card3d.tag': 'THREE.JS · PHYSICAL',
      'card3d.name': '3D Glass Chamber',
      'card3d.desc': 'The same experiment sealed behind transparent glass: real depth, real shadows, a chrome hydraulic ram and an orbitable camera.',
      'card3d.enter': 'Enter 3D',
      'card.badge3d': 'GLASS',
      'card.badge2d': 'ORIGINAL',

      'features.title': 'WHAT IS INSIDE',
      'feat.injury.title': 'Every injury',
      'feat.injury.desc': 'Fracture, eye bleed, blindness, coughing blood, brain damage, broken arm and guts out — each with its own particles, spasm, blood drips and lines.',
      'feat.press.title': 'Slider + three speeds',
      'feat.press.desc': 'Drive the ram with the buttons, the keyboard, or drag the manual press slider. Slow, normal and fast travel modes, exactly like the original.',
      'feat.talk.title': 'Reactive speech',
      'feat.talk.desc': 'Around 170 lines across idle, uneasy, scared, panic, squish, dying and every injury state. They re-localise the instant you switch language.',
      'feat.blood.title': 'Fluid aftermath',
      'feat.blood.desc': 'A rising blood pool, floor stains, splatter on the plate, stretching tissue strands, blood beads and bursting particles.',
      'feat.glass.title': 'Glass containment',
      'feat.glass.desc': 'In 3D the crush zone is wrapped in a transparent glass tank with a machined frame, reflections and a chrome ram.',
      'feat.lang.title': 'Bilingual by default',
      'feat.lang.desc': 'The page opens in English, detects the browser language once, and switches to Chinese automatically if that is what your browser asks for.',

      'game.menu': 'Menu',
      'game.modeSelect': 'Mode',
      'game.modeSelectAria': 'Open mode selection',
      'game.modeLabelChoose': 'SELECT CHAMBER',
      'game.menuAria': 'Return to the lab selection',
      'game.mode2dLabel': '2D · FLAT LAB',
      'game.mode3dLabel': '3D · GLASS CHAMBER',
      'game.modeSwitch': 'Switch view',
      'game.modeSwitchAria': 'Switch between 2D and 3D',
      'game.sound': 'Sound',
      'game.soundOn': 'Sound on',
      'game.soundOff': 'Sound off',
      'game.stageAria': 'Play area',
      'game.panelAria': 'Experiment controls',
      'game.add': '+ Ball',
      'game.addAria': 'Add a ball',
      'game.press': 'Press',
      'game.pressAria': 'Start pressing down',
      'game.lift': 'Lift',
      'game.liftAria': 'Lift the press',
      'game.speed': 'Speed',
      'game.slow': 'Slow',
      'game.normal': 'Normal',
      'game.fast': 'Fast',
      'game.depth': 'Press depth',
      'game.depthAria': 'Manual press depth',
      'game.balls': 'Balls',
      'game.pressure': 'Pressure',
      'game.blood': 'Blood level',
      'game.maxBalls': '12 / 12',
      'game.hintKb': 'Space press · R lift · A add ball · 1–3 speed · Esc menu',
      'game.hint3d': 'Drag the stage to orbit · scroll to zoom · double-click to reset',
      'game.hintTouch': 'Drag the stage to look around',
      'game.glassTag': 'TRANSPARENT GLASS CONTAINMENT',
      'game.loading3d': 'Building the glass chamber…',
      'game.loading3dSub': 'Loading the 3D engine (about 2 MB, cached after the first visit).',
      'game.err.title': '3D could not start',
      'game.err.body': 'This browser or device did not provide a usable WebGL context. You can keep playing the same experiment in 2D.',
      'game.err.retry': 'Play in 2D instead',
      'game.err.menu': 'Back to mode select',
      'game.toast.max': 'Maximum of 12 balls',
      'game.toast.ready': 'Glass chamber online',
      'game.toast.switch': 'Switching view…',
      'game.toast.lang': 'Language: English',
      'game.sliderAria': 'Manual press depth',
      'a11y.langChanged': 'Language set to English',
      'a11y.autoLang': 'Browser language detected: English',
      'a11y.modeChanged': 'Game mode: 2D flat lab',
      'a11y.modeChanged3d': 'Game mode: 3D glass chamber'
    },

    zh: {
      'meta.title': '小球液压机 · 2D / 3D',
      'meta.desc': '多球液压机实验：平面 2D 原版，或透明玻璃防护舱 3D 版本。',

      'brand': 'BALL HYDRAULIC PRESS',
      'brand.sub': '多球碾压实验室',
      'top.langAria': '语言',
      'top.homeAria': '返回实验室选择',

      'chooser.kicker': '选择实验舱',
      'chooser.title': '开始液压实验。',
      'chooser.lead': '同一套模拟，两个实验舱。选择其中一个装填压机。',
      'chooser.tag2d': 'CANVAS',
      'chooser.2dName': '平面实验室',
      'chooser.2dDesc': '原版 Canvas 碾压舱，配桌面侧边控制台。',
      'chooser.enter2d': '运行 2D',
      'chooser.tag3d': 'THREE.JS',
      'chooser.3dName': '玻璃防护舱',
      'chooser.3dDesc': '真正的 3D 机器、透明玻璃防护舱和可环绕镜头。',
      'chooser.enter3d': '运行 3D',
      'chooser.current': '当前',
      'chooser.resume': '继续当前实验',
      'chooser.note': '同一套物理 · 同一套台词 · 同一种善后',
      'chooser.statusStandby': '待机',
      'chooser.statusPaused': '已暂停',

      'menu.kicker': '选择实验室',
      'menu.title': '同一个实验，\n两种观看方式。',
      'menu.lead': '载入原来的平面实验室，或者走进玻璃防护舱。两个版本里的小球都会以完全相同的方式乱走、惊慌、说话、受伤和爆开——压机、三档速度、手动滑块和每一种伤势都来自同一套模拟。',
      'menu.chip1': '最多 12 颗小球',
      'menu.chip2': '共享物理模拟',
      'menu.chip3': 'EN / 中文',
      'menu.chip4': '实时切换语言',

      'card2d.tag': 'CANVAS · 原版',
      'card2d.name': '2D 平面实验室',
      'card2d.desc': '保留原版手绘碾压舱，并针对电脑端重新适配：侧边控制台、键盘快捷键和更大的舞台。',
      'card2d.enter': '进入 2D',
      'card3d.tag': 'THREE.JS · 实体渲染',
      'card3d.name': '3D 玻璃防护舱',
      'card3d.desc': '同一个实验，封在透明玻璃防护舱里：真实景深、真实阴影、镀铬液压杆，还可以拖动镜头环绕观察。',
      'card3d.enter': '进入 3D',
      'card.badge3d': '玻璃',
      'card.badge2d': '原版',

      'features.title': '内容一览',
      'feat.injury.title': '全部伤势',
      'feat.injury.desc': '骨折、眼睛出血、双目失明、咳血、脑损伤、断臂、内脏外露——每一种都带有独立的粒子、抽搐、滴血和台词。',
      'feat.press.title': '滑块 + 三档速度',
      'feat.press.desc': '用按钮、键盘或手动滑块驱动压板。缓慢、正常、快速三档行程，与原版一致。',
      'feat.talk.title': '反应式台词',
      'feat.talk.desc': '约 170 句台词，覆盖待机、不安、恐惧、惊慌、被压、濒死以及每一种伤势。切换语言的瞬间全部重新本地化。',
      'feat.blood.title': '流体与残留',
      'feat.blood.desc': '上涨的血泊、地面血渍、压板上的血斑、被拉长的组织丝、血珠和爆裂粒子。',
      'feat.glass.title': '透明玻璃舱',
      'feat.glass.desc': '3D 版把碾压区包进一个透明玻璃舱：金属边框、环境反射和镀铬液压杆。',
      'feat.lang.title': '默认双语',
      'feat.lang.desc': '页面默认英文，进入后检测一次浏览器语言；如果浏览器要求中文，会自动切换成中文。',

      'game.menu': '菜单',
      'game.modeSelect': '模式',
      'game.modeSelectAria': '打开模式选择',
      'game.modeLabelChoose': '选择实验舱',
      'game.menuAria': '返回实验室选择',
      'game.mode2dLabel': '2D · 平面实验室',
      'game.mode3dLabel': '3D · 玻璃防护舱',
      'game.modeSwitch': '切换视角',
      'game.modeSwitchAria': '在 2D 与 3D 之间切换',
      'game.sound': '声音',
      'game.soundOn': '声音开启',
      'game.soundOff': '静音',
      'game.stageAria': '游戏区域',
      'game.panelAria': '实验控制台',
      'game.add': '＋ 小球',
      'game.addAria': '添加一颗小球',
      'game.press': '下压',
      'game.pressAria': '开始下压',
      'game.lift': '抬起',
      'game.liftAria': '抬起压板',
      'game.speed': '速度',
      'game.slow': '缓慢',
      'game.normal': '正常',
      'game.fast': '快速',
      'game.depth': '下压深度',
      'game.depthAria': '手动下压深度',
      'game.balls': '小球',
      'game.pressure': '压力',
      'game.blood': '血位',
      'game.maxBalls': '12 / 12',
      'game.hintKb': '空格下压 · R 抬起 · A 加球 · 1–3 调速 · Esc 菜单',
      'game.hint3d': '拖动舞台环绕 · 滚轮缩放 · 双击复位',
      'game.hintTouch': '拖动舞台转动视角',
      'game.glassTag': '透明玻璃防护舱',
      'game.loading3d': '正在搭建玻璃防护舱…',
      'game.loading3dSub': '正在载入 3D 引擎（约 2 MB，首次之后会缓存）。',
      'game.err.title': '3D 无法启动',
      'game.err.body': '当前浏览器或设备没有提供可用的 WebGL 环境。你仍然可以用 2D 版本继续同一个实验。',
      'game.err.retry': '改用 2D 游玩',
      'game.err.menu': '返回模式选择',
      'game.toast.max': '最多只能放 12 颗小球',
      'game.toast.ready': '玻璃防护舱已就绪',
      'game.toast.switch': '正在切换视角…',
      'game.toast.lang': '语言：中文',
      'game.sliderAria': '手动下压深度',
      'a11y.langChanged': '语言已切换为中文',
      'a11y.autoLang': '已检测到浏览器语言：中文',
      'a11y.modeChanged': '游戏模式：2D 平面实验室',
      'a11y.modeChanged3d': '游戏模式：3D 玻璃防护舱'
    }
  };

  /* --------------------------------------------------------------------------
     Speech lines — [zh, en] pairs, index-aligned across languages.
     Keep English lines reasonably short so bubbles still fit on phones.
     ------------------------------------------------------------------------ */
  var SAY_PAIRS = {
    idle: [
      ['嗨~', 'Hi~'],
      ['今天天气不错', 'Nice weather today'],
      ['有点无聊…', 'Kinda bored…'],
      ['嗯哼', 'Mm-hm'],
      ['(￣▽￣)', '(￣▽￣)'],
      ['你在看我吗', 'Are you watching me?'],
      ['想睡觉…', 'Sleepy…'],
      ['嘿嘿', 'Hehe'],
      ['你来啦', "You're here"],
      ['我很好', "I'm fine"],
      ['摸鱼中…', 'Slacking off…'],
      ['要一起玩吗', 'Wanna play?'],
      ['我是一颗球', "I'm a ball"],
      ['咕噜咕噜', 'Gloop gloop'],
      ['哼~', 'Hmph~'],
      ['今天也平安无事', 'All quiet today'],
      ['哇哦', 'Whoa'],
      ['嗯…', 'Hmm…']
    ],
    uneasy: [
      ['欸…?', 'Huh…?'],
      ['你要干嘛', 'What are you doing?'],
      ['等等…', 'Wait…'],
      ['那个…', 'Um…'],
      ['喂喂', 'Hey, hey'],
      ['上面是什么…', "What's up there…"],
      ['有点吵', "It's kinda loud"],
      ['你别过来', "Don't come closer"],
      ['我感觉不太好', "I don't feel good"],
      ['诶诶诶', 'Ehh eh eh'],
      ['……？', '…?'],
      ['怎么黑了', "Why's it dark"],
      ['那边…怎么了', "What's over there…"],
      ['闻到…铁锈味', 'Smells like… rust']
    ],
    scared: [
      ['别过来!', 'Stay back!'],
      ['呜…', 'Whimper…'],
      ['我怕高', "I'm scared of heights"],
      ['不要啊', 'No, no'],
      ['冷静点', 'Calm down'],
      ['救…救命', 'H-help'],
      ['我还不想死', "I don't wanna die"],
      ['我才刚出生', 'I was just born'],
      ['天啊', 'Oh god'],
      ['这个高度…', 'This height…'],
      ['退后!', 'Back off!'],
      ['别碰我', "Don't touch me"],
      ['血…？', 'Blood…?'],
      ['它们…都死了？', "They're… all dead?"]
    ],
    panic: [
      ['啊啊啊!', 'Aaah!'],
      ['救命!', 'Help!'],
      ['别压我!', "Don't crush me!"],
      ['要死了要死了', "I'm gonna die"],
      ['NOOO!', 'NOOO!'],
      ['我错了!', "I'm sorry!"],
      ['放过我!', 'Let me go!'],
      ['呜呜呜呜', 'Waaah'],
      ['妈妈!', 'Mom!'],
      ['我不想变扁', "I don't wanna be flat"],
      ['快停下!', 'Stop it!'],
      ['谁来救救我!', 'Somebody save me!'],
      ['不要!!!', 'No!!!'],
      ['啊啊啊啊啊啊', 'AAAAAH'],
      ['要碎了要碎了', "I'm breaking, breaking"]
    ],
    squish: [
      ['咕…', 'Glk…'],
      ['呃啊…', 'Ugh…'],
      ['压…扁…了', 'Being… flattened…'],
      ['噗叽', 'Squelch'],
      ['吱…', 'Squeak…'],
      ['我…我不行了', "I… can't take it"],
      ['好…重…', 'So… heavy…'],
      ['呼吸…困难…', "Can't… breathe…"],
      ['要扁了…', 'Going flat…'],
      ['救命…', 'Help…'],
      ['血…在流…', 'Blood… flowing…']
    ],
    fracture: [
      ['咔…', 'Crack…'],
      ['骨头…裂了', 'My bones… split'],
      ['啊…断了', 'Ah… snapped'],
      ['我的脊椎…', 'My spine…'],
      ['疼…疼疼', 'Ow… ow ow'],
      ['听到声音了吗…', 'Did you hear that…'],
      ['咔叽…', 'Crunch…'],
      ['我好像…站不直了', "I can't… stand straight"],
      ['骨头…碎了', 'Bones… shattered']
    ],
    eyeBleed: [
      ['我瞎了…', "I'm blind…"],
      ['看不见了…', "Can't see…"],
      ['好黑…', 'So dark…'],
      ['眼睛…好烫…', 'My eye… burns…'],
      ['血…？', 'Blood…?'],
      ['为什么…天黑了…', 'Why… is it dark…'],
      ['我看不到你了…', "I can't see you…"],
      ['眼睛里…有东西流出来…', "Something's… leaking out"],
      ['好疼…眼睛…', 'It hurts… my eye…'],
      ['眼珠…爆了', 'My eye… popped']
    ],
    blindBoth: [
      ['两只眼…都黑了', 'Both eyes… went dark'],
      ['我…什么都看不见', "I… can't see anything"],
      ['全黑了…', 'All black…'],
      ['眼…两个…都…', 'Both… my eyes…'],
      ['呜呜…看不见…', "Waa… can't see…"],
      ['世界…消失了…', 'The world… vanished…'],
      ['眼前…一片…红…', "Everything's… red…"],
      ['我…瞎…了…', "I'm… blind…"],
      ['左边…右边…都没有了…', 'Left… right… all gone…'],
      ['你…还在吗…', 'Are you… still there…'],
      ['好黑…好黑…', 'So dark… so dark…']
    ],
    coughBlood: [
      ['咳咳…', 'Cough cough…'],
      ['血…血…', 'Blood… blood…'],
      ['呜咳…', 'Hack…'],
      ['咳…（吐出一团暗红）', 'Cough… (spits dark red)'],
      ['好腥…', 'Tastes like iron…'],
      ['这是…我的血…？', 'Is this… my blood…?'],
      ['咳…咳…', 'Cough… cough…'],
      ['胸口…好闷…', 'My chest… so tight…'],
      ['肺…在吐血', 'My lungs… bleeding']
    ],
    brainDamage: [
      ['…哔啵…', '…bzzp…'],
      ['3.1415926…', '3.1415926…'],
      ['妈…妈？', 'M… mom?'],
      ['球…球是…什么', "Wha… what's a ball?"],
      ['我是谁…', 'Who am I…'],
      ['嘿嘿…嘿嘿嘿…', 'Hehe… hehehe…'],
      ['…二加二等于…鱼…', '…two plus two is… fish…'],
      ['嗡嗡嗡…', 'Bzzzz…'],
      ['…好吵…', '…too loud…'],
      ['…嗯？', '…huh?'],
      ['…嘿嘿…好甜…', '…hehe… so sweet…'],
      ['太阳是绿的…', 'The sun is green…'],
      ['我…是…一颗…', "I'm… a… ball…"],
      ['…球球球球球…', '…ballballball…'],
      ['…咕噜…', '…gloop…'],
      ['…要不要…吃…', '…wanna… eat…'],
      ['…闻起来像…铁…', '…smells like… iron…']
    ],
    mangled: [
      ['我…碎了', "I'm… broken"],
      ['身体…不成形…', "My body… won't hold"],
      ['捡一下…我的部分', 'Pick up… my pieces'],
      ['呜…', 'Ugh…'],
      ['我还能感觉到…', 'I can still feel…'],
      ['我好像…有点散', "I'm coming… apart"],
      ['风好大…', 'Windy…'],
      ['我…漏了…', "I'm… leaking…"],
      ['肉…都烂了', 'My flesh… is mush']
    ],
    brokenArm: [
      ['我的…手呢', "Where's… my arm"],
      ['啊…胳膊', 'Ah… my arm'],
      ['帮我…找一下…', 'Help me… find it…'],
      ['断了…', "It's broken…"],
      ['手…飞出去了…', 'My arm… flew off…'],
      ['我…只有一只手了', 'I… only have one'],
      ['…右手…不见了', '…my right… is gone']
    ],
    gutsOut: [
      ['我的…肠子…', 'My… guts…'],
      ['好凉…', 'So cold…'],
      ['…肚子空了…', "…belly's empty…"],
      ['帮我…塞回去…', 'Put them… back…'],
      ['那是我…的…', "That's my…"],
      ['呜…呕…', 'Ugh… bleh…'],
      ['好…恶心…', 'So… gross…'],
      ['里面…掉出来了…', 'My insides… fell out…'],
      ['内脏…全出来了', 'All my organs… out']
    ],
    incontinence: [
      ['…我控制不住了', "…can't hold it"],
      ['对不起…', "I'm sorry…"],
      ['我…尿了…', 'I… wet myself…'],
      ['呜…好丢脸…', 'Ugh… so embarrassing…'],
      ['…地上…湿了…', '…the floor… is wet…'],
      ['…停不下来…', "…can't stop…"]
    ],
    dying: [
      ['好冷…', 'So cold…'],
      ['我快不行了…', "I'm fading…"],
      ['别…再…压…', "Don't… press… more…"],
      ['眼前好黑…', "It's so dark…"],
      ['…谢谢你…陪我玩…', '…thanks… for playing…'],
      ['…我…要…走了…', "…I'm… leaving…"],
      ['…再…见…', '…bye…'],
      ['血…流干了…', 'Blood… all gone…']
    ]
  };

  /* --------------------------------------------------------------------------
     Runtime
     ------------------------------------------------------------------------ */
  var current = 'en';
  var listeners = [];

  function pairFor(pool, idx) {
    var list = SAY_PAIRS[pool] || SAY_PAIRS.idle;
    var i = Math.floor(idx);
    if (!isFinite(i) || i < 0) i = 0;
    if (i >= list.length) i = list.length - 1;
    return list[i];
  }

  var I18N = {
    languages: ['en', 'zh'],

    current: function () {
      return current;
    },

    isZh: function () {
      return current === 'zh';
    },

    ui: function (key) {
      var lang = UI[current] || UI.en;
      var v = lang[key];
      if (v == null) v = UI.en[key];
      return v == null ? key : v;
    },

    t: function (key, vars) {
      var s = this.ui(key);
      if (vars) {
        s = String(s).replace(/\{(\w+)\}/g, function (m, name) {
          return vars[name] == null ? m : String(vars[name]);
        });
      }
      return s;
    },

    sayCount: function (pool) {
      var list = SAY_PAIRS[pool] || SAY_PAIRS.idle;
      return list.length;
    },

    say: function (pool, idx) {
      var pair = pairFor(pool, idx);
      return current === 'zh' ? pair[0] : pair[1];
    },

    /** A random [pool, index] descriptor the simulation can store safely. */
    pickSay: function (pool) {
      var list = SAY_PAIRS[pool] ? pool : 'idle';
      var n = SAY_PAIRS[list].length;
      return { pool: list, idx: Math.floor(Math.random() * n) };
    },

    detectBrowserLang: function () {
      var list = [];
      try {
        if (navigator.languages && navigator.languages.length) list = list.concat(navigator.languages);
      } catch (e) {}
      try {
        if (navigator.language) list.push(navigator.language);
        if (navigator.userLanguage) list.push(navigator.userLanguage);
      } catch (e) {}
      for (var i = 0; i < list.length; i++) {
        var tag = String(list[i] || '').toLowerCase();
        if (tag.indexOf('zh') === 0) return 'zh';
        if (tag.indexOf('en') === 0) return 'en';
      }
      return 'en';
    },

    setLang: function (lang, opts) {
      if (lang !== 'en' && lang !== 'zh') return false;
      var changed = current !== lang;
      current = lang;
      this.apply(document);
      if (changed && !(opts && opts.silent)) {
        for (var i = 0; i < listeners.length; i++) {
          try { listeners[i](lang); } catch (e) { console.warn(e); }
        }
        try {
          document.dispatchEvent(new CustomEvent('bhp:lang', { detail: { lang: lang } }));
        } catch (e) {}
      }
      return changed;
    },

    onChange: function (fn) {
      if (typeof fn === 'function') listeners.push(fn);
    },

    apply: function (root) {
      root = root || document;
      var lang = current;

      try {
        document.documentElement.setAttribute('lang', lang === 'zh' ? 'zh-CN' : 'en');
        document.documentElement.setAttribute('data-lang', lang);
      } catch (e) {}

      try { document.title = this.ui('meta.title'); } catch (e) {}
      try {
        var md = document.querySelector('meta[name="description"]');
        if (md) md.setAttribute('content', this.ui('meta.desc'));
      } catch (e) {}

      var nodes = root.querySelectorAll('[data-i18n]');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        var key = el.getAttribute('data-i18n');
        if (!key) continue;
        var txt = this.ui(key);
        if (txt != null) el.textContent = txt;
      }

      var aria = root.querySelectorAll('[data-i18n-aria]');
      for (var j = 0; j < aria.length; j++) {
        var ak = aria[j].getAttribute('data-i18n-aria');
        if (ak) aria[j].setAttribute('aria-label', this.ui(ak));
      }

      var titles = root.querySelectorAll('[data-i18n-title]');
      for (var k = 0; k < titles.length; k++) {
        var tk = titles[k].getAttribute('data-i18n-title');
        if (tk) titles[k].setAttribute('title', this.ui(tk));
      }

      var ph = root.querySelectorAll('[data-i18n-placeholder]');
      for (var p = 0; p < ph.length; p++) {
        var pk = ph[p].getAttribute('data-i18n-placeholder');
        if (pk) ph[p].setAttribute('placeholder', this.ui(pk));
      }

      var langBtns = root.querySelectorAll('.lang-btn[data-lang]');
      for (var b = 0; b < langBtns.length; b++) {
        var on = langBtns[b].getAttribute('data-lang') === lang;
        langBtns[b].classList.toggle('active', on);
        langBtns[b].setAttribute('aria-pressed', on ? 'true' : 'false');
      }

      return lang;
    }
  };

  BHP.I18N = I18N;
})();
