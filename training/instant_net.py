# Instant's voice: hears 10 ms slices, shapes a hum and a hiss into the Studio villager. 24 kHz, 10 ms steps.
import torch,torch.nn as nn,torch.nn.functional as F,numpy as np,math
from student import Feat,NM
SR,HP,NFT,FR,PRE,LOOK=24000,240,1024,480,160,8
class Block(nn.Module):
    def __init__(s,d,e,dil,k=7):super().__init__();s.p=(k-1)*dil;s.dw=nn.Conv1d(d,d,k,dilation=dil,groups=d);s.n=nn.LayerNorm(d);s.a=nn.Linear(d,e);s.b=nn.Linear(e,d);s.g=nn.Parameter(torch.full((d,),.1))
    def forward(s,x):y=s.dw(F.pad(x.transpose(1,2),(s.p,0))).transpose(1,2);return x+s.g*s.b(F.relu(s.a(s.n(y))))
class Voice(nn.Module):
    def __init__(s,d=320,e=768,dil=(1,1,2,4,8,1,2,4,1,1),mid=6):
        super().__init__();s.cfg=dict(d=d,e=e,dil=list(dil),mid=mid);s.mid=mid;s.i=nn.Linear(NM,d);s.c=nn.Linear(3,d);s.bs=nn.ModuleList([Block(d,e,q) for q in dil]);s.n=nn.LayerNorm(d);s.o=nn.Linear(d,4*(NFT//2+1));s.aux=nn.Linear(d,768)
        with torch.no_grad():s.o.weight.mul_(.1);B=NFT//2+1;s.o.bias.zero_();s.o.bias[:B]=-3.5;s.o.bias[B:2*B]=1;s.o.bias[3*B:]=-5
        s.register_buffer('win',torch.tensor(np.hanning(FR+1)[:FR].astype(np.float32)))
    def shape(s,mel,lf,v): # mel is already LOOK frames ahead of lf, v
        x=s.i(mel);h=None
        for j,b in enumerate(s.bs):
            if j==s.mid:h=s.aux(x);x=x+s.c(torch.stack([lf*v,v,1-v],-1))
            x=b(x)
        return s.o(s.n(x)),h
    def sing(s,o,p,z): # p, z: hum and hiss, each (T+1)*HP samples, frame i centred at i*HP+HP
        B=NFT//2+1;T=o.shape[1];m,r,i,g=o.split(B,-1);k=torch.rsqrt(r*r+i*i+1e-6);m=m.clamp(-14,5).exp();P=torch.fft.rfft(F.pad(p.unfold(1,FR,HP)*s.win,(PRE,NFT-FR-PRE)));Z=torch.fft.rfft(F.pad(z.unfold(1,FR,HP)*s.win,(PRE,NFT-FR-PRE)))
        Y=P*torch.complex(m*r*k,m*i*k)+Z*g.clamp(-14,5).exp();y=torch.fft.irfft(Y,NFT);y=F.fold(y.transpose(1,2),(1,(T-1)*HP+NFT),(1,NFT),stride=(1,HP))[:,0,0]
        return y[:,PRE+HP:PRE+HP+T*HP] # sample 0 = centre of frame 0
def hum(g,ph0): # g: B,T Hz per 10 ms; closed form of a sum of equal harmonics up to 11.8 kHz
    f=g.repeat_interleave(HP,1);c=torch.cumsum(f.double()/SR,1)+ph0[:,None];c=c-torch.floor(c);H=torch.floor(11800/f.clamp(min=60));a=math.pi*c;d=torch.sin(a);n=torch.sin((2*H+1)*a);s=torch.where(d.abs()<1e-5,2*H.double(),n/torch.where(d.abs()<1e-5,torch.ones_like(d),d)-1)*.5
    return (s*torch.sqrt(2*f/12000)).float()*(f>0)
