import pyarrow.parquet as pq,json
def items():
    # round-robin over speakers so any prefix is balanced; English and French interleaved
    out=[]
    for tag,f,cap in [('en','dl/dev_clean.parquet',150),('fr','dl/fr_dev.parquet',260)]:
        t=pq.read_table(f,columns=['speaker_id','audio']);by={}
        for i,s in enumerate(t['speaker_id'].to_pylist()):by.setdefault(str(s),[]).append(i)
        R=[];k=0
        while any(len(v)>k for v in by.values()):R+=[(tag,s,v[k]) for s,v in sorted(by.items()) if len(v)>k];k+=1
        out.append((t,R))
    for k in range(max(len(r) for _,r in out)):
        for t,R in out:
            if k<len(R):yield t,R[k]

L=[]
for n,(t,(tag,sp,i)) in enumerate(items()):
    if n>1600:break
    open(f'clips/{n:05d}','wb').write(t['audio'][i]['bytes'].as_py());L.append([tag,sp])
json.dump(L,open('clips.json','w'));print(len(L),'clips')
