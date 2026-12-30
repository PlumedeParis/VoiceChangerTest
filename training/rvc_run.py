import sys,torch,numpy as np,importlib.util,types,os
if not hasattr(torch.jit,"script"): torch.jit.script=lambda f=None,*a,**k:(f if f is not None else (lambda g:g))
sys.path.insert(0,'src');P='src/infer_rvc_python/lib/'
pk=types.ModuleType('infer_rvc_python');pk.__path__=['src/infer_rvc_python'];sys.modules['infer_rvc_python']=pk
from infer_rvc_python.lib.infer_pack.models import SynthesizerTrnMs256NSFsid,SynthesizerTrnMs768NSFsid
from infer_rvc_python.lib.rmvpe import RMVPE
from transformers import HubertModel
import torch.nn as nn
class CV(HubertModel):
    def __init__(s,c):super().__init__(c);s.final_proj=nn.Linear(c.hidden_size,c.classifier_proj_size)
def content():return CV.from_pretrained('hf/cv').eval()
def f0model():return RMVPE('dl/rmvpe.pt',False,'cpu')
def load(p):
    c=torch.load(p,map_location='cpu',weights_only=True);w=c['weight'];cfg=list(c['config']);cfg[-3]=w['emb_g.weight'].shape[0]
    v=c.get('version','v1');net=(SynthesizerTrnMs768NSFsid if v=='v2' else SynthesizerTrnMs256NSFsid)(*cfg,is_half=False)
    del net.enc_q;net.load_state_dict(w,strict=False);return net.eval().float(),cfg[-1],v,c.get('info')
@torch.no_grad()
def feats(cv,x16,v):
    pad=np.pad(x16,(16000//2,16000//2),mode='reflect');h=cv(torch.tensor(pad)[None].float(),output_hidden_states=True)
    f=h.last_hidden_state if v=='v2' else cv.final_proj(h.hidden_states[9])
    return torch.nn.functional.interpolate(f.transpose(1,2),scale_factor=2).transpose(1,2)
@torch.no_grad()
def convert(net,sr,f,f0,x16):
    n=min(f.shape[1],len(f0));f=f[:,:n];f0=f0[:n];mel=1127*np.log(1+f0/700);lo,hi=1127*np.log(1+50/700),1127*np.log(1+1100/700)
    c=np.where(mel>0,(mel-lo)*254/(hi-lo)+1,0);c=np.rint(np.clip(c,1,255)).astype(int)
    y=net.infer(f,torch.tensor([n]),torch.tensor(c)[None],torch.tensor(f0)[None].float(),torch.tensor([0]))[0][0,0].numpy()
    p=sr//2;return y[p:p+int(len(x16)/16000*sr)]
def padf0(rm,x16):
    pad=np.pad(x16,(8000,8000),mode='reflect').astype(np.float32);return rm.infer_from_audio(pad,thred=0.03)
def news_f0(f0,base=225,mel=1.35):
    v=f0>0
    if not v.any():return f0
    m=np.exp(np.median(np.log(f0[v])));o=f0.copy();o[v]=np.clip(base*(f0[v]/m)**mel,90,480);return o
