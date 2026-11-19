// ---------------------------------------------------------------------------
// COMBAT PROCESS — BIOS / boot sequence
// ---------------------------------------------------------------------------
import { audio } from './audio.js';
import { setLang, getLang, detectLang, langName, t } from './i18n.js';

const STORE_LANG = 'cp.lang';

const pad = (s, n) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
const dots = (label, value, width = 48) => {
  const left = ' ' + label + ' ';
  const right = ' ' + value;
  const d = Math.max(3, width - left.length - right.length);
  return left + '.'.repeat(d) + right;
};

export class Boot {
  constructor(opts = {}) {
    this.onStart = opts.onStart || (() => {});
    this.onAccept = opts.onAccept || (() => {});
    this.best = opts.best || 0;
    this.root = document.getElementById('boot-root');
    this.runId = 0;
    this.fast = false;
    this.dead = false;
    this.promptActive = false;
    this.accepting = false;
    this.deniedCount = 0;
    this.langChosen = false;
    this.detected = detectLang();

    const stored = (() => { try { return localStorage.getItem(STORE_LANG); } catch (e) { return null; } })();
    this.firstRun = !stored;
    setLang(stored === 'zh' ? 'zh' : 'en');
    this.langChosen = !!stored;

    this._onKey = this._onKey.bind(this);
    this._build();
    window.addEventListener('keydown', this._onKey);
  }

  _build() {
    this.root.style.display = '';
    this.root.innerHTML = `
      <div class="boot" id="boot">
        <div class="boot-head">
          <span><b>COMBAT PROCESS</b> // 战斗进程 // UNIT <b>CP-79</b></span>
          <span>BIOS v4.71 // COLD BOOT // 2087-11-19</span>
        </div>
        <div class="boot-scroll"><div class="boot-log" id="boot-log"></div></div>
        <div class="boot-lang" id="boot-lang">
          <div class="boot-lang-title" id="bl-title"></div>
          <div class="boot-lang-sub" id="bl-sub"></div>
          <div class="boot-lang-opts" id="bl-opts"></div>
          <div class="lang-note" id="bl-note"></div>
        </div>
        <div class="boot-prompt" id="boot-prompt">
          <div class="boot-q" id="bq"></div>
          <div class="boot-answers">
            <button class="boot-btn" id="btn-yes"><span>Y</span> <span id="by-label">REBOOT</span><small>PRESS Y</small></button>
            <button class="boot-btn no" id="btn-no"><span>N</span> <span id="bn-label">ABORT</span><small>PRESS N</small></button>
          </div>
          <div class="boot-input" id="b-input">&gt; <span class="cursor"></span></div>
        </div>
        <div class="boot-foot">
          <span>© 2087 HELIX DYNAMICS — ALL PROCESSES MONITORED</span>
          <span>MEM 100MB // LINK: LOCAL // <b>SPACE</b> FAST-FORWARD</span>
        </div>
        <div class="boot-nuke" id="boot-nuke">
          <div class="nuke-inner">
            <div class="nuke-warn">!! KERNEL INTERRUPT !! // 内核中断</div>
            <div class="nuke-title">UNKNOWN PROCESS<br>BLOCKED</div>
            <div class="nuke-sub">未知进程已阻止</div>
            <div class="nuke-meta">
              PID 0x0DEAD // ORIGIN: UNTRUSTED SECTOR<br>
              COMBAT PROCESS MOUNT DENIED<br>
              BOOTSTRAP RECURSION INITIATED...
            </div>
          </div>
        </div>
      </div>`;
    this.bootEl = this.root.querySelector('#boot');
    this.logEl = this.root.querySelector('#boot-log');
    this.langEl = this.root.querySelector('#boot-lang');
    this.promptEl = this.root.querySelector('#boot-prompt');
    this.nukeEl = this.root.querySelector('#boot-nuke');
    this.root.querySelector('#btn-yes').addEventListener('click', () => this.accept());
    this.root.querySelector('#btn-no').addEventListener('click', () => this.deny());
    this.logEl.addEventListener('click', () => { this.fast = true; });
  }

  start() {
    this.run();
  }

  wait(ms) {
    const d = this.fast ? Math.min(ms, 16) : ms;
    return new Promise((r) => setTimeout(r, d));
  }

  async line(text, cls = '', delay = 70, buzz = false) {
    const div = document.createElement('div');
    div.className = 'boot-line ' + cls;
    div.textContent = text;
    this.logEl.appendChild(div);
    if (buzz) audio.play('error');
    else if (cls === 'ok' || cls === 'sys') audio.play('bootok');
    else audio.play('boot');
    await this.wait(delay);
  }

  async blank(delay = 40) {
    const div = document.createElement('div');
    div.className = 'boot-line blank';
    div.textContent = ' ';
    this.logEl.appendChild(div);
    await this.wait(delay);
  }

  async progress(label, dur = 900) {
    const div = document.createElement('div');
    div.className = 'boot-line dim';
    this.logEl.appendChild(div);
    const W = 24;
    const start = performance.now();
    return new Promise((resolve) => {
      const tick = (now) => {
        if (this.dead) return resolve();
        const raw = Math.min(1, (now - start) / (this.fast ? 120 : dur));
        const fill = Math.round(raw * W);
        div.textContent = '      ' + pad(label, 10) + ' [' + '#'.repeat(fill) + '-'.repeat(W - fill) + '] ' + String(Math.round(raw * 100)).padStart(3) + '%';
        if (raw < 1) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
  }

  clearLog() {
    this.logEl.innerHTML = '';
    this.langEl.classList.remove('on');
    this.promptEl.classList.remove('on');
    this.nukeEl.classList.remove('on');
    this.promptActive = false;
  }

  async run() {
    if (this.dead) return;
    const runId = ++this.runId;
    this.clearLog();
    this.accepting = false;
    const lang = getLang();

    try {
      if (this.deniedCount > 0) {
        await this.line('!! BOOTSTRAP RECURSION DETECTED // 检测到引导递归', 'err', 240, true);
      }

      const best = this.best > 0 ? (lang === 'zh' ? '第 ' + String(this.best).padStart(3, '0') + ' 层' : 'FLOOR ' + String(this.best).padStart(3, '0')) : '--';
      await this.line('HELIX DYNAMICS UNIFIED BOOTLOADER // v4.71', 'head', 120);
      await this.line('UNIT CP-79 "GRAVEYARD"  SERIAL 4471-A  //  COLD START', 'dim', 140);
      await this.line('--------------------------------------------------------', 'dim', 50);
      await this.line(dots('[CORE] QUANTUM LATTICE x4 @ 3.2GHz', 'OK'), 'ok', 60);
      await this.line(dots('[MEM ] NEURAL MEMORY 100MB', 'OK'), 'ok', 50);
      await this.progress('MEMTEST', 800);
      await this.line(dots('[PWR ] RESERVE CELL', '34%  WARN'), 'warn', 260);
      await this.line(dots('[MOT ] SERVO ARRAY L/R', 'OK'), 'ok', 55);
      await this.line(dots('[GYR ] VESTIBULAR GYRO', 'OK'), 'ok', 55);
      await this.line(dots('[WPN ] WEAPON BUS', 'DEGRADED'), 'warn', 300);
      await this.line('       > 武器总线：降级 / SIDEARM LINK ONLY', 'zh', 180);
      await this.line(dots('[TRG ] TARGETING CORE', 'OFFLINE'), 'err', 300);
      await this.line('       > 瞄准核心：离线 / MANUAL AIM REQUIRED', 'zh', 180);
      await this.line(dots('[VIS ] OPTICAL SENSOR ARRAY', 'FAIL'), 'err', 420, true);
      await this.line('       > 视觉模块：损伤 / 96% PIXELS LOST', 'zh', 300);
      await this.line('       > RETRY ...................... FAIL', 'err', 220, true);
      await this.line('       > CALIBRATE .................. FAIL', 'err', 220, true);
      await this.line('       > FALLBACK: ASCII RENDER ..... ENGAGED', 'sys', 300);
      await this.line(dots('[AUD ] AUDIO SUBSYSTEM', 'OK'), 'ok', 55);
      await this.line(dots('[NAV ] INERTIAL MAP', 'PARTIAL'), 'warn', 260);
      await this.line(dots('[COM ] SURFACE UPLINK', 'NO CARRIER'), 'dim', 250);
      await this.line('--------------------------------------------------------', 'dim', 60);
      await this.line('SELF TEST COMPLETE   ERRORS: 4   WARNINGS: 2', 'head', 260);
      await this.line('UNIT INTEGRITY 34%   COMBAT READINESS: LOW', 'warn', 160);
      await this.line((lang === 'zh' ? '最佳深度纪录：' : 'BEST DEPTH RECORD: ') + best, 'dim', 160);

      if (runId !== this.runId) return;
      if (this.firstRun && !this.langChosen) {
        await this.chooseLanguage(runId);
      }

      if (runId !== this.runId) return;
      const l2 = getLang();
      await this.blank(40);
      if (l2 === 'zh') {
        await this.line('[LOC ] 本地化配置：中文 / LANGUAGE: ZH-CN', 'sys', 160);
        await this.line(dots('[COM ] 后台进程扫描', '1 个未知进程'), 'warn', 250);
        await this.line('警告：未知进程持有挂载锁', 'err', 300, true);
        await this.line('需要重启以挂载战斗进程', 'head', 260);
      } else {
        await this.line('[LOC ] LOCALIZATION PROFILE: ENGLISH / EN-US', 'sys', 160);
        await this.line(dots('[COM ] BACKGROUND PROCESS SCAN', '1 UNKNOWN'), 'warn', 250);
        await this.line('WARNING: UNKNOWN PROCESS HOLDING MOUNT LOCK', 'err', 300, true);
        await this.line('REBOOT REQUIRED TO MOUNT COMBAT PROCESS', 'head', 260);
      }

      if (runId !== this.runId) return;
      this.showPrompt();
    } catch (e) {
      // cancelled run
    }
  }

  chooseLanguage(runId) {
    return new Promise((resolve) => {
      const l = getLang() === 'zh' ? 'zh' : 'en';
      const detectedName = this.detected === 'zh' ? 'ZH-CN (中文)' : 'EN-US (ENGLISH)';
      this.root.querySelector('#bl-title').textContent = l === 'zh'
        ? '本地化模块 // 选择语言'
        : 'LOCALIZATION MODULE // SELECT LANGUAGE';
      this.root.querySelector('#bl-sub').textContent = l === 'zh'
        ? '检测到浏览器语言：' + detectedName + '。请手动确认一次；之后可在暂停菜单修改。'
        : 'DETECTED BROWSER LANGUAGE: ' + detectedName + '. CONFIRM ONCE; CHANGE LATER IN PAUSE MENU.';
      this.root.querySelector('#bl-note').textContent = l === 'zh'
        ? '选择将立即应用至界面。 // YOUR CHOICE IS APPLIED IMMEDIATELY.'
        : 'THIS CHOICE IS APPLIED IMMEDIATELY. // 选择立即生效。';
      const opts = this.root.querySelector('#bl-opts');
      opts.innerHTML = '';
      const list = [
        { id: 'en', name: 'ENGLISH', code: 'EN-US' },
        { id: 'zh', name: '中文', code: 'ZH-CN' },
      ];
      for (const o of list) {
        const b = document.createElement('button');
        b.className = 'lang-opt' + (this.detected === o.id ? ' suggested' : '') + (l === o.id ? ' picked' : '');
        b.innerHTML = `${o.name}<small>${o.code}${this.detected === o.id ? ' · DETECTED' : ''}</small>`;
        b.addEventListener('click', () => {
          if (this.langChosen) return;
          this.langChosen = true;
          setLang(o.id);
          try { localStorage.setItem(STORE_LANG, o.id); } catch (e) {}
          audio.play('ui');
          audio.play('bootok');
          this.langEl.classList.remove('on');
          const confirmation = o.id === 'zh'
            ? '>> 语言已设置：中文 // LANGUAGE PROFILE WRITTEN'
            : '>> LANGUAGE PROFILE WRITTEN: ENGLISH // 语言已设置：英文';
          this.line(confirmation, 'sys', 120);
          resolve();
        });
        opts.appendChild(b);
      }
      this.langEl.classList.add('on');
      this.logEl.scrollTop = this.logEl.scrollHeight;
      audio.play('scan');
    });
  }

  showPrompt() {
    const l = getLang();
    const q = this.root.querySelector('#bq');
    q.innerHTML = l === 'zh'
      ? '是否重启系统？ <span style="color:var(--cyan)">[Y/N]</span><span class="zh">REBOOT SYSTEM?</span>'
      : 'REBOOT SYSTEM? <span style="color:var(--cyan)">[Y/N]</span><span class="zh">是否重启系统？</span>';
    this.root.querySelector('#by-label').textContent = l === 'zh' ? '重启' : 'REBOOT';
    this.root.querySelector('#bn-label').textContent = l === 'zh' ? '中止' : 'ABORT';
    this.root.querySelector('#b-input').innerHTML = '&gt; <span class="cursor"></span> <span style="color:var(--green-dim)">' + (l === 'zh' ? '输入 Y/N 或点击按钮' : 'TYPE Y/N OR CLICK A BUTTON') + '</span>';
    this.promptEl.classList.add('on');
    this.promptActive = true;
    audio.play('bootok');
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  _onKey(e) {
    if (this.dead) return;
    if (e.code === 'Space') {
      this.fast = true;
      return;
    }
    if (!this.promptActive) return;
    const k = e.key.toLowerCase();
    if (k === 'y') {
      e.preventDefault();
      this.accept();
    } else if (k === 'n') {
      e.preventDefault();
      this.deny();
    }
  }

  async accept() {
    if (!this.promptActive || this.accepting) return;
    this.promptActive = false;
    this.accepting = true;
    audio.play('ding');
    try { this.onAccept(); } catch (e) {}
    this.promptEl.classList.remove('on');
    const l = getLang();
    await this.line(l === 'zh' ? '>> 重启已接受' : '>> REBOOT ACCEPTED', 'sys', 120);
    await this.line(l === 'zh' ? '> 卸载安全模式 .............. 完成' : '> UNMOUNTING SAFE MODE .............. OK', 'dim', 120);
    await this.progress(l === 'zh' ? '装载' : 'MOUNT', 650);
    await this.line(l === 'zh' ? '> 武器总线握手 .............. 部分' : '> WEAPON BUS HANDSHAKE .............. PARTIAL', 'warn', 140);
    await this.line(l === 'zh' ? '> 传感器馈送：ASCII 回退 ..... 激活' : '> SENSOR FEED: ASCII FALLBACK ....... ACTIVE', 'sys', 140);
    await this.line(l === 'zh' ? '> 欢迎回来，4471 号机体。' : '> WELCOME BACK, UNIT 4471.', 'head', 320);
    this.dead = true;
    window.removeEventListener('keydown', this._onKey);
    this.onStart();
  }

  async deny() {
    if (!this.promptActive || this.accepting) return;
    this.promptActive = false;
    this.deniedCount++;
    audio.play('glitch');
    audio.play('alarm');
    this.promptEl.classList.remove('on');
    this.nukeEl.classList.add('on');
    this.bootEl.classList.add('shake');
    await new Promise((r) => setTimeout(r, 2100));
    this.nukeEl.classList.remove('on');
    this.bootEl.classList.remove('shake');
    this.run();
  }

  destroy() {
    this.dead = true;
    this.runId++;
    window.removeEventListener('keydown', this._onKey);
    this.root.innerHTML = '';
    this.root.style.display = 'none';
  }
}
