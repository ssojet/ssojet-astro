#!/usr/bin/env node
// Astro apps also deploy to Cloudflare Workers, Deno, Netlify and Vercel Edge, so
// no runtime file may reference Node built-ins: the bundles import only
// @ssojet/server-js and Astro virtual modules, the components only dist/.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DIST = new URL('../dist/', import.meta.url).pathname
const COMPONENTS = new URL('../components/', import.meta.url).pathname
const FORBIDDEN = [
  /from\s*['"]node:[a-z_/]+['"]/g,
  /require\(\s*['"]node:[a-z_/]+['"]\s*\)/g,
  /from\s*['"](crypto|fs|path|http|https|stream|buffer|os|net|zlib|util)['"]/g,
]

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (/\.(js|mjs|cjs|ts|astro)$/.test(entry)) out.push(full)
  }
  return out
}

let failed = false
let scanned = 0
for (const file of [...walk(DIST), ...walk(COMPONENTS)]) {
  scanned++
  const source = readFileSync(file, 'utf8')
  for (const pattern of FORBIDDEN) {
    for (const match of source.matchAll(pattern)) {
      console.error(`FAIL ${file}: forbidden Node import ${match[0]}`)
      failed = true
    }
  }
}
if (scanned === 0) {
  console.error('FAIL: no bundle files found in dist/. Run the build first.')
  process.exit(1)
}
if (failed) process.exit(1)
console.log(`OK: ${scanned} bundle file(s) contain no Node built-in imports.`)
