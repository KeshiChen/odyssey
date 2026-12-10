import { readFile, writeFile } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const entry = new URL('index.html', dist);
const output = new URL('Odyssey.html', dist);
const assetPaths = [
  'art/map.webp',
  'art/atlas-p2.webp',
  'art/home.webp',
  'art/ruins.webp',
  'art/west.webp',
  'art/coast.webp',
  'art/south.webp',
  'art/south-dungeon.webp',
];

function attribute(tag, name) {
  return tag.match(new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2];
}

function assetUrl(reference) {
  const localPath = reference.startsWith('/') ? reference.slice(1) : reference;
  const url = new URL(localPath, dist);
  if (!url.href.startsWith(dist.href) || reference.startsWith('//')) {
    throw new Error(`无法将外部资源打包到离线版：${reference}`);
  }
  return url;
}

async function inlineAssetTag(tag) {
  if (tag.startsWith('<script')) {
    const source = attribute(tag, 'src');
    if (source) {
      const script = await readFile(assetUrl(source), 'utf8');
      const type = attribute(tag, 'type') === 'module' ? ' type="module"' : '';
      return `<script${type}>\n${script.replace(/<\/script/gi, '<\\/script')}\n</script>`;
    }
  }

  const kind = attribute(tag, 'rel');
  const href = attribute(tag, 'href');
  if (kind === 'stylesheet' && href) {
    const stylesheet = await readFile(assetUrl(href), 'utf8');
    return `<style>\n${stylesheet.replace(/<\/style/gi, '<\\/style')}\n</style>`;
  }
  return tag;
}

const html = await readFile(entry, 'utf8');
const assetTags = /<script\b[^>]*>\s*<\/script\s*>|<link\b[^>]*>/g;
const tags = html.match(assetTags) ?? [];
if (!tags.some((tag) => tag.startsWith('<script') && attribute(tag, 'src'))) {
  throw new Error('找不到构建后的游戏入口，请先运行 Vite 构建。');
}

const [inlineTags, artwork] = await Promise.all([
  Promise.all(tags.map(inlineAssetTag)),
  Promise.all(assetPaths.map(async (path) => {
    const bytes = await readFile(new URL(path, dist));
    return [path, `data:image/webp;base64,${bytes.toString('base64')}`];
  })),
]);

let tagIndex = 0;
let document = html.replace(assetTags, () => inlineTags[tagIndex++]);
for (const [path, dataUrl] of artwork) {
  document = document
    .replaceAll(`./${path}`, dataUrl)
    .replaceAll(`/${path}`, dataUrl)
    .replaceAll(path, dataUrl);
}

await writeFile(output, document);
console.log('已生成 dist/Odyssey.html（独立离线版）');
