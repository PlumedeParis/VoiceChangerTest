// The part of the villager model that makes the sound (an NSF-HiFiGAN), written for speed in the browser.
// Rows are moments, columns are channels. The long convolutions go through short Fourier blocks, which give
// the same numbers with about a quarter of the multiplications. The code for those blocks comes from build.py.
#include <wasm_simd128.h>
#ifdef FMA
#define MADD(a, b, c) __builtin_wasm_relaxed_madd_f32x4(a, b, c)
#else
#define MADD(a, b, c) wasm_f32x4_add(wasm_f32x4_mul(a, b), c)
#endif
#define API __attribute__((visibility("default")))
void *memset(void *p, int v, unsigned long n) { unsigned char *q = p; while (n--) { *q++ = v; __asm__(""); } return p; }
void *memcpy(void *a, const void *b, unsigned long n) { unsigned char *p = a; const unsigned char *q = b; while (n--) { *p++ = *q++; __asm__(""); } return a; }
static inline v128_t soft(v128_t x) { return wasm_f32x4_pmax(x, wasm_f32x4_mul(x, wasm_f32x4_const_splat(0.1f))); } // leaky ReLU
#include "steps.h"
#define BATCH 16

static void clear(float *p, int n) { for (int i = 0; i < n; i += 4) wasm_v128_store(p + i, wasm_f32x4_const_splat(0)); }
// Y += X * W, for n rows. W is packed in strips of 8 outputs.
#define ROW(r) v128_t a##r = wasm_v128_load(y + r * ys), b##r = wasm_v128_load(y + r * ys + 4);
#define STEP(r) { v128_t v = wasm_v128_load32_splat(x + r * xs + i); a##r = MADD(v, p, a##r); b##r = MADD(v, q, b##r); }
#define END(r) wasm_v128_store(y + r * ys, a##r); wasm_v128_store(y + r * ys + 4, b##r);
static void gemm(int n, int Ci, int Co, const float *X, int xs, const float *W, float *Y, int ys) {
  for (int o = 0; o < Co; o += 8, W += 8 * Ci) {
    int r = 0; const float *x = X; float *y = Y + o;
    for (; r + 4 <= n; r += 4, x += 4 * xs, y += 4 * ys) { ROW(0) ROW(1) ROW(2) ROW(3) const float *w = W; for (int i = 0; i < Ci; i++, w += 8) { v128_t p = wasm_v128_load(w), q = wasm_v128_load(w + 4); STEP(0) STEP(1) STEP(2) STEP(3) } END(0) END(1) END(2) END(3) }
    for (; r < n; r++, x += xs, y += ys) { ROW(0) const float *w = W; for (int i = 0; i < Ci; i++, w += 8) { v128_t p = wasm_v128_load(w), q = wasm_v128_load(w + 4); STEP(0) } END(0) }
  }
}
static int block(int k, int C) { return k == 3 ? (C >= 128 && C < 256 ? 16 : 8) : C == 256 || (k == 7 && C == 32) ? 16 : 32; }
static int planes(int N) { return N / 2 * 3 - 1; }
API int fast_size(int k, int C) { return planes(block(k, C)) * C * C; }
// w: [out][in][k] -> planes of packed strips
API void fast_pack(const float *w, int k, int C, float *o) {
  int N = block(k, C), M = planes(N);
  for (int m = 0; m < M; m++) { const float *t = N == 8 ? TW8[m] : N == 16 ? TW16[m] : TW32[m];
    for (int co = 0; co < C; co++) for (int ci = 0; ci < C; ci++) { const float *s = w + (co * C + ci) * k; float v = 0; for (int i = 0; i < k; i++) v += s[i] * t[i]; o[m * C * C + (co / 8) * 8 * C + ci * 8 + co % 8] = v; } }
}
// one tap of an ordinary convolution, packed: src[co*so + ci*si]
API void pack(const float *w, int so, int si, int Ci, int Co, float *o) { for (int co = 0; co < Co; co++) for (int ci = 0; ci < Ci; ci++) o[(co / 8) * 8 * Ci + ci * 8 + co % 8] = w[co * so + ci * si]; }

// y = conv(leaky(x)) + bias, or added to y. "Same" length, zeros outside. tmp: 2 * planes * (BATCH*C+16) + 2*C floats
API void fast_conv(const float *x, float *y, int T, int k, int C, int d, const float *W, const float *bias, int add, float *tmp) {
  int N = block(k, C), M = planes(N), m = N - k + 1, P = d * (k - 1) / 2, plane = BATCH * C + 16;
  float *zero = tmp, *sink = tmp + C, *A = sink + C, *B = A + M * plane; clear(zero, C); int base[BATCH], n = 0;
  for (int r = 0; r < d && r < T; r++) for (int s = r;; s += d * m) {
    int last = s >= T; if (!last) base[n++] = s;
    if (n == BATCH || (last && r == d - 1 && n) || (last && r == T - 1 && n)) {
      const float *in[32]; float *out[32];
      for (int b = 0; b < n; b++) { for (int j = 0; j < N; j++) { int t = base[b] - P + j * d; in[j] = t >= 0 && t < T ? x + t * C : zero; } if (N == 8) fwd8(in, A + b * C, plane, C); else if (N == 16) fwd16(in, A + b * C, plane, C); else fwd32(in, A + b * C, plane, C); }
      for (int i = 0; i < M; i++) { clear(B + i * plane, n * C); gemm(n, C, C, A + i * plane, C, W + i * C * C, B + i * plane, C); }
      for (int b = 0; b < n; b++) { for (int j = 0; j < m; j++) { int t = base[b] + j * d; out[j] = t < T ? y + t * C : sink; } const float *q = B + b * C;
        if (N == 8) inv8_6(q, plane, out, bias, C, add); else if (N == 16) (m == 6 ? inv16_6 : m == 10 ? inv16_10 : inv16_14)(q, plane, out, bias, C, add); else (m == 22 ? inv32_22 : inv32_26)(q, plane, out, bias, C, add); }
      n = 0;
    }
    if (last) break;
  }
}
typedef struct { const float *W[6], *b[6]; } Res; // first and second convolution of each of three steps
typedef struct { int Ci, C, k, u, hop; const float *up, *upb, *src, *srcb; Res r[3]; } Stage;
typedef struct { const float *pre, *preb, *post; Stage s[4]; } Model;
API int model_size(void) { return sizeof(Model); }
static void set(float *y, int T, int C, const float *b) { for (int t = 0; t < T; t++) for (int c = 0; c < C; c += 4) wasm_v128_store(y + t * C + c, wasm_v128_load(b + c)); }
static const int KS[3] = {3, 7, 11}, DS[3] = {1, 3, 5};

// z: n rows of 192. src: n*400 samples of his vocal cords. Makes the sound of the middle (n - 24 frames), into out.
API void decode(const Model *m, const float *z, const float *src, int n, float *out, float *work) {
  enum { CTX = 12 }; int S = n * 400, T = n, off = 0; float *x = work; // off: frames already cut from the front
  set(x, T, 512, m->preb); for (int j = 0; j < 7; j++) { int a = 3 - j > 0 ? 3 - j : 0, e = n + 3 - j < n ? n + 3 - j : n; if (e > a) gemm(e - a, 192, 512, z + (a + j - 3) * 192, 192, m->pre + j * 192 * 512, x + a * 512, 512); }
  for (int q = 0; q < 4; q++) {
    const Stage *s = m->s + q; int C = s->C, Ci = s->Ci, U = T * s->u, p = (s->k - s->u) / 2; float *y = x + T * Ci;
    for (int i = 0; i < T * Ci; i += 4) wasm_v128_store(x + i, soft(wasm_v128_load(x + i)));
    set(y, U, C, s->upb);
    for (int j = 0; j < s->k; j++) { int a = 0, e = T; while (a * s->u + j - p < 0) a++; while (e > a && (e - 1) * s->u + j - p >= U) e--; gemm(e - a, Ci, C, x + a * Ci, Ci, s->up + j * Ci * C, y + (a * s->u + j - p) * C, s->u * C); }
    int L = q == 3 ? 1 : 2 * s->hop, pad = q == 3 ? 0 : s->hop / 2;
    for (int t = 0; t < U; t++) { float *o = y + t * C; for (int c = 0; c < C; c += 4) { v128_t v = wasm_f32x4_add(wasm_v128_load(o + c), wasm_v128_load(s->srcb + c)); for (int j = 0; j < L; j++) { int i = off * 400 + t * s->hop + j - pad; if (i >= 0 && i < S) v = MADD(wasm_f32x4_splat(src[i]), wasm_v128_load(s->src + j * C + c), v); } wasm_v128_store(o + c, v); } }
    float *sum = y + U * C, *h = sum + U * C, *t = h + U * C, *tmp = t + U * C; clear(sum, U * C);
    for (int g = 0; g < 3; g++) {
      for (int i = 0; i < U * C; i += 4) wasm_v128_store(h + i, wasm_v128_load(y + i));
      for (int e = 0; e < 3; e++) { fast_conv(h, t, U, KS[g], C, DS[e], s->r[g].W[e], s->r[g].b[e], 0, tmp); fast_conv(t, h, U, KS[g], C, 1, s->r[g].W[3 + e], s->r[g].b[3 + e], 1, tmp); }
      for (int i = 0; i < U * C; i += 4) wasm_v128_store(sum + i, wasm_f32x4_add(wasm_v128_load(sum + i), wasm_v128_load(h + i)));
    }
    int rate = 400 / s->hop, cut = q == 0 ? (CTX - 2) * rate : 0; T = U - 2 * cut; off += q == 0 ? CTX - 2 : 0; // the rest only needs a little around it
    v128_t third = wasm_f32x4_const_splat(1.f / 3); for (int i = 0; i < T * C; i += 4) wasm_v128_store(x + i, wasm_f32x4_mul(wasm_v128_load(sum + cut * C + i), third));
  }
  const v128_t leak = wasm_f32x4_const_splat(0.01f); // the last one is a different slope
  for (int i = 0; i < T * 32; i += 4) { v128_t v = wasm_v128_load(x + i); wasm_v128_store(x + i, wasm_f32x4_pmax(v, wasm_f32x4_mul(v, leak))); }
  int a = (CTX - off) * 400, N = (n - 2 * CTX) * 400;
  for (int t = 0; t < N; t++) { v128_t v = wasm_f32x4_const_splat(0); for (int j = 0; j < 7; j++) { const float *r = x + (a + t + j - 3) * 32; for (int c = 0; c < 32; c += 4) v = MADD(wasm_v128_load(r + c), wasm_v128_load(m->post + j * 32 + c), v); }
    out[t] = wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 1) + wasm_f32x4_extract_lane(v, 2) + wasm_f32x4_extract_lane(v, 3); }
}
// how alike each of n sounds is to each of K remembered ones (dot products of D numbers), into out[n][K]
API void alike(const float *q, int n, const float *mem, int K, int D, float *out) {
  for (int i0 = 0; i0 < K; i0 += 256) for (int a = 0; a < n; a++) { const float *x = q + a * D; int i1 = i0 + 256 < K ? i0 + 256 : K;
    for (int i = i0; i < i1; i++) { const float *y = mem + i * D; v128_t s = wasm_f32x4_const_splat(0), t = s, u = s, v = s;
      for (int d = 0; d < D; d += 16) { s = MADD(wasm_v128_load(x + d), wasm_v128_load(y + d), s); t = MADD(wasm_v128_load(x + d + 4), wasm_v128_load(y + d + 4), t); u = MADD(wasm_v128_load(x + d + 8), wasm_v128_load(y + d + 8), u); v = MADD(wasm_v128_load(x + d + 12), wasm_v128_load(y + d + 12), v); }
      s = wasm_f32x4_add(wasm_f32x4_add(s, t), wasm_f32x4_add(u, v)); out[a * K + i] = wasm_f32x4_extract_lane(s, 0) + wasm_f32x4_extract_lane(s, 1) + wasm_f32x4_extract_lane(s, 2) + wasm_f32x4_extract_lane(s, 3); } }
}
