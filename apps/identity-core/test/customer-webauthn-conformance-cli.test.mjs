import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('WebAuthn conformance CLI gates before importing fixture and emits redacted results', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-webauthn-conformance-'));
  const modulePath = join(directory, 'fixture.mjs');
  const markerPath = join(directory, 'loaded');
  const scriptPath = fileURLToPath(new URL('../scripts/run-customer-webauthn-conformance.mjs', import.meta.url));
  const moduleSource = `
    import { writeFileSync } from 'node:fs';
    writeFileSync(${JSON.stringify(markerPath)}, 'loaded');
    const reg = marker => ({id:'AQID',rawId:'AQID',type:'public-key',response:{clientDataJSON:marker,attestationObject:'BAUG'}});
    const assertion = marker => ({id:'AQID',rawId:'AQID',type:'public-key',response:{clientDataJSON:marker,authenticatorData:'BwgJ',signature:'CgsM'}});
    export async function createCustomerWebAuthnConformanceFixture({tenantId,expectedSubject}) {
      const state={registered:false,disabled:false,sessionValid:true};
      const fixtures={
        registrationCredential:reg('dmFsaWQtcmVnaXN0cmF0aW9u'),
        assertionCredential:assertion('dmFsaWQtYXNzZXJ0aW9u'),
        invalidRegistrationCredentials:['bad-origin','bad-challenge','bad-rp-id','bad-attestation'].map(x=>reg(Buffer.from(x).toString('base64url'))),
        invalidAssertionCredentials:['bad-origin','bad-challenge','bad-rp-id','bad-signature','bad-counter'].map(x=>assertion(Buffer.from(x).toString('base64url'))),
        expiredChallengeId:'expired-challenge'
      };
      return {
        tenantId,expectedSubject,fixtures,
        provider:{
          async beginMfaEnrollment(s,m,c){return c.tenantId===tenantId&&s===expectedSubject&&m==='webauthn'?{challengeId:'registration-challenge',publicOptions:{challenge:'cmVnaXN0cmF0aW9u',rp:{id:'identity.example',name:'Test'},pubKeyCredParams:[{type:'public-key',alg:-7}]}}:null},
          async confirmMfaEnrollment(s,id,proof,c){if(c.tenantId!==tenantId||s!==expectedSubject||id!=='registration-challenge'||proof.response.clientDataJSON!==fixtures.registrationCredential.response.clientDataJSON||state.registered)return false;state.registered=true;return true},
          async beginMfaDisable(s,m,c){return c.tenantId===tenantId&&s===expectedSubject&&m==='webauthn'?{challengeId:'disable-challenge',publicOptions:{challenge:'ZGlzYWJsZQ'}}:null},
          async disableMfa(s,m,proof,c){if(c.tenantId!==tenantId||s!==expectedSubject||m!=='webauthn'||proof.challengeId!=='disable-challenge'||proof.response.response.clientDataJSON!==fixtures.assertionCredential.response.clientDataJSON||state.disabled)return false;state.disabled=true;state.sessionValid=false;return true}
        },
        checkSessionsAfterDisable:async()=>state.sessionValid,
        close:async()=>{}
      };
    }
  `;
  writeFileSync(modulePath, moduleSource);
  const env = {
    ...process.env, NODE_ENV:'test', IDENTITY_ALLOW_WEBAUTHN_CONFORMANCE_WRITES:'true',
    IDENTITY_WEBAUTHN_CONFORMANCE_MODULE:modulePath,
    IDENTITY_CONFORMANCE_TENANT_ID:'mdi-conformance-webauthn',
    IDENTITY_CONFORMANCE_WEBAUTHN_SUBJECT:'synthetic-webauthn-user'
  };
  try {
    const production = spawnSync(process.execPath,[scriptPath],{env:{...env,NODE_ENV:'production'},encoding:'utf8'});
    assert.equal(production.status,1);
    assert.equal(existsSync(markerPath),false);
    const invalidTenant = spawnSync(process.execPath,[scriptPath],{env:{...env,IDENTITY_CONFORMANCE_TENANT_ID:'customer-live'},encoding:'utf8'});
    assert.equal(invalidTenant.status,1);
    assert.equal(existsSync(markerPath),false);
    const result = spawnSync(process.execPath,[scriptPath],{env,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.equal(JSON.parse(result.stdout).passed,true);
    assert.equal(result.stdout.includes('synthetic-webauthn-user'),false);
    assert.equal(existsSync(markerPath),true);
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});
