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
from scipy.signal import welch,firwin2,fftconvolve
tgt=np.array([-18.200000762939453, -7.800000190734863, 0.10000000149011612, 3.799999952316284, 8.399999618530273, 10.0, 6.699999809265137, 1.899999976158142, 1.399999976158142, -3.4000000953674316, -5.099999904632568, -3.0999999046325684, -2.5, -8.899999618530273, -9.199999809265137, -13.899999618530273, -22.299999237060547, -25.700000762939453, -24.700000762939453]) # the newsreader's tone, dB per third of an octave from 100 Hz
def lt(y,sr):
    f,p=welch(y,sr,nperseg=2048);c=100*2**(np.arange(0,6.3,1/3));return c,np.array([10*np.log10(p[(f>=k*.84)&(f<k*1.19)].mean()+1e-14) for k in c])
raw=open('sm/onx/memory.bin','rb').read();mn,md=np.frombuffer(raw,np.uint32,2);ms=np.frombuffer(raw,np.float32,mn,8);MEM=torch.tensor(np.frombuffer(raw,np.int8,mn*md,8+mn*4).reshape(mn,md)*ms[:,None]).float()
def recall(f,rate=.35,k=8):
    d,i=(torch.cdist(f[0],MEM)**2).topk(k,1,largest=False);w=1/d.clamp(min=1e-6)**2;w=w/w.sum(1,keepdim=True);return f*(1-rate)+rate*(MEM[i]*w[...,None]).sum(1)[None]
def eq(y,sr): # the tone half of Studio's polish
    c,q=lt(y,sr);g=np.clip(tgt-(q-q[2:15].mean()),-9,9);g=np.convolve(np.pad(g,1,mode='edge'),[.25,.5,.25],'valid');g=np.clip(g,-9,7);h=firwin2(2047,np.r_[0,60,c[c<7500],sr/2]/(sr/2),10**(np.r_[-25,-12,g[c<7500],g[c<7500][-1]]/20));return fftconvolve(y,h,'same')
for n,(tag,s) in enumerate(json.load(open('clips.json'))):
    if n%NP!=me or (tag!='en' and n%3):continue
    o=f'data2/{n:05d}_{tag}_{s}.npz'
    if os.path.exists(o):continue
    x,q=sf.read(io.BytesIO(open(f'clips/{n:05d}','rb').read()))
    if q!=16000:x=resample_poly(x,16000,q)
    x=x[:16000*6].astype(np.float32);x=x/max(1e-3,abs(x).max())*.7;NX=len(x)//160;x=np.pad(x,(0,96000-len(x)));r=np.random.default_rng(n)
    f0=padf0(rm,x);b,m=r.uniform(240,300),r.uniform(1.2,1.6);g=news_f0(f0,b,m);h=feats(cv,x,v);y=eq(convert(net,sr,recall(h) if tag=='en' else h,g,x),sr)
    y=resample_poly(y,3,5).astype(np.float64);x=x[:NX*160];y=y[:NX*240];N=NX
    tf=g[50:50+N].astype(np.float64);sfz=f0[50:50+N].astype(np.float32);T=np.arange(len(tf))*.01
    tf=pw.stonemask(np.ascontiguousarray(y),tf,T,SR);S=pw.cheaptrick(y,tf,T,SR,fft_size=FF);A=pw.d4c(y,tf,T,SR,fft_size=FF)
    np.savez('tmp2/%d.npz'%me,x=(x*32767).astype(np.int16),f0=sfz,tf=tf.astype(np.float32),M=enc(S).astype(np.float16),A=enc(A).astype(np.float16));os.replace('tmp2/%d.npz'%me,o);done+=len(x)/16000
    if me==0 and n%40==0:print(n,'%.0fs audio in %.0fs'%(done,time.time()-t0),flush=True)
    if n>2600:break
