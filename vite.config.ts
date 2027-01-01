import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

function isSafePublicSupabaseKey(value: string): boolean {
  const clean = value.trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!clean) return false;
  if (/^(sb_secret_|service_role)/i.test(clean)) return false;
  return true;
}

function pickFirstEnv(
  env: Record<string, string>,
  keys: string[],
  validator?: (val: string) => boolean
): string {
  for (const key of keys) {
    const raw = env[key] ?? process.env[key];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (validator && !validator(trimmed)) continue;
    return trimmed;
  }
  return '';
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const vercelSupabaseUrl = pickFirstEnv(env, [
    'VITE_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_URL',
  ]);
  const vercelSupabaseAnonKey = pickFirstEnv(
    env,
    [
      'VITE_SUPABASE_ANON_KEY',
      'VITE_SUPABASE_PUBLISHABLE_KEY',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_ANON_KEY',
      'SUPABASE_PUBLISHABLE_KEY',
    ],
    isSafePublicSupabaseKey
  );

  return {
    define: {
      __VERCEL_SUPABASE_URL__: JSON.stringify(vercelSupabaseUrl),
      __VERCEL_SUPABASE_ANON_KEY__: JSON.stringify(vercelSupabaseAnonKey),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const rulesSrc = path.resolve(__dirname, 'firestore.rules');
          if (fs.existsSync(distDir) && fs.existsSync(rulesSrc)) {
            const rawRules = fs.readFileSync(rulesSrc, 'utf8');
            const templateRules = rawRules.replace(
              /leptop\.b480@gmail\.com/g,
              'emailanda@gmail.com'
            );
            fs.writeFileSync(path.resolve(distDir, 'firestore.rules'), templateRules, 'utf8');
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
