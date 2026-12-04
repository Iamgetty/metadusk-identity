import test from 'node:test';
import assert from 'node:assert/strict';
import { DiiClient, DiiSdkError } from '../dist/index.js';
const token='a'.repeat(40);
test('DII client sends bearer token to identity API without caching it',async()=>{
 let calls=0,seen;
 const client=new DiiClient({baseUrl:'https://identity.example',getAccessToken:()=>{calls++;return token;},fetcher:async(input,init)=>{seen={url:String(input),init};return new Response(JSON.stringify({identity:{id:'mdi_test',email:null,displayName:null,status:'active'}}),{status:200});}});
 const result=await client.getCurrentIdentity();
 assert.equal(result.identity.id,'mdi_test');assert.equal(calls,1);
 assert.equal(seen.url,'https://identity.example/v1/identities/me');
 assert.equal(new Headers(seen.init.headers).get('authorization'),`Bearer ${token}`);
 assert.equal(seen.init.cache,'no-store');
});
test('DII client rejects non-HTTPS public origins and URL path injection',()=>{
 assert.throws(()=>new DiiClient({baseUrl:'http://identity.example',getAccessToken:()=>token}),/HTTPS/);
 assert.throws(()=>new DiiClient({baseUrl:'https://identity.example/attacker',getAccessToken:()=>token}),/HTTPS/);
});
test('DII client surfaces structured API errors without leaking transport details',async()=>{
 const client=new DiiClient({baseUrl:'https://identity.example',getAccessToken:()=>token,fetcher:async()=>new Response(JSON.stringify({error:{code:'forbidden',message:'Not allowed'}}),{status:403})});
 await assert.rejects(client.getCurrentIdentity(),e=>e instanceof DiiSdkError&&e.status===403&&e.code==='forbidden');
});
test('DII token-provider timeout fails closed without calling the API',async()=>{
 let calls=0;
 const client=new DiiClient({baseUrl:'https://identity.example',getAccessToken:()=>new Promise(()=>{}),timeoutMs:1000,fetcher:async()=>{calls++;return new Response('{}');}});
 await assert.rejects(client.getCurrentIdentity(),e=>e instanceof DiiSdkError&&e.code==='token_provider_error');
 assert.equal(calls,0);
});
