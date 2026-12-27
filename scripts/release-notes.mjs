/**
 * Build the GitHub release body from the version's CHANGELOG section: what was
 * added or changed, with no extra instructions. A release without its section
 * fails here, before the release is published.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').split('\n')
const start = changelog.findIndex(line => line.startsWith(`## ${version} `) || line === `## ${version}`)
if (start < 0) {
  console.error(`CHANGELOG.md has no section for ${version}`)
  process.exit(1)
}
let end = changelog.length
for (let i = start + 1; i < changelog.length; i++) {
  if (changelog[i].startsWith('## ')) { end = i; break }
}
process.stdout.write(changelog.slice(start, end).join('\n').trim() + '\n')
