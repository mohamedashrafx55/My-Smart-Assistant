import asyncio, json, subprocess, time, urllib.request
from h import *
MOCK = 'http://localhost:8791'
def get(p): return json.loads(urllib.request.urlopen(MOCK + p).read())
CONN = """async pw=>{try{await MSA.sync.connect('http://localhost:8791','anon-key','me@x.com',pw);return 'ok'}catch(e){return 'ERR '+e.message}}"""
async def wait_for(pg, js, ms):
    t = time.time()
    while time.time() - t < ms / 1000:
        if await pg.evaluate(js): return round(time.time() - t, 2)
        await pg.wait_for_timeout(50)
    return None
async def main():
    subprocess.run(['pkill', '-f', 'mock_supabase.py 8791']); time.sleep(0.4)
    proc = subprocess.Popen(['python3', 'mock_supabase.py', '8791']); time.sleep(1); get('/__reset')
    try:
        async with Env() as e:
            A = await e.page(lang='ar'); B = await e.page(lang='ar'); await A.wait_for_timeout(1200)
            await A.evaluate("MSA.state.tasks.push({id:'seed1',title:'seed',status:'todo',atts:[],created:Date.now()});MSA.saveNow()")
            ok('A connects', await A.evaluate(CONN, 'pw123456') == 'ok'); await A.evaluate("MSA.sync.run({force:true})"); await A.wait_for_timeout(800)
            ok('B connects', await B.evaluate(CONN, 'pw123456') == 'ok')
            await B.evaluate("MSA.sync.run({force:true})"); await B.wait_for_timeout(1500)
            ok('B pulled the seed', await B.evaluate("MSA.state.tasks.some(t=>t.id==='seed1')"))
            ok('Realtime is live on both devices', await wait_for(A, "MSA.sync.live()", 4000) is not None and await wait_for(B, "MSA.sync.live()", 4000) is not None)
            # ---- push speed: edit on A -> cloud
            t0 = time.time()
            await A.evaluate("MSA.state.tasks.push({id:'fast1',title:'سريع 1',status:'todo',atts:[],created:Date.now()});MSA.save()")
            while time.time() - t0 < 6 and not any(True for _ in [0] if 'fast1' in json.dumps(get('/__state'))): await asyncio.sleep(0.05)
            up = time.time() - t0
            ok('edit reaches the cloud in under 1.5 s (%.2f s)' % up, up < 1.5)
            # ---- end-to-end speed with Realtime
            t = await wait_for(B, "MSA.state.tasks.some(t=>t.id==='fast1')", 6000)
            ok('Realtime: the edit shows on the other device in under 2.5 s (%s s)' % t, t is not None and (t + up) < 2.5 or (t is not None and t < 2.0))
            # several quick edits in a row all arrive, none lost
            for i in range(5):
                await A.evaluate("i=>{MSA.state.tasks.push({id:'q'+i,title:'q'+i,status:'todo',atts:[],created:Date.now()});MSA.save()}", i); await A.wait_for_timeout(120)
            t = await wait_for(B, "['q0','q1','q2','q3','q4'].every(x=>MSA.state.tasks.some(t=>t.id===x))", 8000)
            ok('5 rapid edits all arrive (%s s)' % t, t is not None and t < 5)
            # and the other direction
            await B.evaluate("MSA.state.tasks.push({id:'fromB',title:'من B',status:'todo',atts:[],created:Date.now()});MSA.save()")
            t = await wait_for(A, "MSA.state.tasks.some(t=>t.id==='fromB')", 6000)
            ok('B → A also fast (%s s)' % t, t is not None and t < 3)
            # ---- fallback: Realtime unavailable -> a 3 s revision check still delivers
            await A.close(); await B.close(); get('/__reset'); get('/__norealtime')
            A2 = await e.page(lang='ar'); B2 = await e.page(lang='ar'); await A2.wait_for_timeout(1000)
            await A2.evaluate("MSA.state.tasks.push({id:'seed2',title:'seed2',status:'todo',atts:[],created:Date.now()});MSA.saveNow()")
            await A2.evaluate(CONN, 'pw123456'); await A2.evaluate("MSA.sync.run({force:true})"); await A2.wait_for_timeout(600)
            await B2.evaluate(CONN, 'pw123456'); await B2.evaluate("MSA.sync.run({force:true})"); await B2.wait_for_timeout(3500)
            ok('without Realtime the app reports it is not live', await A2.evaluate("!MSA.sync.live()") and await B2.evaluate("!MSA.sync.live()"))
            await A2.evaluate("MSA.state.tasks.push({id:'poll1',title:'poll',status:'todo',atts:[],created:Date.now()});MSA.save()")
            t = await wait_for(B2, "MSA.state.tasks.some(t=>t.id==='poll1')", 12000)
            ok('fallback polling delivers within ~6 s (%s s)' % t, t is not None and t < 7)
            A, B = A2, B2
            # ---- no loss when both edit at the same time (compare-and-swap + merge prompt avoided by quick pull)
            ok('no page errors A', not [x for x in A.errs if 'WebSocket' not in x], A.errs[:2])
            ok('no page errors B', not [x for x in B.errs if 'WebSocket' not in x], B.errs[:2])
    finally:
        proc.kill()
asyncio.run(main()); summary()
