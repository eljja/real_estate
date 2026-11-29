import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  import fs from 'node:fs';
  import { fileURLToPath } from 'node:url';
  export async function resolve(specifier, context, nextResolve) {
    try {
      return await nextResolve(specifier, context);
    } catch (err) {
      if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts') && !specifier.endsWith('.js')) {
        const tsSpec = specifier + '.ts';
        const resolved = new URL(tsSpec, context.parentURL);
        if (fs.existsSync(fileURLToPath(resolved))) {
          return nextResolve(tsSpec, context);
        }
      }
      throw err;
    }
  }
`));
