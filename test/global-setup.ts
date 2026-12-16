import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FIXTURE = join(ROOT, 'test', 'fixtures', 'app')

function bin(pkg: string, name: string): string {
  const dir = join(ROOT, 'node_modules', pkg)
  const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    bin: string | Record<string, string>
  }
  return join(dir, typeof json.bin === 'string' ? json.bin : (json.bin[name] as string))
}

function run(script: string, args: string[], cwd: string): void {
  try {
    execFileSync(process.execPath, [script, ...args], { cwd, stdio: 'pipe', encoding: 'utf8' })
  } catch (err) {
    const { stderr, stdout } = err as { stderr?: string; stdout?: string }
    throw new Error(`${script} ${args.join(' ')} failed:\n${stderr ?? ''}${stdout ?? ''}`)
  }
}

/**
 * Builds the package (`tsup`), installs it into test/fixtures/app and builds
 * that app with the real `astro build` and the Node adapter.
 */
export default function setup(): void {
  run(bin('tsup', 'tsup'), [], ROOT)
  run(join(ROOT, 'scripts', 'link-fixture.mjs'), [], ROOT)
  run(bin('astro', 'astro'), ['build'], FIXTURE)
}
