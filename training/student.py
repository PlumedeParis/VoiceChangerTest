import torch,torch.nn as nn,torch.nn.functional as F,numpy as np,math
NM,NL,NB,PB=64,96,80,116; FMIN=62.; WIN,HOP,NF=512,160,1024
def mel_fb():
    m=lambda f:1127*np.log(1+f/700);p=700*(np.exp(np.linspace(m(50),m(7600),NM+2)/1127)-1);f=np.arange(NF//2+1)*16000/NF;W=np.zeros((NM,NF//2+1))
    for i in range(NM):W[i]=np.maximum(0,np.minimum((f-p[i])/(p[i+1]-p[i]),(p[i+2]-f)/(p[i+2]-p[i+1])));W[i]/=W[i].sum()+1e-9
    return W.astype(np.float32)
LAGS=(16000/(FMIN*2**(np.arange(NL)/NL*3.15))).astype(np.float32) # 62..550 Hz
class Feat(nn.Module):
    def __init__(s):
        super().__init__();w=np.hanning(WIN+1)[:WIN].astype(np.float32);s.register_buffer('w',torch.tensor(w));s.register_buffer('fb',torch.tensor(mel_fb()))
        a=np.fft.irfft(abs(np.fft.rfft(w,NF))**2)[:NF//2];s.register_buffer('wa',torch.tensor((a/a[0]).astype(np.float32)));s.register_buffer('li',torch.tensor(LAGS))
    def forward(s,x): # x: B,T  frame i is centred at sample i*160
        x=F.pad(x,(WIN//2,WIN//2));fr=x.unfold(1,WIN,HOP)*s.w;P=torch.fft.rfft(fr,NF).abs()**2
        mel=torch.log10(P@s.fb.T+1e-7);ac=torch.fft.irfft(P)[...,:NF//2];ac=ac/(ac[...,:1]+1e-4)/s.wa.clamp(min=.05)
        i=s.li.floor().long();f=s.li-i;ac=ac[...,i]*(1-f)+ac[...,i+1]*f
        return torch.cat([(mel+2.5)/1.5,ac.clamp(-1,1.5)],-1)
class Block(nn.Module):
    def __init__(s,d,k,dil,e=2):super().__init__();s.p=(k-1)*dil;s.dw=nn.Conv1d(d,d,k,dilation=dil,groups=d);s.n=nn.LayerNorm(d);s.a=nn.Linear(d,d*e);s.b=nn.Linear(d*e,d);nn.init.zeros_(s.b.weight);nn.init.zeros_(s.b.bias)
    def forward(s,x):y=s.dw(F.pad(x.transpose(1,2),(s.p,0))).transpose(1,2);return x+s.b(F.relu(s.a(s.n(y))))
class Student(nn.Module):
    def __init__(s,d=192,look=3,dil=(1,1,2,2,4,1),k=5,dp=96,dg=192):
        super().__init__();s.cfg=dict(d=d,look=look,dil=list(dil),k=k,dp=dp,dg=dg);s.look=look
        s.pi=nn.Linear(NM+NL,dp);s.pb=nn.ModuleList([Block(dp,5,1),Block(dp,5,2)]);s.pg=nn.GRU(dp,dp,batch_first=True);s.po=nn.Linear(dp,PB+1)
        s.ci=nn.Linear(NM+2,d);s.bs=nn.ModuleList([Block(d,k,q) for q in dil]);s.g=nn.GRU(d,dg,batch_first=True);s.gp=nn.Linear(dg,d);s.n=nn.LayerNorm(d);s.o=nn.Linear(d,NB*2)
    def pitch(s,f):
        h=F.relu(s.pi(f))
        for b in s.pb:h=b(h)
        g,_=s.pg(h);return s.po(h+g)
    def paint(s,f,lf,v): # lf: semitone-ish log2(target f0/225), v: voicing
        h=s.ci(torch.cat([f[...,:NM],(lf*v)[...,None],v[...,None]],-1))
        for b in s.bs[:3]:h=b(h)
        g,_=s.g(h);h=h+s.gp(g)
        for b in s.bs[3:]:h=b(h)
        return s.o(s.n(h))
def f2bin(f):return 12*3*torch.log2(f.clamp(min=FMIN)/FMIN)
