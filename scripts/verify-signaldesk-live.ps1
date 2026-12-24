<#
.SYNOPSIS
  SignalDesk deployed verification helper (PowerShell 5.1+).
  Prompts for inputs with safe defaults, never hardcodes secrets, and logs PASS/FAIL
  lines to .verification/live-pass.log. Stripe CLI replay commands are printed for
  manual execution; this script does not run Stripe CLI.
#>

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$LogPath = Join-Path $Root '.verification\live-pass.log'
$script:Failures = 0

function Prompt-Value {
  param([string]$Label, [string]$Default = '', [switch]$Secret)
  $suffix = if ($Default) { " [$Default]" } else { '' }
  if ($Secret) {
    $secure = Read-Host "$Label$suffix (hidden)" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  }
  $value = (Read-Host "$Label$suffix").Trim()
  if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
  return $value
}

function Write-Result {
  param([string]$Name, [bool]$Ok, [string]$Detail = '')
  $cleanDetail = ($Detail -replace '[\r\n]+', ' ')
  $line = '{0} | {1} | {2} | {3}' -f (Get-Date -Format o), $(if ($Ok) { 'PASS' } else { 'FAIL' }), $Name, $cleanDetail
  Write-Host $line
  Add-Content -LiteralPath $LogPath -Value $line
  if (-not $Ok) { $script:Failures += 1 }
}

function Invoke-Api {
  param([string]$Method, [string]$Url, [string]$Token = '', [object]$Body = $null)
  $headers = @{}
  if ($Token) { $headers.Authorization = "Bearer $Token" }
  $params = @{
    Method = $Method
    Uri = $Url
    Headers = $headers
    UseBasicParsing = $true
    TimeoutSec = 30
  }
  if ($null -ne $Body) {
    $params.ContentType = 'application/json'
    $params.Body = ($Body | ConvertTo-Json -Compress -Depth 10)
  }
  try {
    $resp = Invoke-WebRequest @params
    $text = [string]$resp.Content
    $status = [int]$resp.StatusCode
  } catch {
    $ex = $_.Exception
    if ($ex.Response) {
      $reader = New-Object System.IO.StreamReader($ex.Response.GetResponseStream())
      $text = $reader.ReadToEnd()
      $reader.Dispose()
      $status = [int]$ex.Response.StatusCode
    } else {
      $text = $ex.Message
      $status = 0
    }
  }
  $json = $null
  try { if ($text.TrimStart().StartsWith('{') -or $text.TrimStart().StartsWith('[')) { $json = $text | ConvertFrom-Json } } catch {}
  return @{ Status = $status; Text = $text; Json = $json }
}

function Has-Prop {
  param($Object, [string]$Name)
  return ($null -ne $Object) -and ($null -ne $Object.PSObject.Properties[$Name])
}

function Get-SessionToken {
  param([string]$Email, [string]$Label)
  $req = Invoke-Api 'POST' "$APP/api/auth/request-otp" '' @{ email = $Email }
  if ($req.Status -ne 200) {
    Write-Result "otp-request-$Label" $false "status=$($req.Status)"
    return $null
  }
  if (Has-Prop $req.Json 'previewCode') {
    Write-Host "Preview code for ${Label}: $($req.Json.previewCode)"
  }
  $code = (Read-Host "6-digit OTP code for $Label").Trim()
  $ver = Invoke-Api 'POST' "$APP/api/auth/verify-otp" '' @{ email = $Email; code = $code }
  $ok = ($ver.Status -eq 200) -and (Has-Prop $ver.Json 'token')
  Write-Result "otp-verify-$Label" $ok "status=$($ver.Status)"
  if (-not $ok) { return $null }
  return [string]$ver.Json.token
}

function Test-FeatureFlag {
  param(
    [string]$Flag,
    [string]$Method,
    [string]$RoutePath,
    [object]$Body,
    [string]$ExpectedMessage
  )
  $off = @{}
  $off[$Flag] = $false
  $on = @{}
  $on[$Flag] = $true
  $setOff = Invoke-Api 'PATCH' "$APP/api/superadmin/accounts/$USER_ID" $SA_TOKEN $off
  Write-Result "$Flag set false" ($setOff.Status -eq 200) "status=$($setOff.Status)"
  try {
    $res = Invoke-Api $Method "$APP$RoutePath" $SUB_TOKEN $Body
    $snippet = $res.Text.Substring(0, [Math]::Min(180, $res.Text.Length))
    $ok = ($res.Status -eq 403) -and ($res.Text -like "*$ExpectedMessage*")
    Write-Result "$Flag route 403" $ok "status=$($res.Status) body=$snippet"
  } finally {
    $restore = Invoke-Api 'PATCH' "$APP/api/superadmin/accounts/$USER_ID" $SA_TOKEN $on
    Write-Result "$Flag restored true" ($restore.Status -eq 200) "status=$($restore.Status)"
  }
}

# ------------------------- inputs (no hardcoded secrets) -------------------------
New-Item -ItemType Directory -Path (Split-Path -Parent $LogPath) -Force | Out-Null
$APP = Prompt-Value 'Deployed Vercel APP URL' 'https://YOUR-PROJECT.vercel.app'
$OWNER_EMAIL = Prompt-Value 'SUPERADMIN_EMAILS owner email' 'maistermind@gmail.com'
$SUB_EMAIL = Prompt-Value 'Normal subscriber email' 'subscriber@example.com'
$TEABLE = Prompt-Value 'Teable API base URL' 'https://app.teable.io/api'
$TTOKEN = Prompt-Value 'Teable API token' '' -Secret
$USERS = Prompt-Value 'Teable Users table ID' ''
$WEBHOOK_ENDPOINT = Prompt-Value 'Stripe test webhook endpoint ID (optional)' ''

Set-Content -LiteralPath $LogPath -Value "# SignalDesk live verification $(Get-Date -Format o) | APP=$APP"

if ($APP -like '*YOUR-PROJECT*') {
  Write-Result 'input-app' $false 'replace placeholder Vercel URL'
  exit 1
}
if (-not $TTOKEN -or -not $USERS) {
  Write-Result 'input-teable' $false 'Teable token and Users table ID are required'
  exit 1
}

# ------------------------- 1. health -------------------------
$health = Invoke-Api 'GET' "$APP/api/health"
Write-Result 'health' (($health.Status -eq 200) -and (Has-Prop $health.Json 'ok') -and $health.Json.ok) "status=$($health.Status)"

# ------------------------- 2. role gate -------------------------
$anon = Invoke-Api 'GET' "$APP/api/superadmin/accounts"
Write-Result 'superadmin-unauth-401' ($anon.Status -eq 401) "status=$($anon.Status)"

$SUB_TOKEN = Get-SessionToken $SUB_EMAIL 'subscriber'
$SA_TOKEN = Get-SessionToken $OWNER_EMAIL 'SuperAdmin'
if (-not $SUB_TOKEN -or -not $SA_TOKEN) { exit 1 }

$subGet = Invoke-Api 'GET' "$APP/api/superadmin/accounts" $SUB_TOKEN
Write-Result 'superadmin-subscriber-get-403' ($subGet.Status -eq 403) "status=$($subGet.Status)"
$subPatch = Invoke-Api 'PATCH' "$APP/api/superadmin/accounts/any" $SUB_TOKEN @{ saved_leads_limit = 50 }
Write-Result 'superadmin-subscriber-patch-403' ($subPatch.Status -eq 403) "status=$($subPatch.Status)"
$ownerGet = Invoke-Api 'GET' "$APP/api/superadmin/accounts?q=$SUB_EMAIL" $SA_TOKEN
$ownerOk = ($ownerGet.Status -eq 200) -and (Has-Prop $ownerGet.Json 'items') -and ($ownerGet.Json.items.Count -gt 0)
Write-Result 'superadmin-owner-200' $ownerOk "status=$($ownerGet.Status)"
if (-not $ownerOk) { exit 1 }

$USER_ID = [string]$ownerGet.Json.items[0].id
Write-Host "Teable Users record id: $USER_ID"

# ------------------------- 3. cap override + credit delta + redaction -------------------------
$before = Invoke-Api 'GET' "$TEABLE/table/$USERS/record/$USER_ID" $TTOKEN
$beforeCredits = if ($before.Status -eq 200 -and (Has-Prop $before.Json 'fields')) { [int]$before.Json.fields.lead_pack_credits } else { 0 }
Write-Result 'teable-before-read' ($before.Status -eq 200) "status=$($before.Status) lead_pack_credits=$beforeCredits"

$patch = @{
  saved_leads_limit = 50
  saved_leads_limit_override = $true
  lead_pack_credits_delta = 10
  pricing_notes_override = 'Helper script check - internal note only, no Stripe price change'
}
$saPatch = Invoke-Api 'PATCH' "$APP/api/superadmin/accounts/$USER_ID" $SA_TOKEN $patch
Write-Result 'superadmin-cap-and-credit-patch' ($saPatch.Status -eq 200) "status=$($saPatch.Status)"

$after = Invoke-Api 'GET' "$TEABLE/table/$USERS/record/$USER_ID" $TTOKEN
$fields = if ($after.Status -eq 200) { $after.Json.fields } else { $null }
$afterCredits = if ($fields -and (Has-Prop $fields 'lead_pack_credits')) { [int]$fields.lead_pack_credits } else { -1 }
$audit = if ($fields -and (Has-Prop $fields 'admin_audit_json')) { [string]$fields.admin_audit_json } else { '' }
$teableOk = ($after.Status -eq 200) -and
  ($fields.saved_leads_limit -eq 50) -and
  ([bool]$fields.saved_leads_limit_override -eq $true) -and
  ($afterCredits -eq ($beforeCredits + 10)) -and
  ($audit -like '*lead_pack_credit_adjust*') -and
  (Has-Prop $fields 'pricing_notes_override')
Write-Result 'teable-snake-case-readback' $teableOk "status=$($after.Status) limit=$($fields.saved_leads_limit) override=$($fields.saved_leads_limit_override) credits=$beforeCredits->$afterCredits audit=$($audit -like '*lead_pack_credit_adjust*')"

$me = Invoke-Api 'GET' "$APP/api/auth/me" $SUB_TOKEN
$meUser = if ($me.Status -eq 200) { $me.Json.user } else { $null }
$meOk = ($me.Status -eq 200) -and
  ($meUser.saved_leads_limit -eq 50) -and
  (-not (Has-Prop $meUser 'pricing_notes_override')) -and
  (-not (Has-Prop $meUser 'admin_audit_json'))
Write-Result 'auth-me-no-note-leak' $meOk "status=$($me.Status) limit=$($meUser.saved_leads_limit) notesHidden=$(-not (Has-Prop $meUser 'pricing_notes_override')) auditHidden=$(-not (Has-Prop $meUser 'admin_audit_json'))"

# ------------------------- 4. feature flags -------------------------
$leadsRes = Invoke-Api 'GET' "$APP/api/leads" $SUB_TOKEN
$LEAD_ID = if ($leadsRes.Status -eq 200 -and $leadsRes.Json.leads.Count -gt 0) { [string]$leadsRes.Json.leads[0].id } else { 'lead_sample_northstar_rfp' }
Write-Result 'lead-id-for-flag-tests' ($leadsRes.Status -eq 200) "status=$($leadsRes.Status) lead_id=$LEAD_ID"

Test-FeatureFlag -Flag 'feature_bid_vault' -Method 'PATCH' -RoutePath '/api/profile' `
  -Body @{ bid_vault = @{ bio = 'helper check blocked' } } `
  -ExpectedMessage 'Bid Vault is disabled for this account.'

Test-FeatureFlag -Flag 'feature_pdf_exports' -Method 'POST' -RoutePath '/api/proposals/generate' `
  -Body @{ lead_id = $LEAD_ID; mode = 'PDF Proposal' } `
  -ExpectedMessage 'PDF exports are disabled for this account.'

Test-FeatureFlag -Flag 'feature_outreach_scripts' -Method 'POST' -RoutePath '/api/proposals/generate' `
  -Body @{ lead_id = $LEAD_ID; mode = 'Outreach Script' } `
  -ExpectedMessage 'Outreach scripts are disabled for this account.'

# ------------------------- 5. Stripe CLI printout (manual) -------------------------
$endpointFlag = if ($WEBHOOK_ENDPOINT) { " --webhook-endpoint=$WEBHOOK_ENDPOINT" } else { '' }
Write-Host @"

===== Manual Stripe CLI checks (test mode only) =====
Terminal 1, only if using CLI forwarding (remember to set Vercel STRIPE_WEBHOOK_SECRET to the printed whsec):
  stripe listen --forward-to "$APP/api/stripe/webhook"

Terminal 2 - $300 / 10-lead pack (cap 50 must be preserved):
  stripe trigger checkout.session.completed --add "checkout_session:metadata[user_id]=$USER_ID" --add 'checkout_session:metadata[pack_type]=10_qualified_leads_300'
  stripe events list --limit 5
  stripe events resend "evt_PASTE_CHECKOUT_ID"$endpointFlag

Monthly renewal (cap 50 must be preserved):
  stripe trigger invoice.payment_succeeded --add "invoice:metadata[user_id]=$USER_ID"
  stripe events list --limit 5
  stripe events resend "evt_PASTE_INVOICE_ID"$endpointFlag

Cancellation downgrade (tier Free, cap 50 still preserved):
  stripe trigger customer.subscription.deleted --add "subscription:metadata[user_id]=$USER_ID"
  stripe events list --limit 5
  stripe events resend "evt_PASTE_CANCEL_ID"$endpointFlag

Verify after each step with:
  curl.exe -s -H "Authorization: Bearer $TTOKEN" "$TEABLE/table/$USERS/record/$USER_ID"
=====================================================
"@
Write-Result 'stripe-cli-commands-printed' $true 'manual execution + PASS checklist update required'

Write-Host "Log written to: $LogPath"
if ($script:Failures -gt 0) { Write-Host "TOTAL FAILURES: $($script:Failures)"; exit 1 }
