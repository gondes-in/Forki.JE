import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSelfHostFirestoreRules,
  buildSupabaseConfigJsonTemplate,
  resolveRuntimeConfig,
  type RuntimeFirebaseConfig,
} from './runtimeConfig.ts';

const BUNDLED: RuntimeFirebaseConfig = {
  projectId: 'bundled-proj',
  appId: '1:111:web:aaa',
  apiKey: 'bundled-key',
  authDomain: 'bundled-proj.firebaseapp.com',
  firestoreDatabaseId: 'bundled-db',
};

test('falls back to bundled Firebase config when external config is null or template placeholder', () => {
  const resNull = resolveRuntimeConfig(null, BUNDLED, 'root@example.com');
  assert.equal(resNull.mode, 'firebase');
  assert.equal(resNull.source, 'firebase-bundled');
  assert.equal(resNull.firebaseConfig.projectId, 'bundled-proj');

  const supabaseTemplate = JSON.parse(buildSupabaseConfigJsonTemplate());
  const resPlaceholder = resolveRuntimeConfig(supabaseTemplate, BUNDLED, 'root@example.com');
  assert.equal(resPlaceholder.mode, 'firebase');
  assert.equal(resPlaceholder.source, 'firebase-bundled');
});

test('switches to Supabase mode when valid supabaseUrl and supabaseAnonKey are present', () => {
  const external = {
    supabaseUrl: 'https://abcdef123456.supabase.co/',
    supabaseAnonKey: 'sb_publishable_real_public_key_999',
  };

  const res = resolveRuntimeConfig(external, BUNDLED, 'root@example.com');
  assert.equal(res.mode, 'supabase');
  assert.equal(res.source, 'supabase-external');
  assert.equal(res.supabaseConfig?.supabaseUrl, 'https://abcdef123456.supabase.co');
  assert.equal(res.supabaseConfig?.supabaseAnonKey, 'sb_publishable_real_public_key_999');
});

test('switches to external Firebase mode when custom Firebase keys are provided', () => {
  const external = {
    apiKey: 'AIzaSyCustomRealKey123456',
    authDomain: 'forki-salatiga.firebaseapp.com',
    projectId: 'forki-salatiga',
    appId: '1:999888777:web:abc123def456',
    rootAdminEmail: 'Admin.Salatiga@gmail.com',
  };

  const res = resolveRuntimeConfig(external, BUNDLED, 'root@example.com');
  assert.equal(res.mode, 'firebase');
  assert.equal(res.source, 'firebase-external');
  assert.equal(res.firebaseConfig.projectId, 'forki-salatiga');
  assert.equal(res.firebaseConfig.firestoreDatabaseId, '(default)');
  assert.equal(res.rootAdminEmail, 'admin.salatiga@gmail.com');
});

test('buildSelfHostFirestoreRules replaces default root admin email cleanly', () => {
  const sampleRules = `function isRootAdmin() { return request.auth.token.email == 'leptop.b480@gmail.com'; }`;
  const updated = buildSelfHostFirestoreRules(
    sampleRules,
    'leptop.b480@gmail.com',
    'ketua.forki@gmail.com'
  );
  assert.ok(updated.includes("'ketua.forki@gmail.com'"));
  assert.ok(!updated.includes('leptop.b480@gmail.com'));
});

test('strips accidental /rest/v1 or API paths and quotes from Supabase config.json values', () => {
  const res = resolveRuntimeConfig(
    {
      supabaseUrl: '  https://abcdef123456.supabase.co/rest/v1/rpc/something  ',
      supabaseAnonKey: '  "sb_publishable_real_public_key_999"  ',
    },
    BUNDLED,
    'root@example.com'
  );
  assert.equal(res.mode, 'supabase');
  assert.equal(res.supabaseConfig?.supabaseUrl, 'https://abcdef123456.supabase.co');
  assert.equal(res.supabaseConfig?.supabaseAnonKey, 'sb_publishable_real_public_key_999');
});

test('buildSupabaseRpcHeaders omits Bearer header for sb_publishable_ keys and includes it for JWT anon keys', async () => {
  const { buildSupabaseRpcHeaders } = await import('./supabaseClient.ts');
  const pubHeaders = buildSupabaseRpcHeaders('sb_publishable_abc123');
  assert.equal(pubHeaders.apikey, 'sb_publishable_abc123');
  assert.equal('Authorization' in pubHeaders, false);

  const jwtKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.sig123';
  const jwtHeaders = buildSupabaseRpcHeaders(jwtKey);
  assert.equal(jwtHeaders.apikey, jwtKey);
  assert.equal(jwtHeaders.Authorization, `Bearer ${jwtKey}`);

  assert.throws(() => buildSupabaseRpcHeaders('sb_secret_forbidden'), /Secret Key/i);
});

test('falls back to VITE_SUPABASE_* environment variables when config.json is absent or placeholder', () => {
  const fromEnv = resolveRuntimeConfig(null, BUNDLED, 'root@example.com', {
    supabaseUrl: 'https://vercelprod.supabase.co/rest/v1',
    supabaseAnonKey: 'sb_publishable_vercel_key_123',
  });
  assert.equal(fromEnv.mode, 'supabase');
  assert.equal(fromEnv.source, 'supabase-env');
  assert.equal(fromEnv.supabaseConfig?.supabaseUrl, 'https://vercelprod.supabase.co');
  assert.equal(fromEnv.supabaseConfig?.supabaseAnonKey, 'sb_publishable_vercel_key_123');

  // External config.json still takes precedence over env fallback
  const override = resolveRuntimeConfig(
    {
      supabaseUrl: 'https://override.supabase.co',
      supabaseAnonKey: 'sb_publishable_override_999',
    },
    BUNDLED,
    'root@example.com',
    {
      supabaseUrl: 'https://vercelprod.supabase.co',
      supabaseAnonKey: 'sb_publishable_vercel_key_123',
    }
  );
  assert.equal(override.source, 'supabase-external');
  assert.equal(override.supabaseConfig?.supabaseUrl, 'https://override.supabase.co');

  const secretRejected = resolveRuntimeConfig(null, BUNDLED, 'root@example.com', {
    supabaseUrl: 'https://vercelprod.supabase.co',
    supabaseAnonKey: 'sb_secret_never_expose_this',
  });
  assert.equal(secretRejected.source, 'firebase-bundled');
  assert.equal(secretRejected.supabaseConfig, null);
});

