// Run with the DSH runtime (ELECTRON_RUN_AS_NODE=1 on Desktop). No profile or exemptions.
const assert = require('node:assert/strict')
const {resolve} = require('node:path')
const boot = require(require.resolve('@deepseek-ai/dsh-app-boot', {paths:[process.env.DSH_INSTALL_DIR || process.cwd()]}))
const current = boot.getDshRuntimeVersion()
for (const role of ['gateway','remote']) {
  const manifest = require(resolve(__dirname,'..',role,'package.json'))
  for (const version of [current,'0.3.0-rc.4','0.3.0-rc.5','0.3.5','0.4.0-alpha.1','0.4.0-alpha.3','0.4.0-rc.1','0.4.0','0.5.0']) {
    assert.equal(boot.evaluatePluginCompatibility(manifest,{},version),undefined,`${role}: ${version}`)
  }
  for (const version of ['0.3.0-rc.3','0.3.6','0.4.0-alpha.0','0.5.1']) {
    assert.equal(boot.evaluatePluginCompatibility(manifest,{},version)?.exempted,false,`${role}: ${version}`)
  }
  console.log(manifest.name,manifest.version,'DSH',current,'compatibility OK')
}
