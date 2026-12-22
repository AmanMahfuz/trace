import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    exclude: ['tests/**', 'node_modules/**', 'packages/match-core/test/**', 'match-core*/**'],
  },
  resolve: {
    alias: {
      '@/lib/schemas/ingest': path.resolve(__dirname, './packages/shared/src/ingest.ts'),
      '@/lib/schemas/autopsy': path.resolve(__dirname, './packages/shared/src/autopsy.ts'),
      '@/lib/schemas': path.resolve(__dirname, './packages/shared/src/schemas.ts'),
      '@/lib/supabase': path.resolve(__dirname, './packages/database/src/supabase'),
      '@/lib/store': path.resolve(__dirname, './packages/database/src/store'),
      '@/lib/credits': path.resolve(__dirname, './packages/database/src/credits.ts'),
      '@/lib/rate-limit': path.resolve(__dirname, './packages/database/src/rate-limit.ts'),
      '@/lib/ai': path.resolve(__dirname, './packages/ai-provider/src'),
      '@/lib/intelligence': path.resolve(__dirname, './packages/intelligence/src'),
      '@/lib/tailoring/generateDiffs': path.resolve(__dirname, './packages/intelligence/src/tailoring/generateDiffs.ts'),
      '@/lib/tailoring/factGuard': path.resolve(__dirname, './packages/intelligence/src/tailoring/factGuard.ts'),
      '@/lib/tailoring/buildFinalResumeData': path.resolve(__dirname, './packages/pdf/src/buildFinalResumeData.ts'),
      '@/components/resume/TraceA4PdfDocument': path.resolve(__dirname, './packages/pdf/src/TraceA4PdfDocument.tsx'),
      '@/lib/pipeline': path.resolve(__dirname, './packages/pipeline/src'),
      '@/app': path.resolve(__dirname, './apps/web/src/app'),
      '@/components': path.resolve(__dirname, './apps/web/src/components'),
      '@/hooks': path.resolve(__dirname, './apps/web/src/hooks'),
      '@': path.resolve(__dirname, './src'),
      '@trace/engine': path.resolve(__dirname, './packages/engine/src'),
      '@trace/shared': path.resolve(__dirname, './packages/shared/src'),
      '@trace/database': path.resolve(__dirname, './packages/database/src'),
      '@trace/ai-provider': path.resolve(__dirname, './packages/ai-provider/src'),
      '@trace/intelligence': path.resolve(__dirname, './packages/intelligence/src'),
      '@trace/pipeline': path.resolve(__dirname, './packages/pipeline/src'),
      '@trace/pdf': path.resolve(__dirname, './packages/pdf/src'),
      '@trace/match-core': path.resolve(__dirname, './packages/match-core/src'),
    },
  },
});
