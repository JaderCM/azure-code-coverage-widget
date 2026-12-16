(function(){
  let loadSequence = 0;

  function formatPct(n){
    if (isNaN(n)) return "-";
    return (Math.round(n * 10) / 10).toFixed(1) + "%";
  }

  function escapeHtml(value){
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function svgPie(percent){
    // percent: 0..100
    const pct = Math.max(0, Math.min(100, percent));
    const r = 70;
    const c = 80;
    const circ = 2 * Math.PI * r;
    const covered = circ * (pct / 100);
    const uncovered = circ - covered;
    const coverageIndex = pct >= 80 ? 2 : (pct >= 50 ? 1 : 0);
    return `
      <svg viewBox="0 0 160 160" class="pie">
        <circle cx="${c}" cy="${c}" r="${r}" stroke="#f3f2f1" stroke-width="16" fill="none" />
        <circle cx="${c}" cy="${c}" r="${r}" coverage-index="${coverageIndex}" stroke-width="16" fill="none"
                stroke-dasharray="${covered} ${uncovered}" transform="rotate(-90 ${c} ${c})" stroke-linecap="butt"/>
        <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" font-size="22" fill="rgba(var(--palette-neutral-100, 0, 0, 0), 1)" font-weight="600">${formatPct(pct)}</text>
      </svg>
    `;
  }

  async function authFetch(url, accessToken){
    const res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json'
      }
    });
    if (!res.ok) {
      const text = await res.text().catch(()=>"");
      let detail = text;
      try {
        const parsed = JSON.parse(text);
        detail = parsed.message || text;
      } catch(e) { /* keep raw text */ }
      const err = new Error(`HTTP ${res.status} ${res.statusText}: ${String(detail).slice(0, 300)}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  function renderEmpty(container, message, title){
    container.innerHTML = `<div>
        <div class="title">${escapeHtml(title)}</div>
        <div class="empty">
          <span>${escapeHtml(message)}</span>
          <img src="img/configure.png">
        </div>
      </div>`;
  }

  function makeCard({name, id, pct, lines, covered, buildId, error, project}){
    const div = document.createElement('div');
    div.className = 'card';
    div.innerHTML = `
      <div class="title" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
      <div class="subtitle">Pipeline #${id}${buildId ? ` • Build #${buildId}` : ''}${project ? ` • ${escapeHtml(project)}` : ''}</div>
      ${error ? `<div class="error">${escapeHtml(error)}</div>` : svgPie(pct)}
      ${!error && lines != null ? `<div class="legend">${covered}/${lines} lines covered</div>` : ''}
    `;
    return div;
  }

  async function getLatestBuildForDefinition(baseUrl, project, definitionId, accessToken){
    const url = `${baseUrl}/${encodeURIComponent(project)}/_apis/build/builds?definitions=${definitionId}&$top=1&statusFilter=completed&queryOrder=finishTimeDescending&api-version=7.1`;
    const json = await authFetch(url, accessToken);
    return json.count > 0 ? json.value[0] : null;
  }

  async function getCoverageForBuild(baseUrl, project, buildId, accessToken){
    const url = `${baseUrl}/${encodeURIComponent(project)}/_apis/test/codecoverage?buildId=${buildId}&flags=7&api-version=7.1`;
    const json = await authFetch(url, accessToken);
    let total = 0, covered = 0;
    if (json && Array.isArray(json.value) && json.value.length > 0) {
      const entry = json.value[0];
      const modules = Array.isArray(entry.modules) ? entry.modules : [];
      for (const m of modules) {
        const st = m && m.statistics ? m.statistics : {};
        const lc = Number(st.linesCovered ?? 0);
        const lnc = Number(st.linesNotCovered ?? 0);
        covered += lc;
        total += lc + lnc;
      }
    }
    if (total === 0) return {pct: null, total: 0, covered: 0};
    return {pct: (covered/total)*100, total, covered};
  }

  async function getPipelineName(baseUrl, project, pipelineId, accessToken){
    // Try pipelines API first, fallback to build definition API
    try{
      const p = await authFetch(`${baseUrl}/${encodeURIComponent(project)}/_apis/pipelines/${pipelineId}?api-version=7.1-preview.1`, accessToken);
      if (p && p.name) return p.name;
    }catch(e){ /* ignore and fallback */ }
    try{
      const d = await authFetch(`${baseUrl}/${encodeURIComponent(project)}/_apis/build/definitions/${pipelineId}?api-version=7.1`, accessToken);
      if (d && d.name) return d.name;
    }catch(e){ }
    return `Pipeline ${pipelineId}`;
  }
  
  function describeProjectError(err, project){
    if (err && (err.status === 401 || err.status === 403)) {
      return `No access to project "${project}". Check that you can read builds and test results in that project.`;
    }
    if (err && err.status === 404) {
      return `Project "${project}" was not found, or you do not have access to it.`;
    }
    return (err && err.message) || String(err);
  }

  async function loadData(data, accessToken) {
    const request = ++loadSequence;
    let parsedData = null;
    try {
      const raw = data && data.customSettings && data.customSettings.data;
      parsedData = raw ? JSON.parse(raw) : null;
    } catch(e) { parsedData = null; }
    const pipelineIds = parsedData?.pipelineIds ?? [];
    const title = data?.name ?? 'Code Coverage Widget';
    const container = document.getElementById('container');

    const webContext = VSS.getWebContext();
    const dashboardProject = webContext.project && webContext.project.name;
    // Backward compatibility: settings saved before cross-project support
    // have no project, and their pipelineIds belong to the dashboard project.
    const project = (parsedData && parsedData.project) || dashboardProject;
    if (!project){
      renderEmpty(container, 'No project context', title);
      return;
    }
    const cardProject = project !== dashboardProject ? project : null;
    
    if (pipelineIds.length === 0) {
      renderEmpty(container, 'Configure widget', title);
      return;
    }

    const baseUrl = `https://dev.azure.com/${encodeURIComponent(webContext.collection.name)}`;

    container.innerHTML = '';

    const results = [];
    for (const pid of pipelineIds){
      results.push((async () => {
        try{
          const [build, name] = await Promise.all([
            getLatestBuildForDefinition(baseUrl, project, pid, accessToken),
            getPipelineName(baseUrl, project, pid, accessToken)
          ]);
          if (!build){
            return {id: pid, name, project: cardProject, error: 'No completed builds found.'};
          }
          const coverage = await getCoverageForBuild(baseUrl, project, build.id, accessToken);
          if (coverage.pct == null){
            return {id: pid, name, buildId: build.id, project: cardProject, error: 'No coverage data.'};
          }
          return {id: pid, name, buildId: build.id, project: cardProject, pct: coverage.pct, lines: coverage.total, covered: coverage.covered};
        }catch(e){
          return {id: pid, name: `Pipeline ${pid}`, project: cardProject, error: describeProjectError(e, project)};
        }
      })());
    }

    const resolved = await Promise.all(results);
    if (request !== loadSequence) return;
    for (const r of resolved){
      container.appendChild(makeCard(r));
    }
  }

  async function run(){
    VSS.init({
      explicitNotifyLoaded: true,
      usePlatformStyles: true,
      usePlatformScripts: true
    })

    await VSS.ready(() => {
      VSS.require(["TFS/Dashboards/WidgetHelpers"], async function (WidgetHelpers) {
        WidgetHelpers.IncludeWidgetStyles();
        VSS.register(VSS.getExtensionContext().extensionId, async function () {
          const accessToken = (await VSS.getAccessToken()).token
          return {
            load: function (data) {
              loadData(data, accessToken)
              return WidgetHelpers.WidgetStatusHelper.Success()
            },
            reload: function (data) {
              loadData(data, accessToken)
              return WidgetHelpers.WidgetStatusHelper.Success()
            }
          }
        })
        VSS.notifyLoadSucceeded()
      })
    })
  }

  run().catch(err => {
    const container = document.getElementById('container');
    if (container) container.innerHTML = `<div class="error">Failed to load widget: ${escapeHtml(err.message || err)}</div>`;
    try { VSS.notifyLoadFailed(err.message || String(err)); } catch(e) {}
  });
})();