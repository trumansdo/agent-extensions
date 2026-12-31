#!/usr/bin/env node
// Build the browser half into DSH's lazy CommonJS factory bundle.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
const entry = path.join(packageRoot, 'src', 'client', 'index.jsx')
const output = path.join(packageRoot, 'lib', 'client.js')

const result = await build({
  entryPoints: [entry],
  absWorkingDir: packageRoot,
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'],
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'silent',
})

const code = result.outputFiles[0].text
const wrapped = `\nwindow.__ModuleLoader__.load({id:${JSON.stringify(pkg.name)},factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:\`Module\`});${code}\nreturn module.exports}})\n`
fs.mkdirSync(path.dirname(output), { recursive: true })
fs.writeFileSync(output, wrapped, 'utf8')
console.log(JSON.stringify({ output, bytes: Buffer.byteLength(wrapped) }, null, 2))
