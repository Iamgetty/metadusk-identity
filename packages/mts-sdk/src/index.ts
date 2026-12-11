export const GOVERNMENT_ID_CLASSES = ['Passport','Driver’s Licence','Voter’s Card','National ID','Passport Card','Permanent Resident Card','Non-Citizen Travel Documents','Visa','Work Permit'] as const;
export type GovernmentIdClass = typeof GOVERNMENT_ID_CLASSES[number];
export type VerificationKind = 'individual_identity'|'government_id'|'face_match'|'liveness'|'business_registry'|'business_ownership'|'age_verification'|'address_verification'|'phone_verification'|'email_verification'|'aml_screening'|'sanctions_screening'|'pep_screening'|'fraud_risk_assessment'|'transaction_monitoring'|'travel_rule';
export interface VerificationEvidence { type:'government_id_front'|'government_id_back'|'selfie'|'selfie_center'|'selfie_left'|'selfie_right'|'business_registration'; mediaType:'image/jpeg'|'image/png'|'application/pdf'; data:string; }
export interface IdentityProfileAddress {
  line1: string; line2?: string; city: string; region?: string; postalCode?: string; countryCode: string;
}
export interface IdentityProfileIdentifier { type: string; value: string; issuingCountry: string; }
export interface IdentityProfile {
  givenName: string; middleName?: string; familyName: string; dateOfBirth: string;
  address?: IdentityProfileAddress; identifiers?: readonly IdentityProfileIdentifier[];
}
export interface CreateVerificationRequest {
  kind: VerificationKind; correlationId?: string; countryCode:string;
  subject:{reference:string;type:'individual'|'business'|'transaction'};
  consent:{captured:true;capturedAt:string;noticeVersion:string};
  identityProfile?: IdentityProfile;
  selectedIdClass?: GovernmentIdClass;
  evidence:readonly VerificationEvidence[];
}
export interface MtsVerification { id:string; status:'accepted'|'processing'|'completed'|'failed'; outcome?:'verified'|'not_verified'|'inconclusive'|'manual_review'|'not_supported'; countryCode:string; policyVersion:string; createdAt:string; updatedAt:string; }
export interface ProductCapability {
  id: string;
  implementationStatus: 'partial' | 'contract_only';
  providerIntegrationStatus: 'not_configured';
  operationalStatus: 'disabled';
  requiredScope: string;
  supportedOperations: string[];
  supportedVerificationKinds: VerificationKind[];
  supportedSubjectTypes: Array<'individual' | 'business' | 'transaction'>;
  evidencePolicy: 'required' | 'reference_only' | 'transaction_context';
  consentRequired: true;
  countryApprovalRequired: true;
  providerApprovalRequired: true;
  customerDataRetention: 'none';
  notes: string;
}
export interface MtsClientOptions { baseUrl:string; getAccessToken:()=>string|Promise<string>; fetcher?:typeof fetch; timeoutMs?:number; }
export class MtsSdkError extends Error {
  constructor(readonly status:number,readonly code:string,message:string){super(message);this.name='MtsSdkError';}
}
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/; const MAX=1024*1024;
async function withinTimeout<T>(operation:()=>T|Promise<T>,timeoutMs:number):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([Promise.resolve().then(operation),new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Timed out')),timeoutMs);})]);}
  finally{if(timer!==undefined)clearTimeout(timer);}
}
const VERIFICATION_KINDS: readonly VerificationKind[] = ['individual_identity','government_id','face_match','liveness','business_registry','business_ownership','age_verification','address_verification','phone_verification','email_verification','aml_screening','sanctions_screening','pep_screening','fraud_risk_assessment','transaction_monitoring','travel_rule'];
const SUBJECT_TYPES = ['individual','business','transaction'] as const;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isUniqueStringArray<T extends string>(value: unknown, allowed: readonly T[]): value is T[] {
  return Array.isArray(value) && value.length > 0 &&
    value.every((item): item is T => typeof item === 'string' && allowed.includes(item as T)) &&
    new Set(value).size === value.length;
}
function parseProductCapability(value: unknown, expectedId: string): ProductCapability {
  if (!isRecord(value) || value.id !== expectedId ||
      !['partial','contract_only'].includes(value.implementationStatus as string) ||
      value.providerIntegrationStatus !== 'not_configured' ||
      value.operationalStatus !== 'disabled' ||
      typeof value.requiredScope !== 'string' || !/^[a-z][a-z0-9:_-]{1,127}$/.test(value.requiredScope) ||
      !isUniqueStringArray(value.supportedOperations, [value.requiredScope]) ||
      !isUniqueStringArray(value.supportedVerificationKinds, VERIFICATION_KINDS) ||
      !isUniqueStringArray(value.supportedSubjectTypes, SUBJECT_TYPES) ||
      !['required','reference_only','transaction_context'].includes(value.evidencePolicy as string) ||
      value.consentRequired !== true || value.countryApprovalRequired !== true ||
      value.providerApprovalRequired !== true || value.customerDataRetention !== 'none' ||
      typeof value.notes !== 'string' || value.notes.length < 1 || value.notes.length > 1000) {
    throw new MtsSdkError(200, 'invalid_response', 'MTS returned an invalid product capability.');
  }
  return value as unknown as ProductCapability;
}

async function json(response:Response):Promise<unknown>{
  if(!response.body)throw new Error('Missing body');const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const p=await reader.read();if(p.done)break;size+=p.value.byteLength;if(size>MAX){await reader.cancel().catch(()=>undefined);throw new Error('Too large');}chunks.push(p.value);}
    const bytes=new Uint8Array(size);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.byteLength;}
    try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}finally{bytes.fill(0);}
  }finally{for(const c of chunks)c.fill(0);reader.releaseLock();}
}
export class MtsClient {
  private readonly origin:string;private readonly token:MtsClientOptions['getAccessToken'];private readonly fetcher:typeof fetch;private readonly timeout:number;
  constructor(o:MtsClientOptions){
    let u:URL;try{u=new URL(o.baseUrl);}catch{throw new TypeError('A valid MTS URL is required.');}
    if((u.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(u.hostname))||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new TypeError('MTS URL must be HTTPS without credentials, path, query or fragment.');
    if(typeof o.getAccessToken!=='function')throw new TypeError('A server-side token provider is required.');
    this.origin=u.origin;this.token=o.getAccessToken;this.fetcher=o.fetcher??fetch;this.timeout=o.timeoutMs??15000;
    if(!Number.isInteger(this.timeout)||this.timeout<1000||this.timeout>60000)throw new TypeError('timeoutMs must be 1000–60000.');
  }
  private async request<T>(path:string,method='GET',body?:unknown,allowUnavailable=false):Promise<T>{
    let token:string;try{token=await withinTimeout(this.token,this.timeout);}catch{throw new MtsSdkError(0,'token_provider_error','An MTS access token could not be obtained.');}
    if(typeof token!=='string'||!JWT.test(token)||token.length>16384)throw new TypeError('The token provider returned an invalid JWT.');
    let response:Response;try{response=await this.fetcher(new URL(path,this.origin),{method,headers:{authorization:'Bearer '+token,accept:'application/json',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeout)});}catch{throw new MtsSdkError(0,'transport_error','The MTS service could not be reached.');}
    let payload:unknown;try{payload=await json(response);}catch{throw new MtsSdkError(response.status,'invalid_response','MTS returned an invalid or oversized response.');}
    if(!response.ok&&!(allowUnavailable&&response.status===503)){const e=payload as {error?:{code?:string;message?:string}};throw new MtsSdkError(response.status,e?.error?.code??'request_failed',e?.error?.message??'MTS request failed.');}
    return payload as T;
  }
  async getLiveness():Promise<{status:'ok';service:string;requestId:string}>{return this.request('/mts/health/live');}
  async getReadiness():Promise<{status:'ready'|'not_ready';checks:{productCatalogue:'ok'|'unavailable'};verificationRuntime:'configured'|'disabled';requestId:string}>{return this.request('/mts/health/ready','GET',undefined,true);}
  async getVerificationReadiness():Promise<{status:'ready'|'not_ready';checks:{runtime:'configured'|'disabled';approvedLiveRoutes:number;releasePolicy:'blocked_no_persistence'|'not_applicable'};requestId:string}>{return this.request('/mts/health/verification-ready','GET',undefined,true);}
  async listProducts():Promise<Array<{id:string;name:string;description:string;versions:Array<{version:string;status:string}>}>>{return (await this.request<{products:Array<{id:string;name:string;description:string;versions:Array<{version:string;status:string}>}>}>('/mts/v1/products')).products;}
  async getProductCapabilities(id:string):Promise<ProductCapability>{if(!/^[a-z][a-z0-9-]{1,63}$/.test(id))throw new TypeError('Invalid product ID.');const response=await this.request<{capability:unknown}>(`/mts/v1/products/${encodeURIComponent(id)}/capabilities`);return parseProductCapability(response?.capability,id);}
  async createVerification(productId:string,input:CreateVerificationRequest):Promise<MtsVerification>{
    if(!/^[a-z][a-z0-9-]{1,63}$/.test(productId))throw new TypeError('Invalid product ID.');
    if(!/^[A-Z]{2}$/.test(input.countryCode)||!input.consent?.captured||!input.consent.noticeVersion||!Array.isArray(input.evidence))throw new TypeError('A valid country, captured consent and evidence list are required.');
    return (await this.request<{verification:MtsVerification}>(`/mts/v1/products/${encodeURIComponent(productId)}/verifications`,'POST',input)).verification;
  }
}
