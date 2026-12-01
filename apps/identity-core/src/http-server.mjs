import { createServer } from 'node:http';
import { ALL_PERMISSIONS } from './permissions.mjs';
const MAX_BODY_BYTES=16*1024;
function send(res,status,body){const payload=JSON.stringify(body);res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-length':Buffer.byteLength(payload)});res.end(payload)}
async function readBody(req){if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']??'')){const e=new Error('A JSON request body is required.');e.status=415;throw e}const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY_BYTES){for(const p of chunks)p.fill(0);const e=new Error('Request body is too large.');e.status=413;throw e}chunks.push(Buffer.from(chunk))}if(!size){const e=new Error('Request body is required.');e.status=400;throw e}const body=Buffer.concat(chunks,size);try{const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value}catch{const e=new Error('Request body must be a valid JSON object.');e.status=400;throw e}finally{body.fill(0);for(const p of chunks)p.fill(0)}}
function bearer(req){const m=typeof req.headers.authorization==='string'?/^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(req.headers.authorization):null;return m?.[1]??null}
function cookieSession(req){const raw=req.headers.cookie??'';for(const part of raw.split(';')){const i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()==='mdi_session'){const value=part.slice(i+1).trim();return /^[A-Za-z0-9_-]{40,128}$/.test(value)?value:null}}return null}
function oauthBearer(req){const m=typeof req.headers.authorization==='string'?/^Bearer ([A-Za-z0-9._-]{40,16384})$/.exec(req.headers.authorization):null;return m?.[1]??null}
async function readForm(req){if((req.headers['content-type']??'').split(';')[0].trim().toLowerCase()!=='application/x-www-form-urlencoded'){const e=new Error('A form-encoded request body is required.');e.status=415;throw e}const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>8192){for(const p of chunks)p.fill(0);const e=new Error('Request body is too large.');e.status=413;throw e}chunks.push(Buffer.from(chunk))}const body=Buffer.concat(chunks,size);try{return new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(body))}catch{const e=new Error('Invalid form encoding.');e.status=400;throw e}finally{body.fill(0);for(const p of chunks)p.fill(0)}}
function basicClient(req){const h=req.headers.authorization;if(typeof h!=='string'||!h.startsWith('Basic '))return null;try{const raw=Buffer.from(h.slice(6),'base64').toString('utf8'),i=raw.indexOf(':');if(i<1)return null;return{clientId:decodeURIComponent(raw.slice(0,i)),clientSecret:decodeURIComponent(raw.slice(i+1))}}catch{return null}}
const denied=(res)=>send(res,403,{error:{code:'forbidden',message:'The identity does not have permission to perform this action.'}});
export function createIdentityHttpServer({identityService,authenticationService,applicationRegistry,organisationRegistry,organisationService,serviceIdentityRegistry,authorizationService,oauthServer,oidcServer}){
 if(!identityService||!authenticationService)throw new TypeError('Identity services are required.');
 const authorize=async(identityId,orgId,permission)=>Boolean(authorizationService&&(await authorizationService.decide({identityId,organisationId:orgId,permission})).allowed);
 return createServer(async(req,res)=>{
 const method=req.method??'GET',requestUrl=new URL(req.url??'/','http://localhost'),path=requestUrl.pathname;
 try{
  if(method==='GET'&&path==='/oauth2/jwks')return send(res,200,oauthServer.keys.jwks());
  if(method==='GET'&&path==='/.well-known/oauth-authorization-server')return send(res,200,oidcServer?{...oauthServer.metadata(),...oidcServer.metadata(),grant_types_supported:['authorization_code','client_credentials'],response_types_supported:['code'],code_challenge_methods_supported:['S256']}:oauthServer.metadata());
  if(method==='GET'&&path==='/.well-known/openid-configuration')return send(res,200,oidcServer.metadata());
  if((method==='GET'||method==='POST')&&path==='/oauth2/userinfo'){const access=oauthBearer(req);if(!access)return send(res,401,{error:{error:'invalid_token'}});return send(res,200,await oidcServer.userInfo(access))}
  if(method==='POST'&&['/oauth2/token','/oauth2/revoke','/oauth2/introspect'].includes(path)){
   const form=await readForm(req),credentials=basicClient(req);
   if(path==='/oauth2/token'){
    if(form.get('grant_type')==='authorization_code'){const clientId=credentials?.clientId??form.get('client_id');if(!clientId)return send(res,401,{error:{error:'invalid_client'}});return send(res,200,await oidcServer.exchangeCode({code:form.get('code')??'',clientId,clientSecret:credentials?.clientSecret,redirectUri:form.get('redirect_uri')??'',codeVerifier:form.get('code_verifier')??''}))}
    if(form.get('grant_type')!=='client_credentials')return send(res,400,{error:{error:'unsupported_grant_type'}});
    if(!credentials)return send(res,401,{error:{error:'invalid_client',error_description:'Confidential client authentication is required.'}});
    const authenticated=await applicationRegistry.authenticate(credentials.clientId,credentials.clientSecret);if(!authenticated)return send(res,401,{error:{error:'invalid_client',error_description:'Client authentication failed.'}});
    return send(res,200,await oauthServer.issueClientCredentials({clientId:credentials.clientId,clientSecret:credentials.clientSecret,scope:form.get('scope')??'',audience:form.get('audience')??undefined}));
   }
   const value=form.get('token')??'';
   if(path==='/oauth2/revoke'){
    const clientId=credentials?.clientId??form.get('client_id');if(!clientId)return send(res,401,{error:{error:'invalid_client'}});
    const app=await applicationRegistry.find(clientId);if(!app||app.status!=='active')return send(res,401,{error:{error:'invalid_client'}});
    if(app.type==='confidential'&&!await applicationRegistry.authenticate(clientId,credentials?.clientSecret))return send(res,401,{error:{error:'invalid_client'}});
    if(app.type==='public'&&credentials)return send(res,401,{error:{error:'invalid_client'}});
    if(oidcServer)oidcServer.revoke(value,clientId);if(app.type==='confidential')oauthServer.revoke(value,clientId);return send(res,200,{});
   }
   if(!credentials)return send(res,401,{error:{error:'invalid_client',error_description:'Confidential client authentication is required.'}});
   const authenticated=await applicationRegistry.authenticate(credentials.clientId,credentials.clientSecret);if(!authenticated)return send(res,401,{error:{error:'invalid_client',error_description:'Client authentication failed.'}});
   return send(res,200,oauthServer.introspect(value,credentials.clientId));
  }
  if(method==='GET'&&path==='/oauth2/authorize'){
   if(requestUrl.searchParams.get('response_type')!=='code')return send(res,400,{error:{error:'unsupported_response_type'}});
   const session=cookieSession(req);if(!session)return send(res,401,{error:{code:'login_required',message:'An authenticated identity session is required.'}});
   const auth=await authenticationService.authenticate(session);if(!auth)return send(res,401,{error:{code:'login_required',message:'The identity session is invalid or expired.'}});
   const result=await oidcServer.beginAuthorization({identityId:auth.identity.id,authTime:auth.authTime,clientId:requestUrl.searchParams.get('client_id'),redirectUri:requestUrl.searchParams.get('redirect_uri'),scope:requestUrl.searchParams.get('scope')??'openid',state:requestUrl.searchParams.get('state'),nonce:requestUrl.searchParams.get('nonce'),codeChallenge:requestUrl.searchParams.get('code_challenge'),codeChallengeMethod:requestUrl.searchParams.get('code_challenge_method')});
   if(result.redirect_url){res.writeHead(302,{location:result.redirect_url,'cache-control':'no-store','referrer-policy':'no-referrer'});res.end();return}
   return send(res,200,result);
  }
  if(method==='POST'&&path==='/oauth2/authorize'){const session=bearer(req);if(!session)return send(res,401,{error:{code:'unauthorized',message:'A signed-in identity session is required.'}});const auth=await authenticationService.authenticate(session);if(!auth)return send(res,401,{error:{code:'unauthorized',message:'The identity session is invalid or expired.'}});return send(res,200,await oidcServer.beginAuthorization({identityId:auth.identity.id,authTime:auth.authTime,...await readBody(req)}))}
  if(method==='POST'&&path==='/oauth2/consent'){const session=bearer(req);if(!session)return send(res,401,{error:{code:'unauthorized',message:'A signed-in identity session is required.'}});const auth=await authenticationService.authenticate(session);if(!auth)return send(res,401,{error:{code:'unauthorized',message:'The identity session is invalid or expired.'}});return send(res,200,await oidcServer.completeConsent({identityId:auth.identity.id,...await readBody(req)}))}
  if(method==='POST'&&path==='/oauth2/consent/revoke'){const session=bearer(req);if(!session)return send(res,401,{error:{code:'unauthorized',message:'A signed-in identity session is required.'}});const auth=await authenticationService.authenticate(session);if(!auth)return send(res,401,{error:{code:'unauthorized',message:'The identity session is invalid or expired.'}});const body=await readBody(req);return send(res,200,{revoked:oidcServer.revokeConsent(auth.identity.id,body.clientId)})}
  if(method==='GET'&&path==='/health/live')return send(res,200,{status:'ok',service:'metadusk-identity-core'});
  if(method==='POST'&&path==='/v1/identities')return send(res,201,{identity:await identityService.register(await readBody(req))});
  if(method==='POST'&&path==='/v1/sessions'){const s=await authenticationService.login(await readBody(req));res.setHeader('set-cookie','mdi_session='+s.token+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=3600');return send(res,201,{session:{token:s.token,expiresAt:s.expiresAt},identity:s.identity})}
  const token=bearer(req);if(!token)return send(res,401,{error:{code:'unauthorized',message:'A valid bearer session is required.'}});
  if(method==='DELETE'&&path==='/v1/sessions/current'){authenticationService.logout(token);res.setHeader('set-cookie','mdi_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');return send(res,204,{})}
  const auth=await authenticationService.authenticate(token);if(!auth)return send(res,401,{error:{code:'unauthorized',message:'The session is invalid or expired.'}});
  const actor=auth.identity.id;
  if(method==='GET'&&path==='/v1/identities/me')return send(res,200,{identity:auth.identity});
  if(method==='PATCH'&&path==='/v1/identities/me'){const b=await readBody(req);if(Object.keys(b).some(k=>k!=='displayName'))return send(res,400,{error:{code:'invalid_profile',message:'Only displayName can be updated.'}});return send(res,200,{identity:await identityService.updateProfile(actor,b)})}
  if(method==='GET'&&path==='/v1/authorization/catalogue')return send(res,200,authorizationService.catalogue());
  if(method==='POST'&&path==='/v1/authorization/decisions'){const b=await readBody(req);if(b.subjectIdentityId&&b.subjectIdentityId!==actor)return denied(res);const decision=await authorizationService.decide({identityId:actor,organisationId:b.organisationId,permission:b.permission});return send(res,200,{decision})}
  if(method==='POST'&&path==='/v1/applications'){const b=await readBody(req);const created=await applicationRegistry.create({ownerIdentityId:actor,name:b.name,type:b.type,redirectUris:b.redirectUris,scopes:b.scopes??[]});return send(res,201,created)}
  if(method==='GET'&&path==='/v1/applications')return send(res,200,{applications:await applicationRegistry.list(actor)});
  let m=/^\/v1\/applications\/([^/]+)\/secret\/rotate$/.exec(path);if(m&&method==='POST'){const result=await applicationRegistry.rotate(m[1],actor);return result?send(res,200,result):send(res,404,{error:{code:'application_not_found',message:'Application not found.'}})}
  m=/^\/v1\/applications\/([^/]+)$/.exec(path);if(m&&method==='DELETE')return await applicationRegistry.revoke(m[1],actor)?send(res,204,{}):send(res,404,{error:{code:'application_not_found',message:'Application not found.'}});
  if(method==='POST'&&path==='/v1/organisations'){const b=await readBody(req);return send(res,201,{organisation:await organisationService.create({name:b.name,ownerIdentityId:actor})})}
  if(method==='GET'&&path==='/v1/organisations')return send(res,200,{organisations:await organisationService.list(actor)});
  m=/^\/v1\/organisations\/([^/]+)\/members$/.exec(path);
  if(m&&method==='GET'){if(!await authorize(actor,m[1],'members:manage'))return denied(res);return send(res,200,{members:await organisationService.members(m[1])})}
  if(m&&method==='POST'){if(!await authorize(actor,m[1],'members:manage'))return denied(res);const b=await readBody(req);const member=await organisationService.addMember(m[1],b.identityId,b.role);return member?send(res,201,{membership:member}):send(res,404,{error:{code:'organisation_not_found',message:'Organisation not found.'}})}
  m=/^\/v1\/organisations\/([^/]+)\/members\/([^/]+)$/.exec(path);
  if(m&&method==='PATCH'){if(!await authorize(actor,m[1],'members:manage'))return denied(res);const b=await readBody(req);const member=await organisationService.updateRole(m[1],m[2],b.role);return member?send(res,200,{membership:member}):send(res,404,{error:{code:'membership_not_found',message:'Membership not found.'}})}
  if(m&&method==='DELETE'){if(!await authorize(actor,m[1],'members:manage'))return denied(res);return await organisationService.removeMember(m[1],m[2])?send(res,204,{}):send(res,404,{error:{code:'membership_not_found',message:'Membership not found.'}})}
  m=/^\/v1\/organisations\/([^/]+)\/service-identities$/.exec(path);
  if(m&&method==='POST'){if(!await authorize(actor,m[1],'service-identities:manage'))return denied(res);const b=await readBody(req);if(!Array.isArray(b.scopes)||b.scopes.some(s=>!ALL_PERMISSIONS.includes(s)))return send(res,400,{error:{code:'invalid_service_scopes',message:'Service scopes must be selected from the permission catalogue.'}});return send(res,201,await serviceIdentityRegistry.create({organisationId:m[1],name:b.name,scopes:b.scopes}))}
  m=/^\/v1\/organisations\/([^/]+)\/service-identities\/([^/]+)\/secret\/rotate$/.exec(path);
  if(m&&method==='POST'){if(!await authorize(actor,m[1],'service-identities:manage'))return denied(res);const v=await serviceIdentityRegistry.rotate(m[2],m[1]);return v?send(res,200,v):send(res,404,{error:{code:'service_identity_not_found',message:'Service identity not found.'}})}
  m=/^\/v1\/organisations\/([^/]+)\/service-identities\/([^/]+)$/.exec(path);
  if(m&&method==='DELETE'){if(!await authorize(actor,m[1],'service-identities:manage'))return denied(res);return await serviceIdentityRegistry.revoke(m[2],m[1])?send(res,204,{}):send(res,404,{error:{code:'service_identity_not_found',message:'Service identity not found.'}})}
  return send(res,404,{error:{code:'not_found',message:'The requested endpoint does not exist.'}});
 }catch(error){const code=error?.code??'request_failed';if(path.startsWith('/oauth2/')||path==='/.well-known/openid-configuration'){const status=error?.status??({INVALID_CLIENT:401,UNAUTHORIZED_CLIENT:400,INVALID_SCOPE:400,INVALID_AUDIENCE:400,INVALID_REDIRECT_URI:400,INVALID_STATE:400,INVALID_NONCE:400,INVALID_PKCE:400,INVALID_GRANT:400,INVALID_IDENTITY:401,INVALID_CONSENT:400,INVALID_TOKEN:401}[code]??500);return send(res,status,{error:status>=500?'server_error':code.toLowerCase(),error_description:status>=500?'The token request could not be completed.':error.message})}const status=error?.status??({IDENTITY_EXISTS:409,INVALID_EMAIL:400,INVALID_DISPLAY_NAME:400,INVALID_PASSWORD:400,INVALID_CREDENTIALS:401,INVALID_STATUS:400,INVALID_APPLICATION_NAME:400,INVALID_APPLICATION_TYPE:400,INVALID_REDIRECT_URIS:400,INVALID_APPLICATION_SCOPES:400,INVALID_ORGANISATION_NAME:400,INVALID_MEMBER_ROLE:400,INVALID_SERVICE_IDENTITY_NAME:400,INVALID_SERVICE_SCOPES:400,INVALID_ORGANISATION_ID:400,MEMBERSHIP_EXISTS:409,OWNER_ROLE_PROTECTED:409,IDENTITY_NOT_FOUND:404}[code]??500);return send(res,status,{error:{code:status>=500?'internal_error':code.toLowerCase(),message:status>=500?'The request could not be completed.':error.message}})}
 });
}
