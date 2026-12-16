#!/usr/bin/env node
// Installs this package into test/fixtures/app (node_modules/@ssojet/astro ->
// the repo root), as `pnpm add` would, so `astro check` resolves it.
import { mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const link = join(root, 'test', 'fixtures', 'app', 'node_modules', '@ssojet', 'astro')
mkdirSync(dirname(link), { recursive: true })
rmSync(link, { force: true, recursive: true })
symlinkSync(root, link, 'dir')
console.log('Linked @ssojet/astro into test/fixtures/app')
