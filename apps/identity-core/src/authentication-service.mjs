import { verifyPassword } from './passwords.mjs';
import { normalizeEmail } from './identity-service.mjs';
export class AuthenticationService {
 constructor({identityRepository,identityService,sessions,accountSecurityService,accountDeletionService}){if(!identityRepository||!identityService||!sessions)throw new TypeError('Authentication dependencies are required.');this.identityRepository=identityRepository;this.identityService=identityService;this.sessions=sessions;this.accountSecurityService=accountSecurityService;this.accountDeletionService=accountDeletionService}
 async login({email,password}){const normalized=typeof email==='string'?email.trim().toLowerCase():'';const record=await this.identityRepository.findByEmail(normalized);if(!record){await verifyPassword(typeof password==='string'?password:'','scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');throw Object.assign(new Error('Email or password is incorrect.'),{code:'INVALID_CREDENTIALS'})}const valid=await verifyPassword(password,record.passwordHash);if(!valid||record.status!=='active')throw Object.assign(new Error('Email or password is incorrect.'),{code:'INVALID_CREDENTIALS'});if(this.accountSecurityService&&await this.accountSecurityService.isMfaEnabled(record.id))return this.accountSecurityService.createMfaLoginChallenge(record.id);const session=await this.sessions.create(record.id);return{identity:await this.identityService.getById(record.id),...session}}
 async cancelPendingDeletion({email,password,mfaCode,mfaResponse,mfaMethod='totp',requestId=null}){
  if(!this.accountDeletionService||!this.accountSecurityService||typeof this.accountSecurityService.verifyCurrentMfa!=='function')
   throw Object.assign(new Error('Account deletion recovery is unavailable.'),{code:'CAPABILITY_NOT_CONFIGURED',status:501});
  const normalized=normalizeEmail(email);
  const record=normalized?await this.identityRepository.findByEmail(normalized):null;
  if(!record||record.status!=='pending_deletion'){
   await verifyPassword(typeof password==='string'?password:'','scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
   throw Object.assign(new Error('The account recovery details are invalid.'),{code:'INVALID_DELETION_RECOVERY',status:401});
  }
  if(typeof password!=='string'||password.length>128||!await verifyPassword(password,record.passwordHash))
   throw Object.assign(new Error('The account recovery details are invalid.'),{code:'INVALID_DELETION_RECOVERY',status:401});
  const mfa=await this.accountSecurityService.verifyCurrentMfa(record.id,mfaResponse??mfaCode,{allowPendingDeletion:true,method:mfaMethod});
  if(!mfa?.verified)
   throw Object.assign(new Error('The account recovery details are invalid.'),{code:'INVALID_DELETION_RECOVERY',status:401});
  const cancelled=await this.accountDeletionService.cancel(record.id,{requestId});
  if(!cancelled.cancelled)
   throw Object.assign(new Error('The account recovery details are invalid.'),{code:'INVALID_DELETION_RECOVERY',status:401});
  const session=await this.sessions.create(record.id);
  return{identity:await this.identityService.getById(record.id),...session};
 }
 async authenticate(token){const session=await this.sessions.get(token);if(!session)return null;const identity=await this.identityService.getById(session.identityId);if(!identity||identity.status!=='active'){await this.sessions.revoke(token);return null}return{identity,authTime:session.authTime,expiresAt:session.expiresAt}}
 async logout(token){return this.sessions.revoke(token)}
 async completeMfaLogin(input,code){const challengeToken=typeof input==='string'?input:input?.challengeToken;const proof=typeof input==='string'?code:(input?.response??input?.code);const method=typeof input==='string'?'totp':(input?.method??'totp');const requestContext=typeof input==='string'?{}:(code??{});if(!this.accountSecurityService)throw Object.assign(new Error('MFA is not configured.'),{code:'CAPABILITY_NOT_CONFIGURED',status:501});const result=await this.accountSecurityService.completeMfaLogin(challengeToken,proof,method,requestContext);if(!result)return null;const identity=await this.identityService.getById(result.identity.id);if(!identity||identity.status!=='active'){if(typeof result.token==='string')try{await this.sessions.revoke(result.token)}catch{}return null}return{...result,identity}}
}
