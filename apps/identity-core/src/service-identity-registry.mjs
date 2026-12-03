import{createHash,randomBytes,timingSafeEqual}from'node:crypto';
import{ALL_PERMISSIONS}from'./permissions.mjs';
const hash=s=>createHash('sha256').update(s).digest(),fail=(m,c)=>Object.assign(new Error(m),{code:c});
export class InMemoryServiceIdentityRegistry{
 #items=new Map();#safe(v){const{secretHash,...x}=v;return structuredClone(x)}
 async create({organisationId,name,scopes}){if(!/^mdi_org_[a-f0-9]{32}$/.test(organisationId??''))throw fail('Valid organisation ID required.','INVALID_ORGANISATION_ID');if(typeof name!=='string'||name.trim().length<2||name.trim().length>100)throw fail('Service identity name must contain 2 to 100 characters.','INVALID_SERVICE_IDENTITY_NAME');if(!Array.isArray(scopes)||scopes.length<1||scopes.length>20||new Set(scopes).size!==scopes.length||scopes.some(s=>typeof s!=='string'||!ALL_PERMISSIONS.includes(s)))throw fail('Provide 1 to 20 unique scopes.','INVALID_SERVICE_SCOPES');const id='mdi_svc_'+randomBytes(16).toString('hex'),secret=randomBytes(32).toString('base64url'),now=new Date().toISOString(),v={id,organisationId,name:name.trim(),scopes:[...scopes],secretHash:hash(secret).toString('hex'),tokenVersion:1,status:'active',createdAt:now,updatedAt:now};this.#items.set(id,v);return{serviceIdentity:this.#safe(v),clientSecret:secret}}
 async find(id){const v=this.#items.get(id);return v?this.#safe(v):null}
 findSync(id){const v=this.#items.get(id);return v?this.#safe(v):null}
 async authenticate(id,secret){const v=this.#items.get(id);if(!v||v.status!=='active'||typeof secret!=='string')return null;const x=hash(secret),y=Buffer.from(v.secretHash,'hex');return x.length===y.length&&timingSafeEqual(x,y)?this.#safe(v):null}
 async rotate(id,org){const v=this.#items.get(id);if(!v||v.organisationId!==org||v.status!=='active')return null;const secret=randomBytes(32).toString('base64url');v.secretHash=hash(secret).toString('hex');v.tokenVersion=(v.tokenVersion??1)+1;v.updatedAt=new Date().toISOString();return{serviceIdentity:this.#safe(v),clientSecret:secret}}
 async revoke(id,org){const v=this.#items.get(id);if(!v||v.organisationId!==org)return false;v.status='revoked';v.secretHash=null;v.tokenVersion=(v.tokenVersion??1)+1;v.updatedAt=new Date().toISOString();return true}
}
