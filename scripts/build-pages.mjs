import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const frontendDir = path.join(repoRoot, 'Frontend');
const outputDir = path.join(repoRoot, '.pages-site');
const repoName = process.env.GITHUB_REPOSITORY?.split('/').at(-1) || 'SVA';
const siteBase = `/${repoName}`;
const excludedPaths = [
  'pages/dashboard',
  'pages/faculty-dashboard',
  'pages/admin-dashboard',
  'reception',
];

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
await cp(frontendDir, outputDir, {
  recursive: true,
  filter(source) {
    const relative = path.relative(frontendDir, source).split(path.sep).join('/');
    return !excludedPaths.some((excluded) => relative === excluded || relative.startsWith(`${excluded}/`))
      && relative !== 'sitemap.xml';
  },
});

async function rewritePublicFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await rewritePublicFiles(filePath);
      continue;
    }

    if (!/\.(html|js|css)$/i.test(entry.name)) continue;
    let content = await readFile(filePath, 'utf8');
    content = content.replace(
      /(["'`(=\s])\/(assets|css|js|pages|reception)\//g,
      `$1${siteBase}/$2/`,
    );
    content = content.replace(
      /<a\b([^>]*?)href=(["'])\/api\/[^"']*\2([^>]*)>/gi,
      '<a$1href="#" aria-disabled="true" title="Available in the full website"$3 onclick="return false;">',
    );

    if (/\.html$/i.test(entry.name)) {
      content = content.replace(
        /<body\b[^>]*>/i,
        '$&<aside aria-label="Client preview notice" style="background:#fff7ed;border-bottom:1px solid #fed7aa;color:#7c2d12;text-align:center;padding:8px 12px;font:500 13px/1.5 system-ui,sans-serif;">Client preview: account portals, forms, AI, and payments are not active in this static preview.</aside>',
      );
      content = content.replace(
        /<\/head>/i,
        '<meta name="robots" content="noindex, nofollow"></head>',
      );
    }

    await writeFile(filePath, content);
  }
}

await rewritePublicFiles(outputDir);
await writeFile(path.join(outputDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
await writeFile(path.join(outputDir, '.nojekyll'), '');
