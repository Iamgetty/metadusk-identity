import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { createCloudflareRemoteSigningKeyProvider } from '../src/cloudflare-remote-signing-provider.mjs';
function fixture({wrongSigner=false,healthReady=true}={}) {
  const pair=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519'),kid='mdi-cloudflare-signer-test';
  const publicJwk=pair.publicKey.export({format:'jwk'});
  const env={IDENTITY_SIGNER_URL:'https://metadusk-identity.example.workers.dev',IDENTITY_SIGNER_SHARED_SECRET:'synthetic-only-shared-secret-with-entropy-123456',IDENTITY_SIGNING_PUBLIC_KEYS_JSON:JSON.stringify({activeKid:kid,keys:[{kid,publicJwk:{...publicJwk,kid}}]})};
  const header=Buffer.from(JSON.stringify({alg:'EdDSA',typ:'JWT',kid})).toString('base64url'),claims=Buffer.from(JSON.stringify({sub:'synthetic-identity'})).toString('base64url'),signingInput=header+'.'+claims;
  const fetchImpl=async(url,options)=>{
    assert.equal(options.headers['x-mdi-signer-authorization'],env.IDENTITY_SIGNER_SHARED_SECRET);
    if(new URL(url).pathname.endsWith('/health'))return new Response(JSON.stringify(healthReady?{status:'ready',activeKid:kid,keyIds:[kid]}:{status:'not_ready',activeKid:'other',keyIds:['other']}),{status:200,headers:{'content-type':'application/json'}});
    const body=JSON.parse(options.body),key=wrongSigner?other.privateKey:pair.privateKey;
    return new Response(JSON.stringify({kid,signature:sign(null,Buffer.from(body.signingInput),key).toString('base64url')}),{status:200,headers:{'content-type':'application/json'}});
  };
  return {pair,kid,env,signingInput,fetchImpl};
}
test('remote signer locally verifies Ed25519 signature before returning it',async()=>{
 const {pair,kid,env,signingInput,fetchImpl}=fixture(),provider=createCloudflareRemoteSigningKeyProvider({env,fetchImpl});
 const signature=await provider.sign({kid,signingInput});
 assert.equal(verify(null,Buffer.from(signingInput),pair.publicKey,Buffer.from(signature,'base64url')),true);
 assert.equal(provider.getActiveKey().publicJwk.d,undefined);
 assert.equal(await provider.healthCheck(),true);
});
test('remote signer rejects a well-formed signature made by the wrong key',async()=>{
 const {kid,env,signingInput,fetchImpl}=fixture({wrongSigner:true}),provider=createCloudflareRemoteSigningKeyProvider({env,fetchImpl});
 await assert.rejects(provider.sign({kid,signingInput}),/failed local Ed25519 verification/);
});
test('remote signer rejects wrong active key and malformed JWT header before network calls',async()=>{
 const {kid,env,signingInput,fetchImpl}=fixture(),provider=createCloudflareRemoteSigningKeyProvider({env,fetchImpl});
 await assert.rejects(provider.sign({kid:'attacker-key',signingInput}),/configured active/);
 await assert.rejects(provider.sign({kid,signingInput:'a'.repeat(40)+'.'+'b'.repeat(40)}),/configured active/);
});
test('remote signer validates public-key configuration and requires HTTPS',()=>{
 const {env}=fixture();
 assert.throws(()=>createCloudflareRemoteSigningKeyProvider({env:{...env,IDENTITY_SIGNER_URL:'http://signer.example.test'}}),/HTTPS Worker origin/);
 const config=JSON.parse(env.IDENTITY_SIGNING_PUBLIC_KEYS_JSON);config.activeKid='missing';
 assert.throws(()=>createCloudflareRemoteSigningKeyProvider({env:{...env,IDENTITY_SIGNING_PUBLIC_KEYS_JSON:JSON.stringify(config)}}),/Active signing key/);
});
test('remote signer health fails closed on key-set mismatch and network failure',async()=>{
 const {env}=fixture({healthReady:false});
 const mismatch=createCloudflareRemoteSigningKeyProvider({env,fetchImpl:async()=>new Response(JSON.stringify({status:'not_ready',activeKid:'other',keyIds:['other']}),{status:200,headers:{'content-type':'application/json'}})});
 assert.equal(await mismatch.healthCheck(),false);
 const unavailable=createCloudflareRemoteSigningKeyProvider({env,fetchImpl:async()=>{throw new Error('private endpoint detail');}});
 assert.equal(await unavailable.healthCheck(),false);
});
test('remote signer rejects malformed and oversized JSON responses',async()=>{
 const {kid,env,signingInput}=fixture();
 for(const response of [new Response('not-json',{status:200,headers:{'content-type':'application/json'}}),new Response('x'.repeat(5000),{status:200,headers:{'content-type':'application/json'}})]) {
  const provider=createCloudflareRemoteSigningKeyProvider({env,fetchImpl:async()=>response});
  await assert.rejects(provider.sign({kid,signingInput}),/invalid signature metadata/);
 }
});
