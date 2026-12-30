import sys,glob,time,random,json,os
from student import *
name,mins,cfg=sys.argv[1],float(sys.argv[2]),json.loads(sys.argv[3]) if len(sys.argv)>3 else {}
torch.set_num_threads(int(os.environ.get('TH','4')));torch.manual_seed(1);np.random.seed(1)
fs=sorted(glob.glob('data/*.npz'));spk=sorted({f[11:-4] for f in fs});val_s={s for s in spk if s in('en_1272','en_84','fr_1840','en_2035')}|{[s for s in spk if s[:2]=='fr'][0]}
D={'t':[],'v':[]}
for f in fs:
    z=np.load(f);D['v' if f[11:-4] in val_s else 't'].append((z['x'].astype(np.float32)/32768,z['f0'],z['tf'],z['M'].astype(np.float32),z['A'].astype(np.float32)))
print('speakers',len(spk),'train',len(D['t']),'val',len(D['v']),'minutes',sum(len(a[0]) for a in D['t'])/960000,flush=True)
N=300;R=np.random.default_rng(3);SIL=-80.
def one(d,aug):
    x,f0,tf,M,A=d;n=len(f0);a=int(R.integers(-60,max(-59,n-N+60))) if aug else 0;X=np.zeros(N*160,np.float32);F0=np.zeros(N,np.float32);TF=F0.copy();MM=np.full((N,80),SIL,np.float32);AA=np.zeros((N,80),np.float32)
    s,e=max(0,a),min(n,a+N);X[(s-a)*160:(e-a)*160]=x[s*160:e*160];F0[s-a:e-a]=f0[s:e];TF[s-a:e-a]=tf[s:e];MM[s-a:e-a]=np.maximum(M[s:e],SIL);AA[s-a:e-a]=A[s:e]
    if aug:
        if R.random()<.35: # room
            L=int(R.uniform(800,5000));ir=R.standard_normal(L)*np.exp(-np.arange(L)/(L/5))*R.uniform(.02,.12);ir[0]=1;X=np.fft.irfft(np.fft.rfft(X,1<<16)*np.fft.rfft(ir,1<<16))[:len(X)]
        q=np.fft.rfft(X);fr=np.linspace(0,8000,len(q));gn=np.interp(fr,[0,200,600,1500,3000,5000,8000],R.normal(0,3.5,7))
        if R.random()<.15:gn-=np.maximum(0,fr-R.uniform(3000,5000))/60
        if R.random()<.3:gn-=np.maximum(0,R.uniform(80,250)-fr)/8
        X=np.fft.irfft(q*10**(gn/20),len(X));p=np.sqrt((x*x).mean())
        if R.random()<.75:
            w=np.fft.rfft(R.standard_normal(len(X)));w*=(fr+40)**(-R.uniform(0,1.2));w=np.fft.irfft(w,len(X));w/=np.sqrt((w*w).mean());env=1+R.uniform(0,.8)*np.sin(np.arange(len(X))/16000*R.uniform(1,20)+R.uniform(0,6));X=X+w*env*p*10**(-R.uniform(8,45)/20)
        X=X*10**(R.uniform(-32,3)/20);X=np.clip(X,-1,1)
    return X.astype(np.float32),F0,TF,MM,AA
def batch(k,s='t',aug=True):
    b=[one(D[s][int(R.integers(len(D[s])))] if aug else D[s][i],aug) for i in (range(k))];return [torch.tensor(np.stack(q)) for q in zip(*b)]
ft=Feat();net=Student(**cfg);
if os.environ.get('INIT'):net.load_state_dict(torch.load(os.environ['INIT'],weights_only=True)['sd'])
print('params %.2fM'%(sum(p.numel() for p in net.parameters())/1e6),flush=True);L=net.look
_m=lambda q:1127*np.log(1+q/700)
_lo,_st=_m(50),(_m(7600)-_m(50))/(NM+1);_hz=700*(np.exp((_lo+_st*np.arange(1,NM+1))/1127)-1)
def warp(m): # other mouth sizes: stretch the frequency axis of what the net hears, per clip
    z=R.uniform(.86,1.16,len(m));z[R.random(len(m))<.3]=1
    p=np.clip((_m(_hz[None]*z[:,None])-_lo)/_st-1,0,NM-1.001);i=torch.tensor(p.astype(np.int64));u=torch.tensor((p-np.floor(p)).astype(np.float32))[:,None];i=i[:,None].expand(-1,m.shape[1],-1)
    return m.gather(2,i)*(1-u)+m.gather(2,i+1)*u
def losses(b,jit):
    X,F0,TF,M,A=b;f=ft(X)[:,:N]
    if jit:f=torch.cat([warp(f[...,:NM]),f[...,NM:]],-1)
    p=net.pitch(f)[:,L:];F0,TF,M,A=[q[:,:N-L] for q in(F0,TF,M,A)];v=(F0>0).float()
    c=f2bin(F0).clamp(0,PB-1);t=torch.exp(-.5*((torch.arange(PB)-c[...,None])/1.)**2);t=t/t.sum(-1,keepdim=True);ce=-(t*F.log_softmax(p[...,:PB],-1)).sum(-1);lp=(ce*v).sum()/v.sum().clamp(min=1);lv=F.binary_cross_entropy_with_logits(p[...,PB],v)
    lf=torch.log2(TF.clamp(min=50)/225);
    if jit:lf=lf+torch.randn(lf.shape[0],1)*.03
    vv=(TF>0).float();z=torch.zeros(len(lf),L);o=net.paint(f,torch.cat([z,lf],1),torch.cat([z,vv],1))[:,L:]
    m,a=o[...,:80]*20-50,o[...,80:]*10-10;w=torch.where(M>SIL+1,1.,.4);lm=((m-M).abs()*w).mean();ld=((m[:,1:]-m[:,:-1])-(M[:,1:]-M[:,:-1])).abs().mean();la=((a-A).abs()*vv[...,None]).sum()/(vv.sum()*80+1)
    with torch.no_grad():ph=p[...,:PB].argmax(-1);acc=(((ph-c).abs()<3)*v).sum()/v.sum().clamp(min=1)
    return lm*.2+ld*.15+la*.1+lp*.25+lv,(lm.item(),ld.item(),la.item(),acc.item(),((p[...,PB]>0)==(v>0)).float().mean().item()),(o,M,A)
if __name__=='__main__':
    opt=torch.optim.AdamW(net.parameters(),2e-3,betas=(.9,.98),weight_decay=.01);t0=time.time();i=0;ema={k:v.clone() for k,v in net.state_dict().items()};last=t0
    from concurrent.futures import ThreadPoolExecutor
    while (time.time()-t0)<mins*60:
        q=(time.time()-t0)/(mins*60);lr=2e-3*min(1,(i+1)/200)*(.5*(1+math.cos(math.pi*q))+.01)
        for g in opt.param_groups:g['lr']=lr
        l,s,_=losses(batch(24),True);opt.zero_grad();l.backward();nn.utils.clip_grad_norm_(net.parameters(),1.);opt.step();i+=1
        for k,v in net.state_dict().items():ema[k].lerp_(v,.004 if i>500 else .05)
        if time.time()-last>60:
            last=time.time();sv={k:v.clone() for k,v in net.state_dict().items()};net.load_state_dict(ema);net.eval()
            with torch.no_grad():S=R.bit_generator.state;_,s,_=losses(batch(min(24,len(D['v'])),'v',False),False);R.bit_generator.state=S
            torch.save(dict(cfg=net.cfg,sd=net.state_dict()),name+'.pt');net.load_state_dict(sv);net.train();print('%.0fm it%d val env %.2f dB delta %.2f ap %.2f pitch %.1f%% voicing %.1f%%'%((last-t0)/60,i,s[0],s[1],s[2],s[3]*100,s[4]*100),flush=True)
