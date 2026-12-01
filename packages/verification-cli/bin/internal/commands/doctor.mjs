import { readConfig } from '../config.mjs';
import { identityRequest } from '../http-client.mjs';

export async function runDoctor(io = {}) {
  const out = io.stdout ?? process.stdout;
  const config = await readConfig();
  const result = await identityRequest('/health/live', { serviceUrl: config.serviceUrl });
  out.write('Metadusk Identity API is reachable.\nService: ' + (result.service || 'identity') + '\nAPI: ' + config.serviceUrl + '\n');
}
