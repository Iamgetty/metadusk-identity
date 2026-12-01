import { readFile, writeFile, unlink, link } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { IdentityCliError } from './errors.mjs';

const CONFIG_NAME = '.metadusk-identity.json';

export function normalizeServiceUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new IdentityCliError('Provide a valid identity API origin.', 'INVALID_SERVICE_URL'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || (local && !['http:', 'https:'].includes(url.protocol)) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new IdentityCliError('The identity API must be an HTTPS origin (HTTP is allowed only for localhost), without credentials, path, query or fragment.', 'INVALID_SERVICE_URL');
  }
  return url.origin;
}

export function configPath() {
  return resolve(process.env.MDI_CONFIG_PATH || resolve(process.cwd(), CONFIG_NAME));
}

export async function readConfig() {
  const path = configPath();
  let value;
  try { value = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') throw new IdentityCliError('No project configuration found. Run mdi init --url <origin> first.', 'CONFIG_NOT_FOUND');
    throw new IdentityCliError('The project identity configuration is not valid JSON.', 'INVALID_CONFIG');
  }
  if (value?.version !== 1 || typeof value.serviceUrl !== 'string') throw new IdentityCliError('The project identity configuration has an unsupported format.', 'INVALID_CONFIG');
  return { version: 1, serviceUrl: normalizeServiceUrl(value.serviceUrl), path };
}

export async function writeConfig(serviceUrl) {
  const path = configPath();
  const temp = path + '.' + randomUUID() + '.tmp';
  const content = JSON.stringify({ version: 1, serviceUrl: normalizeServiceUrl(serviceUrl) }, null, 2) + '\n';
  try {
    await writeFile(temp, content, { flag: 'wx', mode: 0o600 });
    await link(temp, path);
    await unlink(temp);
    return path;
  } catch (error) {
    await unlink(temp).catch(() => {});
    if (error.code === 'EEXIST') throw new IdentityCliError('Project configuration already exists. Existing settings were not overwritten.', 'CONFIG_EXISTS');
    throw error;
  }
}
