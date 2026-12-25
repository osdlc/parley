// Entry for the skill's single-file bundle and the npm bin (`dist/parley.js`), and the
// development shim over the source (`npx tsx scripts/bundle-entry.ts check …`).
// `import.meta.main` does not exist under every runtime the bundle runs on, so
// the entry calls `runMain` itself.
import { runMain } from '@osdlc/cli-tool'

import { main } from '../src/cli.ts'

await runMain(main, { name: 'parley' })
