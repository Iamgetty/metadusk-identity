import{randomBytes}from'node:crypto';
const fail=(m,c)=>Object.assign(new Error(m),{code:c});
export class InMemoryOrganisationRegistry{
 #orgs=new Map();
 async create({name,ownerIdentityId}){if(typeof name!=='string'||name.trim().length<2||name.trim().length>120)throw fail('Organisation name must contain 2 to 120 characters.','INVALID_ORGANISATION_NAME');const now=new Date().toISOString(),o={id:'mdi_org_'+randomBytes(16).toString('hex'),name:name.trim(),status:'active',createdAt:now,updatedAt:now,members:new Map([[ownerIdentityId,{identityId:ownerIdentityId,role:'owner',status:'active',joinedAt:now}]])};this.#orgs.set(o.id,o);return this.#public(o)}
 #public(o){const{members,...safe}=o;return structuredClone(safe)}
 async find(id){const o=this.#orgs.get(id);return o?this.#public(o):null}
 async listForIdentity(id){return[...this.#orgs.values()].filter(o=>o.members.get(id)?.status==='active').map(o=>this.#public(o))}
 async membership(org,id){const m=this.#orgs.get(org)?.members.get(id);return m?structuredClone(m):null}
 async members(org){const o=this.#orgs.get(org);return o?[...o.members.values()].map(m=>structuredClone(m)):null}
 async addMember(org,id,role){const o=this.#orgs.get(org);if(!o)return null;if(o.members.has(id))throw fail('Identity is already a member.','MEMBERSHIP_EXISTS');const m={identityId:id,role,status:'active',joinedAt:new Date().toISOString()};o.members.set(id,m);o.updatedAt=new Date().toISOString();return structuredClone(m)}
 async updateRole(org,id,role){const m=this.#orgs.get(org)?.members.get(id);if(!m)return null;if(m.role==='owner')throw fail('Owner role cannot be reassigned here.','OWNER_ROLE_PROTECTED');m.role=role;return structuredClone(m)}
 async removeMember(org,id){const o=this.#orgs.get(org),m=o?.members.get(id);if(!m)return false;if(m.role==='owner')throw fail('Organisation owner cannot be removed.','OWNER_ROLE_PROTECTED');return o.members.delete(id)}
}
