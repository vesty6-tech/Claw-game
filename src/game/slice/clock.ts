// Server clock estimate from `slice_config.now`. Each sample is `server − local` at
// receipt, which undershoots the true offset by the one-way latency, so the largest of
// the recent samples is the best estimate (the least delayed message).

export class ServerClock {
  private samples: number[] = []
  private offset = 0
  private known = false

  sample(serverNow: number, localNow = performance.now() + performance.timeOrigin) {
    if (!Number.isFinite(serverNow)) return
    this.samples.push(serverNow - localNow)
    if (this.samples.length > 6) this.samples.shift()
    this.offset = Math.max(...this.samples)
    this.known = true
  }

  get synced() { return this.known }

  /** Server time in ms (epoch), monotonic between samples. */
  now() { return performance.now() + performance.timeOrigin + this.offset }
}
