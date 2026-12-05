import { fetchSmileIdPublicCatalogue } from '../dist/smile-id-public-catalogue.js';

const countries = ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'];
let failures = 0;

for (const countryCode of countries) {
  try {
    const catalogue = await fetchSmileIdPublicCatalogue(countryCode);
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
