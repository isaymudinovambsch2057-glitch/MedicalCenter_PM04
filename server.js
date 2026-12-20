const {DatabaseSync}=require('node:sqlite'), crypto=require('node:crypto')
const db=new DatabaseSync(require('node:path').join(__dirname,process.env.TEST_DB||'clinic.db'))
const page=require('node:fs').readFileSync(__dirname+'/index.html')
const random=()=>crypto.randomBytes(24).toString('hex')
const hash=(pass,salt)=>crypto.scryptSync(pass,salt,32)
const q=sql=>db.prepare(sql)
db.exec('PRAGMA foreign_keys=ON')
if(!q("SELECT name FROM sqlite_master WHERE name='users'").get()){
 db.exec("BEGIN; CREATE TABLE doctors(id INTEGER PRIMARY KEY,name TEXT,specialty TEXT,room INTEGER); CREATE TABLE users(login TEXT PRIMARY KEY,salt TEXT,digest BLOB,doctor INTEGER REFERENCES doctors); CREATE TABLE slots(id INTEGER PRIMARY KEY,doctor INTEGER REFERENCES doctors,day TEXT,time TEXT,moves INTEGER DEFAULT 0,cancels INTEGER DEFAULT 0, UNIQUE(doctor,day,time)); CREATE TABLE visits(id INTEGER PRIMARY KEY AUTOINCREMENT,slot INTEGER UNIQUE REFERENCES slots,name TEXT,phone TEXT)")
 q('INSERT INTO doctors VALUES(?,?,?,?)').run(1,'Иванова Анна Олеговна','Терапевт',102)
 q('INSERT INTO doctors VALUES(?,?,?,?)').run(2,'Петров Илья Игоревич','Невролог',205)
 for(const [login,pass,id] of [['reg','Reg2026!',null],['doc','Doc2026!',1],['doc2','Doc2026!',2]]){
  const salt=random()
  q('INSERT INTO users VALUES(?,?,?,?)').run(login,salt,hash(pass,salt),id)
 }
 db.exec('COMMIT')
}
function slots(d,day){
 for(const t of ['09:00','09:30','10:00','10:30','11:00','11:30'])
 q('INSERT OR IGNORE INTO slots(doctor,day,time) VALUES(?,?,?)').run(d,day,t)
 return q('SELECT s.*,v.id AS visit,v.name,v.phone FROM slots s LEFT JOIN visits v ON s.id=v.slot WHERE doctor=? AND day=? ORDER BY time').all(d,day)
}
if(!q('SELECT id FROM slots').get()){
 db.exec('BEGIN')
 let n=0
 for(const [d,day,count] of [[1,'2026-12-21',3],[1,'2026-12-22',2],[1,'2026-12-23',1],[2,'2026-12-21',2]]){
  for(const s of slots(d,day).slice(0,count)){
   const name=['Орлова Вера Ильинична','Лебедев Антон Олегович','Соколова Яна Игоревна','Миронов Олег Петрович','Денисова Нина Львовна','Волков Иван Ильич','Серов Лев Андреевич','Котова Алла Ивановна'][n++]
   q('INSERT INTO visits(slot,name,phone) VALUES(?,?,?)').run(s.id,name,'7000000000'+n)
  }
 }
 db.exec('COMMIT')
}
const sessions=new Map()
function check(ok,msg='Неверные данные',status=400){if(!ok)throw {status,msg}}
function handle(b,token,res){
 if(b.action==='login'){
  const u=q('SELECT * FROM users WHERE login=?').get(b.login)
  check(u&&crypto.timingSafeEqual(u.digest,hash(b.pass,u.salt)),'Проверьте логин и пароль',401)
  token=random()
  sessions.set(token,{doctor:u.doctor,until:Date.now()+3600000})
  res.setHeader('Set-Cookie','sid='+token+'; HttpOnly; SameSite=Strict; Path=/')
 }
 if(b.action==='logout'){sessions.delete(token);return {}}
 const user=sessions.get(token)
 check(user&&user.until>Date.now(),'Войдите в систему',401)
 const reg=user.doctor===null,d=b.doctor||user.doctor||1,day=b.day||'2026-12-21'
 check(reg||user.doctor===d,'Нет доступа',403)
 check([1,2].includes(d)&&/^\d{4}-\d\d-\d\d$/.test(day)&&!isNaN(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
 if(!['list','login'].includes(b.action)){
  check(reg,'Только для регистратора',403)
  check(['add','cancel','move'].includes(b.action))
  const old=slots(d,day).find(s=>s.id===b.slot)
  check(old,'Время не найдено')
  if(b.action==='add'){
   check(!old.visit,'Время уже занято',409)
   check(typeof b.name==='string'&&b.name.length<=100&&/^[А-Яа-яЁёA-Za-z]+(?:-[А-Яа-яЁёA-Za-z]+)*( [А-Яа-яЁёA-Za-z]+(?:-[А-Яа-яЁёA-Za-z]+)*){1,3}$/.test(b.name),'Укажите фамилию и имя')
   check(typeof b.phone==='string'&&/^\d{10,11}$/.test(b.phone),'Введите 10 или 11 цифр')
   q('INSERT INTO visits(slot,name,phone) VALUES(?,?,?)').run(old.id,b.name,b.phone)
  }else{
   check(old.visit&&old.visit===b.visit,'Обновите расписание',409)
   if(b.action==='cancel'){
    q('DELETE FROM visits WHERE id=?').run(old.visit)
    q('UPDATE slots SET cancels=cancels+1 WHERE id=?').run(old.id)
   }else{
    const dest=q('SELECT * FROM slots WHERE id=? AND doctor=?').get(b.target,d)
    check(dest&&!q('SELECT id FROM visits WHERE slot=?').get(dest.id),'Выберите свободное время',409)
    q('UPDATE visits SET slot=? WHERE id=?').run(dest.id,old.visit)
    q('UPDATE slots SET moves=moves+1 WHERE id=?').run(old.id)
   }
  }
 }
 return {reg,d,day,doctors:q('SELECT * FROM doctors WHERE ? OR id=?').all(+reg,d),rows:slots(d,day)}
}
require('node:http').createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 if(req.url==='/'&&req.method==='GET'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page)}
 res.setHeader('Content-Type','application/json')
 try{
  check(req.url==='/api'&&req.method==='POST'&&req.headers['content-type']==='application/json')
  let raw=''
  req.setEncoding('utf8')
  for await(const part of req){raw+=part;check(raw.length<4096)}
  db.exec('BEGIN IMMEDIATE')
  const result=handle(JSON.parse(raw),req.headers.cookie?.match(/(?:^|; )sid=([a-f0-9]+)/)?.[1],res)
  db.exec('COMMIT')
  res.end(JSON.stringify(result))
 }catch(e){
  if(db.isTransaction)db.exec('ROLLBACK')
  res.statusCode=e.status||400
  res.end(JSON.stringify({error:e.msg||'Проверьте данные'}))
 }
}).listen(Number(process.env.PORT||3080),'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port)})

