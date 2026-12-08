import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import { ALL_PERMISSIONS } from './permissions.mjs';
const hash=s=>createHash('sha256').update(s).digest();
const fail=(message,code)=>Object.assign(new Error(message),{code});
const OIDC_SCOPES=['openid','profile','email'];
export function validateRedirectUris(uris){
 if(!Array.isArray(uris)||uris.length<1||uris.length>20)throw fail('Provide 1 to 20 redirect URIs.','INVALID_REDIRECT_URIS');
 const out=uris.map(value=>{let u;try{u=new URL(value)}catch{throw fail('Invalid redirect URI.','INVALID_REDIRECT_URIS')}
 const local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
 if((!local&&u.protocol!=='https:')||(local&&!['http:','https:'].includes(u.protocol))||u.username||u.password||u.hash||u.href!==value)throw fail('Redirect URIs must be HTTPS (localhost may use HTTP), without credentials or fragments.','INVALID_REDIRECT_URIS');return u.href;});
 if(new Set(out).size!==out.length)throw fail('Duplicate redirect URIs are not allowed.','INVALID_REDIRECT_URIS');return out;
}
function validateScopes(scopes){if(!Array.isArray(scopes)||scopes.length>ALL_PERMISSIONS.length||new Set(scopes).size!==scopes.length||scopes.some(s=>!ALL_PERMISSIONS.includes(s)&&!OIDC_SCOPES.includes(s)))throw fail('Application scopes must be unique permissions from the central catalogue.','INVALID_APPLICATION_SCOPES');return [...scopes]}
export class InMemoryApplicationRegistry{
 #apps=new Map();
 #safe(a){const{secretHash,...v}=a;return structuredClone(v)}
 async create({ownerIdentityId,name,type,redirectUris,scopes=[]}){if(typeof name!=='string'||name.trim().length<2||name.trim().length>100)throw fail('Application name must contain 2 to 100 characters.','INVALID_APPLICATION_NAME');if(!['public','confidential'].includes(type))throw fail('Application type must be public or confidential.','INVALID_APPLICATION_TYPE');
 const secret=type==='confidential'?randomBytes(32).toString('base64url'):null,clientId='mdi_app_'+randomBytes(16).toString('hex'),now=new Date().toISOString();
 const a={id:clientId,clientId,ownerIdentityId,name:name.trim(),type,redirectUris:validateRedirectUris(redirectUris),scopes:validateScopes(scopes),secretHash:secret?hash(secret).toString('hex'):null,tokenVersion:1,status:'active',createdAt:now,updatedAt:now};this.#apps.set(clientId,a);return{application:this.#safe(a),clientSecret:secret};}
 async list(owner){return[...this.#apps.values()].filter(a=>a.ownerIdentityId===owner).map(a=>this.#safe(a))}
 findSync(id){const a=this.#apps.get(id);return a?this.#safe(a):null}
 async find(id){return this.findSync(id)}
 async authenticate(id,secret){const a=this.#apps.get(id);if(!a||a.status!=='active'||a.type!=='confidential'||typeof secret!=='string')return null;const x=hash(secret),y=Buffer.from(a.secretHash,'hex');return x.length===y.length&&timingSafeEqual(x,y)?this.#safe(a):null}
 async updateScopes(id,owner,scopes){const a=this.#apps.get(id);if(!a||a.ownerIdentityId!==owner||a.status!=='active')return null;a.scopes=validateScopes(scopes);a.tokenVersion=(a.tokenVersion??1)+1;a.updatedAt=new Date().toISOString();return this.#safe(a)}
 async rotate(id,owner){const a=this.#apps.get(id);if(!a||a.ownerIdentityId!==owner||a.type!=='confidential'||a.status!=='active')return null;const secret=randomBytes(32).toString('base64url');a.secretHash=hash(secret).toString('hex');a.tokenVersion=(a.tokenVersion??1)+1;a.updatedAt=new Date().toISOString();return{application:this.#safe(a),clientSecret:secret}}
 async revoke(id,owner){const a=this.#apps.get(id);if(!a||a.ownerIdentityId!==owner)return false;a.status='revoked';a.secretHash=null;a.tokenVersion=(a.tokenVersion??1)+1;a.updatedAt=new Date().toISOString();return true}
}
