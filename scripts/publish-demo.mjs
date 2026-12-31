import { cpSync, rmSync, writeFileSync } from 'node:fs'

// Keep Pages in sync with the tested static preview, including hashed assets.
rmSync('docs/assets', { recursive: true, force: true })
cpSync('web/dist', 'docs', { recursive: true })
writeFileSync('docs/.nojekyll', '')
