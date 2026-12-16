# Code Coverage Pizza - Azure DevOps Dashboard Widget

## How it works
- The configuration dialog lets you pick a **source project** in the same organization, which can differ from the dashboard project, and then select pipelines from that project. One source project per widget; changing it clears the pipeline selection because pipeline IDs are scoped to a project.
- The project list is retrieved using `GET _apis/projects` (requires the `vso.project` scope). If projects cannot be listed — for example, an organization admin has not approved the new scope yet — you can type the source project name manually instead.
- Settings are saved as `{ "project": "<source project>", "pipelineIds": [...] }`. Widgets configured before cross-project support have no saved project and keep using the dashboard project.
- Pipelines list is retrieved using `GET {project}/_apis/pipelines` (and falls back to `GET {project}/_apis/build/definitions` if needed).
- Viewers need permission to read builds and test results in the source project; without it, the affected cards show an access error instead of coverage.
- For each selected pipeline ID, the widget queries the latest completed build via `GET _apis/build/builds?definitions={id}&$top=1&statusFilter=completed&queryOrder=finishTimeDescending`.
- Code coverage is read from `GET _apis/test/codecoverage?buildId={buildId}&flags=7` and the "Lines" coverage stats are aggregated.
- Calls are authenticated using the extension SDK access token.

## Build/Run
This extension is pure static HTML/JS and bundles the Azure DevOps Extension SDK locally (no external CDN dependency). No build step is required.
The SDK's MIT license is included in `web/VSS.SDK.LICENSE.txt`.

### Package and publish
1. Update `vss-extension.json` with your `publisher` and repository link.
2. Install project dependencies, including the Extension SDK: `npm ci`
3. Install `tfx-cli` if needed: `npm i -g tfx-cli`
4. Create a VSIX: `tfx extension create --manifest-globs vss-extension.json`
5. Publish to your publisher: `tfx extension publish --publisher <publisher>`
6. Install the extension into your Azure DevOps organization and add the widget to a dashboard.