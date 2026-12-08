import test from 'node:test';
import assert from 'node:assert/strict';
import { MtsClient, MtsSdkError } from '../dist/index.js';
const token='a.b.c';
test('MTS SDK prefixes calls so shared gateway routes them to MTS',async()=>{
 let seen;
 const client=new MtsClient({baseUrl:'https://identity.example',getAccessToken:()=>token,fetcher:async(input,init)=>{seen={url:String(input),init};return new Response(JSON.stringify({products:[]}),{status:200});}});
 await client.listProducts();
 assert.equal(seen.url,'https://identity.example/mts/v1/products');
 assert.equal(new Headers(seen.init.headers).get('authorization'),`Bearer ${token}`);
 assert.equal(seen.init.cache,'no-store');
});
test('MTS SDK returns the typed product capability contract',async()=>{
 const capability={
  id:'kyc',implementationStatus:'partial',providerIntegrationStatus:'not_configured',
  operationalStatus:'disabled',requiredScope:'verification:kyc',
  supportedOperations:['verification:kyc'],supportedVerificationKinds:['government_id'],
  supportedSubjectTypes:['individual'],evidencePolicy:'required',consentRequired:true,
  countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',
  notes:'Provider approval and production qualification remain outstanding.',
 };
 const client=new MtsClient({baseUrl:'https://identity.example',getAccessToken:()=>token,fetcher:async(input)=>{
  assert.equal(String(input),'https://identity.example/mts/v1/products/kyc/capabilities');
  return new Response(JSON.stringify({capability}),{status:200});
 }});
 assert.deepEqual(await client.getProductCapabilities('kyc'),capability);
});
test('MTS SDK rejects malformed capability responses',async()=>{
 const invalid=[
  {id:'kyb',implementationStatus:'partial',providerIntegrationStatus:'not_configured',operationalStatus:'disabled',requiredScope:'verification:kyb',supportedOperations:['verification:kyb'],supportedVerificationKinds:['government_id'],supportedSubjectTypes:['individual'],evidencePolicy:'required',consentRequired:true,countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',notes:'ok'},
  {id:'kyc',implementationStatus:'partial',providerIntegrationStatus:'configured',operationalStatus:'disabled',requiredScope:'verification:kyc',supportedOperations:['verification:kyc'],supportedVerificationKinds:['government_id'],supportedSubjectTypes:['individual'],evidencePolicy:'required',consentRequired:true,countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',notes:'ok'},
  {id:'kyc',implementationStatus:'partial',providerIntegrationStatus:'not_configured',operationalStatus:'enabled',requiredScope:'verification:kyc',supportedOperations:['verification:kyc'],supportedVerificationKinds:['government_id'],supportedSubjectTypes:['individual'],evidencePolicy:'required',consentRequired:true,countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',notes:'ok'},
  {id:'kyc',implementationStatus:'partial',providerIntegrationStatus:'not_configured',operationalStatus:'disabled',requiredScope:'verification:kyc',supportedOperations:['verification:kyc'],supportedVerificationKinds:['unknown_kind'],supportedSubjectTypes:['individual'],evidencePolicy:'required',consentRequired:true,countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',notes:'ok'},
  {id:'kyc',implementationStatus:'partial',providerIntegrationStatus:'not_configured',operationalStatus:'disabled',requiredScope:'verification:kyc',supportedOperations:['verification:kyc'],supportedVerificationKinds:['government_id'],supportedSubjectTypes:['individual','individual'],evidencePolicy:'required',consentRequired:true,countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',notes:'ok'},
  {id:'kyc',implementationStatus:'partial',providerIntegrationStatus:'not_configured',operationalStatus:'disabled',requiredScope:'verification:kyc',supportedOperations:['verification:other'],supportedVerificationKinds:['government_id'],supportedSubjectTypes:['individual'],evidencePolicy:'required',consentRequired:true,countryApprovalRequired:true,providerApprovalRequired:true,customerDataRetention:'none',notes:'ok'},
 ];
 for(const capability of invalid){
  const client=new MtsClient({baseUrl:'https://identity.example',getAccessToken:()=>token,fetcher:async()=>new Response(JSON.stringify({capability}),{status:200})});
  await assert.rejects(client.getProductCapabilities('kyc'),e=>e instanceof MtsSdkError&&e.code==='invalid_response');
 }
});
test('MTS SDK does not retry a disabled verification submission',async()=>{
 let calls=0;
 const client=new MtsClient({baseUrl:'https://identity.example',getAccessToken:()=>token,fetcher:async()=>{calls++;return new Response(JSON.stringify({error:{code:'verification_disabled_by_no_persistence_policy',message:'Disabled'}}),{status:503});}});
 await assert.rejects(client.createVerification('identity',{kind:'government_id',countryCode:'NG',subject:{reference:'synthetic',type:'individual'},consent:{captured:true,capturedAt:'2026-12-04T00:00:00Z',noticeVersion:'v1'},evidence:[]}),e=>e instanceof MtsSdkError&&e.status===503);
 assert.equal(calls,1);
});
test('MTS SDK rejects insecure public origins',()=>{assert.throws(()=>new MtsClient({baseUrl:'http://identity.example',getAccessToken:()=>token}),/HTTPS/);});
test('MTS token-provider timeout fails closed without calling the API',async()=>{
 let calls=0;
 const client=new MtsClient({baseUrl:'https://identity.example',getAccessToken:()=>new Promise(()=>{}),timeoutMs:1000,fetcher:async()=>{calls++;return new Response('{}');}});
 await assert.rejects(client.getLiveness(),e=>e instanceof MtsSdkError&&e.code==='token_provider_error');
 assert.equal(calls,0);
});
