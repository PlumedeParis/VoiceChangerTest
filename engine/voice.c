// Instant's voice network, one 10 ms step at a time. Weights are 8-bit rows; the numbers going in are rounded to 14 bits.
#include <wasm_simd128.h>
#define API __attribute__((visibility("default")))
typedef struct { const signed char *w; const float *s, *b; int r, c; } Lin;                      // rows padded to 16
typedef struct { const float *dw, *db, *nw, *nb, *g; Lin a, b; float *past; int dil, len, at; } Block; // dw: [7][d]
typedef struct { int d, e, n, mid; Lin in, cond, out; const float *nw, *nb; Block bs[16]; } Net;
API int net_size(void) { return sizeof(Net); }
static short q[2048];
static void lin(const Lin *l, const float *x, float *o, int relu) {
  int C = (l->c + 15) & ~15; v128_t m = wasm_f32x4_splat(1e-9f); float t[4];
  for (int i = 0; i < l->c; i += 4) m = wasm_f32x4_max(m, wasm_f32x4_abs(wasm_v128_load(x + i))); wasm_v128_store(t, m);
  float top = t[0]; for (int i = 1; i < 4; i++) if (t[i] > top) top = t[i]; float k = 16000.f / top; v128_t K = wasm_f32x4_splat(k);
  for (int i = 0; i < C; i += 8) { if (i >= l->c) { wasm_v128_store(q + i, wasm_i16x8_splat(0)); continue; } wasm_v128_store(q + i, wasm_i16x8_narrow_i32x4(wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(wasm_f32x4_mul(wasm_v128_load(x + i), K))), wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_nearest(wasm_f32x4_mul(wasm_v128_load(x + i + 4), K))))); }
  for (int r = 0; r < l->r; r += 4) { v128_t s[4]; for (int j = 0; j < 4; j++) s[j] = wasm_i32x4_splat(0);
    const signed char *w = l->w + r * C;
    for (int i = 0; i < C; i += 16) { v128_t a = wasm_v128_load(q + i), b = wasm_v128_load(q + i + 8);
      for (int j = 0; j < 4; j++) { v128_t v = wasm_v128_load(w + j * C + i); s[j] = wasm_i32x4_add(s[j], wasm_i32x4_add(wasm_i32x4_dot_i16x8(wasm_i16x8_extend_low_i8x16(v), a), wasm_i32x4_dot_i16x8(wasm_i16x8_extend_high_i8x16(v), b))); } }
    v128_t a = wasm_i32x4_add(wasm_i32x4_shuffle(s[0], s[1], 0, 4, 1, 5), wasm_i32x4_shuffle(s[0], s[1], 2, 6, 3, 7)), b = wasm_i32x4_add(wasm_i32x4_shuffle(s[2], s[3], 0, 4, 1, 5), wasm_i32x4_shuffle(s[2], s[3], 2, 6, 3, 7));
    v128_t y = wasm_f32x4_convert_i32x4(wasm_i32x4_add(wasm_i32x4_shuffle(a, b, 0, 1, 4, 5), wasm_i32x4_shuffle(a, b, 2, 3, 6, 7)));
    y = wasm_f32x4_add(wasm_f32x4_mul(wasm_f32x4_mul(y, wasm_v128_load(l->s + r)), wasm_f32x4_splat(top / 16000.f)), wasm_v128_load(l->b + r)); if (relu) y = wasm_f32x4_max(y, wasm_f32x4_splat(0)); wasm_v128_store(o + r, y); }
}
static void norm(float *x, const float *w, const float *b, int d) {
  v128_t s = wasm_f32x4_splat(0), v = s; float t[4]; for (int i = 0; i < d; i += 4) s = wasm_f32x4_add(s, wasm_v128_load(x + i)); wasm_v128_store(t, s); v128_t m = wasm_f32x4_splat((t[0] + t[1] + t[2] + t[3]) / d);
  for (int i = 0; i < d; i += 4) { v128_t a = wasm_f32x4_sub(wasm_v128_load(x + i), m); v = wasm_f32x4_add(v, wasm_f32x4_mul(a, a)); } wasm_v128_store(t, v); v128_t k = wasm_f32x4_splat(1.f / __builtin_sqrtf((t[0] + t[1] + t[2] + t[3]) / d + 1e-5f));
  for (int i = 0; i < d; i += 4) wasm_v128_store(x + i, wasm_f32x4_add(wasm_f32x4_mul(wasm_f32x4_mul(wasm_f32x4_sub(wasm_v128_load(x + i), m), k), wasm_v128_load(w + i)), wasm_v128_load(b + i)));
}
static float x[1024] __attribute__((aligned(16))), y[1024] __attribute__((aligned(16))), z[2048] __attribute__((aligned(16)));
// blocks from..to; the first call of a step takes the 64 loudness bands, the block `mid` takes what he should sing (3 numbers)
API void run(Net *n, const float *mel, const float *sing, float *out, int from, int to) {
  int d = n->d; if (!from) lin(&n->in, mel, x, 0);
  for (int j = from; j < to && j < n->n; j++) { Block *b = n->bs + j;
    if (j == n->mid) { float c[4] = { sing[0], sing[1], sing[2], 0 }; lin(&n->cond, c, y, 0); for (int i = 0; i < d; i += 4) wasm_v128_store(x + i, wasm_f32x4_add(wasm_v128_load(x + i), wasm_v128_load(y + i))); }
    __builtin_memcpy(b->past + b->at * d, x, d * 4);
    const float *h[7]; for (int k = 0; k < 7; k++) h[k] = b->past + ((b->at - (6 - k) * b->dil + b->len) % b->len) * d;
    for (int i = 0; i < d; i += 4) { v128_t s = wasm_v128_load(b->db + i); for (int k = 0; k < 7; k++) s = wasm_f32x4_add(s, wasm_f32x4_mul(wasm_v128_load(b->dw + k * d + i), wasm_v128_load(h[k] + i))); wasm_v128_store(y + i, s); }
    b->at = (b->at + 1) % b->len; norm(y, b->nw, b->nb, d); lin(&b->a, y, z, 1); lin(&b->b, z, y, 0);
    for (int i = 0; i < d; i += 4) wasm_v128_store(x + i, wasm_f32x4_add(wasm_v128_load(x + i), wasm_f32x4_mul(wasm_v128_load(b->g + i), wasm_v128_load(y + i)))); }
  if (to >= n->n) { norm(x, n->nw, n->nb, d); lin(&n->out, x, out, 0); }
}
