const {spawn}=require('node:child_process'),assert=require('node:assert/strict')
const file='check-'+Date.now()+'.db'
let child,url,cookie=''
async function start(){
 child=spawn(process.execPath,[__dirname+'/server.js'],{env:{...process.env,PORT:'0',TEST_DB:file}})
 child.stderr.pipe(process.stderr)
 url=(await new Promise((ok,no)=>{child.stdout.once('data',ok);child.once('exit',()=>no(Error('server stopped')))})).toString().trim()+'/api'
}
async function stop(){await new Promise(ok=>{child.once('exit',ok);child.kill()})}
async function request(action,data={},status=200){
 const r=await fetch(url,{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify({action,...data})})
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 const b=await r.json()
 console.log(action,r.status,b.error||'OK')
 assert.equal(r.status,status)
 return b.rows
}
const login=()=>request('login',{login:'reg',pass:'Reg2026!'})
async function run(){
 await start()
 await request('list',{},401)
 let rows=await login()
 const data={slot:rows[3].id,name:'Лукина Мария Ивановна',phone:'70000000009'}
 await request('add',{...data,phone:'123'},400)
 rows=await request('add',data)
 assert.equal(rows[3].name,data.name)
 await request('add',data,409)
 await stop();await start();rows=await login()
 assert.equal(rows[3].name,data.name)
 rows=await request('move',{...data,visit:rows[3].visit,target:rows[5].id})
 assert(!rows[3].visit&&rows[5].name===data.name)
 rows=await request('cancel',{slot:rows[5].id,visit:rows[5].visit})
 assert(!rows[5].visit)
 for(let i=21;i<=23;i++){
 const list=await request('list',{day:'2026-12-'+i})
 console.log(i,list.filter(s=>s.visit).length,list.length,list.reduce((a,s)=>a+s.moves+s.cancels,0))
 }
 await request('login',{login:'doc',pass:'Doc2026!'})
 await request('list',{doctor:2},403)
 await request('add',data,403)
 await login()
 await request('add',{...data,name:'--- ---'},400)
 console.log('PASS')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(child.exitCode===null&&!child.killed)await stop();require('node:fs').rmSync(__dirname+'/'+file,{force:true})})
