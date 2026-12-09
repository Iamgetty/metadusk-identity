import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMtsInitialLaunchCountry,
  isMtsInitialLaunchCountry,
  MTS_INITIAL_LAUNCH_COUNTRIES,
} from './mts-launch-countries.js';

test('locks the initial MTS African launch scope to the agreed eight countries', () => {
  assert.deepEqual(
    MTS_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code),
    ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'],
  );
  assert.equal(MTS_INITIAL_LAUNCH_COUNTRIES.length, 8);
});

test('recognizes only exact ISO country codes in the initial launch scope', () => {
  for (const code of ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN']) {
    assert.equal(isMtsInitialLaunchCountry(code), true);
    assert.ok(getMtsInitialLaunchCountry(code));
  }
  for (const code of ['ng', 'US', 'GB', '', 'NGA']) {
    assert.equal(isMtsInitialLaunchCountry(code), false);
    assert.equal(getMtsInitialLaunchCountry(code), undefined);
  }
});

test('provides region metadata without implying provider availability', () => {
  assert.equal(getMtsInitialLaunchCountry('NG')?.region, 'West Africa');
  assert.equal(getMtsInitialLaunchCountry('KE')?.region, 'East Africa');
  assert.equal(getMtsInitialLaunchCountry('ZA')?.region, 'Southern Africa');
  assert.equal(getMtsInitialLaunchCountry('EG')?.region, 'North Africa');
});
