import { fetchSmileIdPublicCatalogue } from '../dist/smile-id-public-catalogue.js';

const countries = ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'];
let failures = 0;

const diagnosticFetch = async (input, init) => {
  const url = String(input);
  try {
    const response = await fetch(input, init);
    const text = await response.clone().text();
    process.stdout.write('SMILE_ID_HTTP ' + JSON.stringify({
      url,
      status: response.status,
      contentType: response.headers.get('content-type'),
      contentLength: response.headers.get('content-length'),
      bodyPreview: text.slice(0, 16000),
    }) + '\n');
    return response;
  } catch (error) {
    process.stdout.write('SMILE_ID_HTTP_ERROR ' + JSON.stringify({
      url,
      name: error instanceof Error ? error.name : 'Error',
      message: error instanceof Error ? error.message.slice(0, 240) : 'request failed',
    }) + '\n');
    throw error;
  }
};

for (const countryCode of countries) {
  try {
    const catalogue = await fetchSmileIdPublicCatalogue(countryCode, { fetcher: diagnosticFetch });
    process.stdout.write('SMILE_ID_PUBLIC_CATALOGUE ' + JSON.stringify(catalogue) + '\n');
  } catch {
    failures += 1;
    process.stdout.write('SMILE_ID_PUBLIC_CATALOGUE_UNAVAILABLE ' + countryCode + '\n');
  }
}

process.stdout.write('SMILE_ID_PUBLIC_CATALOGUE_SUMMARY ' + JSON.stringify({
  requestedCountries: countries,
  failures,
  retrievedAt: new Date().toISOString(),
}) + '\n');

if (failures > 0) process.exitCode = 1;
