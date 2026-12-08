
/** Public contract for customer-owned identity provider adapters (contract v2.0.0). */
export const CUSTOMER_IDENTITY_PROVIDER_CONTRACT_VERSION = '2.0.0' as const;
export interface CustomerIdentityProviderTenantContext {
  tenantId: string;
}
export interface CustomerIdentityProviderRequestContext extends CustomerIdentityProviderTenantContext {
  request?: { ipAddress: string | null; userAgent: string | null };
}
export interface CustomerIdentityProviderSession {
  subject: string;
  sessionToken: string;
  expiresAt: string;
  authTime: string;
}
export interface CustomerIdentityProviderVerifiedSession {
  subject: string;
  expiresAt: string;
  authTime?: string;
}
export interface CustomerIdentityProviderIdentity {
  subject: string;
  email?: string | null;
  displayName?: string | null;
  status: 'active' | 'suspended' | 'closed';
}
export interface CustomerIdentityProvider {
  authenticate(credentials: unknown, context: CustomerIdentityProviderRequestContext): Promise<CustomerIdentityProviderSession | null>;
  verifySession(sessionToken: string, context: CustomerIdentityProviderRequestContext): Promise<CustomerIdentityProviderVerifiedSession | null>;
  revokeSession(sessionToken: string, context: CustomerIdentityProviderRequestContext): Promise<boolean>;
  getIdentity(subject: string, context: CustomerIdentityProviderTenantContext): Promise<CustomerIdentityProviderIdentity | null>;
  updateProfile(subject: string, patch: { displayName?: string }, context: CustomerIdentityProviderTenantContext): Promise<CustomerIdentityProviderIdentity | null>;
  /** Optional. If implemented, must return exactly true when ready. */
  healthCheck?(context: CustomerIdentityProviderTenantContext): Promise<boolean>;
}

import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from 'node:crypto';

export interface MetaduskIdentityWebhookEvent {
  apiVersion: 'v1';
  eventId: string;
  type: 'verification.updated';
  occurredAt: string;
  correlationId: string;
  verification: {
    status: 'processing' | 'completed';
    outcome: 'pending' | 'approved' | 'rejected' | 'review_required' | 'inconclusive';
    checks: ReadonlyArray<{
      type: 'document' | 'liveness' | 'face_match' | 'manual_review';
      status: 'passed' | 'failed' | 'pending' | 'inconclusive';
    }>;
  };
}

/**
 * Verify a Metadusk Identity callback using the exact raw HTTP request body.
 * Call this before JSON parsing; the customer owns durable idempotency and replay handling.
 */
export function verifyMetaduskWebhookSignature(input: {
  secret: string;
  timestamp: string;
  signature: string;
  rawBody: Uint8Array;
  nowMs?: number;
  toleranceMs?: number;
}): boolean {
  try {
    if (typeof input.secret !== 'string' || Buffer.byteLength(input.secret) < 32 ||
        Buffer.byteLength(input.secret) > 256 ||
        typeof input.timestamp !== 'string' || input.timestamp.length > 64 ||
        !Number.isFinite(Date.parse(input.timestamp)) ||
        typeof input.signature !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(input.signature) ||
        !(input.rawBody instanceof Uint8Array) || input.rawBody.byteLength < 1 ||
        input.rawBody.byteLength > 64 * 1024) return false;
    const nowMs = input.nowMs ?? Date.now();
    const toleranceMs = input.toleranceMs ?? 5 * 60 * 1000;
    const timestampMs = Date.parse(input.timestamp);
    if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(toleranceMs) ||
        toleranceMs < 1_000 || toleranceMs > 15 * 60 * 1000 ||
        Math.abs(nowMs - timestampMs) > toleranceMs) return false;
    const received = Buffer.from(input.signature, 'base64');
    if (received.length !== 32 || received.toString('base64') !== input.signature) return false;
    const expected = createHmac('sha256', input.secret)
      .update(input.timestamp).update('.').update(input.rawBody).digest();
    return timingSafeEqual(expected, received);
  } catch {
    return false;
  }
}

export interface OidcAuthorizationStart { consent_required:boolean; consent_request_id?:string; redirect_url?:string; client?:{client_id:string;name:string}; scopes?:string[]; state:string; nonce:string; codeVerifier:string; }
export interface OidcTokenResponse { access_token:string; token_type:'Bearer'; expires_in:number; scope:string; id_token:string; }
export interface OidcUserInfo { sub:string; name?:string; email?:string; }
export interface OpenIdConfiguration { issuer:string; authorization_endpoint:string; token_endpoint:string; userinfo_endpoint:string; jwks_uri:string; response_types_supported:string[]; code_challenge_methods_supported:string[]; id_token_signing_alg_values_supported:string[]; }
export interface VerifiedIdToken { iss:string; sub:string; aud:string|string[]; azp?:string; exp:number; iat:number; nonce:string; auth_time:number; }

export interface ClientCredentialsToken { access_token: string; token_type: 'Bearer'; expires_in: number; scope: string; }
export interface FederatedAccessToken { access_token:string; issued_token_type:string; token_type:'Bearer'; expires_in:number; scope:string; }
export interface FederatedResource { id:string; ownerIdentityId:string; name:string; audience:string; clientIds:string[]; scopes:string[]; status:'active'|'revoked'; createdAt:string; updatedAt:string; }
export interface OAuthAuthorizationServerMetadata { issuer:string; token_endpoint:string; jwks_uri:string; revocation_endpoint:string; introspection_endpoint:string; grant_types_supported:string[]; token_endpoint_auth_methods_supported:string[]; }

export interface RegisteredApplication {
  id: string; clientId: string; ownerIdentityId: string; name: string;
  type: 'public' | 'confidential'; redirectUris: string[];
  status: 'active' | 'revoked'; createdAt: string; updatedAt: string;
}
export interface Organisation {
  id: string; name: string; status: 'active' | 'suspended'; createdAt: string; updatedAt: string;
}
export interface PermissionDecision {
  allowed: boolean; reason: string; permission: string; organisationId: string; policyVersion: string;
}
export interface OrganisationSessionSummary {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export type VerificationKind =
  | 'individual_identity' | 'government_id' | 'face_match' | 'liveness'
  | 'business_registry' | 'business_ownership'
  | 'age_verification' | 'address_verification' | 'phone_verification' | 'email_verification'
  | 'aml_screening' | 'sanctions_screening' | 'pep_screening' | 'fraud_risk_assessment'
  | 'transaction_monitoring' | 'travel_rule';
export type VerificationOutcome = 'verified' | 'not_verified' | 'inconclusive' | 'manual_review' | 'not_supported';
export type VerificationEvidenceType = 'government_id_front' | 'government_id_back' | 'selfie' | 'business_registration';
export type VerificationProductId = 'kyc' | 'kyb' | 'aml' | 'sanctions' | 'pep' | 'age-verification' | 'address-verification' | 'biometric' | 'fraud' | 'transaction-monitoring' | 'travel-rule' | 'phone-verification' | 'email-verification';
export type VerificationEvidenceMediaType = 'image/jpeg' | 'image/png' | 'application/pdf';

export interface VerificationEvidence {
  type: VerificationEvidenceType;
  mediaType: VerificationEvidenceMediaType;
  data: string;
}
export interface PassportChipDataGroup {
  number: number;
  /** Base64-encoded raw EF.DG file bytes read from the passport chip. */
  dataBase64: string;
}
export interface PassportChipBundle {
  standard: 'icao9303';
  readAt: string;
  /** Base64-encoded raw EF.SOD CMS object. */
  sodBase64: string;
  dataGroups: readonly PassportChipDataGroup[];
}
export interface TransactionVerificationContext {
  assetCode: string;
  assetType: 'fiat' | 'virtual_asset';
  amount: string;
  originCountry: string;
  destinationCountry: string;
  originatorReference: string;
  beneficiaryReference: string;
  network?: string;
  transactionHash?: string;
}
export interface CreateVerificationRequest {
  kind: VerificationKind;
  /** Customer-generated opaque attempt reference used for asynchronous callback correlation. */
  correlationId?: string;
  countryCode: string;
  subject: { reference: string; type: 'individual' | 'business' | 'transaction' };
  consent: { captured: true; capturedAt: string; noticeVersion: string };
  evidence: readonly VerificationEvidence[];
  transaction?: TransactionVerificationContext;
  /** Optional NFC chip capture; access-control secrets must never be included. */
  passportChip?: PassportChipBundle;
}
export type VerificationReasonCode =
  | 'DOCUMENT_VALID' | 'DOCUMENT_INVALID' | 'DOCUMENT_EXPIRED' | 'DOCUMENT_UNREADABLE'
  | 'IDENTITY_MATCH' | 'IDENTITY_MISMATCH' | 'FACE_MATCH' | 'FACE_MISMATCH'
  | 'LIVENESS_CONFIRMED' | 'LIVENESS_FAILED' | 'RECORD_FOUND' | 'RECORD_NOT_FOUND'
  | 'OWNERSHIP_CONFIRMED' | 'OWNERSHIP_MISMATCH' | 'INSUFFICIENT_EVIDENCE'
  | 'DATA_MISMATCH' | 'MANUAL_REVIEW_REQUIRED' | 'SOURCE_UNAVAILABLE' | 'CONSENT_REQUIRED'
  | 'AGE_THRESHOLD_MET' | 'AGE_THRESHOLD_NOT_MET' | 'AGE_THRESHOLD_UNDETERMINED'
  | 'ADDRESS_CONFIRMED' | 'ADDRESS_NOT_CONFIRMED'
  | 'PHONE_OWNERSHIP_CONFIRMED' | 'PHONE_OWNERSHIP_NOT_CONFIRMED'
  | 'EMAIL_OWNERSHIP_CONFIRMED' | 'EMAIL_OWNERSHIP_NOT_CONFIRMED'
  | 'SANCTIONS_MATCH_FOUND' | 'SANCTIONS_NO_MATCH' | 'PEP_MATCH_FOUND' | 'PEP_NO_MATCH'
  | 'AML_ALERT_FOUND' | 'AML_NO_ALERT' | 'FRAUD_SIGNAL_FOUND' | 'FRAUD_SIGNAL_NOT_FOUND'
  | 'SOURCE_DATA_MISMATCH' | 'SOURCE_DATA_STALE'
  | 'TRANSACTION_RISK_LOW' | 'TRANSACTION_RISK_ELEVATED' | 'TRANSACTION_RISK_HIGH'
  | 'TRAVEL_RULE_DATA_COMPLETE' | 'TRAVEL_RULE_DATA_INCOMPLETE'
  | 'BENEFICIARY_VASP_IDENTIFIED' | 'BENEFICIARY_VASP_UNAVAILABLE';
export interface VerificationCheck {
  check: VerificationKind;
  outcome: VerificationOutcome;
  reasonCodes: VerificationReasonCode[];
  checkedAt: string;
  source: { provider: 'metadusk-identity' };
}
export interface Verification {
  id: string;
  status: 'accepted' | 'processing' | 'completed' | 'failed';
  outcome?: VerificationOutcome;
  countryCode: string;
  policyVersion: string;
  createdAt: string;
  updatedAt: string;
  checks: VerificationCheck[];
}
export interface Product {
  id: string;
  name: string;
  description: string;
  versions: Array<{ version: string; status: string }>;
}

export interface ProductCapability {
  id: string;
  implementationStatus: 'partial' | 'contract_only';
  providerIntegrationStatus: 'not_configured';
  operationalStatus: 'disabled';
  supportedOperations: string[];
  supportedVerificationKinds: VerificationKind[];
  notes: string;
}
export interface VerificationProductScope {
  productId: VerificationProductId;
  requiredScope: string;
  verificationKinds: readonly VerificationKind[];
  evidenceRequired: boolean;
}
export interface MetaduskIdentityErrorBody {
  error?: { code?: string; message?: string; requestId?: string };
}
export interface LivenessResponse {
  status: 'ok';
  service: 'metadusk-identity';
  requestId: string;
}
export interface ServiceReadinessResponse {
  status: 'ready' | 'not_ready';
  checks: { productCatalogue: 'ok' | 'unavailable' };
  verificationRuntime: 'configured' | 'disabled';
  requestId: string;
}
export interface VerificationReadinessResponse {
  status: 'ready' | 'not_ready';
  checks: {
    runtime: 'configured' | 'disabled';
    approvedLiveRoutes: number;
    releasePolicy: 'blocked_no_persistence' | 'not_applicable';
  };
  requestId: string;
}
export interface ClientOptions {
  baseUrl: string;
  /** Return a short-lived JWT or customer-issued opaque session token; the SDK does not cache or persist it. */
  getAccessToken: () => string | Promise<string>;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export class MetaduskIdentityError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = 'MetaduskIdentityError';
    this.status = status;
    this.code = code;
    if (requestId !== undefined) this.requestId = requestId;
  }
}

const JWT_BEARER_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const CUSTOMER_SESSION_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{40,128}$/;

const MAX_RESPONSE_BYTES = 1024 * 1024;

async function resolveWithTimeout<T>(operation: () => T | Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Access-token provider timed out.')), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(operation), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error('Missing response body.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let bytes: Uint8Array | undefined;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('Response exceeds the permitted size.');
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return JSON.parse(text) as unknown;
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    bytes?.fill(0);
    reader.releaseLock();
  }
}

export class MetaduskIdentityClient {
  private readonly baseUrl: string;
  private readonly getAccessToken: ClientOptions['getAccessToken'];
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: ClientOptions) {
    let url: URL;
    try { url = new URL(options.baseUrl); } catch { throw new TypeError('A valid Metadusk Identity base URL is required.'); }
    if ((url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) ||
        url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new TypeError('The service URL must use HTTPS and must not contain credentials, query parameters or fragments.');
    }
    if (typeof options.getAccessToken !== 'function') throw new TypeError('A server-side access-token provider is required.');
    this.baseUrl = url.origin;
    this.getAccessToken = options.getAccessToken;
    this.fetcher = options.fetcher ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1_000 || this.timeoutMs > 60_000) {
      throw new TypeError('timeoutMs must be an integer between 1000 and 60000.');
    }
  }

  private async request<T>(path: string, init: RequestInit = {}, allowUnavailable = false): Promise<T> {
    let token: string;
    try {
      token = await resolveWithTimeout(() => this.getAccessToken(), this.timeoutMs);
    } catch {
      // Token-provider exceptions can contain secrets; never propagate them.
      throw new MetaduskIdentityError(0, 'token_provider_error', 'A server-side access token could not be obtained.');
    }
    if (typeof token !== 'string' || token.length > 16_384 ||
        !(JWT_BEARER_PATTERN.test(token) || CUSTOMER_SESSION_TOKEN_PATTERN.test(token))) {
      throw new TypeError('The access-token provider returned an invalid bearer token.');
    }
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    headers.set('accept', 'application/json');
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    let response: Response;
    try {
      response = await this.fetcher(new URL(path, this.baseUrl), {
        ...init,
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new MetaduskIdentityError(0, 'transport_error', 'The Metadusk Identity service could not be reached.');
    }
    let body: unknown;
    try { body = await readBoundedJson(response); }
    catch { throw new MetaduskIdentityError(response.status, 'invalid_response', 'The service returned an invalid or oversized response.'); }
    if (!response.ok && !(allowUnavailable && response.status === 503)) {
      const error = body as MetaduskIdentityErrorBody;
      throw new MetaduskIdentityError(
        response.status,
        error?.error?.code ?? 'request_failed',
        error?.error?.message ?? 'The Metadusk Identity request failed.',
        error?.error?.requestId,
      );
    }
    return body as T;
  }





  /** Liveness only: confirms the process is responding, not that verification is enabled. */
  async getLiveness(): Promise<LivenessResponse> {
    return this.request<LivenessResponse>('/health/live');
  }

  /** Service readiness may legitimately return 503 while the catalogue is unavailable. */
  async getReadiness(): Promise<ServiceReadinessResponse> {
    return this.request<ServiceReadinessResponse>('/health/ready', {}, true);
  }

  /** Verification readiness is informational; a not-ready result is returned, never bypassed. */
  async getVerificationReadiness(): Promise<VerificationReadinessResponse> {
    return this.request<VerificationReadinessResponse>('/health/verification-ready', {}, true);
  }

  async getCurrentIdentity(): Promise<{ identity: { id: string; email: string | null; displayName: string | null; status: 'active' | 'suspended' | 'closed' } }> {
    return this.request('/v1/identities/me');
  }

  async getOpenIdConfiguration():Promise<OpenIdConfiguration>{
    let response:Response;try{response=await this.fetcher(new URL('/.well-known/openid-configuration',this.baseUrl),{headers:{accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)})}catch{throw new MetaduskIdentityError(0,'transport_error','The OpenID Connect discovery endpoint could not be reached.')}
    if(!response.ok)throw new MetaduskIdentityError(response.status,'discovery_unavailable','OpenID Connect discovery metadata could not be retrieved.');
    try{return await readBoundedJson(response) as OpenIdConfiguration}catch{throw new MetaduskIdentityError(response.status,'invalid_response','OpenID Connect discovery metadata was invalid.')}
  }

  async verifyOpenIdIdToken(idToken:string,input:{clientId:string;expectedNonce:string}):Promise<VerifiedIdToken>{
    if(!JWT_BEARER_PATTERN.test(idToken)||!/^mdi_app_[a-f0-9]{32}$/.test(input.clientId)||typeof input.expectedNonce!=='string'||input.expectedNonce.length<16)throw new TypeError('Valid ID token verification parameters are required.');
    const parts=idToken.split('.');let header:{alg?:string;typ?:string;kid?:string},claims:VerifiedIdToken;
    try{header=JSON.parse(Buffer.from(parts[0]!,'base64url').toString('utf8'));claims=JSON.parse(Buffer.from(parts[1]!,'base64url').toString('utf8')) as VerifiedIdToken}catch{throw new MetaduskIdentityError(401,'invalid_id_token','The ID token is malformed.')}
    if(header.alg!=='EdDSA'||header.typ!=='JWT'||typeof header.kid!=='string')throw new MetaduskIdentityError(401,'invalid_id_token','The ID token signing header is invalid.');
    const [metadata,jwks]=await Promise.all([this.getOpenIdConfiguration(),this.getSigningKeys()]);
    const key=jwks.keys.find(k=>k.kid===header.kid&&k.alg==='EdDSA'&&k.use==='sig');
    if(!key)throw new MetaduskIdentityError(401,'unknown_signing_key','The ID token signing key is not trusted.');
    let valid=false;try{const publicKey=createPublicKey({key:key as any,format:'jwk'});valid=verifySignature(null,Buffer.from(parts[0]!+'.'+parts[1]!),publicKey,Buffer.from(parts[2]!,'base64url'))}catch{valid=false}
    const aud=Array.isArray(claims?.aud)?claims.aud:[claims?.aud],now=Math.floor(Date.now()/1000);
    const audienceValid=aud.length>0&&aud.every(value=>typeof value==='string'&&value.length>0)&&aud.includes(input.clientId)&&(aud.length===1?(claims.azp===undefined||claims.azp===input.clientId):claims.azp===input.clientId);
    if(!valid||claims.iss!==metadata.issuer||!audienceValid||typeof claims.sub!=='string'||!Number.isInteger(claims.exp)||claims.exp<=now||!Number.isInteger(claims.iat)||claims.iat>now+30||claims.nonce!==input.expectedNonce||!Number.isInteger(claims.auth_time))throw new MetaduskIdentityError(401,'invalid_id_token','The ID token signature or required claims are invalid.');
    return claims;
  }

  async beginOpenIdConnectAuthorization(input:{clientId:string;redirectUri:string;scope?:string[]}):Promise<OidcAuthorizationStart>{
    if(!/^mdi_app_[a-f0-9]{32}$/.test(input.clientId))throw new TypeError('Invalid application client ID.');
    const codeVerifier=randomBytes(32).toString('base64url'),state=randomBytes(24).toString('base64url'),nonce=randomBytes(24).toString('base64url'),codeChallenge=createHash('sha256').update(codeVerifier).digest('base64url');
    const result=await this.request<Omit<OidcAuthorizationStart,'state'|'nonce'|'codeVerifier'>>('/oauth2/authorize',{method:'POST',body:JSON.stringify({clientId:input.clientId,redirectUri:input.redirectUri,scope:(input.scope??['openid','profile','email']).join(' '),state,nonce,codeChallenge,codeChallengeMethod:'S256'})});
    return {...result,state,nonce,codeVerifier};
  }

  async completeOpenIdConnectConsent(consentRequestId:string,decision:'approve'|'deny'):Promise<{approved:boolean;redirect_url?:string}>{
    if(typeof consentRequestId!=='string'||consentRequestId.length<20)throw new TypeError('Invalid consent request ID.');
    return this.request('/oauth2/consent',{method:'POST',body:JSON.stringify({consentRequestId,decision})});
  }

  async revokeOpenIdConnectConsent(clientId:string):Promise<boolean>{
    if(!/^mdi_app_[a-f0-9]{32}$/.test(clientId))throw new TypeError('Invalid application client ID.');
    const result=await this.request<{revoked:boolean}>('/oauth2/consent/revoke',{method:'POST',body:JSON.stringify({clientId})});return result.revoked;
  }

  async exchangeOpenIdConnectCode(input:{clientId:string;redirectUri:string;code:string;codeVerifier:string;clientSecret?:string}):Promise<OidcTokenResponse>{
    if(!/^mdi_app_[a-f0-9]{32}$/.test(input.clientId)||!input.code||! /^[A-Za-z0-9_-]{43,128}$/.test(input.codeVerifier))throw new TypeError('Invalid authorization-code exchange parameters.');
    const body=new URLSearchParams({grant_type:'authorization_code',client_id:input.clientId,redirect_uri:input.redirectUri,code:input.code,code_verifier:input.codeVerifier});
    const headers:Record<string,string>={'content-type':'application/x-www-form-urlencoded',accept:'application/json'};
    if(input.clientSecret){headers.authorization='Basic '+Buffer.from(encodeURIComponent(input.clientId)+':'+encodeURIComponent(input.clientSecret)).toString('base64');body.delete('client_id')}
    let response:Response;
    try{response=await this.fetcher(new URL('/oauth2/token',this.baseUrl),{method:'POST',headers,body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)})}catch{throw new MetaduskIdentityError(0,'transport_error','The OpenID Connect token endpoint could not be reached.')}
    let payload:unknown;try{payload=await readBoundedJson(response)}catch{throw new MetaduskIdentityError(response.status,'invalid_response','The token endpoint returned an invalid response.')}
    if(!response.ok){const e=payload as {error?:string;error_description?:string};throw new MetaduskIdentityError(response.status,e.error??'token_exchange_failed',e.error_description??'The authorization code could not be exchanged.')}
    const result=payload as OidcTokenResponse;if(result.token_type!=='Bearer'||!JWT_BEARER_PATTERN.test(result.access_token)||!JWT_BEARER_PATTERN.test(result.id_token)||!Number.isInteger(result.expires_in))throw new MetaduskIdentityError(response.status,'invalid_response','The token endpoint returned invalid tokens.');return result;
  }

  async getOpenIdUserInfo(accessToken:string):Promise<OidcUserInfo>{
    if(!JWT_BEARER_PATTERN.test(accessToken))throw new TypeError('A valid bearer access token is required.');
    let response:Response;try{response=await this.fetcher(new URL('/oauth2/userinfo',this.baseUrl),{headers:{authorization:'Bearer '+accessToken,accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)})}catch{throw new MetaduskIdentityError(0,'transport_error','The OpenID Connect userinfo endpoint could not be reached.')}
    let payload:unknown;try{payload=await readBoundedJson(response)}catch{throw new MetaduskIdentityError(response.status,'invalid_response','The userinfo endpoint returned an invalid response.')}
    if(!response.ok){const e=payload as {error?:string};throw new MetaduskIdentityError(response.status,e.error??'userinfo_failed','The userinfo request failed.')}
    return payload as OidcUserInfo;
  }

  async getClientCredentialsToken(input: { clientId: string; clientSecret: string; scope?: string[]; audience?: string }): Promise<ClientCredentialsToken> {
    if (!/^mdi_app_[a-f0-9]{32}$/.test(input.clientId) || typeof input.clientSecret !== 'string' || input.clientSecret.length < 32) throw new TypeError('Valid confidential application credentials are required.');
    const body = new URLSearchParams({ grant_type: 'client_credentials' });
    if (input.scope?.length) body.set('scope', input.scope.join(' '));
    if (input.audience) body.set('audience', input.audience);
    let response: Response;
    try { response = await this.fetcher(new URL('/oauth2/token', this.baseUrl), { method:'POST', headers:{ authorization:'Basic '+btoa(encodeURIComponent(input.clientId)+':'+encodeURIComponent(input.clientSecret)), 'content-type':'application/x-www-form-urlencoded', accept:'application/json' }, body, cache:'no-store', redirect:'error', signal:AbortSignal.timeout(this.timeoutMs) }); }
    catch { throw new MetaduskIdentityError(0,'transport_error','The Metadusk Identity token endpoint could not be reached.'); }
    let payload: unknown;
    try { payload=await readBoundedJson(response); } catch { throw new MetaduskIdentityError(response.status,'invalid_response','The token endpoint returned an invalid response.'); }
    if(!response.ok){const e=payload as {error?:string;error_description?:string};throw new MetaduskIdentityError(response.status,e.error??'token_request_failed',e.error_description??'The token request failed.')}
    const result=payload as ClientCredentialsToken;
    if(result.token_type!=='Bearer'||typeof result.access_token!=='string'||!JWT_BEARER_PATTERN.test(result.access_token)||!Number.isInteger(result.expires_in)||result.expires_in<1)throw new MetaduskIdentityError(response.status,'invalid_response','The token endpoint returned an invalid access token.');
    return result;
  }

  async createFederationResource(input:{name:string;audience:string;clientIds:string[];scopes:string[]}):Promise<FederatedResource>{
    const result=await this.request<{resource:FederatedResource}>('/v1/federation/resources',{method:'POST',body:JSON.stringify(input)});return result.resource;
  }

  async listFederationResources():Promise<FederatedResource[]>{
    const result=await this.request<{resources:FederatedResource[]}>('/v1/federation/resources');return result.resources;
  }

  async revokeFederationResource(resourceId:string):Promise<void>{
    if(!/^mdi_res_[a-f0-9]{32}$/.test(resourceId))throw new TypeError('Invalid federation resource ID.');
    await this.request<void>('/v1/federation/resources/'+encodeURIComponent(resourceId),{method:'DELETE'});
  }

  async exchangeFederatedToken(input:{clientId:string;clientSecret:string;subjectToken:string;audience:string;scope?:string[]}):Promise<FederatedAccessToken>{
    if(!/^mdi_app_[a-f0-9]{32}$/.test(input.clientId)||typeof input.clientSecret!=='string'||input.clientSecret.length<32||!JWT_BEARER_PATTERN.test(input.subjectToken))throw new TypeError('Valid confidential client credentials and subject token are required.');
    const body=new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',subject_token:input.subjectToken,subject_token_type:'urn:ietf:params:oauth:token-type:access_token',requested_token_type:'urn:ietf:params:oauth:token-type:access_token',audience:input.audience});
    if(input.scope?.length)body.set('scope',input.scope.join(' '));
    let response:Response;try{response=await this.fetcher(new URL('/oauth2/token',this.baseUrl),{method:'POST',headers:{authorization:'Basic '+btoa(encodeURIComponent(input.clientId)+':'+encodeURIComponent(input.clientSecret)),'content-type':'application/x-www-form-urlencoded',accept:'application/json'},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)})}catch{throw new MetaduskIdentityError(0,'transport_error','The federation token endpoint could not be reached.')}
    let payload:unknown;try{payload=await readBoundedJson(response)}catch{throw new MetaduskIdentityError(response.status,'invalid_response','The federation token endpoint returned an invalid response.')}
    if(!response.ok){const e=payload as {error?:string;error_description?:string};throw new MetaduskIdentityError(response.status,e.error??'token_exchange_failed',e.error_description??'The federation token exchange failed.')}
    const result=payload as FederatedAccessToken;if(result.token_type!=='Bearer'||!JWT_BEARER_PATTERN.test(result.access_token)||!Number.isInteger(result.expires_in))throw new MetaduskIdentityError(response.status,'invalid_response','The federation endpoint returned an invalid token.');return result;
  }

  async getOAuthMetadata(): Promise<OAuthAuthorizationServerMetadata> {
    const response=await this.fetcher(new URL('/.well-known/oauth-authorization-server',this.baseUrl),{headers:{accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)});
    if(!response.ok)throw new MetaduskIdentityError(response.status,'metadata_unavailable','OAuth metadata could not be retrieved.');
    try{return await readBoundedJson(response) as OAuthAuthorizationServerMetadata}catch{throw new MetaduskIdentityError(response.status,'invalid_response','OAuth metadata was invalid.')}
  }

  async getSigningKeys(): Promise<{keys:Array<{kty:string;crv:string;x:string;use:string;alg:string;kid:string}>}> {
    const response=await this.fetcher(new URL('/oauth2/jwks',this.baseUrl),{headers:{accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)});
    if(!response.ok)throw new MetaduskIdentityError(response.status,'jwks_unavailable','Signing keys could not be retrieved.');
    try{return await readBoundedJson(response) as {keys:Array<{kty:string;crv:string;x:string;use:string;alg:string;kid:string}>}}catch{throw new MetaduskIdentityError(response.status,'invalid_response','The signing-key set was invalid.')}
  }

  async createApplication(input: { name: string; type: 'public' | 'confidential'; redirectUris: string[]; scopes?: string[] }): Promise<{ application: RegisteredApplication; clientSecret: string | null }> {
    const result = await this.request<{ application: RegisteredApplication; clientSecret: string | null }>('/v1/applications', { method: 'POST', body: JSON.stringify(input) });
    return result;
  }

  async listApplications(): Promise<RegisteredApplication[]> {
    const result = await this.request<{ applications: RegisteredApplication[] }>('/v1/applications');
    return result.applications;
  }

  async createOrganisation(name: string): Promise<Organisation> {
    const result = await this.request<{ organisation: Organisation }>('/v1/organisations', { method: 'POST', body: JSON.stringify({ name }) });
    return result.organisation;
  }

  async listOrganisations(): Promise<Organisation[]> {
    const result = await this.request<{ organisations: Organisation[] }>('/v1/organisations');
    return result.organisations;
  }

  async decidePermission(organisationId: string, permission: string): Promise<PermissionDecision> {
    if (!/^mdi_org_[a-f0-9]{32}$/.test(organisationId)) throw new TypeError('Invalid organisation ID.');
    const result = await this.request<{ decision: PermissionDecision }>('/v1/authorization/decisions', { method: 'POST', body: JSON.stringify({ organisationId, permission }) });
    return result.decision;
  }

  async listOrganisationMemberSessions(organisationId: string, identityId: string): Promise<OrganisationSessionSummary[]> {
    if (!/^mdi_org_[a-f0-9]{32}$/.test(organisationId) ||
        typeof identityId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(identityId)) {
      throw new TypeError('Valid organisation and identity IDs are required.');
    }
    const result = await this.request<{ sessions: OrganisationSessionSummary[] }>(
      '/v1/organisations/' + encodeURIComponent(organisationId) + '/security/members/' + encodeURIComponent(identityId) + '/sessions',
    );
    return result.sessions;
  }

  async revokeOrganisationMemberSession(organisationId: string, identityId: string, sessionId: string): Promise<boolean> {
    if (!/^mdi_org_[a-f0-9]{32}$/.test(organisationId) ||
        typeof identityId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(identityId) ||
        typeof sessionId !== 'string' || !/^[a-f0-9]{64}$/.test(sessionId)) {
      throw new TypeError('Valid organisation, identity and session IDs are required.');
    }
    const result = await this.request<{ revoked: boolean }>(
      '/v1/organisations/' + encodeURIComponent(organisationId) + '/security/members/' +
        encodeURIComponent(identityId) + '/sessions/' + encodeURIComponent(sessionId),
      { method: 'DELETE' },
    );
    return result.revoked;
  }

  async listProducts(): Promise<Product[]> {
    const result = await this.request<{ products: Product[] }>('/v1/products');
    return result.products;
  }

  async getProductCapabilities(productId: string): Promise<ProductCapability> {
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(productId)) throw new TypeError('Invalid product ID.');
    const result = await this.request<{ capability: ProductCapability }>(
      `/v1/products/${encodeURIComponent(productId)}/capabilities`,
    );
    return result.capability;
  }

  async getProductVersions(productId: string): Promise<Array<{ version: string; status: string }>> {
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(productId)) throw new TypeError('Invalid product ID.');
    const result = await this.request<{ versions: Array<{ version: string; status: string }> }>(
      `/v1/products/${encodeURIComponent(productId)}/versions`,
    );
    return result.versions;
  }

  async createVerification(productId: string, request: CreateVerificationRequest): Promise<Verification> {
    if (!/^[a-z][a-z0-9-]{1,63}$/.test(productId)) throw new TypeError('Invalid product ID.');
    const result = await this.request<{ verification: Verification }>(
      `/v1/products/${encodeURIComponent(productId)}/verifications`,
      { method: 'POST', body: JSON.stringify(request) },
    );
    return result.verification;
  }
}
