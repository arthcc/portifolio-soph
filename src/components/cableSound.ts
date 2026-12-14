/**
 * Stage noises for the P10 cables, made live with Web Audio (no files):
 *   hum()   the buzz you get when you touch the tip of a guitar cable,
 *           louder and crackly the faster the plug moves
 * Everything starts muted; the browser only allows sound after a click.
 */
export class CableSound {
  private ctx: AudioContext | null = null
  private humGain: GainNode | null = null
  private crackleGain: GainNode | null = null
  private master: GainNode | null = null
  private holding = false
  enabled = false

  private setup() {
    if (this.ctx) return this.ctx
    const ctx = new AudioContext()
    const master = ctx.createGain()
    master.gain.value = 0.55
    master.connect(ctx.destination)

    // Mains hum: 60 Hz and its harmonics, dulled like a cheap amp.
    const tone = ctx.createBiquadFilter()
    tone.type = "lowpass"
    tone.frequency.value = 900
    const humGain = ctx.createGain()
    humGain.gain.value = 0
    tone.connect(humGain).connect(master)
    for (const [freq, type, level] of [
      [60, "sawtooth", 0.6],
      [120, "square", 0.25],
      [180, "sawtooth", 0.15],
    ] as const) {
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = freq
      const g = ctx.createGain()
      g.gain.value = level
      osc.connect(g).connect(tone)
      osc.start()
    }

    // Crackle: band-passed noise, opened while the plug moves.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      // sparse spikes sound like a loose contact, not like hiss
      data[i] = Math.random() < 0.04 ? Math.random() * 2 - 1 : (Math.random() * 2 - 1) * 0.08
    }
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    const band = ctx.createBiquadFilter()
    band.type = "bandpass"
    band.frequency.value = 2600
    band.Q.value = 0.8
    const crackleGain = ctx.createGain()
    crackleGain.gain.value = 0
    src.connect(band).connect(crackleGain).connect(master)
    src.start()

    Object.assign(this, { ctx, humGain, crackleGain, master })
    return ctx
  }

  setEnabled(on: boolean) {
    this.enabled = on
    if (on) void this.setup().resume()
    else {
      this.release()
      void this.ctx?.suspend()
    }
  }

  /** Plug picked up. */
  grab() {
    if (!this.enabled || !this.ctx) return
    this.holding = true
    this.humGain!.gain.setTargetAtTime(0.05, this.ctx.currentTime, 0.03)
  }

  /** Plug moving at `speed` px per frame. */
  move(speed: number) {
    if (!this.enabled || !this.ctx || !this.holding) return
    const k = Math.min(speed / 35, 1)
    const t = this.ctx.currentTime
    this.humGain!.gain.setTargetAtTime(0.05 + k * 0.22, t, 0.05)
    this.crackleGain!.gain.setTargetAtTime(k * (0.12 + Math.random() * 0.25), t, 0.02)
  }

  release() {
    this.holding = false
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.humGain!.gain.setTargetAtTime(0, t, 0.06)
    this.crackleGain!.gain.setTargetAtTime(0, t, 0.03)
  }
}
