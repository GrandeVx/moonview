#!/usr/bin/env node
if (parseInt(process.versions.node) < 24) { console.error(`moon needs Node 24 or newer; this is ${process.version} (${process.execPath})`); process.exit(1) }
process.removeAllListeners('warning'); process.on('warning', w => { if (w.name !== 'ExperimentalWarning') console.error(w) })
await import('../src/node/cli.ts')
