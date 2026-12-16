const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

function deferred () {
  let resolve
  const promise = new Promise(r => { resolve = r })
  return { promise, resolve }
}

function response (value, status = 200) {
  return {
    ok: status === 200,
    status,
    statusText: status === 200 ? 'OK' : 'Forbidden',
    json: async () => ({ value }),
    text: async () => 'Access denied'
  }
}

function element () {
  return {
    value: '',
    style: {},
    disabled: false,
    options: [],
    handlers: {},
    set innerHTML (value) { if (value === '') this.options = [] },
    get selectedOptions () { return this.options.filter(option => option.selected) },
    appendChild (option) { this.options.push(option) },
    addEventListener (event, handler) { this.handlers[event] = handler }
  }
}

async function setup () {
  const elements = Object.fromEntries(
    ['pipelines', 'search', 'refresh', 'project', 'project-manual-row', 'project-manual',
      'project-apply', 'project-error', 'error'].map(id => [id, element()])
  )
  const requests = []
  let factory
  const helpers = {
    IncludeWidgetConfigurationStyles () {},
    WidgetEvent: { ConfigurationChange: 'change', Args: settings => settings },
    WidgetStatusHelper: { Success: () => 'success' },
    WidgetConfigurationSave: { Valid: settings => settings }
  }
  const VSS = {
    init () {},
    ready (callback) { callback() },
    require (modules, callback) { callback(helpers) },
    getExtensionContext () { return { extensionId: 'code-coverage-widget-dev' } },
    register (id, value) { factory = value },
    notifyLoadSucceeded () {},
    getAccessToken: async () => ({ token: 'test-token' }),
    getConfiguration: () => ({}),
    getWebContext: () => ({ project: { name: 'A' }, collection: { name: 'test' } })
  }
  const fetch = url => {
    if (url.includes('/_apis/projects?')) {
      return Promise.resolve(response([{ name: 'A' }, { name: 'B' }, { name: 'C' }]))
    }
    const request = deferred()
    requests.push({ url, ...request })
    return request.promise
  }
  const document = {
    getElementById: id => elements[id],
    createElement: () => element()
  }
  const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'config.js'), 'utf8')
  vm.runInNewContext(source, { VSS, document, window: {}, fetch })
  const widget = await factory()
  const loading = widget.load({ customSettings: { data: '{"pipelineIds":[1]}' } }, { notify () {} })
  await new Promise(resolve => setImmediate(resolve))
  requests.shift().resolve(response([{ id: 1, name: 'Pipeline A' }]))
  await loading
  return { elements, requests, widget }
}

test('project changes clear the old list and ignore late successful responses', async () => {
  const { elements, requests, widget } = await setup()
  assert.equal(elements.pipelines.options[0].selected, true)

  elements.project.value = 'B'
  const loadingB = elements.project.handlers.change()
  assert.equal(elements.pipelines.disabled, true)
  assert.equal(elements.pipelines.options.length, 0)

  elements.project.value = 'C'
  const loadingC = elements.project.handlers.change()
  requests[1].resolve(response([{ id: 3, name: 'Pipeline C' }]))
  await loadingC
  requests[0].resolve(response([{ id: 2, name: 'Pipeline B' }]))
  await loadingB

  assert.equal(elements.pipelines.disabled, false)
  assert.deepEqual(elements.pipelines.options.map(option => option.value), ['3'])
  assert.deepEqual(JSON.parse(widget.onSave().data), { project: 'C', pipelineIds: [] })
})

test('a late failed request cannot erase the current project list or display an error', async () => {
  const { elements, requests } = await setup()
  elements.project.value = 'B'
  const loadingB = elements.project.handlers.change()
  requests[0].resolve(response([], 403))
  await new Promise(resolve => setImmediate(resolve))

  elements.project.value = 'C'
  const loadingC = elements.project.handlers.change()
  requests[2].resolve(response([{ id: 3, name: 'Pipeline C' }]))
  await loadingC
  requests[1].resolve(response([], 403))
  await loadingB

  assert.deepEqual(elements.pipelines.options.map(option => option.value), ['3'])
  assert.equal(elements.error.textContent, '')
  assert.equal(elements.pipelines.disabled, false)
})

test('an older response cannot re-enable the list while the current request is pending', async () => {
  const { elements, requests } = await setup()
  elements.project.value = 'B'
  const loadingB = elements.project.handlers.change()
  elements.project.value = 'C'
  const loadingC = elements.project.handlers.change()

  requests[0].resolve(response([{ id: 2, name: 'Pipeline B' }]))
  await loadingB
  assert.equal(elements.pipelines.disabled, true)
  assert.equal(elements.pipelines.options.length, 0)

  requests[1].resolve(response([{ id: 3, name: 'Pipeline C' }]))
  await loadingC
  assert.equal(elements.pipelines.disabled, false)
  assert.deepEqual(elements.pipelines.options.map(option => option.value), ['3'])
})

test('refresh preserves the selected pipeline for the same project', async () => {
  const { elements, requests, widget } = await setup()
  const loading = elements.refresh.handlers.click()
  assert.equal(elements.pipelines.disabled, true)
  requests[0].resolve(response([{ id: 1, name: 'Pipeline A' }]))
  await loading

  assert.equal(elements.pipelines.options[0].selected, true)
  assert.deepEqual(JSON.parse(widget.onSave().data), { project: 'A', pipelineIds: [1] })
})
