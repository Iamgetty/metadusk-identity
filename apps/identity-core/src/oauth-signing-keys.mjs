import{createHash,generateKeyPairSync,sign,verify}from'node:crypto';
const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const thumbprint=jwk=>createHash('sha256').update(JSON.stringify({crv:jwk.crv,kty:jwk.kty,x:jwk.x})).digest('base64url');
export class Ed25519SigningKeyStore{
 #keys=new Map();#current;
 constructor({retainPrevious=2}={}){if(!Number.isInteger(retainPrevious)||retainPrevious<0||retainPrevious>10)throw new TypeError('retainPrevious must be 0 to 10');this.retainPrevious=retainPrevious;this.rotate()}
 rotate(){const pair=generateKeyPairSync('ed25519'),jwk=pair.publicKey.export({format:'jwk'}),kid=thumbprint(jwk);this.#keys.set(kid,{kid,privateKey:pair.privateKey,publicJwk:{...jwk,use:'sig',alg:'EdDSA',kid}});this.#current=kid;while(this.#keys.size>this.retainPrevious+1){const oldest=this.#keys.keys().next().value;if(oldest===this.#current)break;this.#keys.delete(oldest)}return kid}
 signClaims(claims){const k=this.#keys.get(this.#current),input=b64({alg:'EdDSA',typ:'JWT',kid:k.kid})+'.'+b64(claims);return input+'.'+sign(null,Buffer.from(input),k.privateKey).toString('base64url')}
 verifyToken(token){if(typeof token!=='string'||token.length>16384)return null;const p=token.split('.');if(p.length!==3)return null;try{const h=JSON.parse(Buffer.from(p[0],'base64url')),c=JSON.parse(Buffer.from(p[1],'base64url')),k=this.#keys.get(h.kid);if(h.alg!=='EdDSA'||h.typ!=='JWT'||!k||!verify(null,Buffer.from(p[0]+'.'+p[1]),k.privateKey,Buffer.from(p[2],'base64url')))return null;return c}catch{return null}}
 jwks(){return{keys:[...this.#keys.values()].map(k=>structuredClone(k.publicJwk))}}
}
