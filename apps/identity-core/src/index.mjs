import { InMemoryIdentityRepository } from './identity-repository.mjs';
import { IdentityService } from './identity-service.mjs';
import { InMemorySessionService } from './session-service.mjs';
import { AuthenticationService } from './authentication-service.mjs';
import { InMemoryApplicationRegistry } from './application-registry.mjs';
import { InMemoryOrganisationRegistry } from './organisation-registry.mjs';
import { OrganisationService } from './organisation-service.mjs';
import { InMemoryServiceIdentityRegistry } from './service-identity-registry.mjs';
import { AuthorizationService } from './authorization-service.mjs';
import { createIdentityHttpServer } from './http-server.mjs';
import { Ed25519SigningKeyStore } from './oauth-signing-keys.mjs';
import { OAuthAuthorizationServer } from './oauth-server.mjs';
import { OpenIdConnectServer } from './oidc-server.mjs';
import { InMemoryFederationRegistry, ProductFederationService } from './product-federation.mjs';
import { createPostgresPool, createPostgresPersistence } from './postgres-persistence.mjs';
import { migrate } from './migrations.mjs';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Production startup remains gated until an approved durable signing-key provider and production release controls are configured.');
  }

  const mode=process.env.IDENTITY_PERSISTENCE??'memory';
  if(!['memory','postgres'].includes(mode))throw new Error('IDENTITY_PERSISTENCE must be memory or postgres.');

  let pool=null,persistence=null;
  if(mode==='postgres') {
    if(process.env.IDENTITY_AUTO_MIGRATE!=='true')throw new Error('PostgreSQL development mode requires explicit IDENTITY_AUTO_MIGRATE=true; migrations are never run implicitly.');
    pool=await createPostgresPool();
    await migrate(pool);
    persistence=createPostgresPersistence(pool);
  }

  const identityRepository=persistence?.identityRepository??new InMemoryIdentityRepository();
  const identityService=new IdentityService(identityRepository);
  const sessions=persistence?.sessions??new InMemorySessionService();
  const authenticationService=new AuthenticationService({identityRepository,identityService,sessions});
  const applicationRegistry=persistence?.applicationRegistry??new InMemoryApplicationRegistry();
  const organisationRegistry=persistence?.organisationRegistry??new InMemoryOrganisationRegistry();
  const organisationService=new OrganisationService(organisationRegistry,identityService);
  const serviceIdentityRegistry=persistence?.serviceIdentityRegistry??new InMemoryServiceIdentityRegistry();
  const authorizationService=new AuthorizationService({organisationRegistry,serviceIdentityRegistry});
  const signingKeys=new Ed25519SigningKeyStore();
  const issuer=process.env.IDENTITY_ISSUER??'http://localhost:8788';
  const audiences=(process.env.IDENTITY_TOKEN_AUDIENCES??'metadusk-platform').split(',').map(value=>value.trim()).filter(Boolean);
  const oauthServer=new OAuthAuthorizationServer({applicationRegistry,signingKeys,issuer,audiences,revocationStore:persistence?.revocationStore});
  const oidcServer=new OpenIdConnectServer({applicationRegistry,identityService,signingKeys,issuer,stateStore:persistence?.oauthStateStore});
  const federationRegistry=persistence?.federationRegistry??new InMemoryFederationRegistry();
  const federationService=new ProductFederationService({
    registry:federationRegistry,applications:applicationRegistry,identities:identityService,
    oidcServer,signingKeys,issuer,revocationStore:persistence?.revocationStore,
  });
  const server=createIdentityHttpServer({
    federationRegistry,federationService,identityService,authenticationService,
    applicationRegistry,organisationRegistry,organisationService,serviceIdentityRegistry,
    authorizationService,oauthServer,oidcServer,
  });
  const port=Number(process.env.PORT??8788);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('PORT must be a valid TCP port.');
  server.on('close',()=>{if(pool)void pool.end()});
  server.listen(port,'0.0.0.0',()=>process.stdout.write(`Metadusk Identity Core listening on ${port} (persistence: ${mode})\\n`));
}

main().catch(error=>{process.stderr.write('Metadusk Identity startup failed: '+error.message+'\\n');process.exitCode=1});
