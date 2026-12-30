/**
 * GPU time per frame through EXT_disjoint_timer_query_webgl2. Results arrive a few frames late, so each
 * query carries a tag; disjoint periods throw away everything in flight. `available` is false when the
 * browser does not offer the extension, and every call is then a no-op.
 */
const TIME_ELAPSED = 0x88bf;
const GPU_DISJOINT = 0x8fbb;
/** Never queue more than this (a lost context would otherwise leak queries). */
const MAX_PENDING = 32;

export class GpuTimer<T = null> {
  private gl: WebGL2RenderingContext | null = null;
  private pending: { query: WebGLQuery; tag: T }[] = [];
  private active: { query: WebGLQuery; tag: T } | null = null;
  readonly available: boolean;

  constructor(gl: WebGL2RenderingContext | WebGLRenderingContext) {
    const gl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? gl : null;
    if (gl2 && gl2.getExtension('EXT_disjoint_timer_query_webgl2')) this.gl = gl2;
    this.available = !!this.gl;
  }

  begin(tag: T): void {
    const gl = this.gl;
    if (!gl || this.active || this.pending.length >= MAX_PENDING) return;
    const query = gl.createQuery();
    if (!query) return;
    gl.beginQuery(TIME_ELAPSED, query);
    this.active = { query, tag };
  }

  end(): void {
    if (!this.gl || !this.active) return;
    this.gl.endQuery(TIME_ELAPSED);
    this.pending.push(this.active);
    this.active = null;
  }

  get inFlight(): number {
    return this.pending.length;
  }

  /** Delivers finished results in order. */
  poll(on: (ms: number, tag: T) => void): void {
    const gl = this.gl;
    if (!gl || !this.pending.length) return;
    if (gl.getParameter(GPU_DISJOINT)) {
      this.clear();
      return;
    }
    while (this.pending.length) {
      const p = this.pending[0]!;
      if (!gl.getQueryParameter(p.query, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(p.query, gl.QUERY_RESULT) as number;
      gl.deleteQuery(p.query);
      this.pending.shift();
      on(ns / 1e6, p.tag);
    }
  }

  clear(): void {
    const gl = this.gl;
    if (!gl) return;
    this.end();
    for (const p of this.pending) gl.deleteQuery(p.query);
    this.pending.length = 0;
  }
}
