"""Builds js/mouth*.wasm and js/voice.wasm: python3 engine/build.py  (needs clang and wasm-ld)
Writes the Fourier steps as straight code, one column of channels at a time, then compiles mouth.c."""
import math, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'js')
class Code:
    def __init__(s): s.L = []; s.n = 0; s.neg = {}
    def new(s, e): s.n += 1; s.L.append(f'v128_t t{s.n}={e};'); return f't{s.n}'
    def add(s, a, b): return b if a is None else a if b is None else s.new(f'wasm_f32x4_add({a},{b})')
    def sub(s, a, b): return a if b is None else s.new(f'wasm_f32x4_neg({b})') if a is None else s.new(f'wasm_f32x4_sub({a},{b})')
    def mul(s, a, k):
        if a is None or abs(k) < 1e-12: return None
        return a if abs(k - 1) < 1e-12 else s.new(f'wasm_f32x4_mul({a},wasm_f32x4_const_splat({k:.9e}f))')
def rfft(c, x):  # bins 0..N/2 as (re, im); im is None when it is zero
    N = len(x)
    if N == 1: return [(x[0], None)]
    if N == 2: return [(c.add(*x), None), (c.sub(*x), None)]
    E, O, h = rfft(c, x[::2]), rfft(c, x[1::2]), N // 2; X = [None] * (h + 1)
    for k in range(h // 2 + 1):
        a, b = math.cos(2 * math.pi * k / N), -math.sin(2 * math.pi * k / N); r, i = O[k]
        tr = c.sub(c.mul(r, a), c.mul(i, b)); ti = c.add(c.mul(r, b), c.mul(i, a)); er, ei = E[k]
        X[k] = (c.add(er, tr), c.add(ei, ti))
        if k != h - k: X[h - k] = (c.sub(er, tr), c.sub(ti, ei))
    return X
def irfft(c, X):  # N times the inverse
    h = len(X) - 1; N = 2 * h
    if N == 2: return [c.add(X[0][0], X[1][0]), c.sub(X[0][0], X[1][0])]
    E, O = [], []
    for k in range(h // 2 + 1):
        (ar, ai), (br, bi) = X[k], X[h - k]; E.append((c.add(ar, br), c.sub(ai, bi)))
        dr, di = c.sub(ar, br), c.add(ai, bi); a, b = math.cos(2 * math.pi * k / N), math.sin(2 * math.pi * k / N)
        O.append((c.sub(c.mul(dr, a), c.mul(di, b)), c.add(c.mul(dr, b), c.mul(di, a))))
    e, o = irfft(c, E), irfft(c, O); return [v for p in zip(e, o) for v in p]
def steps(N, ms):
    c = Code(); x = [c.new(f'soft(wasm_v128_load(in[{i}]+c))') for i in range(N)]; X = rfft(c, x); st = []
    for b, (r, i) in enumerate(X): st += [r] if b in (0, N // 2) else [r, i, c.add(r, i)]
    out = f'static void fwd{N}(const float*const*in,float*out,int plane,int C){{for(int c=0;c<C;c+=4){{' + ''.join(c.L) + ''.join(f'wasm_v128_store(out+{j}*plane+c,{v});' for j, v in enumerate(st)) + '}}\n'
    for m in ms:
        c = Code(); j = 0; X = []
        for b in range(N // 2 + 1):
            if b in (0, N // 2): X.append((c.new(f'wasm_v128_load(in+{j}*plane+c)'), None)); j += 1
            else: p = [c.new(f'wasm_v128_load(in+{j + q}*plane+c)') for q in range(3)]; j += 3; X.append((c.sub(p[0], p[1]), c.sub(c.sub(p[2], p[0]), p[1])))
        y = irfft(c, X)[:m]
        out += f'static void inv{N}_{m}(const float*in,int plane,float*const*o,const float*bias,int C,int add){{for(int c=0;c<C;c+=4){{v128_t B=wasm_v128_load(bias+c);' + ''.join(c.L) + 'if(add){' + ''.join(f'wasm_v128_store(o[{i}]+c,wasm_f32x4_add(wasm_v128_load(o[{i}]+c),wasm_f32x4_add({v},B)));' for i, v in enumerate(y)) + '}else{' + ''.join(f'wasm_v128_store(o[{i}]+c,wasm_f32x4_add({v},B));' for i, v in enumerate(y)) + '}}}\n'
    # what a weight turns into: M rows of k numbers (scaled by 1/N so nothing is left to do at the end)
    k = N; rows = []
    for b in range(N // 2 + 1):
        co = [math.cos(2 * math.pi * b * i / N) / N for i in range(N)]; si = [math.sin(2 * math.pi * b * i / N) / N for i in range(N)]
        rows += [co] if b in (0, N // 2) else [co, si, [p + q for p, q in zip(co, si)]]
    out += f'static const float TW{N}[{len(rows)}][{N}]={{' + ','.join('{' + ','.join(f'{v:.9e}f' for v in r) + '}' for r in rows) + '};\n'; return out
if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as d:
        open(d + '/steps.h', 'w').write(steps(8, [6]) + steps(16, [6, 10, 14]) + steps(32, [22, 26]))
        for fast in (0, 1):
            for shared in (0, 1):
                o = f'{d}/m.o'; name = 'mouth' + ('-fma' if fast else '') + ('-cores' if shared else '') + '.wasm'
                subprocess.check_call(['clang', '--target=wasm32', '-O3', '-ffast-math', '-fno-builtin', '-nostdlib', '-msimd128', '-mbulk-memory'] + (['-mrelaxed-simd', '-DFMA'] if fast else []) + (['-matomics'] if shared else []) + ['-I', d, '-c', HERE + '/mouth.c', '-o', o])
                subprocess.check_call(['wasm-ld', '--no-entry', '--export-dynamic', '--import-memory', '--export=__stack_pointer', '--export=__heap_base', '-z', 'stack-size=65536', '--initial-memory=1048576', '--max-memory=1073741824', o, '-o', f'{OUT}/{name}'] + (['--shared-memory'] if shared else []))
                print(name, os.path.getsize(f'{OUT}/{name}'))
        o = f'{d}/v.o'; subprocess.check_call(['clang', '--target=wasm32', '-O3', '-ffast-math', '-nostdlib', '-msimd128', '-mbulk-memory', '-c', HERE + '/voice.c', '-o', o])
        subprocess.check_call(['wasm-ld', '--no-entry', '--export-dynamic', '--import-memory', '--export=__heap_base', '--initial-memory=1048576', '--max-memory=134217728', o, '-o', f'{OUT}/voice.wasm']); print('voice.wasm', os.path.getsize(f'{OUT}/voice.wasm'))
