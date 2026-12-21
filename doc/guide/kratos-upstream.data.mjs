import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../public/examples/kratos-upstream/', import.meta.url))

export default {
  watch: ['../public/examples/kratos-upstream/**/*'],
  load() {
    const { upstream, commit, cases } = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
    return cases.map(({ id, title, area, from }) => {
      const dir = join(root, id)
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
        .sort()
      return { id, title, area, files, source: `${upstream}/tree/${commit}/${from}` }
    })
  }
}
