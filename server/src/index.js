import asyncHandler from './asyncHandler.js';
import exportRouter from './exportRoutes.js';
import { cleanupStaleOrphanFiles, inspectAttachmentStorage, processPendingStorageDeletions } from './storageLifecycle.js';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import express from 'express';import helmet from 'helmet';import cors from 'cors';import cookieParser from 'cookie-parser';import rateLimit from 'express-rate-limit';import jwt from 'jsonwebtoken';import bcrypt from 'bcryptjs';import pg from 'pg';import petugasRouter from './petugas.js';import {validateRuleConfig} from './calculationService.js';import {protectAggregate} from './privacy.js';import {createRoleGuard,verifyPassword} from './authSecurity.js';
if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)throw new Error('JWT_SECRET wajib minimal 32 karakter.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});const app=express();app.locals.pool=pool;app.locals.audit=async(req,action,type,id,before,after)=>pool.query('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip) VALUES($1,$2,$3,$4,$5,$6,$7)',[req.user?.id||null,action,type,String(id),before?JSON.stringify(before):null,after?JSON.stringify(after):null,req.ip]);
const validDateOnly=value=>{const text=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;const date=new Date(`${text}T00:00:00.000Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===text;};
app.use(helmet());app.use(cors({origin:process.env.CORS_ORIGIN||'http://localhost:5173',credentials:true}));app.use(express.json({limit:'100kb'}));app.use(cookieParser());
const loginLimit=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:true,legacyHeaders:false,message:{message:'Terlalu banyak percobaan. Coba lagi nanti.'}});
function cookieOptions(){return{httpOnly:true,sameSite:'lax',secure:process.env.COOKIE_SECURE==='true',maxAge:8*60*60*1000,path:'/'};}
async function authenticate(req,res,next){try{const raw=req.cookies.pg_session;if(!raw)return res.status(401).json({message:'Sesi tidak ditemukan.'});const claims=jwt.verify(raw,process.env.JWT_SECRET);const q=await pool.query(`SELECT u.id,u.email,u.username,u.employee_id,COALESCE(e.name,u.display_name) name,u.status,COALESCE(array_agg(CASE r.code WHEN 'ADMIN' THEN 'admin' WHEN 'EXAMINER' THEN 'petugas_gizi' WHEN 'EMPLOYEE' THEN 'karyawan' END) FILTER(WHERE r.code IS NOT NULL),'{}') roles FROM users u LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 GROUP BY u.id,e.name`,[claims.sub]);if(!q.rowCount||q.rows[0].status!=='active')return res.status(401).json({message:'Sesi tidak valid.'});req.user=q.rows[0];next();}catch{return res.status(401).json({message:'Sesi tidak valid atau telah berakhir.'});}}
const allow=createRoleGuard((req,roles)=>audit(req,'access.denied','authorization',req.originalUrl,null,{method:req.method,required_roles:roles}));
async function audit(req,action,type,id,before,after,db=pool){await db.query('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip) VALUES($1,$2,$3,$4,$5,$6,$7)',[req.user?.id||null,action,type,String(id),before?JSON.stringify(before):null,after?JSON.stringify(after):null,req.ip]);}
app.get('/api/health',asyncHandler(async(_q,s)=>{try{await pool.query('SELECT 1');s.json({status:'ok',database:'connected'});}catch{s.status(503).json({status:'error',database:'unavailable'});}}));
app.post('/api/auth/login',loginLimit,asyncHandler(async(req,res)=>{const identifier=String(req.body.identifier||req.body.email||'').trim().toLowerCase(),password=String(req.body.password||'');try{const q=await pool.query('SELECT id,email,username,password_hash,status FROM users WHERE lower(username)=lower($1) OR lower(email)=lower($1) ORDER BY CASE WHEN lower(username)=lower($1) THEN 0 ELSE 1 END LIMIT 1',[identifier]);const u=q.rows[0],ok=!!u&&u.status==='active'&&await verifyPassword(password,u.password_hash);await pool.query('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,ip,after_json) VALUES($1,$2,$3,$4,$5,$6)',[ok?u.id:null,ok?'login.success':'login.failure','user',ok?u.id:'unknown',req.ip,JSON.stringify({identifier})]);if(!ok)return res.status(401).json({message:'Username/email atau kata sandi tidak valid.'});await pool.query('UPDATE users SET last_login_at=now() WHERE id=$1',[u.id]);const profile=await pool.query(`SELECT u.id,u.email,u.username,COALESCE(e.name,u.display_name) name,COALESCE(array_agg(CASE r.code WHEN 'ADMIN' THEN 'admin' WHEN 'EXAMINER' THEN 'petugas_gizi' WHEN 'EMPLOYEE' THEN 'karyawan' END) FILTER(WHERE r.code IS NOT NULL),'{}') roles FROM users u LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 GROUP BY u.id,e.name`,[u.id]);res.cookie('pg_session',jwt.sign({sub:String(u.id)},process.env.JWT_SECRET,{expiresIn:'8h'}),cookieOptions()).json({user:profile.rows[0]});}catch(e){console.error(e);res.status(500).json({message:'Layanan autentikasi tidak tersedia.'});}}));
app.get('/api/auth/me',authenticate,(req,res)=>res.json({user:{id:req.user.id,email:req.user.email,username:req.user.username,name:req.user.name,roles:req.user.roles}}));
app.get('/api/auth/profile',authenticate,asyncHandler(async(req,res)=>{
  const result=await pool.query(`SELECT u.username,u.email,u.display_name,u.status,u.last_login_at,
    e.employee_no,e.name,e.sex,e.birth_date::text,e.join_date::text,e.status employee_status,
    un.name unit_name,j.name job_title_name
    FROM users u
    LEFT JOIN employees e ON e.id=u.employee_id AND e.deleted_at IS NULL
    LEFT JOIN units un ON un.id=e.unit_id
    LEFT JOIN job_titles j ON j.id=e.job_title_id
    WHERE u.id=$1 AND u.deleted_at IS NULL`,[req.user.id]);
  if(!result.rowCount)return res.status(404).json({message:'Profil akun tidak ditemukan.'});
  const row=result.rows[0];
  res.set('Cache-Control','no-store').json({
    account:{username:row.username,email:row.email,name:row.display_name,status:row.status,roles:req.user.roles,last_login_at:row.last_login_at},
    employee:row.employee_no?{employee_no:row.employee_no,name:row.name,sex:row.sex,birth_date:row.birth_date,join_date:row.join_date,status:row.employee_status,unit_name:row.unit_name,job_title_name:row.job_title_name}:null
  });
}));
app.get('/api/employee/me/history',authenticate,allow('karyawan'),asyncHandler(async(req,res)=>{if(!req.user.employee_id)return res.status(409).json({message:'Akun belum ditautkan ke data karyawan. Hubungi Admin.'});try{const profile=await pool.query(`SELECT e.id,e.employee_no,e.name,e.unit_id,u.name unit_name FROM employees e JOIN units u ON u.id=e.unit_id WHERE e.id=$1 AND e.status='active' AND e.deleted_at IS NULL`,[req.user.employee_id]);if(!profile.rowCount)return res.status(404).json({message:'Data karyawan aktif tidak ditemukan.'});const [history,schedule]=await Promise.all([pool.query(`SELECT nc.id,nc.checked_at::date checked_at,nc.status,nc.notes,rv.code rule_code,rv.version,COALESCE(jsonb_object_agg(m.metric_code,jsonb_build_object('value',m.value,'unit',m.unit)) FILTER(WHERE m.id IS NOT NULL),'{}'::jsonb) measurements,COALESCE(jsonb_object_agg(cr.metric_code,jsonb_build_object('value',cr.value,'category',cr.category,'status',cr.calculation_status,'breakdown',cr.breakdown_json)) FILTER(WHERE cr.id IS NOT NULL),'{}'::jsonb) calculations FROM nutrition_checks nc LEFT JOIN rule_versions rv ON rv.id=nc.rule_version_id LEFT JOIN measurements m ON m.check_id=nc.id LEFT JOIN calculation_results cr ON cr.check_id=nc.id WHERE nc.employee_id=$1 AND nc.status='final' GROUP BY nc.id,rv.code,rv.version ORDER BY nc.checked_at DESC LIMIT 24`,[req.user.employee_id]),pool.query(`SELECT es.period,es.due_date,es.status,u.name unit_name FROM exam_schedules es JOIN units u ON u.id=es.unit_id WHERE es.unit_id=$1 AND es.status IN ('scheduled','open') AND es.due_date>=CURRENT_DATE AND es.deleted_at IS NULL ORDER BY es.due_date LIMIT 1`,[profile.rows[0].unit_id])]);res.json({employee:profile.rows[0],history:history.rows,next_schedule:schedule.rows[0]||null});}catch(e){console.error(e);res.status(500).json({message:'Riwayat pemeriksaan tidak dapat dimuat.'});}}));
app.get('/api/notifications',authenticate,asyncHandler(async(req,res)=>{try{const r=await pool.query(`SELECT n.id,n.template,n.scheduled_at,n.sent_at,n.status,es.period,es.due_date,u.name unit_name,split_part(n.idempotency_key,':',3) reminder_offset FROM notifications n JOIN exam_schedules es ON n.idempotency_key LIKE 'schedule:'||es.id::text||':%' JOIN units u ON u.id=es.unit_id WHERE n.user_id=$1 AND n.channel='in_app' AND n.status='sent' ORDER BY n.sent_at DESC LIMIT 20`,[req.user.id]);res.json({items:r.rows});}catch(e){console.error(e);res.status(500).json({message:'Notifikasi tidak dapat dimuat.'});}}));
app.get('/api/admin/dashboard',authenticate,allow('admin'),asyncHandler(async(req,res)=>{
  const period=String(req.query.period||new Date().toISOString().slice(0,7));
  const isYear=/^\d{4}$/.test(period);
  const start=isYear?`${period}-01-01`:/^\d{4}-\d{2}$/.test(period)?`${period}-01`:null;
  if(!start||(!isYear&&Number(period.slice(5,7))>12))return res.status(400).json({message:'Periode dashboard tidak valid.'});
  const endDate=new Date(`${start}T00:00:00Z`);
  if(isYear)endDate.setUTCFullYear(endDate.getUTCFullYear()+1);else endDate.setUTCMonth(endDate.getUTCMonth()+1);
  const end=endDate.toISOString().slice(0,10);
  const metricsCte=`WITH check_metrics AS (
    SELECT nc.id,nc.employee_id,e.unit_id,
      MAX(cr.value) FILTER(WHERE cr.metric_code='bmi') bmi,
      MAX(cr.category) FILTER(WHERE cr.metric_code='bmi') bmi_category,
      MAX(cr.value) FILTER(WHERE cr.metric_code='risk_score') risk_score,
      MAX(cr.category) FILTER(WHERE cr.metric_code='risk_score') risk_category
    FROM nutrition_checks nc JOIN employees e ON e.id=nc.employee_id
    LEFT JOIN calculation_results cr ON cr.check_id=nc.id
    WHERE nc.status='final' AND nc.checked_at >= $1::date AND nc.checked_at < $2::date
    GROUP BY nc.id,e.unit_id
  )`;
  try {
    const [unitResult,summaryResult]=await Promise.all([
      pool.query(`${metricsCte}, schedule_metrics AS (
        SELECT es.unit_id,COUNT(DISTINCT es.id)::int schedules,COUNT(DISTINCT e.id)::int participants
        FROM exam_schedules es LEFT JOIN employees e ON e.unit_id=es.unit_id AND e.status='active' AND e.deleted_at IS NULL
        WHERE es.period >= $1::date AND es.period < $2::date AND es.deleted_at IS NULL AND es.status<>'cancelled'
        GROUP BY es.unit_id
      ), metric_groups AS (
        SELECT unit_id,COUNT(*)::int final_checks,COUNT(DISTINCT employee_id)::int screened,
          ROUND(AVG(bmi),2) average_bmi,ROUND(AVG(risk_score),2) average_risk_score,
          COUNT(*) FILTER(WHERE lower(COALESCE(risk_category,''))~'(high|tinggi|urgent)')::int high_risk
        FROM check_metrics GROUP BY unit_id
      ), bmi_categories AS (
        SELECT unit_id,COALESCE(NULLIF(bmi_category,''),'Belum dihitung') category,COUNT(*)::int total
        FROM check_metrics GROUP BY unit_id,2
      ), bmi_distributions AS (
        SELECT unit_id,jsonb_object_agg(category,total) distribution FROM bmi_categories GROUP BY unit_id
      )
      SELECT u.id unit_id,u.code unit_code,u.name unit_name,COALESCE(s.schedules,0) schedules,
        COALESCE(s.participants,0) participants,COALESCE(m.final_checks,0) final_checks,
        COALESCE(m.screened,0) screened,m.average_bmi,m.average_risk_score,COALESCE(m.high_risk,0) high_risk,
        COALESCE(d.distribution,'{}'::jsonb) bmi_distribution
      FROM units u LEFT JOIN schedule_metrics s ON s.unit_id=u.id
      LEFT JOIN metric_groups m ON m.unit_id=u.id LEFT JOIN bmi_distributions d ON d.unit_id=u.id
      WHERE u.status='active' ORDER BY u.name`,[start,end]),
      pool.query(`${metricsCte}, schedule_totals AS (
        SELECT COUNT(DISTINCT es.id)::int schedules,COUNT(DISTINCT e.id)::int participants,
          COUNT(DISTINCT nc.employee_id)::int screened
        FROM exam_schedules es LEFT JOIN employees e ON e.unit_id=es.unit_id AND e.status='active' AND e.deleted_at IS NULL
        LEFT JOIN nutrition_checks nc ON nc.schedule_id=es.id AND nc.employee_id=e.id AND nc.status='final'
        WHERE es.period >= $1::date AND es.period < $2::date AND es.deleted_at IS NULL AND es.status<>'cancelled'
      )
      SELECT s.schedules,s.participants,s.screened,(SELECT COUNT(*)::int FROM check_metrics) final_checks,
        (SELECT ROUND(AVG(bmi),2) FROM check_metrics) average_bmi,
        (SELECT ROUND(AVG(risk_score),2) FROM check_metrics) average_risk_score,
        (SELECT COUNT(*)::int FROM check_metrics WHERE lower(COALESCE(risk_category,''))~'(high|tinggi|urgent)') high_risk,
        COALESCE((SELECT jsonb_object_agg(category,total) FROM (
          SELECT COALESCE(NULLIF(bmi_category,''),'Belum dihitung') category,COUNT(*)::int total
          FROM check_metrics GROUP BY 1
        ) categories),'{}'::jsonb) bmi_distribution
      FROM schedule_totals s`,[start,end]),
    ]);
    const rows=unitResult.rows.map(row=>protectAggregate(row,row.screened,['bmi_distribution']));
    const summary=summaryResult.rows[0];
    const hasSuppressedUnit=rows.some(row=>row.suppressed);
    const safeSummary=protectAggregate(summary,summary.screened,['bmi_distribution'],hasSuppressedUnit);
    res.json({period,summary:safeSummary,units:rows});
  } catch(error) { console.error(error);res.status(500).json({message:'Dashboard agregat tidak dapat dimuat.'}); }
}));app.post('/api/auth/logout',authenticate,asyncHandler(async(req,res)=>{await audit(req,'logout','user',req.user.id,null,null);res.clearCookie('pg_session',{path:'/'}).json({ok:true});}));
app.get('/api/admin/rule-versions',authenticate,allow('admin'),asyncHandler(async(_req,res)=>{try{const r=await pool.query('SELECT id,code,version,effective_from,effective_to,config_json,approved_by,created_at FROM rule_versions ORDER BY effective_from DESC,version DESC');res.json({items:r.rows});}catch(e){console.error(e);res.status(500).json({message:'Versi aturan tidak dapat dimuat.'});}}));
app.post('/api/admin/rule-versions',authenticate,allow('admin'),asyncHandler(async(req,res)=>{
  const effectiveFrom=String(req.body.effective_from||'');
  const config=typeof req.body.config_json==='string'?(()=>{try{return JSON.parse(req.body.config_json);}catch{return null;}})():req.body.config_json;
  if(!validDateOnly(effectiveFrom))return res.status(400).json({message:'Tanggal mulai berlaku tidak valid.'});
  try{validateRuleConfig(config);}catch(e){return res.status(400).json({message:e.message});}
  const code='NUTRI-FORMULA-ID',client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)',[7242027]);
    const latest=await client.query('SELECT COALESCE(MAX(version),0)::int version,MAX(effective_from) latest_effective_from FROM rule_versions WHERE code=$1',[code]);
    if(latest.rows[0].latest_effective_from&&effectiveFrom<=String(latest.rows[0].latest_effective_from).slice(0,10)){await client.query('ROLLBACK');return res.status(409).json({message:'Versi baru harus berlaku setelah tanggal versi sebelumnya.'});}
    const created=await client.query(`INSERT INTO rule_versions(code,version,effective_from,config_json,approved_by)
      VALUES($1,$2,$3::date,$4::jsonb,$5) RETURNING id,code,version,effective_from,effective_to,config_json,approved_by,created_at`,
    [code,latest.rows[0].version+1,effectiveFrom,JSON.stringify(config),req.user.id]);
    await client.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip)
      VALUES($1,'create','rule_version',$2,NULL,$3::jsonb,$4)`,[req.user.id,String(created.rows[0].id),JSON.stringify({code,version:created.rows[0].version,effective_from:effectiveFrom}),req.ip]);
    await client.query('COMMIT');res.status(201).json({item:created.rows[0]});
  }catch(e){await client.query('ROLLBACK');console.error(e);res.status(e.code==='23505'?409:500).json({message:e.code==='23505'?'Versi aturan bertabrakan dengan versi lain.':'Versi aturan tidak dapat diterbitkan.'});}finally{client.release();}
}));
app.use('/api/petugas',authenticate,petugasRouter);
const exportLimit=rateLimit({windowMs:60*1000,limit:30,standardHeaders:true,legacyHeaders:false,message:{message:'Terlalu banyak permintaan ekspor. Coba lagi nanti.'}});
app.use('/api/reports',authenticate,exportLimit,exportRouter);
app.get('/api/master/roles',authenticate,allow('admin'),asyncHandler(async(_q,s)=>{const r=await pool.query("SELECT CASE code WHEN 'ADMIN' THEN 'admin' WHEN 'EXAMINER' THEN 'petugas_gizi' WHEN 'EMPLOYEE' THEN 'karyawan' END code,name FROM roles ORDER BY id");s.json({items:r.rows});}));
app.get('/api/master/units',authenticate,allow('admin','petugas_gizi'),asyncHandler(async(_q,s)=>{const r=await pool.query('SELECT u.id,u.code,u.name,u.parent_id,p.name parent_name,u.status FROM units u LEFT JOIN units p ON p.id=u.parent_id ORDER BY u.name');s.json({items:r.rows});}));
app.post('/api/master/units',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const{code,name,parent_id}=req.body;if(!code||!name)return res.status(400).json({message:'Kode dan nama unit wajib diisi.'});const c=await pool.connect();try{await c.query('BEGIN');const r=await c.query('INSERT INTO units(code,name,parent_id) VALUES($1,$2,$3) RETURNING id,code,name,parent_id,status',[String(code).trim().toUpperCase(),String(name).trim(),parent_id||null]);await audit(req,'create','unit',r.rows[0].id,null,r.rows[0],c);await c.query('COMMIT');res.status(201).json({item:r.rows[0]});}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({message:e.code==='23505'?'Kode unit sudah digunakan.':'Data unit tidak valid.'});}finally{c.release();}}));
app.patch('/api/master/units/:id',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const id=Number(req.params.id),{code,name,parent_id,status}=req.body;if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'ID unit tidak valid.'});if(status!==undefined&&!['active','inactive'].includes(status))return res.status(400).json({message:'Status unit tidak valid.'});if(parent_id!==undefined&&parent_id!==null&&Number(parent_id)===id)return res.status(400).json({message:'Unit tidak dapat menjadi induk dirinya sendiri.'});const c=await pool.connect();try{await c.query('BEGIN');const before=await c.query('SELECT id,code,name,parent_id,status FROM units WHERE id=$1 FOR UPDATE',[id]);if(!before.rowCount){await c.query('ROLLBACK');return res.status(404).json({message:'Unit tidak ditemukan.'});}const result=await c.query('UPDATE units SET code=COALESCE($2,code),name=COALESCE($3,name),parent_id=CASE WHEN $4::boolean THEN $5 ELSE parent_id END,status=COALESCE($6,status) WHERE id=$1 RETURNING id,code,name,parent_id,status',[id,code===undefined?null:String(code).trim().toUpperCase(),name===undefined?null:String(name).trim(),parent_id!==undefined,parent_id||null,status||null]);await audit(req,'update','unit',id,before.rows[0],result.rows[0],c);await c.query('COMMIT');res.json({item:result.rows[0]});}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({message:e.code==='23505'?'Kode unit sudah digunakan.':'Unit tidak dapat diperbarui.'});}finally{c.release();}}));
app.delete('/api/master/units/:id',authenticate,allow('admin'),asyncHandler(async(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'ID unit tidak valid.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const found=await client.query('SELECT id,code,name,status FROM units WHERE id=$1 FOR UPDATE',[id]);
    if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({message:'Unit tidak ditemukan.'});}
    const refs=await client.query(`SELECT
      (SELECT count(*) FROM units WHERE parent_id=$1)::int children,
      (SELECT count(*) FROM employees WHERE unit_id=$1)::int employees,
      (SELECT count(*) FROM exam_schedules WHERE unit_id=$1)::int schedules`,[id]);
    const {children,employees,schedules}=refs.rows[0];
    if(children||employees||schedules){
      await client.query('ROLLBACK');
      return res.status(409).json({message:`Unit tidak dapat dihapus permanen karena masih direferensikan: ${children} unit turunan, ${employees} data karyawan, ${schedules} jadwal.`});
    }
    await client.query('DELETE FROM units WHERE id=$1',[id]);
    await client.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip)
      VALUES($1,'delete','unit',$2,$3,NULL,$4)`,[req.user.id,String(id),JSON.stringify(found.rows[0]),req.ip]);
    await client.query('COMMIT');
    res.json({ok:true,id});
  }catch(e){await client.query('ROLLBACK');console.error(e);res.status(e.code==='23503'?409:500).json({message:e.code==='23503'?'Unit masih direferensikan data lain dan belum dapat dihapus.':'Unit gagal dihapus dari database.'});}
  finally{client.release();}
}));
app.get('/api/master/job-titles',authenticate,allow('admin','petugas_gizi'),asyncHandler(async(_q,s)=>{const r=await pool.query('SELECT id,code,name,description,status FROM job_titles ORDER BY name');s.json({items:r.rows});}));
app.post('/api/master/job-titles',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const{name,description}=req.body;if(!name)return res.status(400).json({message:'Nama jabatan wajib diisi.'});const c=await pool.connect();try{await c.query('BEGIN');const code=String(name).trim().toUpperCase().replace(/[^A-Z0-9]+/g,'_');const r=await c.query('INSERT INTO job_titles(code,name,description) VALUES($1,$2,$3) RETURNING id,code,name,description,status',[code,String(name).trim(),description||null]);await audit(req,'create','job_title',r.rows[0].id,null,r.rows[0],c);await c.query('COMMIT');res.status(201).json({item:r.rows[0]});}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({message:e.code==='23505'?'Nama jabatan sudah digunakan.':'Data jabatan tidak valid.'});}finally{c.release();}}));
app.get('/api/master/employees',authenticate,allow('admin','petugas_gizi'),asyncHandler(async(req,res)=>{try{const includeArchived=req.user.roles.includes('admin');const r=await pool.query(`SELECT e.id,e.employee_no,e.name,e.sex,e.birth_date,e.unit_id,u.name unit_name,e.job_title_id,j.name job_title_name,e.status,e.deleted_at FROM employees e JOIN units u ON u.id=e.unit_id LEFT JOIN job_titles j ON j.id=e.job_title_id ${includeArchived?'':'WHERE e.deleted_at IS NULL'} ORDER BY e.name`);res.json({items:r.rows});}catch(e){console.error(e);res.status(500).json({message:'Data karyawan tidak dapat dimuat.'});}}));
app.post('/api/master/employees',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const{employee_no,name,sex,birth_date,unit_id,job_title_id,join_date,status}=req.body;if(!employee_no||!name||!unit_id)return res.status(400).json({message:'Nomor, nama, dan unit karyawan wajib diisi.'});const employeeStatus=status||'active';if(!['active','inactive'].includes(employeeStatus))return res.status(400).json({message:'Status karyawan tidak valid.'});const c=await pool.connect();try{await c.query('BEGIN');const r=await c.query('INSERT INTO employees(employee_no,name,sex,birth_date,unit_id,job_title_id,join_date,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[String(employee_no).trim(),String(name).trim(),sex==='M'?'male':sex==='F'?'female':sex||null,birth_date||null,unit_id,job_title_id||null,join_date||null,employeeStatus]);await audit(req,'create','employee',r.rows[0].id,null,r.rows[0],c);await c.query('COMMIT');res.status(201).json({item:r.rows[0]});}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({message:e.code==='23505'?'Nomor karyawan sudah digunakan.':'Data karyawan tidak valid.'});}finally{c.release();}}));
app.patch('/api/master/employees/:id',authenticate,allow('admin'),asyncHandler(async(req,res)=>{
  const id=Number(req.params.id),{employee_no,name,sex,birth_date,unit_id,job_title_id,status,restore}=req.body;
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'ID karyawan tidak valid.'});
  if(status!==undefined&&!['active','inactive'].includes(status))return res.status(400).json({message:'Status karyawan tidak valid.'});
  if(restore&&status!=='active')return res.status(400).json({message:'Karyawan hanya dapat dipulihkan dengan status aktif.'});
   const c=await pool.connect();
   try{
     await c.query('BEGIN');
     const before=await c.query('SELECT id,employee_no,name,sex,birth_date,unit_id,job_title_id,status,deleted_at FROM employees WHERE id=$1 FOR UPDATE',[id]);
     if(!before.rowCount){await c.query('ROLLBACK');return res.status(404).json({message:'Karyawan tidak ditemukan.'});}
     if(before.rows[0].deleted_at&&!restore){await c.query('ROLLBACK');return res.status(409).json({message:'Data karyawan diarsipkan. Gunakan aksi Pulihkan untuk mengaktifkannya kembali.'});}
     const result=await c.query(`UPDATE employees SET employee_no=COALESCE($2,employee_no),name=COALESCE($3,name),sex=CASE WHEN $4::boolean THEN $5 ELSE sex END,birth_date=CASE WHEN $6::boolean THEN $7::date ELSE birth_date END,unit_id=COALESCE($8,unit_id),job_title_id=CASE WHEN $9::boolean THEN $10 ELSE job_title_id END,status=COALESCE($11,status),deleted_at=CASE WHEN $12::boolean THEN NULL ELSE deleted_at END,updated_at=now() WHERE id=$1 RETURNING id,employee_no,name,sex,birth_date,unit_id,job_title_id,status,deleted_at`,[id,employee_no===undefined?null:String(employee_no).trim(),name===undefined?null:String(name).trim(),sex!==undefined,sex||null,birth_date!==undefined,birth_date||null,unit_id||null,job_title_id!==undefined,job_title_id||null,status||null,Boolean(restore)]);
     await audit(req,restore?'restore':'update','employee',id,before.rows[0],result.rows[0],c);
     await c.query('COMMIT');res.json({item:result.rows[0]});
   }catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({message:e.code==='23505'?'Nomor karyawan sudah digunakan.':'Karyawan tidak dapat diperbarui.'});}
   finally{c.release();}
}));
app.delete('/api/master/employees/:id',authenticate,allow('admin'),asyncHandler(async(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'ID karyawan tidak valid.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const found=await client.query('SELECT id,employee_no,name,status FROM employees WHERE id=$1 FOR UPDATE',[id]);
    if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({message:'Karyawan tidak ditemukan.'});}
    const refs=await client.query(`SELECT
      (SELECT count(*) FROM users WHERE employee_id=$1)::int accounts,
      (SELECT count(*) FROM nutrition_checks WHERE employee_id=$1)::int checks,
      (SELECT count(*) FROM follow_ups WHERE employee_id=$1)::int follow_ups`,[id]);
    const {accounts,checks,follow_ups:followUps}=refs.rows[0];
    if(accounts||checks||followUps){
      await client.query('ROLLBACK');
      return res.status(409).json({message:`Karyawan belum dihapus: masih terhubung ke ${accounts} akun, ${checks} pemeriksaan, dan ${followUps} tindak lanjut. Hapus/kelola data terkait terlebih dahulu agar riwayat tidak terputus.`});
    }
    await client.query('DELETE FROM employees WHERE id=$1',[id]);
    await client.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_json,after_json,ip)
      VALUES($1,'delete','employee',$2,$3,NULL,$4)`,[req.user.id,String(id),JSON.stringify(found.rows[0]),req.ip]);
    await client.query('COMMIT');
    res.json({ok:true,id});
  }catch(e){await client.query('ROLLBACK');console.error(e);res.status(e.code==='23503'?409:500).json({message:e.code==='23503'?'Karyawan masih direferensikan data lain dan belum dapat dihapus.':'Karyawan gagal dihapus dari database.'});}
  finally{client.release();}
}));
app.get('/api/master/users',authenticate,allow('admin'),asyncHandler(async(_q,s)=>{const r=await pool.query(`SELECT u.id,u.email,u.status,u.employee_id,e.name employee_name,COALESCE(array_agg(CASE ro.code WHEN 'ADMIN' THEN 'admin' WHEN 'EXAMINER' THEN 'petugas_gizi' WHEN 'EMPLOYEE' THEN 'karyawan' END) FILTER(WHERE ro.code IS NOT NULL),'{}') roles FROM users u LEFT JOIN employees e ON e.id=u.employee_id LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles ro ON ro.id=ur.role_id GROUP BY u.id,e.name ORDER BY u.email`);s.json({items:r.rows});}));
app.get('/api/master/audit',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const limit=Math.min(100,Math.max(1,Number(req.query.limit)||20)),page=Math.max(1,Number(req.query.page)||1),offset=(page-1)*limit,action=String(req.query.action||'').slice(0,80),query=String(req.query.q||'').trim().slice(0,120);try{const result=await pool.query(`SELECT a.id,COALESCE(NULLIF(to_jsonb(a)->>'occurred_at','')::timestamptz,NULLIF(to_jsonb(a)->>'created_at','')::timestamptz) occurred_at,COALESCE(u.email,u.username,'Sistem') actor,a.action,a.entity_type,a.entity_id,a.ip,COUNT(*) OVER()::int total FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE ($1::text='' OR a.action=$1) AND ($2::text='' OR concat_ws(' ',u.email,u.username,a.action,a.entity_type,a.entity_id) ILIKE '%'||$2||'%') ORDER BY occurred_at DESC NULLS LAST,a.id DESC LIMIT $3 OFFSET $4`,[action,query,limit,offset]);res.json({items:result.rows.map(({total,...item})=>item),total:result.rows[0]?.total||0,page,limit});}catch(e){console.error(e);res.status(500).json({message:'Log audit tidak dapat dimuat.'});}}));
app.post('/api/master/users',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const{email,password,employee_id,role}=req.body;if(!email||!password||password.length<12||!['admin','petugas_gizi','karyawan'].includes(role))return res.status(400).json({message:'Email, kata sandi minimal 12 karakter, dan peran valid wajib diisi.'});const roleCode={admin:'ADMIN',petugas_gizi:'EXAMINER',karyawan:'EMPLOYEE'}[role],login=String(email).trim().toLowerCase();const c=await pool.connect();try{await c.query('BEGIN');const hash=await bcrypt.hash(password,12);const emp=employee_id?await c.query('SELECT name FROM employees WHERE id=$1',[employee_id]):null;const displayName=emp?.rows[0]?.name||login.split('@')[0];const u=await c.query('INSERT INTO users(employee_id,username,email,password_hash,display_name) VALUES($1,$2,$3,$4,$5) RETURNING id,email,status,employee_id',[employee_id||null,login,login,hash,displayName]);await c.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',[u.rows[0].id,roleCode]);await c.query('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,ip,after_json) VALUES($1,$2,$3,$4,$5,$6)',[req.user.id,'create','user',u.rows[0].id,req.ip,JSON.stringify({...u.rows[0],role})]);await c.query('COMMIT');res.status(201).json({item:{...u.rows[0],role}});}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({message:e.code==='23505'?'Email atau karyawan sudah terhubung ke akun lain.':'Akun tidak dapat dibuat.'});}finally{c.release();}}));
app.patch('/api/master/users/:id',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const id=Number(req.params.id),{email,password,employee_id,role,status}=req.body;if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'ID pengguna tidak valid.'});if(email!==undefined&&(!String(email).trim()||!String(email).includes('@')))return res.status(400).json({message:'Email pengguna tidak valid.'});if(password!==undefined&&password!==''&&String(password).length<12)return res.status(400).json({message:'Kata sandi baru minimal 12 karakter.'});if(role!==undefined&&!['admin','petugas_gizi','karyawan'].includes(role))return res.status(400).json({message:'Peran pengguna tidak valid.'});if(status!==undefined&&!['active','inactive','locked'].includes(status))return res.status(400).json({message:'Status pengguna tidak valid.'});if(Number(req.user.id)===id&&((role&&role!=='admin')||(status&&status!=='active')))return res.status(409).json({message:'Perubahan ini dapat mengunci akses Admin Anda sendiri.'});const c=await pool.connect();try{await c.query('BEGIN');const found=await c.query('SELECT id,email,status,employee_id,display_name FROM users WHERE id=$1 FOR UPDATE',[id]);if(!found.rowCount){await c.query('ROLLBACK');return res.status(404).json({message:'Pengguna tidak ditemukan.'});}const before=found.rows[0],normalizedEmail=email===undefined?before.email:String(email).trim().toLowerCase(),nextEmployee=employee_id===undefined?before.employee_id:(employee_id||null);let displayName=before.display_name;if(employee_id!==undefined){const employee=nextEmployee?await c.query('SELECT name FROM employees WHERE id=$1',[nextEmployee]):null;if(nextEmployee&&!employee?.rowCount)throw Object.assign(new Error('Karyawan yang dipilih tidak ditemukan.'),{status:400});if(employee?.rowCount)displayName=employee.rows[0].name;}const hash=password?await bcrypt.hash(String(password),12):null;const updated=await c.query(`UPDATE users SET email=$2,username=CASE WHEN lower(username)=lower($7) THEN $2 ELSE username END,status=COALESCE($3,status),employee_id=$4,display_name=$5,password_hash=COALESCE($6,password_hash),updated_at=now() WHERE id=$1 RETURNING id,email,status,employee_id,display_name`,[id,normalizedEmail,status||null,nextEmployee,displayName,hash,before.email]);if(role){const roleCode={admin:'ADMIN',petugas_gizi:'EXAMINER',karyawan:'EMPLOYEE'}[role];await c.query('DELETE FROM user_roles WHERE user_id=$1',[id]);await c.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',[id,roleCode]);}await c.query('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,ip,before_json,after_json) VALUES($1,$2,$3,$4,$5,$6,$7)',[req.user.id,'update','user',id,req.ip,JSON.stringify(before),JSON.stringify({...updated.rows[0],role:role||undefined,password_changed:Boolean(hash)})]);await c.query('COMMIT');res.json({item:{...updated.rows[0],role}});}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:e.status||400).json({message:e.code==='23505'?'Email atau karyawan sudah digunakan.':e.message||'Pengguna tidak dapat diperbarui.'});}finally{c.release();}}));
app.delete('/api/master/users/:id',authenticate,allow('admin'),asyncHandler(async(req,res)=>{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'ID pengguna tidak valid.'});if(Number(req.user.id)===id)return res.status(409).json({message:'Anda tidak dapat menonaktifkan akun sendiri.'});const c=await pool.connect();try{await c.query('BEGIN');const before=await c.query('SELECT id,email,status FROM users WHERE id=$1 FOR UPDATE',[id]);if(!before.rowCount){await c.query('ROLLBACK');return res.status(404).json({message:'Pengguna tidak ditemukan.'});}const result=await c.query("UPDATE users SET status='inactive',updated_at=now() WHERE id=$1 RETURNING id,email,status",[id]);await audit(req,'deactivate','user',id,before.rows[0],result.rows[0],c);await c.query('COMMIT');res.json({item:result.rows[0]});}catch(e){await c.query('ROLLBACK');console.error(e);res.status(500).json({message:'Pengguna tidak dapat dinonaktifkan.'});}finally{c.release();}}));
app.use('/api/master',(_q,s)=>s.status(404).json({message:'Endpoint tidak ditemukan.'}));
app.use((err,_q,s,next)=>{
  console.error(err);
  if(s.headersSent)return next(err);
  const requestedStatus=Number(err.statusCode||err.status);
  const status=Number.isInteger(requestedStatus)&&requestedStatus>=400&&requestedStatus<600?requestedStatus:500;
  s.status(status).json({message:status<500?'Permintaan tidak dapat diproses.':'Terjadi kesalahan pada layanan.'});
});
async function deliverDueInAppReminders(){try{await pool.query("UPDATE notifications SET status='sent',sent_at=now() WHERE channel='in_app' AND status='queued' AND scheduled_at<=now()");}catch(e){console.error('Pengiriman pengingat in-app gagal:',e.message);}}
deliverDueInAppReminders();
const reminderTimer=setInterval(deliverDueInAppReminders,15000);reminderTimer.unref();
const attachmentDir=process.env.ATTACHMENT_DIR||fileURLToPath(new URL('../uploads/',import.meta.url));
async function retryStorageCleanup(){try{const result=await processPendingStorageDeletions(pool,attachmentDir);if(result.attempted)console.info(`Antrean penghapusan lampiran: selesai=${result.completed}, menunggu=${result.pending}.`);}catch(error){console.error('Worker penghapusan lampiran gagal:',error.code||'unknown');}}
async function auditAttachmentStorage(){try{const cleaned=await cleanupStaleOrphanFiles(pool,attachmentDir);const result=await inspectAttachmentStorage(pool,attachmentDir);console.info(`Audit penyimpanan lampiran: referensi_tanpa_file=${result.missingRecords}, file_tanpa_referensi=${result.orphanFiles}, file_orphan_lama_dihapus=${cleaned.removed}, gagal_dihapus=${cleaned.failed}, penghapusan_menunggu=${result.pendingDeletes}.`);}catch(error){console.error('Audit penyimpanan lampiran gagal:',error.code||'unknown');}}
retryStorageCleanup();auditAttachmentStorage();
const storageCleanupTimer=setInterval(retryStorageCleanup,15000);storageCleanupTimer.unref();
const storageAuditTimer=setInterval(auditAttachmentStorage,15*60*1000);storageAuditTimer.unref();
const port=Number(process.env.PORT||4000);
const server=app.listen(port,()=>console.log(`Pantauan Gizi API berjalan pada port ${port}`));
let shuttingDown=false;
async function shutdown(signal){
  if(shuttingDown)return;
  shuttingDown=true;
  clearInterval(reminderTimer);
  clearInterval(storageCleanupTimer);
  clearInterval(storageAuditTimer);
  console.log(`Menerima ${signal}; menutup API dengan aman.`);
  server.close(async(error)=>{
    try{await pool.end();}catch(closeError){console.error('Pool PostgreSQL gagal ditutup:',closeError.message);process.exitCode=1;}
    if(error){console.error('HTTP server gagal ditutup:',error.message);process.exitCode=1;}
  });
  setTimeout(()=>{console.error('Shutdown melewati batas waktu.');process.exit(1);},10000).unref();
}
process.on('SIGTERM',()=>shutdown('SIGTERM'));
process.on('SIGINT',()=>shutdown('SIGINT'));

