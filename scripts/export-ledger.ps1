$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Web.Extensions
$serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$serializer.MaxJsonLength = 67108864

$raw = [IO.File]::ReadAllText('C:\Users\DELL\company-performance-dashboard\data\masters.js')
$raw = $raw -replace '^window\.MASTERS = ', ''
$raw = $raw.Trim().TrimEnd(';')
$masters = $serializer.DeserializeObject($raw)

function Normalize-Name($value) {
  if ($null -eq $value) { return "" }
  $text = ([string]$value).ToUpper().Trim()
  $text = [regex]::Replace($text, "[^A-Z0-9 ]", " ")
  $text = [regex]::Replace($text, "\s+", " ").Trim()
  return $text
}

$names = @{}
foreach ($merchant in $masters.merchants) {
  $key = Normalize-Name $merchant.name
  if ($key.Length -ge 4 -and -not $names.ContainsKey($key)) {
    $names[$key] = @{ name = [string]$merchant.name; rep = [string]$merchant.rep }
  }
}
$partners = @{}
foreach ($partner in $masters.partners) {
  $key = Normalize-Name $partner.name
  if ($key.Length -ge 4 -and -not $partners.ContainsKey($key)) {
    $partners[$key] = [string]$partner.name
  }
}

function To-Number($value) {
  $text = ([string]$value).Trim() -replace ",", ""
  $parsed = 0.0
  if ([double]::TryParse($text, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$parsed)) { return $parsed }
  return 0.0
}

function Parse-TxnDate($value) {
  $text = ([string]$value).Trim().Trim('"')
  $parsed = [datetime]::MinValue
  if ([datetime]::TryParseExact($text, "dd/MM/yyyy, HH:mm:ss", [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$parsed)) {
    return $parsed
  }
  return $null
}

$seen = New-Object 'System.Collections.Generic.HashSet[string]'
$txns = New-Object System.Collections.Generic.List[object]
$dupes = 0
$files = @(
  'C:\Users\DELL\Downloads\January 2026.csv',
  'C:\Users\DELL\Downloads\February 2026.csv',
  'C:\Users\DELL\Downloads\March 2026.csv'
)
foreach ($file in $files) {
  foreach ($row in (Import-Csv $file)) {
    $id = ([string]$row.'Transaction ID').Trim()
    if (-not $id) { continue }
    if (-not $seen.Add($id)) { $dupes++; continue }
    if (([string]$row.Status).Trim().ToUpper() -ne "SUCCESS") { continue }
    $when = Parse-TxnDate $row.'Date & Time'
    if ($null -eq $when) { continue }
    $receiver = Normalize-Name $row.'Receiver Name'
    $sender = Normalize-Name $row.'Sender Name'
    $rail = Normalize-Name $row.Partner
    $match = $null
    if ($receiver.Length -ge 4 -and $names.ContainsKey($receiver)) { $match = $names[$receiver] }
    elseif ($sender.Length -ge 4 -and $names.ContainsKey($sender)) { $match = $names[$sender] }
    $partnerName = ""
    if ($receiver.Length -ge 4 -and $partners.ContainsKey($receiver)) { $partnerName = $partners[$receiver] }
    elseif ($sender.Length -ge 4 -and $partners.ContainsKey($sender)) { $partnerName = $partners[$sender] }
    elseif ($rail.Length -ge 4 -and $partners.ContainsKey($rail)) { $partnerName = $partners[$rail] }
    $fee = To-Number $row.'RukaPay Fee'
    $net = 0.0
    if ($fee -gt 0) { $net = $fee }
    $txns.Add(@{
      id = $id
      day = $when.ToString("yyyy-MM-dd")
      month = $when.ToString("yyyy-MM")
      name = $(if ($match) { $match.name } else { "" })
      partner = $partnerName
      rep = $(if ($match -and $match.rep) { $match.rep } else { "Unassigned" })
      tpv = [math]::Round((To-Number $row.Amount), 2)
      gross = [math]::Round((To-Number $row.'Total Fee'), 2)
      net = [math]::Round($net, 2)
    })
  }
}

$payload = @{ txns = $txns.ToArray() }
$json = $serializer.Serialize($payload)
$utf8 = New-Object System.Text.UTF8Encoding $false
[IO.File]::WriteAllText('C:\Users\DELL\company-performance-dashboard\data\ledger.js', "window.LEDGER = $json;`n", $utf8)
Write-Output ("txns=" + $txns.Count + " dupes=" + $dupes + " bytes=" + $json.Length)
