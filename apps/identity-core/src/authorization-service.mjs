import{ALL_PERMISSIONS,isPermission,ROLE_PERMISSIONS}from'./permissions.mjs';
export class AuthorizationService{
 constructor({organisationRegistry,serviceIdentityRegistry}){this.orgs=organisationRegistry;this.services=serviceIdentityRegistry}
 async decide({identityId,serviceIdentityId,organisationId,permission}){if(!isPermission(permission))return{allowed:false,reason:'unknown_permission',permission,policyVersion:'1'};
 const organisation=await this.orgs.find(organisationId);if(!organisation||organisation.status!=='active')return{allowed:false,reason:'organisation_inactive',permission,organisationId,policyVersion:'1'};
 if(serviceIdentityId){const s=await this.services.find(serviceIdentityId),allowed=Boolean(s&&s.status==='active'&&s.organisationId===organisationId&&s.scopes.includes(permission));return{allowed,reason:allowed?'service_scope_granted':'service_scope_missing',permission,organisationId,subjectType:'service',policyVersion:'1'}}
 const m=await this.orgs.membership(organisationId,identityId),allowed=Boolean(m&&m.status==='active'&&ROLE_PERMISSIONS[m.role]?.includes(permission));return{allowed,reason:allowed?'role_permission_granted':'role_permission_missing',permission,organisationId,subjectType:'identity',role:m?.role??null,policyVersion:'1'}}
 catalogue(){return{permissions:ALL_PERMISSIONS,roles:Object.fromEntries(Object.entries(ROLE_PERMISSIONS).map(([k,v])=>[k,[...v]])),policyVersion:'1'}}
}
