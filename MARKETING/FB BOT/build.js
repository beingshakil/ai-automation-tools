import * as esbuild from 'esbuild';
import { existsSync, mkdirSync } from 'fs';

// Ensure dist directory exists
if (!existsSync('dist')) {
  mkdirSync('dist');
}

const isWatch = process.argv.includes('--watch');

// Common build options
const commonOptions = {
  bundle: true,
  sourcemap: false,
  minify: false, // Keep readable for debugging
  target: ['chrome100'],
  format: 'esm',
};

// Entry points configuration
const entryPoints = [
  {
    name: 'background',
    entry: 'src/background/index.js',
    outfile: 'dist/background.js',
  },
  {
    name: 'content',
    entry: 'src/content/index.js',
    outfile: 'dist/content.js',
    format: 'iife', // Content scripts need IIFE format
  },
  {
    name: 'popup',
    entry: 'src/ui/popup/index.js',
    outfile: 'dist/popup.js',
  },
  {
    name: 'options',
    entry: 'src/ui/options/index.js',
    outfile: 'dist/options.js',
  },
];

async function build() {
  console.log('Building extension...\n');

  for (const { name, entry, outfile, format } of entryPoints) {
    // Skip if entry file doesn't exist yet (incremental migration)
    if (!existsSync(entry)) {
      console.log(`  ⏭️  Skipping ${name} (${entry} not found yet)`);
      continue;
    }

    try {
      const options = {
        ...commonOptions,
        entryPoints: [entry],
        outfile,
        format: format || commonOptions.format,
      };

      if (isWatch) {
        const ctx = await esbuild.context(options);
        await ctx.watch();
        console.log(`  👀 Watching ${name}...`);
      } else {
        await esbuild.build(options);
        console.log(`  ✅ Built ${name} → ${outfile}`);
      }
    } catch (error) {
      console.error(`  ❌ Failed to build ${name}:`, error.message);
    }
  }

  console.log('\nBuild complete!');

  if (isWatch) {
    console.log('Watching for changes... (Ctrl+C to stop)');
  }
}

build().catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
