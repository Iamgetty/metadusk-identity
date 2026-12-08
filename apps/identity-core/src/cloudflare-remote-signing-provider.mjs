import { createPublicKey, verify } from 'node:crypto';
import { SIGNING_KEY_PROVIDER_CONTRACT_VERSION } from './managed-signing-key-store.mjs';

const validKid = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
function decode(value, length) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === length && bytes.toString('base64url') === value ? bytes : null;
}
function parseConfig(raw) {
  if (typeof raw !== 'string' || raw.length > 5000) throw new Error('IDENTITY_SIGNING_PUBLIC_KEYS_JSON is required and must be at most 5 KB.');
  let config;
  try { config = JSON.parse(raw); } catch { throw new Error('IDENTITY_SIGNING_PUBLIC_KEYS_JSON must contain valid JSON.'); }
  if (!validKid(config?.activeKid) || !Array.isArray(config.keys) || config.keys.length < 1 || config.keys.length > 12) throw new Error('Signing public-key configuration must contain an active key and 1 to 12 public keys.');
  const seen = new Set();
  const keys = config.keys.map(item => {
    const jwk = item?.publicJwk, rawKey = decode(jwk?.x, 32);
    if (!validKid(item?.kid) || seen.has(item.kid) || !rawKey || jwk?.kty !== 'OKP' || jwk?.crv !== 'Ed25519' ||
      Object.keys(jwk).some(key => !['kty','crv','x','use','alg','kid'].includes(key)) ||
      (jwk.use !== undefined && jwk.use !== 'sig') || (jwk.alg !== undefined && jwk.alg !== 'EdDSA') ||
      (jwk.kid !== undefined && jwk.kid !== item.kid)) {
      rawKey?.fill(0); throw new Error('Signing public-key configuration contains invalid Ed25519 metadata.');
    }
    rawKey.fill(0); seen.add(item.kid);
    const publicJwk = Object.freeze({kty:'OKP',crv:'Ed25519',x:jwk.x,use:'sig',alg:'EdDSA',kid:item.kid});
    return Object.freeze({kid:item.kid,publicJwk,publicKey:createPublicKey({key:publicJwk,format:'jwk'})});
  });
  if (!seen.has(config.activeKid)) throw new Error('Active signing key must be included in the published public-key set.');
  return Object.freeze({activeKid:config.activeKid,keys:Object.freeze(keys),byKid:new Map(keys.map(key=>[key.kid,key]))});
}
function validSigningInput(value,kid) {
  if(typeof value!=='string'||value.length<20||value.length>32768||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))return false;
  try {
    const [encoded]=value.split('.'), bytes=Buffer.from(encoded,'base64url');
    if(bytes.toString('base64url')!==encoded)return false;
    const header=JSON.parse(bytes.toString('utf8'));
    return Boolean(header&&typeof header==='object'&&!Array.isArray(header)&&header.alg==='EdDSA'&&header.typ==='JWT'&&header.kid===kid&&Object.keys(header).every(key=>['alg','typ','kid'].includes(key)));
  } catch{return false;}
}
async function boundedJson(response,max=4096) {
  if(!(response.headers.get('content-type')??'').toLowerCase().includes('application/json'))return null;
  const length=response.headers.get('content-length');
  if(length!==null&&/^\d+$/.test(length)&&Number(length)>max)return null;
  if(!response.body)return null;
  const reader=response.body.getReader(),chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return null;}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{return null;}
}
export function createCloudflareRemoteSigningKeyProvider({env=process.env,fetchImpl=globalThis.fetch}={}) {
  const config=parseConfig(env.IDENTITY_SIGNING_PUBLIC_KEYS_JSON),secret=env.IDENTITY_SIGNER_SHARED_SECRET,url=env.IDENTITY_SIGNER_URL;
  if(typeof secret!=='string'||secret.length<32||typeof url!=='string')throw new Error('IDENTITY_SIGNER_URL and a 32-character minimum IDENTITY_SIGNER_SHARED_SECRET are required.');
  let base;try{base=new URL(url);}catch{throw new Error('IDENTITY_SIGNER_URL must be a valid HTTPS URL.');}
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||base.pathname!=='/')throw new Error('IDENTITY_SIGNER_URL must be an HTTPS Worker origin without credentials, path, query or fragment.');
  if(typeof fetchImpl!=='function')throw new Error('A fetch implementation is required for remote signing.');
  const headers={'content-type':'application/json','cache-control':'no-store','x-mdi-signer-authorization':secret};
  return Object.freeze({
    contractVersion:SIGNING_KEY_PROVIDER_CONTRACT_VERSION,
    getActiveKey(){const key=config.byKid.get(config.activeKid);return {kid:key.kid,publicJwk:{...key.publicJwk}};},
    getPublicKeys(){return config.keys.map(key=>({kid:key.kid,publicJwk:{...key.publicJwk}}));},
    async sign({kid,signingInput}={}) {
      if(kid!==config.activeKid||!validSigningInput(signingInput,config.activeKid))throw new TypeError('Remote signing request does not match the configured active Ed25519 JWT key.');
      let response;try{response=await fetchImpl(new URL('/internal/signing/v1/sign',base),{method:'POST',headers,body:JSON.stringify({kid,signingInput}),redirect:'error',signal:AbortSignal.timeout(5000)});}catch{throw new Error('Remote signing service is unavailable.');}
      if(!response.ok)throw new Error('Remote signing service rejected the signing request.');
      const result=await boundedJson(response),signature=decode(result?.signature,64);
      if(!result||Object.keys(result).some(key=>!['kid','signature'].includes(key))||result.kid!==config.activeKid||!signature){signature?.fill(0);throw new Error('Remote signing service returned invalid signature metadata.');}
      const valid=verify(null,Buffer.from(signingInput,'utf8'),config.byKid.get(config.activeKid).publicKey,signature);
      signature.fill(0);
      if(!valid)throw new Error('Remote signing service returned a signature that failed local Ed25519 verification.');
      return result.signature;
    },
    async healthCheck(){
      let response;try{response=await fetchImpl(new URL('/internal/signing/v1/health',base),{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(5000)});}catch{return false;}
      if(!response.ok)return false;
      const result=await boundedJson(response),expected=config.keys.map(k=>k.kid).sort(),actual=Array.isArray(result?.keyIds)?[...result.keyIds].sort():[];
      return result?.status==='ready'&&result.activeKid===config.activeKid&&expected.length===actual.length&&expected.every((kid,i)=>kid===actual[i]);
    },
  });
}
export default createCloudflareRemoteSigningKeyProvider;
