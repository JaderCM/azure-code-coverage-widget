const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

for (const manifestName of ['vss-extension.json', 'vss-extension.dev.json']) {
  const manifest = require(path.join('..', manifestName))

  for (const [script, type] of [
    ['index.js', 'ms.vss-dashboards-web.widget'],
    ['config.js', 'ms.vss-dashboards-web.widget-configuration']
  ]) {
    test(`${manifestName}: ${script} registers its contribution ID`, () => {
      const contribution = manifest.contributions.find(item => item.type === type)
      assert.ok(contribution)
      let registeredId
      let notified = false
      const VSS = {
        init () {},
        ready (callback) { callback() },
        require (modules, callback) {
          callback({ IncludeWidgetStyles () {}, IncludeWidgetConfigurationStyles () {} })
        },
        getExtensionContext () { return { extensionId: manifest.id } },
        register (id) { registeredId = id },
        notifyLoadSucceeded () { notified = true }
      }

      const source = fs.readFileSync(path.join(__dirname, '..', 'web', script), 'utf8')
      vm.runInNewContext(source, { VSS })
      assert.equal(registeredId, contribution.id)
      assert.equal(notified, true)
    })
  }
}
