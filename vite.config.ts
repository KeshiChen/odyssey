import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'
import { buildContentCatalog } from './src/content/content-packs'
import { BUILTIN_CONTENT, BUILTIN_REFERENCES } from './src/content/builtin-content'

export default defineConfig({
  plugins: [{
    name: 'odyssey-content-packs',
    apply: 'build',
    buildStart() {
      const folder = new URL('./src/content/packs/', import.meta.url)
      const packs = readdirSync(folder)
        .filter(name => name.endsWith('.json'))
        .sort()
        .map(name => {
          const path = `./packs/${name}`
          try {
            return { path, data: JSON.parse(readFileSync(new URL(name, folder), 'utf8')) }
          } catch (error) {
            throw new Error(`内容包 ${path} 无法读取：${error instanceof Error ? error.message : String(error)}`)
          }
        })
      buildContentCatalog(BUILTIN_CONTENT, packs, BUILTIN_REFERENCES)
    },
  }],
})
