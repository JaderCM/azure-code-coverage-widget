const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

async function setup () {
  const requests = []
  let factory
  const container = {
    cards: [],
    set innerHTML (value) {
      this.html = value
      this.cards = []
    },
    appendChild (card) { this.cards.push(card) }
  }
  const VSS = {
    init () {},
    ready (callback) { callback() },
    require (modules, callback) {
      callback({ IncludeWidgetStyles () {}, WidgetStatusHelper: { Success: () => 'success' } })
    },
    getExtensionContext () { return { extensionId: 'code-coverage-widget-dev' } },
    register (id, value) { factory = value },
    notifyLoadSucceeded () {},
    getAccessToken: async () => ({ token: 'test-token' }),
    getWebContext: () => ({ project: { name: 'A' }, collection: { name: 'test' } })
  }
  const fetch = url => {
    if (url.includes('/_apis/build/builds?')) {
      return new Promise(resolve => requests.push({ url, resolve }))
    }
    return Promise.resolve({ ok: true, json: async () => ({ name: 'Pipeline' }) })
  }
  const document = {
    getElementById: () => container,
    createElement: () => ({})
  }
  const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.js'), 'utf8')
  vm.runInNewContext(source, { VSS, document, fetch })
  return { widget: await factory(), requests, container }
}

function settings (project, pipelineIds) {
  return { customSettings: { data: JSON.stringify({ project, pipelineIds }) } }
}

function complete (request) {
  request.resolve({ ok: true, json: async () => ({ count: 0, value: [] }) })
}

test('a late widget load cannot append cards from the previous project', async () => {
  const { widget, requests, container } = await setup()
  widget.load(settings('A', [1]))
  widget.reload(settings('B', [2]))
  complete(requests[1])
  await new Promise(resolve => setImmediate(resolve))
  complete(requests[0])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(container.cards.length, 1)
  assert.match(container.cards[0].innerHTML, /Pipeline #2/)
})

test('a late widget load cannot replace an empty selection', async () => {
  const { widget, requests, container } = await setup()
  widget.load(settings('A', [1]))
  widget.reload(settings('B', []))
  complete(requests[0])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(container.cards.length, 0)
  assert.match(container.html, /Configure widget/)
})
