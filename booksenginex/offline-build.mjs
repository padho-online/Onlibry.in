import { createHash } from 'node:crypto';

export function offlineBookAssets() {
  return {
    name: 'books-offline-assets',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const entry = Object.values(bundle).find(file => file.type === 'chunk' &&
          file.facadeModuleId?.replaceAll('\\','/').endsWith('/books/offline/index.html'));
        if (!entry) throw new Error('The offline Books entry is missing');
        const assets = new Set(['/books/offline/index.html']);
        function visit(name) {
          if (assets.has('/' + name)) return;
          const item = bundle[name];
          if (!item) return;
          assets.add('/' + name);
          if (item.type !== 'chunk') return;
          for (const path of item.imports) visit(path);
          for (const path of item.viteMetadata?.importedCss ?? []) visit(path);
          for (const path of item.viteMetadata?.importedAssets ?? []) visit(path);
        }
        visit(entry.fileName);
        for (const asset of Object.keys(bundle)) if (/\.(woff2?|ttf)$/.test(asset)) visit(asset);
        const paths = [...assets].sort();
        const version = createHash('sha256').update(JSON.stringify(paths)).digest('hex').slice(0,20);
        this.emitFile({ type: 'asset', fileName: 'books/offline/assets.js',
          source: 'self.OFFLINE_BOOK_BUILD=' + JSON.stringify({ version, paths }) + ';' });
      },
    },
  };
}
