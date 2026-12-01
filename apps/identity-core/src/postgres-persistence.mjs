import { createHash, randomBytes } from 'node:crypto';
import { createIdentityId } from './identity-id.mjs';
const digest=value=>createHash('sha256').update(value,'utf8').digest();
const identityFromRow=row=>row?({id:row.id,email:row.email_normalized,displayName:row.display_name,passwordHash:row.password_hash,status:row.status,createdAt:new Date(row.created_at).toISOString(),updatedAt:new Date(row.updated_at).toISOString()}):null;
export class PostgresIdentityRepository {
 constructor(pool){if(!pool||typeof pool.query!=='function')throw new TypeError('A PostgreSQL pool is required.');this.pool=pool}
 async create({email,displayName,passwordHash}){try{const{rows}=await this.pool.query('INSERT INTO identities(id,email,email_normalized,display_name,password_hash) VALUES($1,$2,$2,$3,$4) RETURNING *',[createIdentityId(),email,displayName,passwordHash]);return identityFromRow(rows[0])}catch(error){if(error?.code==='23505')throw Object.assign(new Error('An identity already exists for this email address.'),{code:'IDENTITY_EXISTS'});throw error}}
 async findByEmail(email){const{rows}=await this.pool.query('SELECT * FROM identities WHERE email_normalized=$1 LIMIT 1',[email]);return identityFromRow(rows[0])}
 async findById(id){const{rows}=await this.pool.query('SELECT * FROM identities WHERE id=$1 LIMIT 1',[id]);return identityFromRow(rows[0])}
 async updateProfile(id,patch){const{rows}=await this.pool.query('UPDATE identities SET display_name=$2,updated_at=now() WHERE id=$1 RETURNING *',[id,patch.displayName]);return identityFromRow(rows[0])}
 async setStatus(id,status){const{rows}=await this.pool.query('UPDATE identities SET status=$2,updated_at=now() WHERE id=$1 RETURNING *',[id,status]);return identityFromRow(rows[0])}
}
export class PostgresSessionService {
 constructor(pool,{ttlSeconds=3600,now=()=>Date.now()}={}){if(!pool||typeof pool.query!=='function')throw new TypeError('A PostgreSQL pool is required.');if(!Number.isSafeInteger(ttlSeconds)||ttlSeconds<60||ttlSeconds>86400)throw new TypeError('Session lifetime must be between 60 and 86400 seconds.');this.pool=pool;this.ttlSeconds=ttlSeconds;this.now=now}
 async create(identityId){const token=randomBytes(32).toString('base64url'),createdAt=this.now(),expiresAt=createdAt+this.ttlSeconds*1000;await this.pool.query('INSERT INTO identity_sessions(token_hash,identity_id,created_at,expires_at) VALUES($1,$2,$3,$4)',[digest(token),identityId,new Date(createdAt),new Date(expiresAt)]);return{token,createdAt:new Date(createdAt).toISOString(),expiresAt:new Date(expiresAt).toISOString()}}
 async get(token){if(typeof token!=='string'||token.length<32||token.length>128)return null;const{rows}=await this.pool.query('SELECT identity_id,created_at,expires_at FROM identity_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now() LIMIT 1',[digest(token)]);const row=rows[0];return row?{identityId:row.identity_id,authTime:new Date(row.created_at).toISOString(),expiresAt:new Date(row.expires_at).toISOString()}:null}
 async revoke(token){if(typeof token!=='string')return false;const{rowCount}=await this.pool.query('UPDATE identity_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL',[digest(token)]);return rowCount>0}
 async revokeAllForIdentity(identityId){const{rowCount}=await this.pool.query('UPDATE identity_sessions SET revoked_at=now() WHERE identity_id=$1 AND revoked_at IS NULL',[identityId]);return rowCount??0}
}
export async function createPostgresPool({connectionString=process.env.DATABASE_URL,max=10}={}){if(typeof connectionString!=='string'||!connectionString)throw new Error('DATABASE_URL is required for PostgreSQL persistence.');const{Pool}=await import('pg');return new Pool({connectionString,max,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,ssl:{rejectUnauthorized:true}})}
export async function verifyPostgres(pool){const{rows}=await pool.query("SELECT current_database() AS database,current_user AS role,current_setting('server_version') AS version");return rows[0]}
