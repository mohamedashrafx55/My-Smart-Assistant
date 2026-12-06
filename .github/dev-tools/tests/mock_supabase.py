"""Minimal in-memory imitation of the Supabase endpoints sync.js uses (auth, PostgREST tables, storage). For tests only."""
import base64, hashlib, json, re, struct, sys, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
UID='11111111-1111-1111-1111-111111111111'
DB={'state':{},'files':{},'objs':{},'refresh':{},'log':[]}
LOCK=threading.Lock()
SOCKS=[]   # joined realtime sockets: (wfile, topic)
def ws_frame(txt):
    b=txt.encode(); n=len(b)
    h=b'\x81'+(bytes([n]) if n<126 else b'\x7e'+struct.pack('>H',n) if n<65536 else b'\x7f'+struct.pack('>Q',n))
    return h+b
def broadcast(rec):
    msg=json.dumps({'topic':'x','event':'postgres_changes','payload':{'data':{'type':'UPDATE','table':'msa_state','record':{k:v for k,v in rec.items() if k!='data'}}},'ref':None})
    for w,t in list(SOCKS):
        try: w.write(ws_frame(msg.replace('"x"',json.dumps(t),1))); w.flush()
        except Exception: pass
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def cors(self):
        self.send_header('Access-Control-Allow-Origin','*'); self.send_header('Access-Control-Allow-Headers','*'); self.send_header('Access-Control-Allow-Methods','*')
    def out(self,code,obj=None,raw=None,ctype='application/json'):
        b=raw if raw is not None else json.dumps(obj).encode()
        self.send_response(code); self.cors(); self.send_header('Content-Type',ctype); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b)
    def body(self):
        n=int(self.headers.get('Content-Length') or 0); return self.rfile.read(n) if n else b''
    def authed(self):
        a=self.headers.get('Authorization','')
        return a=='Bearer tok-'+UID and not DB.get('revoked')
    def do_OPTIONS(self): self.send_response(204); self.cors(); self.send_header('Content-Length','0'); self.end_headers()
    def ws(self):
        if DB.get('norealtime'): return self.out(404,{'message':'realtime off'})
        k=self.headers.get('Sec-WebSocket-Key',''); acc=base64.b64encode(hashlib.sha1((k+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
        self.send_response(101); self.send_header('Upgrade','websocket'); self.send_header('Connection','Upgrade'); self.send_header('Sec-WebSocket-Accept',acc); self.end_headers()
        me=None
        try:
            while True:
                h=self.rfile.read(2)
                if len(h)<2: break
                op=h[0]&15; n=h[1]&127
                if n==126: n=struct.unpack('>H',self.rfile.read(2))[0]
                elif n==127: n=struct.unpack('>Q',self.rfile.read(8))[0]
                mk=self.rfile.read(4); d=bytearray(self.rfile.read(n))
                for i in range(n): d[i]^=mk[i%4]
                if op==8: break
                if op!=1: continue
                m=json.loads(d.decode())
                with LOCK: DB['log'].append(('WS',m.get('event')))
                if m.get('event')=='phx_join':
                    me=(self.wfile,m['topic']); SOCKS.append(me)
                    self.wfile.write(ws_frame(json.dumps({'topic':m['topic'],'event':'phx_reply','payload':{'status':'ok','response':{}},'ref':m.get('ref')}))); self.wfile.flush()
        except Exception: pass
        finally:
            if me in SOCKS: SOCKS.remove(me)
        self.close_connection=True
    def handle_any(self,m):
        u=urlparse(self.path); q=parse_qs(u.query); p=u.path
        if p=='/realtime/v1/websocket' and self.headers.get('Upgrade','').lower()=='websocket': return self.ws()
        b=self.body()
        with LOCK:
            DB['log'].append((m,p))
            if p=='/__norealtime': DB['norealtime']=True; return self.out(200,{})
            if p=='/__state': return self.out(200,DB['state'])
            if p=='/__db': return self.out(200,{k:(list(v.keys()) if isinstance(v,dict) else v) for k,v in DB.items()})
            if p=='/__revoke': DB['revoked']=True; DB['refresh'].clear(); return self.out(200,{})
            if p=='/__reset':
                DB['norealtime']=False
                DB['revoked']=False
                for k in ('state','files','objs','refresh'): DB[k].clear()
                DB['log'].clear(); return self.out(200,{})
            if p=='/auth/v1/token':
                j=json.loads(b or b'{}'); g=q.get('grant_type',[''])[0]
                if g=='password':
                    if j.get('email')=='me@x.com' and j.get('password')=='pw123456':
                        r='rt-'+uuid.uuid4().hex; DB['refresh'][r]=1
                        return self.out(200,{'access_token':'tok-'+UID,'expires_in':3600,'refresh_token':r,'user':{'id':UID}})
                    return self.out(400,{'error_description':'Invalid login credentials'})
                if g=='refresh_token':
                    if j.get('refresh_token') in DB['refresh']:
                        r='rt-'+uuid.uuid4().hex; DB['refresh'][r]=1
                        return self.out(200,{'access_token':'tok-'+UID,'expires_in':3600,'refresh_token':r,'user':{'id':UID}})
                    return self.out(400,{'error_description':'Invalid Refresh Token'})
            if not self.authed(): return self.out(401,{'message':'JWT'})
            if p=='/rest/v1/msa_state':
                if m=='GET':
                    r=DB['state'].get(UID); return self.out(200,[r] if r else [])
                if m=='POST':
                    j=json.loads(b)
                    if UID in DB['state']: return self.out(409,{'message':'duplicate'})
                    DB['state'][UID]=j; broadcast(j); return self.out(201,[j])
                if m=='PATCH':
                    j=json.loads(b); cur=DB['state'].get(UID); want=int(q.get('rev',['eq.0'])[0].split('.')[1])
                    if not cur or cur['rev']!=want: return self.out(200,[])
                    cur.update(j); broadcast(cur); return self.out(200,[cur])
            if p=='/rest/v1/msa_files':
                if m=='GET':
                    return self.out(200,[v for k,v in sorted(DB['files'].items())])
                if m=='POST':
                    j=json.loads(b); DB['files'][j['id']]=j; return self.out(201,[])
                if m=='DELETE':
                    i=q.get('id',['eq.'])[0].split('.',1)[1]; DB['files'].pop(i,None); return self.out(204,raw=b'')
            mo=re.match(r'^/storage/v1/object/(?:authenticated/)?msa-files/(.+)$',p)
            if mo and m=='POST': DB['objs'][mo.group(1)]=(b,self.headers.get('Content-Type')); return self.out(200,{'Key':mo.group(1)})
            if mo and m=='GET':
                o=DB['objs'].get(mo.group(1))
                return self.out(200,raw=o[0],ctype=o[1] or 'application/octet-stream') if o else self.out(404,{'message':'not found'})
            if p=='/storage/v1/object/msa-files' and m=='DELETE':
                for x in json.loads(b)['prefixes']: DB['objs'].pop(x,None)
                return self.out(200,[])
            return self.out(404,{'message':'unhandled '+m+' '+p})
    def do_GET(self): self.handle_any('GET')
    def do_POST(self): self.handle_any('POST')
    def do_PATCH(self): self.handle_any('PATCH')
    def do_DELETE(self): self.handle_any('DELETE')
if __name__=='__main__': ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1]) if len(sys.argv)>1 else 8790),H).serve_forever()
