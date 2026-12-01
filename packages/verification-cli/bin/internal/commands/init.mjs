import { parseOptions } from '../args.mjs';
import { normalizeServiceUrl, writeConfig } from '../config.mjs';

export async function runInit(args, io = {}) {
  const options = parseOptions(args.filter((v) => v !== undefined), ['url']);
  if (!options.url) throw new Error('Usage: mdi init --url <identity-api-origin>');
  const url = normalizeServiceUrl(options.url);
  const path = await writeConfig(url);
  (io.stdout ?? process.stdout).write('Metadusk Identity project initialized.\nAPI: ' + url + '\nConfig: ' + path + '\nNo identity credentials or session tokens were stored.\n');
}
