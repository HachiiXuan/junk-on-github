import * as THREE from 'three';
import { WORLD } from '../config.js';
import { clamp, damp } from '../util/rng.js';

const clampWorld = (v) => clamp(v, -WORLD.playHalf, WORLD.playHalf);

/**
 * Two camera modes:
 *  - orbit: high spectator camera (WASD pans, wheel zooms, Q/E or drag rotates)
 *  - player: first-person observer with mouse look and running head-bob
 */
export class CameraRig {
  constructor(camera, heightAt) {
    this.camera = camera;
    this.heightAt = heightAt;

    this.mode = 'orbit';
    this.target = new THREE.Vector3(0, 0, 0);
    this.yaw = 0.55;
    this.pitch = 0.68;          // elevation angle above the ground
    this.dist = 2200;
    this.distTarget = 2200;
    this.curYaw = this.yaw;
    this.curPitch = this.pitch;
    this.curDist = 2050;
    this.curTarget = new THREE.Vector3(0, 0, 0);

    this.playerYaw = 0;
    this.playerPitch = 0;
    this.playerDist = 9;
    this.bobPhase = 0;
    this.bobAmt = 0;
    this.lookAtPlayer = new THREE.Vector3();
    this._v = new THREE.Vector3();

    this.cinematic = false;
    this.cineTime = 0;
    this.camera.position.set(0, 1800, 1800);
    this.camera.lookAt(0, 0, 0);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'orbit') {
      // keep looking at the player's last position
    }
  }

  /** Focus the orbit camera somewhere on the map. */
  focus(x, z, dist) {
    this.target.x = clampWorld(x);
    this.target.z = clampWorld(z);
    if (dist) this.distTarget = clamp(dist, 60, 3100);
  }

  update(dt, input, player) {
    const mouse = input.takeMouse();
    const wheel = input.takeWheel();

    if (this.cinematic) {
      this.cineTime += dt;
      this.curYaw += dt * 0.03;
      const r = 1500 + Math.sin(this.cineTime * 0.1) * 180;
      this.distTarget = r;
      this.curDist = damp(this.curDist, this.distTarget, 1.2, dt);
      this.curPitch = damp(this.curPitch, 0.22, 1.2, dt);
      this.target.set(0, 0, 0);
      this.curTarget.lerp(this.target, 1 - Math.exp(-2.0 * dt));
      this._applyOrbit();
      this._dampFov(58, dt);
      return;
    }

    if (this.mode === 'player' && player) {
      if (player.alive) {
        this.updatePlayer(dt, input, mouse, wheel, player);
      } else {
        // death camera: slow orbit above the observer's last position
        this.playerYaw += dt * 0.18;
        this.curTarget.set(player.x, this.heightAt(player.x, player.z), player.z);
        this.curDist = damp(this.curDist, 48, 1.6, dt);
        this.curPitch = damp(this.curPitch, 0.48, 1.6, dt);
        this.curYaw = this.playerYaw;
        this._applyOrbit();
        this._dampFov(58, dt);
      }
      return;
    }

    // ---- spectator / orbit -------------------------------------------------
    const shift = input.has('ShiftLeft') || input.has('ShiftRight');
    const speed = clamp(this.curDist * 0.85, 30, 3000) * (shift ? 3.4 : 1);
    let mx = 0, mz = 0;
    const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw), rightZ = -Math.sin(this.yaw);
    if (input.has('KeyW')) { mx += fwdX; mz += fwdZ; }
    if (input.has('KeyS')) { mx -= fwdX; mz -= fwdZ; }
    if (input.has('KeyD')) { mx += rightX; mz += rightZ; }
    if (input.has('KeyA')) { mx -= rightX; mz -= rightZ; }
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      this.target.x = clampWorld(this.target.x + (mx / len) * speed * dt);
      this.target.z = clampWorld(this.target.z + (mz / len) * speed * dt);
    }

    // rotate
    if (input.has('KeyQ')) this.yaw += dt * 0.85;
    if (input.has('KeyE')) this.yaw -= dt * 0.85;
    if (input.dragging) {
      this.yaw -= mouse.x * 0.0035;
      this.pitch = clamp(this.pitch + mouse.y * 0.0025, 0.28, 1.5);
    }

    if (wheel) this.distTarget = clamp(this.distTarget * Math.exp(wheel * 0.0011), 60, 3200);
    this.dist = this.distTarget;

    this.curYaw = damp(this.curYaw, this.yaw, 10, dt);
    this.curPitch = damp(this.curPitch, this.pitch, 10, dt);
    this.curDist = damp(this.curDist, this.distTarget, 9, dt);
    this.curTarget.x = damp(this.curTarget.x, this.target.x, 12, dt);
    this.curTarget.z = damp(this.curTarget.z, this.target.z, 12, dt);
    this.curTarget.y = damp(this.curTarget.y, this.heightAt(this.curTarget.x, this.curTarget.z), 10, dt);

    this._applyOrbit();
    this._dampFov(58, dt);
  }

  _dampFov(target, dt) {
    if (Math.abs(this.camera.fov - target) > 0.02) {
      this.camera.fov = damp(this.camera.fov, target, 6, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  _applyOrbit() {
    const cp = Math.cos(this.curPitch);
    const sp = Math.sin(this.curPitch);
    const x = this.curTarget.x + Math.sin(this.curYaw) * cp * this.curDist;
    const z = this.curTarget.z + Math.cos(this.curYaw) * cp * this.curDist;
    const y = this.curTarget.y + sp * this.curDist;
    this.camera.position.set(x, Math.max(y, this.heightAt(x, z) + 12), z);
    this.camera.lookAt(this.curTarget.x, this.curTarget.y + this.curDist * 0.02, this.curTarget.z);
  }

  updatePlayer(dt, input, mouse, wheel, player) {
    this.playerYaw -= mouse.x * 0.0021;
    this.playerPitch = clamp(this.playerPitch - mouse.y * 0.0021, -1.25, 1.25);
    void wheel;

    const moving = player.speed > 0.2;
    const sprint = !!player.sprinting;
    this.bobAmt = damp(this.bobAmt, moving ? 1 : 0, 6, dt);
    const rate = (7.5 + (sprint ? 4.5 : 0)) * Math.max(0.4, Math.min(1.25, player.speed / 6.4));
    if (moving) this.bobPhase += dt * rate;

    const bobY = Math.sin(this.bobPhase * 2) * (0.032 + (sprint ? 0.03 : 0)) * this.bobAmt;
    const bobSide = Math.cos(this.bobPhase) * (0.015 + (sprint ? 0.012 : 0)) * this.bobAmt;
    const roll = Math.sin(this.bobPhase) * (0.006 + (sprint ? 0.006 : 0)) * this.bobAmt;

    const yaw = this.playerYaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const eyeY = player.y + 1.72;
    this.camera.position.set(player.x + rx * bobSide, eyeY + bobY, player.z + rz * bobSide);

    const cp = Math.cos(this.playerPitch);
    const sp = Math.sin(this.playerPitch);
    this._v.set(
      this.camera.position.x + fx * cp * 100,
      this.camera.position.y + sp * 100,
      this.camera.position.z + fz * cp * 100
    );
    this.camera.lookAt(this._v);
    if (Math.abs(roll) > 0.0001) this.camera.rotateZ(roll);

    this.curTarget.set(player.x, player.y, player.z);
    this._dampFov(68 + (sprint ? 8 : 0) + (moving ? 2 : 0), dt);
  }

  /** Direction of travel from WASD for the player, in world space. */
  playerMove(input) {
    const fx = Math.sin(this.playerYaw);
    const fz = Math.cos(this.playerYaw);
    // camera forward is +Z at yaw 0, so screen-right is (-cos, sin)
    const rx = -Math.cos(this.playerYaw);
    const rz = Math.sin(this.playerYaw);
    let mx = 0, mz = 0;
    if (input.has('KeyW')) { mx += fx; mz += fz; }
    if (input.has('KeyS')) { mx -= fx; mz -= fz; }
    if (input.has('KeyD')) { mx += rx; mz += rz; }
    if (input.has('KeyA')) { mx -= rx; mz -= rz; }
    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }
    return { x: mx, z: mz, len: len > 0 ? 1 : 0, sprint: input.has('ShiftLeft') || input.has('ShiftRight') };
  }
}
