import { cp, mkdir, rm } from 'node:fs/promises'

await rm('dist', { recursive: true, force: true })
await mkdir('dist/src', { recursive: true })
await cp('src', 'dist/src', { recursive: true, filter: (source) => !source.endsWith('.test.js') })
for (const file of ['index.html', 'manifest.webmanifest', 'icon.svg']) await cp(file, 'dist/' + file)
console.log('构建完成：dist/')
