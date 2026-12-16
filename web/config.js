(function () {
  // Set by loadData so onSave can read the current project + selection.
  let getCurrentSettings = null

  function setError (msg) {
    const el = document.getElementById('error')
    el.textContent = msg || ''
    el.style.display = msg ? 'block' : 'none'
  }

  function setProjectError (msg) {
    const el = document.getElementById('project-error')
    if (!el) return
    el.textContent = msg || ''
    el.style.display = msg ? 'block' : 'none'
  }

  async function authFetch (url, accessToken) {
    const res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json'
      }
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      let detail = text
      try {
        const parsed = JSON.parse(text)
        detail = parsed.message || text
      } catch (e) { /* keep raw text */ }
      const err = new Error(`HTTP ${res.status} ${res.statusText}: ${String(detail).slice(0, 300)}`)
      err.status = res.status
      throw err
    }
    return res.json()
  }

  function applySelection (select, selectedIds) {
    const set = new Set((selectedIds || []).map(String))
    for (const opt of select.options) {
      opt.selected = set.has(opt.value)
    }
  }

  function getSelected (select) {
    const ids = []
    for (const opt of select.selectedOptions) ids.push(parseInt(opt.value, 10))
    return ids
  }

  function parseSavedSettings (data) {
    try {
      const raw = data && data.customSettings && data.customSettings.data
      return raw ? JSON.parse(raw) : null
    } catch (e) {
      return null
    }
  }

  async function listProjects (baseUrl, accessToken) {
    // Requires the vso.project scope (see vss-extension.json). Callers must
    // handle failure: installations that have not approved the new scope yet
    // fall back to typing the project name manually.
    const projects = []
    let continuationToken = null
    do {
      const tokenParam = continuationToken
        ? `&continuationToken=${encodeURIComponent(continuationToken)}`
        : ''
      const page = await authFetch(
        `${baseUrl}/_apis/projects?$top=1000${tokenParam}&api-version=7.1`, accessToken)
      if (Array.isArray(page.value)) {
        for (const p of page.value) {
          if (p && p.name) projects.push(p.name)
        }
      }
      continuationToken = page.continuationToken || null
    } while (continuationToken)
    projects.sort((a, b) => a.localeCompare(b))
    return projects
  }

  async function listPipelines (baseUrl, project, accessToken) {
    const encodedProject = encodeURIComponent(project)
    // Prefer Pipelines API (works for YAML). Fallback to Build Definitions.
    try {
      const p = await authFetch(`${baseUrl}/${encodedProject}/_apis/pipelines?api-version=7.1-preview.1`, accessToken)
      if (Array.isArray(p.value) && p.value.length) {
        return p.value.map(x => ({ id: x.id, name: x.name }))
      }
    } catch (e) { /* ignore, fallback */ }
    const d = await authFetch(`${baseUrl}/${encodedProject}/_apis/build/definitions?api-version=7.1-preview.7`, accessToken)
    if (Array.isArray(d.value)) {
      return d.value.map(x => ({ id: x.id, name: x.name }))
    }
    return []
  }

  function filterList (full, term) {
    if (!term) return full
    const t = term.toLowerCase()
    return full.filter(p => String(p.id).includes(t) || (p.name && p.name.toLowerCase().includes(t)))
  }

  function describePipelineError (err, project) {
    if (err && (err.status === 401 || err.status === 403)) {
      return `No access to pipelines in project "${project}". Check that you can read builds in that project, then refresh. (${err.message})`
    }
    if (err && err.status === 404) {
      return `Project "${project}" was not found, or you do not have access to it. Check the project name and your permissions. (${err.message})`
    }
    return (err && err.message) || String(err)
  }

  async function loadData (config, select, accessToken, data = null) {
    const webContext = VSS.getWebContext()
    const dashboardProject = webContext.project && webContext.project.name
    const baseUrl = `https://dev.azure.com/${encodeURIComponent(webContext.collection.name)}`

    const search = document.getElementById('search')
    const refresh = document.getElementById('refresh')
    const projectSelect = document.getElementById('project')
    const manualRow = document.getElementById('project-manual-row')
    const manualInput = document.getElementById('project-manual')
    const manualApply = document.getElementById('project-apply')

    // Backward compatibility: settings saved before this feature have no
    // project, and their pipelineIds belong to the dashboard project.
    const saved = parseSavedSettings(data)
    let currentProject = (saved && saved.project) || dashboardProject
    let selectedIds = (saved && saved.pipelineIds) || []
    window.allPipelines = []

    // Read from state, not the DOM: right after a project change the list
    // may still show the previous project's pipelines until reload finishes.
    getCurrentSettings = () => ({ project: currentProject, pipelineIds: selectedIds.slice() })

    function notify () {
      if (config && config.notify) {
        config.notify({ project: currentProject, pipelineIds: selectedIds })
      }
    }

    async function changeProject (nextProject) {
      const trimmed = (nextProject || '').trim()
      if (!trimmed) {
        setProjectError('Enter a source project name.')
        return
      }
      if (trimmed !== currentProject) {
        currentProject = trimmed
        // Pipeline IDs are scoped to a project, so the previous selection
        // is meaningless in the new project.
        selectedIds = []
        search.value = ''
        notify()
      }
      setProjectError('')
      await reload(baseUrl, currentProject, selectedIds, accessToken, select, search)
    }

    function renderProjectOptions (projectNames) {
      projectSelect.innerHTML = ''
      const names = projectNames.slice()
      // Keep the saved/current project selectable even when it is missing
      // from the list (renamed, or no longer accessible), instead of
      // silently switching the configuration to another project.
      if (currentProject && !names.includes(currentProject)) {
        names.unshift(currentProject)
      }
      for (const name of names) {
        const opt = document.createElement('option')
        opt.value = name
        opt.textContent = name === dashboardProject ? `${name} (dashboard project)` : name
        projectSelect.appendChild(opt)
      }
      projectSelect.value = currentProject
    }

    search.addEventListener('input', () => render(selectedIds, select, search))
    select.addEventListener('change', () => {
      selectedIds = getSelected(select)
      notify()
    })
    projectSelect.addEventListener('change', () => changeProject(projectSelect.value))
    manualApply.addEventListener('click', () => changeProject(manualInput.value))
    manualInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        changeProject(manualInput.value)
      }
    })
    refresh.addEventListener('click', () =>
      reload(baseUrl, currentProject, selectedIds, accessToken, select, search))

    // Populate the project selector. If listing projects fails (for example
    // the vso.project scope has not been approved for this installation yet),
    // keep the configuration usable with a manual project name field.
    try {
      const projectNames = await listProjects(baseUrl, accessToken)
      renderProjectOptions(projectNames)
      manualRow.style.display = 'none'
      projectSelect.disabled = false
    } catch (e) {
      renderProjectOptions(currentProject ? [currentProject] : [])
      projectSelect.disabled = true
      manualInput.value = currentProject || ''
      manualRow.style.display = 'flex'
      setProjectError(
        `Could not list the projects in this organization (${(e && e.message) || e}). ` +
        'Type the source project name manually below; pipelines are still loaded from that project.')
    }

    await reload(baseUrl, currentProject, selectedIds, accessToken, select, search)
  }

  async function reload (baseUrl, project, selectedIds, accessToken, select, search) {
    setError('')
    try {
      window.allPipelines = await listPipelines(baseUrl, project, accessToken)
      render(selectedIds, select, search)
      if (!window.allPipelines.length) {
        setError(`No pipelines found in project "${project}". If you expected pipelines there, check the project name and that you can read builds in that project.`)
      }
    } catch (e) {
      window.allPipelines = []
      render([], select, search)
      setError(describePipelineError(e, project))
    }
  }

  function render (selectedIds, select, search) {
    const filtered = filterList(window.allPipelines || [], search.value)
    select.innerHTML = ''
    for (const p of filtered) {
      const opt = document.createElement('option')
      opt.value = String(p.id)
      opt.textContent = `${p.name} (#${p.id})`
      select.appendChild(opt)
    }
    applySelection(select, selectedIds)
  }

  async function run () {
    VSS.init({
      explicitNotifyLoaded: true,
      usePlatformStyles: true,
      usePlatformScripts: true
    })

    await VSS.ready(() => {
      VSS.require(['TFS/Dashboards/WidgetHelpers'], async function (WidgetHelpers) {
        WidgetHelpers.IncludeWidgetConfigurationStyles()
        VSS.register(`${VSS.getExtensionContext().extensionId}-configuration`, async function () {
          const select = document.getElementById('pipelines')
          const accessToken = (await VSS.getAccessToken()).token
          const config = VSS.getConfiguration()
          return {
            load: async function (data, widgetConfigurationContext) {
              config.notify = function (notifyData) {
                const customSettings = { data: JSON.stringify(notifyData) }
                const eventName = WidgetHelpers.WidgetEvent.ConfigurationChange
                const eventArgs = WidgetHelpers.WidgetEvent.Args(customSettings)
                widgetConfigurationContext.notify(eventName, eventArgs)
              }
              await loadData(config, select, accessToken, data)
              return WidgetHelpers.WidgetStatusHelper.Success()
            },
            onSave: function () {
              const settings = getCurrentSettings
                ? getCurrentSettings()
                : { pipelineIds: getSelected(select) }
              const customSettings = { data: JSON.stringify(settings) }
              return WidgetHelpers.WidgetConfigurationSave.Valid(customSettings)
            }
          }
        })
        VSS.notifyLoadSucceeded()
      })
    })
  }

  run().catch(err => {
    setError(err.message || String(err))
    try { VSS.notifyLoadFailed(err.message || String(err)) } catch (e) {}
  })
})()
