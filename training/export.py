import sys,json,struct;from student import *
c=torch.load(sys.argv[1],weights_only=True);T=[];B=b''
for k,v in c['sd'].items():
    a=v.numpy().astype(np.float32);shape=list(a.shape)
    if len(shape)==1:shape=[1]+shape
    a=a.reshape(shape[0],-1);small=int(shape[0]>1 and a.shape[1]>8);M=127 if small else 32767;s=np.abs(a).max(1)/M+1e-12;q=np.round(a/s[:,None]).astype('i1' if small else '<i2');b=s.astype('<f4').tobytes()+q.tobytes();b+=b'\0'*((4-len(b)%4)%4);T.append([k,shape,small]);B+=b
h=json.dumps(dict(cfg=c['cfg'],tensors=T),separators=(',',':')).encode();o=struct.pack('<I',len(h))+h;o+=b'\0'*((4-len(o)%4)%4);open(sys.argv[2],'wb').write(o+B);print(len(o+B)/1e6,'MB')
