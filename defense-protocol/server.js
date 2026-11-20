#!/usr/bin/env node
/*
 * 《防御协议》局域网服务器 —— 零依赖（只用 Node 内置模块）
 *
 * 功能：
 *   1. 静态文件服务（把本目录下的 index.html / js / lib 等发给浏览器）
 *   2. 内置 WebSocket 服务（自己实现握手与帧协议），用于房间中继
 *   3. 房间 / 邀请码管理：主机创建房间，其余玩家凭 4 位邀请码加入
 *   4. 游戏开始后锁定房间，拒绝新玩家
 *
 * 游戏本身是「主机权威」的：真正的战斗逻辑跑在主机浏览器里，
 * 这台服务器只做「转发」，所以人数上限、规则都不写死在服务端。
 *
 * 启动： node server.js [--port 8080] [--max 4]
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = __dirname;

/* ------------------------------------------------------------------ */
/* 配置                                                                */
/* ------------------------------------------------------------------ */

function readArg(name, fallback) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--' + name);
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  const pref = '--' + name + '=';
  const hit = argv.find((a) => a.startsWith(pref));
  if (hit) return hit.slice(pref.length);
  return fallback;
}

const PORT = parseInt(readArg('port', process.env.PORT || '8080'), 10);
// 房间人数上限。设计要求最多 4 人，但这里做成可配置，代码里也不依赖这个数字。
const MAX_PLAYERS = Math.max(1, parseInt(readArg('max', process.env.MAX_PLAYERS || '4'), 10));
const HOST = process.env.HOST || '0.0.0.0';

/* ------------------------------------------------------------------ */
/* 静态文件                                                            */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
};

function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const ni of ifaces[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push({ name, address: ni.address });
    }
  }
  // 常见家用/办公网段优先
  out.sort((a, b) => {
    const score = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
    return score(a.address) - score(b.address);
  });
  return out;
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad Request');
  }
  if (urlPath === '/') urlPath = '/index.html';

  const rel = path.normalize(urlPath).replace(/^([/\\])+/, '');
  const abs = path.resolve(ROOT, rel);
  if (!abs.startsWith(ROOT + path.sep) && abs !== ROOT) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.stat(abs, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      // 手机端/局域网使用，允许被 iframe 或其它页面调用
      'Access-Control-Allow-Origin': '*',
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(abs);
    stream.on('error', () => res.end());
    stream.pipe(res);
  });
}

const httpServer = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/api/info') {
    const body = JSON.stringify({
      ok: true,
      name: '防御协议 LAN Server',
      version: 1,
      maxPlayers: MAX_PLAYERS,
      rooms: roomListForApi(),
      lan: lanAddresses(),
      port: PORT,
      uptime: Math.floor(process.uptime()),
    });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    return res.end(body);
  }
  serveStatic(req, res);
});

/* ------------------------------------------------------------------ */
/* WebSocket 实现（RFC 6455 子集）                                     */
/* ------------------------------------------------------------------ */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsAccept(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

/** 编解码工具：把字符串/对象打成 WebSocket 帧 */
function encodeFrame(opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

let nextPeerSeq = 1;
const peers = new Map(); // id -> Peer

class Peer {
  constructor(socket, id) {
    this.socket = socket;
    this.id = id;
    this.room = null;
    this.name = '玩家';
    this.alive = true;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragOpcode = 0;
    this.lastPong = Date.now();
    this.isHost = false;
  }

  send(obj) {
    if (!this.alive) return;
    const str = typeof obj === 'string' ? obj : JSON.stringify(obj);
    const payload = Buffer.from(str, 'utf8');
    try {
      this.socket.write(encodeFrame(0x1, payload));
    } catch {
      this.close();
    }
  }

  close(code = 1000) {
    if (!this.alive) return;
    this.alive = false;
    try {
      const buf = Buffer.alloc(2);
      buf.writeUInt16BE(code, 0);
      this.socket.write(encodeFrame(0x8, buf));
    } catch {}
    setTimeout(() => {
      try { this.socket.destroy(); } catch {}
    }, 50);
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const frame = this.readFrame();
      if (!frame) break;
      this.handleFrame(frame);
      if (!this.alive) break;
    }
  }

  readFrame() {
    const b = this.buffer;
    if (b.length < 2) return null;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (b.length < offset + 2) return null;
      len = b.readUInt16BE(offset);
      offset += 2;
    } else if (len === 127) {
      if (b.length < offset + 8) return null;
      const hi = b.readUInt32BE(offset);
      const lo = b.readUInt32BE(offset + 4);
      len = hi * 4294967296 + lo;
      offset += 8;
    }
    if (len > 32 * 1024 * 1024) { this.close(1009); return null; }
    let maskKey = null;
    if (masked) {
      if (b.length < offset + 4) return null;
      maskKey = b.subarray(offset, offset + 4);
      offset += 4;
    }
    if (b.length < offset + len) return null;
    let payload = Buffer.from(b.subarray(offset, offset + len));
    if (maskKey) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
    }
    this.buffer = b.subarray(offset + len);
    return { fin, opcode, payload };
  }

  handleFrame(f) {
    if (f.opcode === 0x8) { this.close(1000); return; }
    if (f.opcode === 0x9) { // ping
      try { this.socket.write(encodeFrame(0xa, f.payload)); } catch {}
      return;
    }
    if (f.opcode === 0xa) { this.lastPong = Date.now(); return; }
    if (f.opcode === 0x0) {
      this.fragments.push(f.payload);
      if (f.fin) {
        const full = Buffer.concat(this.fragments);
        this.fragments = [];
        this.onMessage(full.toString('utf8'));
      }
      return;
    }
    if (f.opcode === 0x1 || f.opcode === 0x2) {
      if (f.fin) {
        this.onMessage(f.payload.toString('utf8'));
      } else {
        this.fragments = [f.payload];
      }
    }
  }

  onMessage(text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    handleMessage(this, msg);
  }
}

/* ------------------------------------------------------------------ */
/* 房间                                                                */
/* ------------------------------------------------------------------ */

const rooms = new Map(); // code -> Room

class Room {
  constructor(code) {
    this.code = code;
    this.members = new Set(); // peer ids
    this.started = false;
    this.createdAt = Date.now();
  }
  get hostId() {
    for (const p of this.members) {
      const peer = peers.get(p);
      if (peer && peer.isHost) return p;
    }
    return null;
  }
  peers() {
    return [...this.members].map((id) => peers.get(id)).filter(Boolean);
  }
  broadcast(obj, exceptId) {
    for (const p of this.peers()) {
      if (p.id !== exceptId) p.send(obj);
    }
  }
  toJSON() {
    return {
      code: this.code,
      started: this.started,
      maxPlayers: MAX_PLAYERS,
      hostId: this.hostId,
      players: this.peers().map((p) => ({ id: p.id, name: p.name, host: p.isHost })),
    };
  }
  leave(peer) {
    this.members.delete(peer.id);
    peer.room = null;
    if (this.members.size === 0) {
      rooms.delete(this.code);
      log(`房间 ${this.code} 已销毁（空）`);
      return;
    }
    const wasHost = peer.isHost;
    peer.isHost = false;
    if (wasHost) {
      // 主机离开：把房主交给剩下的第一个人，并让所有人回到大厅重开
      const next = this.peers()[0];
      if (next) {
        next.isHost = true;
        this.started = false;
        this.broadcast({ t: 'host-changed', hostId: next.id, reset: true });
        log(`房间 ${this.code} 房主变更为 ${next.name}`);
      }
    }
    this.broadcast({ t: 'room', room: this.toJSON() });
  }
}

function roomListForApi() {
  return [...rooms.values()].map((r) => ({
    code: r.code, players: r.members.size, max: MAX_PLAYERS, started: r.started,
  }));
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRoomCode() {
  for (let attempt = 0; attempt < 500; attempt++) {
    let s = '';
    for (let i = 0; i < 4; i++) s += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(s)) return s;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function cleanName(n, fallback) {
  if (typeof n !== 'string') return fallback;
  const s = n.replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 12);
  return s || fallback;
}

function sendError(peer, code, msg) {
  peer.send({ t: 'error', code, msg });
}

function handleMessage(peer, msg) {
  if (msg.t === 'hello') {
    if (peer.room) return; // 已经在房间里
    peer.name = cleanName(msg.name, '玩家' + peer.id);
    const want = typeof msg.room === 'string' ? msg.room.trim().toUpperCase() : '';
    let room = null;
    let isHost = false;

    if (!want) {
      // 创建房间
      let code = makeRoomCode();
      room = new Room(code);
      rooms.set(code, room);
      isHost = true;
    } else {
      room = rooms.get(want) || null;
      if (!room) return sendError(peer, 'noroom', '房间不存在或已关闭');
      if (room.started) return sendError(peer, 'started', '游戏已开始，无法加入');
      if (room.members.size >= MAX_PLAYERS) return sendError(peer, 'full', '房间已满');
    }

    peer.room = room.code;
    peer.isHost = isHost;
    room.members.add(peer.id);
    log(`${peer.name} 加入房间 ${room.code} (${room.members.size}/${MAX_PLAYERS})${isHost ? ' [房主]' : ''}`);

    peer.send({
      t: 'welcome',
      id: peer.id,
      room: room.toJSON(),
      isHost,
      maxPlayers: MAX_PLAYERS,
      lan: lanAddresses(),
      port: PORT,
    });
    room.broadcast({ t: 'room', room: room.toJSON() });
    return;
  }

  if (!peer.room) return;
  const room = rooms.get(peer.room);
  if (!room) return;

  switch (msg.t) {
    case 'start': {
      if (!peer.isHost) return sendError(peer, 'nothost', '只有房主可以开始游戏');
      if (room.started) return;
      room.started = true;
      room.broadcast({ t: 'room', room: room.toJSON() });
      log(`房间 ${room.code} 游戏开始，已锁定`);
      break;
    }
    case 'rename': {
      peer.name = cleanName(msg.name, peer.name);
      room.broadcast({ t: 'room', room: room.toJSON() });
      break;
    }
    case 'relay': {
      // 主机 -> 所有人；客户端 -> 主机
      const m = { t: 'm', from: peer.id, d: msg.d };
      if (peer.isHost) {
        room.broadcast(m, peer.id);
      } else {
        const hostId = room.hostId;
        const host = hostId && peers.get(hostId);
        if (host) host.send(m);
      }
      break;
    }
    case 'leave': {
      room.leave(peer);
      peer.close();
      break;
    }
    case 'ping': {
      peer.send({ t: 'pong', v: msg.v || 0, now: Date.now() });
      break;
    }
    default:
      break;
  }
}

/* ------------------------------------------------------------------ */
/* 升级为 WebSocket                                                    */
/* ------------------------------------------------------------------ */

httpServer.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    return socket.destroy();
  }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Accept: ' + wsAccept(key),
    '\r\n',
  ];
  socket.write(headers.join('\r\n'));
  socket.setNoDelay(true);

  const id = 'p' + nextPeerSeq++;
  const peer = new Peer(socket, id);
  peers.set(id, peer);

  socket.on('data', (chunk) => peer.onData(chunk));
  socket.on('error', () => peer.close());
  socket.on('close', () => {
    peer.alive = false;
    const room = peer.room && rooms.get(peer.room);
    if (room) room.leave(peer);
    peers.delete(id);
    log(`${peer.name} 断开连接`);
  });
});

// 心跳：清掉僵死的连接
setInterval(() => {
  const now = Date.now();
  for (const peer of peers.values()) {
    if (now - peer.lastPong > 70000) {
      try { peer.socket.destroy(); } catch {}
      continue;
    }
    if (!peer.alive) continue;
    try { peer.socket.write(encodeFrame(0x9, Buffer.alloc(0))); } catch {}
  }
}, 25000).unref();

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

function log(...args) {
  const t = new Date().toTimeString().slice(0, 8);
  console.log(`[${t}]`, ...args);
}

httpServer.listen(PORT, HOST, () => {
  const addrs = lanAddresses();
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║        防御协议 · 局域网服务器已启动        ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
  console.log(`  本机打开:   http://localhost:${PORT}`);
  for (const a of addrs.slice(0, 4)) {
    console.log(`  局域网:     http://${a.address}:${PORT}   (${a.name})`);
  }
  console.log('');
  console.log(`  房间人数上限: ${MAX_PLAYERS} 人（可用 --max N 修改）`);
  console.log('  把上面的「局域网」网址发给同一 WiFi 下的朋友即可联机。');
  console.log('  按 Ctrl+C 关闭服务器。');
  console.log('');
});

process.on('SIGINT', () => {
  console.log('\n服务器已关闭。');
  process.exit(0);
});
