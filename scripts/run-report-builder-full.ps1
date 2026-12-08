# Full Report Builder save test (every transaction type x Tabular / Summary / Pivot /
# Analytics, then dashboards, Intellegence Insights, the Excel workbook). Output is
# teed to report-builder-full-run-<date>.txt in the project root so progress can be
# read while the run is going. Start it fresh (no REPORT_RESUME) so the state holds
# only this run's results.
#   & .\scripts\run-report-builder-full.ps1
$date = Get-Date -Format 'yyyy-MM-dd'
$log = "report-builder-full-run-$date.txt"
Write-Host "Report Builder full run -> $log"
#   $env:REPORT_RESUME = '1'; & .\scripts\run-report-builder-full.ps1   continues an interrupted run (log appended)
npx playwright test tests/e2e/report-builder-save-test-workflow.noauth.spec.js --project=no-auth --reporter=line | Tee-Object -FilePath $log -Append
Write-Host "Report Builder full run finished: $log"
