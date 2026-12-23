/**
 * Horloge serveur estimée côté client.
 * Les messages serveur utilisent Date.now() ; on mesure le décalage via welcome/pong.
 */
export class ServerClock {
  private offset = 0;
  private samples: Array<{ rtt: number; offset: number }> = [];

  /** Recale l'horloge sur un message serveur reçu à l'instant présent. */
  reset(serverNow: number, localNow = performance.now()): void {
    this.samples = [];
    this.offset = serverNow - localNow;
  }

  /** Intègre un pong : `at` est l'horodatage performance.now() envoyé par le client. */
  addPong(at: number, serverNow: number, localNow = performance.now()): void {
    const rtt = Math.max(0, localNow - at);
    const sample = { rtt, offset: serverNow - (at + rtt / 2) };
    this.samples.push(sample);
    if (this.samples.length > 7) this.samples.shift();
    // On privilégie l'échantillon au RTT le plus faible (le moins biaisé par la gigue).
    let best = this.samples[0]!;
    for (const candidate of this.samples) {
      if (candidate.rtt < best.rtt) best = candidate;
    }
    this.offset = best.offset;
  }

  /** Heure serveur estimée, en millisecondes. */
  now(): number {
    return performance.now() + this.offset;
  }
}
