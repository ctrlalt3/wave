// Disparadores de sincronización (D15): arranque, foco, cambios locales con debounce y temporizador,
// con backoff exponencial y jitter si falla. Pausa sin ventana visible o sin red. Reloj inyectable.
class SyncScheduler {
  constructor({run, clock = {now: Date.now, setTimeout, clearTimeout}, random = Math.random, intervalMs = 60000, debounceMs = 3000, maxBackoffMs = 600000, jitter = 0.2, onError = () => {}}) {
    Object.assign(this, {run, clock, random, intervalMs, debounceMs, maxBackoffMs, jitter, onError});
    this.failures = 0; this.timer = null; this.debounce = null; this.busy = false; this.again = false; this.started = false; this.visible = true; this.online = true;
  }
  get paused() { return !this.visible || !this.online; }
  delay() { // intervalo * 2^fallos, tope máx., con jitter +-20%
    const base = Math.min(this.maxBackoffMs, this.intervalMs * 2 ** this.failures);
    return Math.min(this.maxBackoffMs, Math.round(base * (1 + this.jitter * (this.random() * 2 - 1))));
  }
  start() { this.started = true; this.trigger(); }
  stop() { this.started = false; this.clear(); }
  clear() { if (this.timer) this.clock.clearTimeout(this.timer); if (this.debounce) this.clock.clearTimeout(this.debounce); this.timer = this.debounce = null; }
  schedule() {
    if (this.timer) this.clock.clearTimeout(this.timer); this.timer = null;
    if (this.started && !this.paused) this.timer = this.clock.setTimeout(() => { this.timer = null; this.trigger(); }, this.delay());
  }
  focus() { this.trigger(); }
  changed() { // cambio local: espera a que se calme
    if (!this.started) return;
    if (this.debounce) this.clock.clearTimeout(this.debounce);
    this.debounce = this.clock.setTimeout(() => { this.debounce = null; this.trigger(); }, this.debounceMs);
  }
  setVisible(value) { this.visible = !!value; this.paused ? this.clear() : this.trigger(); }
  setOnline(value) { this.online = !!value; this.paused ? this.clear() : this.trigger(); }
  async trigger() {
    if (!this.started || this.paused) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try { await this.run(); this.failures = 0; }
    catch (error) { this.failures = Math.min(this.failures + 1, 20); try { this.onError(error); } catch {} }
    finally { this.busy = false; }
    if (this.again && this.failures === 0) { this.again = false; return this.trigger(); }
    this.again = false; this.schedule();
  }
}
module.exports = {SyncScheduler};
