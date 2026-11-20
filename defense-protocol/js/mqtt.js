/* =====================================================================
 * 极简 MQTT 3.1.1 over WebSocket 客户端
 * 目的：GitHub Pages 这类「纯静态托管」环境没有自己的服务器，
 *       借助免费公共 MQTT broker 做消息中转，就能跨网络联机。
 * 只实现用得到的部分：CONNECT / SUBSCRIBE / PUBLISH(QoS0) / PING / DISCONNECT
 * ===================================================================== */
(function () {
  'use strict';
  var DP = (window.DP = window.DP || {});

  var T_CONNECT = 1, T_CONNACK = 2, T_PUBLISH = 3, T_SUBACK = 9;
  var T_PINGREQ = 12, T_PINGRESP = 13, T_DISCONNECT = 14;

  function utf8Bytes(str) {
    if (window.TextEncoder) return new TextEncoder().encode(str);
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }

  function decodeUtf8(buf) {
    if (window.TextDecoder) return new TextDecoder().decode(buf);
    var s = '';
    for (var i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }

  /** MQTT 剩余长度编码 */
  function encLen(n) {
    var out = [];
    do {
      var d = n % 128;
      n = Math.floor(n / 128);
      if (n > 0) d |= 0x80;
      out.push(d);
    } while (n > 0);
    return out;
  }

  /** UTF-8 字符串字段：2 字节长度 + 内容 */
  function field(str) {
    var b = utf8Bytes(str);
    return [b.length >> 8, b.length & 0xff].concat(Array.prototype.slice.call(b));
  }

  function buildPacket(type, flags, bytes) {
    var body = bytes;
    return new Uint8Array([(type << 4) | flags].concat(encLen(body.length), body));
  }

  /* ------------------------------------------------------------------ */
  function Mqtt(opts) {
    opts = opts || {};
    this.clientId = opts.clientId || ('dp_' + Math.random().toString(36).slice(2, 10));
    this.ws = null;
    this.state = 'idle';
    this.connected = false;
    this.pendingSubs = {};
    this.subs = [];
    this.nextPid = 1;
    this.lastRx = Date.now();
    this.lastTx = Date.now();
    this.onMessage = null;      // function(topic, text)
    this.onClose = null;
    this._buffer = new Uint8Array(0);
    this._pingTimer = null;
    this._offsets = [];
  }

  Mqtt.prototype.connect = function (url) {
    var self = this;
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { self.ws && self.ws.close(); } catch (e) {}
        reject(new Error('连接消息服务器超时'));
      }, 14000);

      var ws;
      try {
        ws = new WebSocket(url, 'mqtt');
      } catch (e) {
        clearTimeout(timer);
        return reject(new Error('无法连接消息服务器：' + e.message));
      }
      ws.binaryType = 'arraybuffer';
      self.ws = ws;
      self.state = 'connecting';

      ws.onopen = function () {
        self._sendConnect();
      };

      ws.onmessage = function (ev) {
        var data = new Uint8Array(ev.data);
        self._onData(data);
        if (!self.connected && self.state === 'connack') {
          self.connected = true;
          self.lastRx = Date.now();
          clearTimeout(timer);
          if (!settled) { settled = true; resolve(); }
          self._startPing();
        }
      };

      ws.onerror = function () {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('消息服务器连接失败（网络被限制或地址不可用）'));
        }
      };

      ws.onclose = function () {
        self.connected = false;
        self.state = 'closed';
        if (self._pingTimer) { clearInterval(self._pingTimer); self._pingTimer = null; }
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('消息服务器连接被关闭'));
        }
        if (self.onClose) self.onClose();
      };
    });
  };

  Mqtt.prototype._sendConnect = function () {
    var body = [].concat(
      field('MQTT'),
      [0x04, 0x02, 0x00, 0x3c],      // 协议级别4, cleanSession, keepalive 60s
      field(this.clientId)
    );
    this._raw(buildPacket(T_CONNECT, 0, body));
    this.state = 'connack';
  };

  Mqtt.prototype.subscribe = function (topic) {
    var self = this;
    return new Promise(function (resolve) {
      if (self.subs.indexOf(topic) < 0) self.subs.push(topic);
      if (!self.connected) return resolve(false);
      var pid = self.nextPid++;
      var body = [pid >> 8, pid & 0xff].concat(field(topic), [0x00]);
      self.pendingSubs[pid] = resolve;
      self._raw(buildPacket(8, 0x02, body));
      setTimeout(function () {
        if (self.pendingSubs[pid]) { delete self.pendingSubs[pid]; resolve(false); }
      }, 4000);
    });
  };

  Mqtt.prototype.publish = function (topic, text) {
    if (!this.connected) return false;
    var body = [].concat(field(topic), Array.prototype.slice.call(utf8Bytes(text)));
    this._raw(buildPacket(T_PUBLISH, 0x00, body));
    return true;
  };

  Mqtt.prototype._raw = function (arr) {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(arr);
      this.lastTx = Date.now();
    } catch (e) {}
  };

  Mqtt.prototype._startPing = function () {
    var self = this;
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(function () {
      if (!self.ws || self.ws.readyState !== 1) return;
      self._raw(buildPacket(T_PINGREQ, 0, []));
      if (Date.now() - self.lastRx > 90000) self.close();
    }, 25000);
  };

  Mqtt.prototype._onData = function (chunk) {
    // 拼接缓冲
    var merged = new Uint8Array(this._buffer.length + chunk.length);
    merged.set(this._buffer, 0);
    merged.set(chunk, this._buffer.length);
    this._buffer = merged;
    this.lastRx = Date.now();

    var i = 0;
    while (i + 2 <= this._buffer.length) {
      var type = this._buffer[i] >> 4;
      var pos = i + 1;
      var mul = 1, len = 0, b;
      do {
        if (pos >= this._buffer.length) return;   // 不完整
        b = this._buffer[pos++];
        len += (b & 0x7f) * mul;
        mul *= 128;
      } while (b & 0x80);
      if (pos + len > this._buffer.length) return; // 不完整

      var body = this._buffer.subarray(pos, pos + len);
      this._handle(type, body);
      i = pos + len;
    }
    this._buffer = this._buffer.subarray(i);
  };

  Mqtt.prototype._handle = function (type, body) {
    if (type === T_CONNACK) {
      var code = body.length > 1 ? body[1] : 1;
      if (code !== 0) {
        this.state = 'error';
        if (this.onClose) this.onClose('connack-' + code);
      }
      return;
    }
    if (type === T_SUBACK) {
      var pid = (body[0] << 8) | body[1];
      var res = this.pendingSubs[pid];
      if (res) { delete this.pendingSubs[pid]; res(true); }
      return;
    }
    if (type === T_PUBLISH) {
      var flags = body; // 已剥掉，需要重新解析 topic
      var tl = (body[0] << 8) | body[1];
      var topic = decodeUtf8(body.subarray(2, 2 + tl));
      var payload = decodeUtf8(body.subarray(2 + tl));
      if (this.onMessage) this.onMessage(topic, payload);
      return;
    }
    if (type === T_PINGRESP) return;
    if (type === 4) return; // PUBACK
  };

  Mqtt.prototype.close = function () {
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
    if (this.ws) {
      try { this._raw(buildPacket(T_DISCONNECT, 0, [])); } catch (e) {}
      try { this.ws.close(); } catch (e) {}
    }
    this.ws = null;
    this.connected = false;
    this.state = 'closed';
  };

  DP.Mqtt = Mqtt;

  /** 公共 broker 列表（按推荐顺序，失败自动换下一个） */
  DP.BROKERS = [
    { url: 'wss://broker.emqx.io:8084/mqtt', name: 'EMQX 公共服务器' },
    { url: 'wss://broker.hivemq.com:8884/mqtt', name: 'HiveMQ 公共服务器' },
    { url: 'wss://test.mosquitto.org:8081/mqtt', name: 'Mosquitto 测试服务器' },
  ];
})();
