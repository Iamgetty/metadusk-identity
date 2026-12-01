const ROLES=new Set(['admin','member','developer']);
export class OrganisationService{
 constructor(registry,identityService){this.registry=registry;this.identities=identityService}
 async create({name,ownerIdentityId}){const i=await this.identities.getById(ownerIdentityId);if(!i||i.status!=='active')throw Object.assign(new Error('Active owner identity required.'),{code:'IDENTITY_NOT_FOUND'});return this.registry.create({name,ownerIdentityId})}
 list(id){return this.registry.listForIdentity(id)}
 members(id){return this.registry.members(id)}
 async addMember(org,id,role){if(!ROLES.has(role))throw Object.assign(new Error('Role must be admin, developer or member.'),{code:'INVALID_MEMBER_ROLE'});const i=await this.identities.getById(id);if(!i||i.status!=='active')throw Object.assign(new Error('Active identity required.'),{code:'IDENTITY_NOT_FOUND'});return this.registry.addMember(org,id,role)}
 async updateRole(org,id,role){if(!ROLES.has(role))throw Object.assign(new Error('Role must be admin, developer or member.'),{code:'INVALID_MEMBER_ROLE'});return this.registry.updateRole(org,id,role)}
 removeMember(org,id){return this.registry.removeMember(org,id)}
}
