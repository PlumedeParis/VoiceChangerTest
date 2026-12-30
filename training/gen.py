import os,sys;os.environ.update(OMP_NUM_THREADS='1',HF_HUB_OFFLINE='1')
import io,soundfile as sf,pyworld as pw,time,warnings;warnings.filterwarnings('ignore')
from rvc_run import *
from scipy.signal import resample_poly
torch.set_num_threads(1);me,NP=int(sys.argv[1]),int(sys.argv[2]);SR=24000;FF=1024
B=700*(np.exp(np.linspace(1127*np.log(1+40/700),1127*np.log(1+11800/700),80)/1127)-1);fr=np.arange(FF//2+1)*SR/FF
enc=lambda S:np.stack([np.interp(B,fr,10*np.log10(s+1e-12)) for s in S]).astype(np.float32)
cv=content();rm=f0model();net,sr,v,_=load('m/elem/model.pth');done=0;t0=time.time();net.dec.remove_weight_norm()
_d=net.dec.forward
def fast(*a,**k):
    with torch.autocast('cpu',dtype=torch.bfloat16):return _d(*a,**k).float()
net.dec.forward=fast
import json
for n,(tag,s) in enumerate(json.load(open('clips.json'))):
    if n%NP!=me:continue
    o=f'data/{n:05d}_{tag}_{s}.npz'
    if os.path.exists(o):continue
    x,q=sf.read(io.BytesIO(open(f'clips/{n:05d}','rb').read()))
    if q!=16000:x=resample_poly(x,16000,q)
    x=x[:16000*6].astype(np.float32);x=x/max(1e-3,abs(x).max())*.7;NX=len(x)//160;x=np.pad(x,(0,96000-len(x)));r=np.random.default_rng(n)
    f0=padf0(rm,x);b,m=r.uniform(205,250),r.uniform(1.2,1.5);g=news_f0(f0,b,m);y=convert(net,sr,feats(cv,x,v),g,x)
    y=resample_poly(y,3,5).astype(np.float64);x=x[:NX*160];y=y[:NX*240];N=NX
    tf=g[50:50+N].astype(np.float64);sfz=f0[50:50+N].astype(np.float32);T=np.arange(len(tf))*.01
    tf=pw.stonemask(np.ascontiguousarray(y),tf,T,SR);S=pw.cheaptrick(y,tf,T,SR,fft_size=FF);A=pw.d4c(y,tf,T,SR,fft_size=FF)
    np.savez('tmp/%d.npz'%me,x=(x*32767).astype(np.int16),f0=sfz,tf=tf.astype(np.float32),M=enc(S).astype(np.float16),A=enc(A).astype(np.float16));os.replace('tmp/%d.npz'%me,o);done+=len(x)/16000
    if me==0 and n%40==0:print(n,'%.0fs audio in %.0fs'%(done,time.time()-t0),flush=True)
    if n>2600:break
