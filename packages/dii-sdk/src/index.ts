export interface DiiClientOptions {
  baseUrl: string;
  getAccessToken: () => string | Promise<string>;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}
export interface DiiIdentity {
  id: string;
  email: string | null;
  displayName: string | null;
  status: 'active' | 'suspended' | 'closed';
}
export interface DiiApplication {
  id: string; clientId: string; name: string; type: 'public' | 'confidential';
  redirectUris: string[]; status: 'active' | 'revoked'; createdAt: string; updatedAt: string;
}
export interface DiiOrganisation {
  id: string; name: string; status: 'active' | 'suspended'; createdAt: string; updatedAt: string;
}
export interface DiiPermissionDecision {
  allowed: boolean; reason: string; permission: string; organisationId: string; policyVersion: string;
}
export class DiiSdkError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message); this.name = 'DiiSdkError';
  }
}
const TOKEN = /^[A-Za-z0-9._~-]{40,128}$/;
const ORG = /^mdi_org_[a-f0-9]{32}$/;
const MAX = 1024 * 1024;

async function withinTimeout<T>(operation: () => T | Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out')), timeoutMs); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error('Missing response body');
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX) { await reader.cancel().catch(() => undefined); throw new Error('Response too large'); }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown; }
    finally { bytes.fill(0); }
  } finally { for (const chunk of chunks) chunk.fill(0); reader.releaseLock(); }
}

export class DiiClient {
  private readonly origin: string; private readonly token: DiiClientOptions['getAccessToken'];
  private readonly fetcher: typeof fetch; private readonly timeout: number;
  constructor(options: DiiClientOptions) {
    let url: URL; try { url = new URL(options.baseUrl); } catch { throw new TypeError('A valid DII URL is required.'); }
    if ((url.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(url.hostname)) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new TypeError('DII URL must be HTTPS without credentials, path, query or fragment.');
    if (typeof options.getAccessToken !== 'function') throw new TypeError('A server-side token provider is required.');
    this.origin = url.origin; this.token = options.getAccessToken; this.fetcher = options.fetcher ?? fetch; this.timeout = options.timeoutMs ?? 15000;
    if (!Number.isInteger(this.timeout) || this.timeout < 1000 || this.timeout > 60000) throw new TypeError('timeoutMs must be 1000–60000.');
  }
  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    let token: string; try { token = await withinTimeout(this.token, this.timeout); }
    catch { throw new DiiSdkError(0, 'token_provider_error', 'A DII access token could not be obtained.'); }
    if (typeof token !== 'string' || !TOKEN.test(token) || token.length > 16384) throw new TypeError('The token provider returned an invalid DII session token.');
    let response: Response;
    try { response = await this.fetcher(new URL(path, this.origin), { method, headers: { authorization: 'Bearer '+token, accept:'application/json', ...(body === undefined ? {} : {'content-type':'application/json'}) }, ...(body === undefined ? {} : {body:JSON.stringify(body)}), cache:'no-store', redirect:'error', signal:AbortSignal.timeout(this.timeout) }); }
    catch { throw new DiiSdkError(0,'transport_error','The DII service could not be reached.'); }
    let payload: unknown; try { payload = await boundedJson(response); } catch { throw new DiiSdkError(response.status,'invalid_response','DII returned an invalid or oversized response.'); }
    if (!response.ok) { const e = payload as {error?:{code?:string;message?:string}}; throw new DiiSdkError(response.status,e?.error?.code ?? 'request_failed',e?.error?.message ?? 'DII request failed.'); }
    return payload as T;
  }
  async getCurrentIdentity(): Promise<{identity:DiiIdentity}> { return this.request('/v1/identities/me'); }
  async createApplication(input:{name:string;type:'public'|'confidential';redirectUris:string[];scopes?:string[]}):Promise<{application:DiiApplication;clientSecret:string|null}> {
    if (!input.name.trim() || !Array.isArray(input.redirectUris)) throw new TypeError('Application name and redirect URI list are required.');
    return this.request('/v1/applications','POST',input);
  }
  async listApplications():Promise<DiiApplication[]> { return (await this.request<{applications:DiiApplication[]}>('/v1/applications')).applications; }
  async createOrganisation(name:string):Promise<DiiOrganisation> { if(typeof name!=='string'||!name.trim()) throw new TypeError('Organisation name is required.'); return (await this.request<{organisation:DiiOrganisation}>('/v1/organisations','POST',{name})).organisation; }
  async listOrganisations():Promise<DiiOrganisation[]> { return (await this.request<{organisations:DiiOrganisation[]}>('/v1/organisations')).organisations; }
  async decidePermission(organisationId:string,permission:string):Promise<DiiPermissionDecision> {
    if(!ORG.test(organisationId)||typeof permission!=='string'||!permission.trim()) throw new TypeError('Valid organisation ID and permission are required.');
    return (await this.request<{decision:DiiPermissionDecision}>('/v1/authorization/decisions','POST',{organisationId,permission})).decision;
  }
}
