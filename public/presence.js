// Temporización independiente de la cámara para evitar disparos por detecciones fugaces.
export class PresenceTrigger {
  constructor({ settleMs = 1000, countdownMs = 3000, lostGraceMs = 1200, clearMs = 1500 } = {}) {
    Object.assign(this, { settleMs, countdownMs, lostGraceMs, clearMs });
    this.reset();
  }
  reset({ locked = false } = {}) {
    this.locked = locked;
    this.firstSeen = null;
    this.lastSeen = null;
    this.countdownAt = null;
    this.emptySince = null;
  }
  lock() { this.reset({ locked: true }); }
  update(present, now) {
    if (this.locked) {
      if (present) this.emptySince = null;
      else this.emptySince ??= now;
      if (this.emptySince !== null && now - this.emptySince >= this.clearMs) this.reset();
      return { state: this.locked ? 'locked' : 'idle' };
    }
    if (present) {
      this.firstSeen ??= now;
      this.lastSeen = now;
    } else if (this.lastSeen === null || now - this.lastSeen > this.lostGraceMs) {
      this.reset();
      return { state: 'idle' };
    }
    // Tolerar pérdidas breves, pero nunca disparar usando una detección ausente.
    if (this.countdownAt === null && present && now - this.firstSeen >= this.settleMs) this.countdownAt = now;
    if (this.countdownAt === null) return { state: 'settling' };
    const remaining = this.countdownMs - (now - this.countdownAt);
    if (remaining <= 0 && present) {
      this.lock();
      return { state: 'capture' };
    }
    return { state: 'countdown', seconds: Math.max(1, Math.ceil(remaining / 1000)) };
  }
}

export function hasNearbyFace(detections, width, height) {
  return detections.some(({ boundingBox: box }) => {
    if (!box || width <= 0 || height <= 0) return false;
    const x = (box.originX + box.width / 2) / width;
    const y = (box.originY + box.height / 2) / height;
    // Admitir personas más atrás; seguir descartando rostros diminutos o fuera de zona.
    return box.height / height >= 0.04 && box.width / width >= 0.018 && x >= 0.15 && x <= 0.85 && y >= 0.08 && y <= 0.85;
  });
}
