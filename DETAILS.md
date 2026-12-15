# Code Coverage Pizza - Azure DevOps Dashboard Widget

This extension provides a dashboard widget that shows a pizza (pie) graph of code coverage from the latest completed build for a list of selected pipeline IDs.

Features:
- Select a source project in the same organization (it can differ from the dashboard project), then select one or more pipelines via the configuration dialog (with a searchable list of available pipelines in the source project).
- The widget fetches the latest completed build per pipeline and aggregates line coverage from the Test Code Coverage REST API.
- Displays coverage as a colored pie with percentage and covered/total lines.
- Gracefully handles no builds/no coverage cases.

## Configuration
- Open the widget configuration, choose the source project, then choose pipelines. Use the search filter to quickly locate pipelines by name or id. Changing the source project clears the pipeline selection.
- If the project list cannot be loaded, type the source project name manually.
- The source project and selection are saved as custom settings and used by the widget to render pies. You can change them any time. Widgets configured before cross-project support keep using the dashboard project.
- Viewers need permission to read builds and test results in the source project.

## Notes
- Ensure your builds publish code coverage. The widget shows "No coverage data" if the latest build lacks coverage results.
- Colors: green (>= 80%), yellow (>= 50%), red (< 50%).
- Works with both YAML Pipelines (via the Pipelines API) and classic Build Definitions (fallback API).