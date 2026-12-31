import sys,glob,time,json,os,threading,queue
from instant_net import *
name,mins=sys.argv[1],float(sys.argv[2]);GAN=float(os.environ.get('GAN','.3'));TH=int(os.environ.get('TH','4'));torch.set_num_threads(TH);torch.manual_seed(1);R=np.random.default_rng(int(os.environ.get('SEED','3')));N=136;BS=int(os.environ.get('BS','16'))
L3=json.load(open('clips3.json'));VAL={'84','1272','2035'};D={'t':[],'v':[]}
for f in sorted(glob.glob('data3/*.npz')):
    try:z=np.load(f)
    except Exception:continue
    tag,sp=L3[int(f[6:11])];n=len(z['x'])//160
    if n<60:continue
    D['v' if sp in VAL else 't'].append((z['x'],z['y'],float(z['pk']),z['g'],z['h']))
print('clips',len(D['t']),len(D['v']),'hours %.2f'%(sum(len(a[0]) for a in D['t'])/57.6e6),flush=True)
def one(d,aug,a=0):
    x,y,pk,g,h=d;n=len(x)//160
    if aug:a=int(R.integers(-20,max(-19,n-N+20)))
    X=np.zeros((N+LOOK)*160,np.float32);Y=np.zeros(N*240,np.float32);G=np.zeros(N+1,np.float32);H=np.zeros((N//2,768),np.float32);M=np.zeros(N//2,np.float32)
    s,e=max(0,a),min(n,a+N+LOOK);X[(s-a)*160:(e-a)*160]=x[s*160:e*160].astype(np.float32)/32768;e2=min(n,a+N);Y[(s-a)*240:(e2-a)*240]=y[s*240:e2*240].astype(np.float32)*pk
    gi=np.arange(a-1,a+N)+50;ok=(gi>=0)&(gi<len(g));G[ok]=g[gi[ok]];ph=(g[:max(0,min(len(g),a-1+50))].astype(np.float64)/100).sum()%1
    hi=(np.arange(N//2)*2+a+1)//2;ok=(hi>=0)&(hi<len(h));H[ok]=h[hi[ok]];M[ok]=1
    if aug:
        p=np.sqrt((x.astype(np.float32)**2).mean())/32768
        if R.random()<.3:
            L=int(R.uniform(800,4000));ir=R.standard_normal(L)*np.exp(-np.arange(L)/(L/5))*R.uniform(.02,.1);ir[0]=1;X=np.fft.irfft(np.fft.rfft(X,1<<16)*np.fft.rfft(ir,1<<16))[:len(X)]
        q=np.fft.rfft(X);fr=np.linspace(0,8000,len(q));gn=np.interp(fr,[0,200,600,1500,3000,5000,8000],R.normal(0,3,7))
        if R.random()<.3:gn-=np.maximum(0,R.uniform(80,250)-fr)/8
        X=np.fft.irfft(q*10**(gn/20),len(X))
        if R.random()<.7:
            w=np.fft.rfft(R.standard_normal(len(X)));w*=(fr+40)**(-R.uniform(0,1.2));w=np.fft.irfft(w,len(X));w/=np.sqrt((w*w).mean());X=X+w*p*10**(-R.uniform(12,45)/20)
        X=np.clip(X*10**(R.uniform(-24,3)/20),-1,1)
    return X.astype(np.float32),Y,G,np.float64(ph),H,M
Q=queue.Queue(6)
def feed():
    while True:Q.put([torch.tensor(np.stack(q)) for q in zip(*[one(D['t'][int(R.integers(len(D['t'])))],True) for _ in range(BS)])])
ft=Feat();net=Voice(**json.loads(os.environ.get('CFG','{}')))
if os.environ.get('INIT'):net.load_state_dict(torch.load(os.environ['INIT'],weights_only=True)['sd'])
print('params %.2fM'%(sum(p.numel() for p in net.parameters())/1e6),flush=True)
_m=lambda q:1127*np.log(1+q/700);_lo,_st=_m(50),(_m(7600)-_m(50))/(NM+1);_hz=700*(np.exp((_lo+_st*np.arange(1,NM+1))/1127)-1)
def warp(m):
    z=np.random.uniform(.88,1.14,len(m));z[np.random.random(len(m))<.3]=1;p=np.clip((_m(_hz[None]*z[:,None])-_lo)/_st-1,0,NM-1.001);i=torch.tensor(p.astype(np.int64));u=torch.tensor((p-np.floor(p)).astype(np.float32))[:,None];i=i[:,None].expand(-1,m.shape[1],-1);return m.gather(2,i)*(1-u)+m.gather(2,i+1)*u
def run(b,jit):
    X,Y,G,ph,H,M=b;m=ft(X)[:,LOOK:LOOK+N,:NM]
    if jit:m=warp(m)
    g=G[:,1:];v=(g>0).float();lf=torch.log2(g.clamp(min=50)/265);o,h=net.shape(m,lf,v);p=hum(G,ph);y=net.sing(o,p,torch.randn_like(p));return y,h[:,1::2][:, :N//2] if 0 else h[:,::2],Y,H,M
W={n:torch.hann_window(n) for n in(256,512,1024,2048)}
def st(x,n):return torch.stft(x,n,n//4,window=W[n],return_complex=True,pad_mode='constant')/math.sqrt(n)
def melm(n,b):
    m=np.linspace(_m(30),_m(11900),b+2);p=700*(np.exp(m/1127)-1);f=np.arange(n//2+1)*SR/n;w=np.stack([np.maximum(0,np.minimum((f-p[i])/(p[i+1]-p[i]),(p[i+2]-f)/(p[i+2]-p[i+1]))) for i in range(b)]);w/=w.sum(1,keepdims=True)+1e-9;return torch.tensor(w.astype(np.float32))
ME={256:melm(256,32),512:melm(512,64),1024:melm(1024,96),2048:melm(2048,128)}
def spec(y,Y):
    a=0;c=0
    for n in W:
        A,B=st(y,n),st(Y,n);l=lambda s:torch.log(torch.sqrt(torch.einsum('bft,mf->bmt',s.real**2+s.imag**2,ME[n])+1e-9)+3e-4);a=a+(l(A)-l(B)).abs().mean()
        if n in(512,1024):f=lambda s:s*(s.abs()+1e-3)**-.6;c=c+(f(A)-f(B)).abs().mean()
    return a/4,c/2
class DS(nn.Module): # judges one spectrogram
    def __init__(s,n,c=24):super().__init__();s.n=n;wn=nn.utils.parametrizations.weight_norm;s.c=nn.ModuleList([wn(nn.Conv2d(a,b,k,st_,p)) for a,b,k,st_,p in((3,c,(5,5),(2,1),(2,2)),(c,c,(5,3),(2,1),(2,1)),(c,2*c,(5,3),(2,2),(2,1)),(2*c,2*c,(5,3),(2,1),(2,1)),(2*c,2*c,(3,3),1,1))]);s.o=wn(nn.Conv2d(2*c,1,3,1,1))
    def forward(s,y):
        a=st(y,s.n);m=(a.abs()+1e-3);x=torch.stack([torch.log(m)*.4+1,a.real*m**-.7,a.imag*m**-.7],1);f=[]
        for c in s.c:x=F.leaky_relu(c(x),.1);f.append(x)
        return s.o(x),f
class DP(nn.Module): # judges the raw wave, folded
    def __init__(s,p,c=16):super().__init__();s.p=p;wn=nn.utils.parametrizations.weight_norm;s.c=nn.ModuleList([wn(nn.Conv2d(a,b,(5,1),(3,1),(2,0))) for a,b in((1,c),(c,2*c),(2*c,4*c),(4*c,6*c))]);s.o=wn(nn.Conv2d(6*c,1,(3,1),1,(1,0)))
    def forward(s,y):
        n=y.shape[1]//s.p*s.p;x=y[:,:n].reshape(len(y),1,-1,s.p)*4;f=[]
        for c in s.c:x=F.leaky_relu(c(x),.1);f.append(x)
        return s.o(x),f
if __name__=='__main__':
    dis=nn.ModuleList([DS(256),DS(512),DS(1024),DP(2),DP(5),DP(11)]);op=torch.optim.AdamW(net.parameters(),8e-4,betas=(.8,.99),weight_decay=.01);od=torch.optim.AdamW(dis.parameters(),4e-4,betas=(.8,.99));threading.Thread(target=feed,daemon=True).start()
    if os.path.exists(os.environ.get('INIT','')+'.d'):dis.load_state_dict(torch.load(os.environ['INIT']+'.d',weights_only=True))
    ema={k:v.clone() for k,v in net.state_dict().items()};t0=last=time.time();i=0;E=[];V=[torch.tensor(np.stack(q)) for q in zip(*[one(d,False,20) for d in D['v'][:24]])]
    while time.time()-t0<mins*60:
        q=(time.time()-t0)/(mins*60);gan=q>=GAN
        for g in op.param_groups:g['lr']=8e-4*min(1,(i+1)/300)*(.5*(1+math.cos(math.pi*q))*.95+.05)*(.6 if gan else 1)
        for g in od.param_groups:g['lr']=4e-4*(.5*(1+math.cos(math.pi*q))*.95+.05)
        y,h,Y,H,M=run(Q.get(),True);la,lc=spec(y,Y);lh=((h-H).abs().mean(-1)*M).sum()/M.sum();l=la*10+lc*4+lh*3;adv=fm=torch.zeros(())
        if gan:
            c=int(R.integers(0,N-72))*HP;yc,Yc=y[:,c:c+72*HP],Y[:,c:c+72*HP];ld=0
            for d in dis:ld=ld+F.relu(1-d(Yc)[0]).mean()+F.relu(1+d(yc.detach())[0]).mean()
            od.zero_grad();ld.backward();nn.utils.clip_grad_norm_(dis.parameters(),5.);od.step()
            for p in dis.parameters():p.requires_grad_(False)
            adv=fm=0
            for d in dis:
                o,f=d(yc)
                with torch.no_grad():_,F_=d(Yc)
                adv=adv-o.mean()/6;fm=fm+sum((a-b).abs().mean()/(b.abs().mean()+1e-3) for a,b in zip(f,F_))/30
            ramp=min(1,(q-GAN)/.05);l=l+ramp*(adv*1.+fm*3)
            for p in dis.parameters():p.requires_grad_(True)
        op.zero_grad();l.backward();nn.utils.clip_grad_norm_(net.parameters(),2.);op.step();i+=1;E.append([float(la),float(lc),float(lh),float(adv),float(fm)])
        with torch.no_grad():
            for k,v in net.state_dict().items():ema[k].lerp_(v,.003 if i>800 else .03)
        if time.time()-last>float(os.environ.get('EV','180')):
            last=time.time();sv={k:v.clone() for k,v in net.state_dict().items()};net.load_state_dict(ema)
            with torch.no_grad():y,h,Y,H,M=run(V,False);a,c=spec(y,Y)
            torch.save(dict(cfg=net.cfg,sd=net.state_dict()),name+'.pt');torch.save(dis.state_dict(),name+'.pt.d');net.load_state_dict(sv);print('%.0fm it%d train %s | val spec %.3f wave %.3f words %.3f'%((last-t0)/60,i,np.mean(E,0).round(3),a,c,((h-H).abs().mean(-1)*M).sum()/M.sum()),flush=True);E=[]
