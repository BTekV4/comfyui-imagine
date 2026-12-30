/**
 * The Linux package's launcher, `Imagine.sh`, as `scripts/package-portable.sh`
 * writes it: started from a folder with awkward characters in its name, it
 * leaves beside itself a desktop entry that points at that very folder.
 *
 * The entry used to be written while packaging and carried the build machine's
 * path, so a double-click on it started nothing.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** The launcher's text: the first quoted heredoc of `write_linux`. */
async function launcher(): Promise<string> {
  const script = await readFile(new URL('../scripts/package-portable.sh', import.meta.url), 'utf8')
  const body = /write_linux\(\) \{\n {2}cat > "\$APP\/Imagine\.sh" <<'SH'\n([\s\S]*?\n)SH\n/.exec(script)?.[1]
  assert.ok(body, 'write_linux no longer writes Imagine.sh from a quoted heredoc')
  return body
}

/** Undo the two escapings of a desktop entry's quoted `Exec`: the string's, then the argument's. */
function programOf(exec: string): string {
  const argument = exec.replace(/\\\\/g, '\\')
  assert.match(argument, /^".*"$/)
  return argument.slice(1, -1).replace(/\\(["`$\\])/g, '$1').replace(/%%/g, '%')
}

test('Imagine.sh writes a desktop entry for the folder it is in, and again after a move', { skip: process.platform === 'win32' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'imagine-launcher-'))
  try {
    let folder = join(root, 'My $tudio "50%" `x` a\\b')
    await mkdir(join(folder, 'runtime', 'node'), { recursive: true })
    await mkdir(join(folder, 'dist', 'web'), { recursive: true })
    await writeFile(join(folder, 'Imagine.sh'), await launcher())
    // The page never answers and nothing is opened: only the launcher runs.
    const fakes = { node: 'echo "started $*"', curl: 'exit 1', sleep: 'exit 0', 'xdg-open': 'exit 0' }
    for (const [name, line] of Object.entries(fakes)) {
      await writeFile(join(folder, 'runtime', 'node', name), `#!/bin/sh\n${line}\n`)
      await chmod(join(folder, 'runtime', 'node', name), 0o755)
    }
    for (const name of ['first', 'moved here']) {
      const place = join(root, name === 'first' ? 'My $tudio "50%" `x` a\\b' : name)
      if (place !== folder) await rename(folder, place)
      folder = place
      const { stdout, stderr } = await run('bash', [join(folder, 'Imagine.sh')], { cwd: root })
      assert.match(stdout, /started dist\/server\.mjs/)
      assert.equal(stderr, '')
      const entry = await readFile(join(folder, 'Imagine.desktop'), 'utf8')
      assert.ok(entry.startsWith('[Desktop Entry]\nType=Application\n'))
      assert.equal(programOf(/^Exec=bash (.*)$/m.exec(entry)?.[1] ?? ''), join(folder, 'Imagine.sh'))
      assert.equal(/^Icon=(.*)$/m.exec(entry)?.[1]?.replace(/\\\\/g, '\\'), join(folder, 'dist', 'web', 'icon-512.png'))
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the icon the desktop entry names is one the page build ships', async () => {
  // Vite copies web/public into dist/web, and the package carries dist/.
  await readFile(new URL('../web/public/icon-512.png', import.meta.url))
})
