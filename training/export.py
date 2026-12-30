import sys,json,struct
from student import *
def export(pt,out):
    c=torch.load(pt,weights_only=True);T=[];B=b''
    for k,v in c['sd'].items():
        a=v.numpy().astype(np.float32);shape=list(a.shape)
        if len(shape)==1:shape=[1]+shape
        a=a.reshape(shape[0],-1);s=np.abs(a).max(1)/32767+1e-12;q=np.round(a/s[:,None]).astype('<i2');b=s.astype('<f4').tobytes()+q.tobytes();b+=b'\0'*((4-len(b)%4)%4);T.append([k,shape]);B+=b
    h=json.dumps(dict(cfg=c['cfg'],tensors=T),separators=(',',':')).encode();o=struct.pack('<I',len(h))+h;o+=b'\0'*((4-len(o)%4)%4);open(out,'wb').write(o+B);print(out,len(o+B)/1e6,'MB')
if __name__=='__main__':export(*sys.argv[1:3])
