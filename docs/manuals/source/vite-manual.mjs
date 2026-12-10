import { dirname, relative, resolve, sep } from 'node:path';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createManual } from './render-manual.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const manuals = resolve(root, 'docs/manuals');
const moduleId = 'virtual:onlibry-admin-manual';
const resolvedId = '\0' + moduleId;

export function adminManual() {
  return {
    name: 'onlibry-admin-manual',
    configureServer(server) {
      server.watcher.add([resolve(manuals, 'examples'), resolve(manuals, 'screenshots')]);
    },
    resolveId(id) {
      if (id === moduleId) return resolvedId;
    },
    load(id) {
      if (id !== resolvedId) return;
      const assets = new Map();
      const { content, chapterList, revision } = createManual({
        web: true,
        assetUrl(path) {
          if (!assets.has(path)) assets.set(path, assets.size);
          return '__ONLIBRY_MANUAL_ASSET_' + assets.get(path) + '__';
        }
      });
      for (const name of ['handbook.md', 'control-inventory.json', 'template-metadata.json',
        'screenshot-evidence.json', 'verification-counts.json', 'render-manual.mjs']) {
        this.addWatchFile(resolve(manuals, 'source', name));
      }
      for (const file of readdirSync(resolve(manuals, 'examples'))) {
        if (file.endsWith('.json')) this.addWatchFile(resolve(manuals, 'examples', file));
      }
      const imports = [...assets].map(([path, index]) =>
        'import image' + index + ' from ' + JSON.stringify('/' + relative(root, path).split(sep).join('/') + '?url&no-inline') + ';'
      );
      const images = [...assets.values()].map(index => 'image' + index);
      const chapters = chapterList.map(({ key, name, routes }) => ({ key, name, routes }));
      return [
        ...imports,
        'const images = [' + images.join(',') + '];',
        'export const content = ' + JSON.stringify(content) + '.replace(/__ONLIBRY_MANUAL_ASSET_(\\d+)__/g, (_, index) => images[index]);',
        'export const chapters = ' + JSON.stringify(chapters) + ';',
        'export const revision = ' + JSON.stringify(revision) + ';'
      ].join('\n');
    },
    handleHotUpdate({ file, server, modules }) {
      if (!['source', 'examples', 'screenshots'].some(dir => resolve(dirname(file)) === resolve(manuals, dir))) return;
      const manual = server.moduleGraph.getModuleById(resolvedId);
      if (manual) return [...new Set([...modules, manual])];
    }
  };
}
