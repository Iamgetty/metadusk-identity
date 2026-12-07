import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePersonaLaunchReadiness,
  type PersonaCountryQualification,
} from './persona-country-readiness.js';

const countries = ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'] as const;

function qualifications(state: PersonaCountryQualification['state']): PersonaCountryQualification[] {
  return countries.map(countryCode => state === 'not_assessed'
    ? { countryCode, state }
    : {
        countryCode,
        state,
        evidenceRef: `evidence-${countryCode}-2026`,
        confirmedAt: '2026-12-07T12:00:00.000Z',
        confirmedBy: 'provider_admin',
      });
}

test('all eight countries begin blocked and unassessed', () => {
  const result = evaluatePersonaLaunchReadiness(qualifications('not_assessed'));
  assert.equal(result.launchCountryCount, 8);
  assert.equal(result.qualifiedCountryCount, 0);
  assert.equal(result.productionApprovedCountryCount, 0);
  assert.equal(result.canEnableSandboxLaunch, false);
  assert.equal(result.canEnableProductionLaunch, false);
  assert.deepEqual(result.blockedCountries, countries);
});

test('coverage confirmation alone never enables sandbox routes', () => {
  const result = evaluatePersonaLaunchReadiness(qualifications('coverage_confirmed'));
  assert.equal(result.canEnableSandboxLaunch, false);
  assert.equal(result.canEnableProductionLaunch, false);
});

test('sandbox launch requires sandbox qualification for all eight countries', () => {
  const result = evaluatePersonaLaunchReadiness(qualifications('sandbox_qualified'));
  assert.equal(result.qualifiedCountryCount, 8);
  assert.equal(result.canEnableSandboxLaunch, true);
  assert.equal(result.canEnableProductionLaunch, false);
});

test('production launch requires production approval for all eight countries', () => {
  const result = evaluatePersonaLaunchReadiness(qualifications('production_approved'));
  assert.equal(result.productionApprovedCountryCount, 8);
  assert.equal(result.canEnableSandboxLaunch, true);
  assert.equal(result.canEnableProductionLaunch, true);
});

test('rejects partial, duplicate, unknown and incomplete qualification records', () => {
  assert.throws(() => evaluatePersonaLaunchReadiness(qualifications('not_assessed').slice(0, 7)));
  const duplicate = qualifications('not_assessed');
  duplicate[7] = { countryCode: 'NG', state: 'not_assessed' };
  assert.throws(() => evaluatePersonaLaunchReadiness(duplicate));
  const invalid = qualifications('sandbox_qualified');
  invalid[0] = { ...invalid[0]!, evidenceRef: 'short' };
  assert.throws(() => evaluatePersonaLaunchReadiness(invalid));
  const noActor = qualifications('sandbox_qualified');
  const { confirmedBy: _confirmedBy, ...qualificationWithoutActor } = noActor[0]!;
  noActor[0] = qualificationWithoutActor;
  assert.throws(() => evaluatePersonaLaunchReadiness(noActor));
});
