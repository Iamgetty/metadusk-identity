
export interface ClientCredentialsToken { access_token: string; token_type: 'Bearer'; expires_in: number; scope: string; }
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

export type VerificationKind =
  | 'individual_identity' | 'government_id' | 'face_match' | 'liveness'
  | 'business_registry' | 'business_ownership';
export type VerificationOutcome = 'verified' | 'not_verified' | 'inconclusive' | 'manual_review' | 'not_supported';
export type VerificationEvidenceType = 'government_id_front' | 'government_id_back' | 'selfie' | 'business_registration';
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
export interface CreateVerificationRequest {
  kind: VerificationKind;
  countryCode: string;
  subject: { reference: string; type: 'individual' | 'business' };
  consent: { captured: true; capturedAt: string; noticeVersion: string };
  evidence: readonly VerificationEvidence[];
  /** Optional NFC chip capture; access-control secrets must never be included. */
  passportChip?: PassportChipBundle;
}
export interface VerificationCheck {
  check: VerificationKind;
  outcome: VerificationOutcome;
  reasonCodes: string[];
  checkedAt: string;
  source: { provider: string };
}
export interface Verification {
  id: string;
  status: 'completed';
  outcome: VerificationOutcome;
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
export interface MetaduskIdentityErrorBody {
  error?: { code?: string; message?: string; requestId?: string };
}
export interface ClientOptions {
  baseUrl: string;
  /** Return a short-lived signed bearer token; the SDK does not cache or persist it. */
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

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let token: string;
    try {
      token = await resolveWithTimeout(() => this.getAccessToken(), this.timeoutMs);
    } catch {
      // Token-provider exceptions can contain secrets; never propagate them.
      throw new MetaduskIdentityError(0, 'token_provider_error', 'A server-side access token could not be obtained.');
    }
    if (typeof token !== 'string' || token.length < 32 || token.length > 16_384 || !JWT_BEARER_PATTERN.test(token)) {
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
    if (!response.ok) {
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

  async listProducts(): Promise<Product[]> {
    const result = await this.request<{ products: Product[] }>('/v1/products');
    return result.products;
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
