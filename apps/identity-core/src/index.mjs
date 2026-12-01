import { InMemoryIdentityRepository } from './identity-repository.mjs';
import { IdentityService } from './identity-service.mjs';
import { InMemorySessionService } from './session-service.mjs';
import { AuthenticationService } from './authentication-service.mjs';
import { createIdentityHttpServer } from './http-server.mjs';

if (process.env.NODE_ENV === 'production') {
  throw new Error('The in-memory identity adapter is development-only. Configure an approved durable repository before production startup.');
}

const identityRepository = new InMemoryIdentityRepository();
const identityService = new IdentityService(identityRepository);
const sessions = new InMemorySessionService();
const authenticationService = new AuthenticationService({ identityRepository, identityService, sessions });
const server = createIdentityHttpServer({ identityService, authenticationService });
const port = Number(process.env.PORT ?? 8788);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be a valid TCP port.');
server.listen(port, '0.0.0.0', () => process.stdout.write(`Metadusk Identity Core listening on ${port}\n`));
