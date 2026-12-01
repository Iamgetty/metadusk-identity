import { readConfig } from '../config.mjs';
import { identityRequest } from '../http-client.mjs';

export async function runDoctor(io = {}) {
  const out = io.stdout ?? process.stdout;
  const config = await readConfig();
  const live = await identityRequest('/health/live', { serviceUrl: config.serviceUrl });
  out.write('Metadusk Identity API is reachable.\\nService: ' + (live.service || 'identity') + '\\nAPI: ' + config.serviceUrl + '\\n');
  const ready = await identityRequest('/health/ready', { serviceUrl: config.serviceUrl });
  out.write('Readiness: ' + (ready.status || 'ready') + '\\n');
}
