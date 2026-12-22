const fs = require('node:fs');
const path = require('node:path');
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');
const { createNextConfig } = require('./next-config/create-next-config');
const { withBundleAnalyzer, withPWA } = require('./next-config/plugins');

module.exports = (phase) => {
  const config = createNextConfig(__dirname);
  const port = process.env.PORT;
  if (phase === PHASE_DEVELOPMENT_SERVER && /^\d+$/.test(port)) {
    // Parallel dev servers must not overwrite each other's route manifests.
    config.distDir = `.next-dev/${port}`;
    // Next adds the generated route types to its tsconfig on startup.
    const tsconfigPath = `tsconfig.next-dev-${port}.json`;
    const file = path.join(__dirname, tsconfigPath);
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify({ extends: './tsconfig.json' }));
    }
    config.typescript.tsconfigPath = tsconfigPath;
  }
  return withBundleAnalyzer(withPWA(config));
};
