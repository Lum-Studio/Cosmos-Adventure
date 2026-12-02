# Cosmos Adventures

The Offically Licensed Port of OG Space Mod for Bedrock Edition


Remember to check files before committing, please ! <3 

## Building

All build filters are configured in `config.json` under `filters/`.

- **Regolith (e.g. Yasser):** `regolith run`
- **No Regolith / Mobile (e.g. Zakhar):** `node build.js` (or `npm run build`)
  - `node build.js --pack` (or `npm run pack`): builds and outputs `Cosmos-Adventure.mcaddon`
  - `node build.js --check` (or `npm run check`): checks generated files are up to date
  - `node build.js --deploy` (or `npm run deploy`): builds and copies packs to Minecraft dev folders
