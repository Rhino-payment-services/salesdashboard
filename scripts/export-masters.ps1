Add-Type -AssemblyName System.IO.Compression.FileSystem
$needed = New-Object 'System.Collections.Generic.HashSet[int]'
Get-Content 'C:\Users\DELL\company-performance-dashboard\scripts\_needed-ids.txt' | ForEach-Object { if ($_) { [void]$needed.Add([int]$_) } }
$zip = [System.IO.Compression.ZipFile]::OpenRead('C:\Users\DELL\Downloads\RukaPay DataSet.xlsx')
$entry = $zip.GetEntry('xl/sharedStrings.xml')
$reader = New-Object System.IO.StreamReader($entry.Open())
$xml = $reader.ReadToEnd()
$reader.Close()
$zip.Dispose()
$strings = New-Object 'System.Collections.Generic.Dictionary[int,string]'
$index = 0
$found = 0
foreach ($m in [regex]::Matches($xml, '<si>(.*?)</si>', 'Singleline')) {
  if ($needed.Contains($index)) {
    $parts = [regex]::Matches($m.Groups[1].Value, '<t[^>]*>(.*?)</t>', 'Singleline')
    $text = ''
    foreach ($p in $parts) { $text += $p.Groups[1].Value }
    $text = [System.Net.WebUtility]::HtmlDecode($text)
    $strings[$index] = $text
    $found++
  }
  $index++
  if ($found -ge $needed.Count) { break }
}

function Get-ColNumber([string]$letters) {
  $n = 0
  foreach ($ch in $letters.ToCharArray()) { $n = $n * 26 + ([int][char]$ch - 64) }
  return $n
}

function Read-Sheet([string]$path) {
  $sheet = [System.IO.File]::ReadAllText($path)
  $rows = @{}
  foreach ($m in [regex]::Matches($sheet, '<c r="([A-Z]+)(\d+)"([^>/]*)(?:/>|>(.*?)</c>)', 'Singleline')) {
    $rowNum = [int]$m.Groups[2].Value
    $col = Get-ColNumber $m.Groups[1].Value
    $attrs = $m.Groups[3].Value
    $inner = $m.Groups[4].Value
    $raw = ''
    $v = [regex]::Match($inner, '<v>(.*?)</v>', 'Singleline')
    if ($v.Success) { $raw = $v.Groups[1].Value }
    $val = $raw
    if ($attrs -match 't="s"' -and $raw -ne '') {
      $id = [int]$raw
      if ($strings.ContainsKey($id)) { $val = $strings[$id] } else { $val = '' }
    }
    if (-not $rows.ContainsKey($rowNum)) { $rows[$rowNum] = @{} }
    $rows[$rowNum][$col] = $val
  }
  return $rows
}

function Cell($rows, $r, $c) {
  if (-not $rows.ContainsKey($r)) { return '' }
  if (-not $rows[$r].ContainsKey($c)) { return '' }
  return [string]$rows[$r][$c]
}

function Excel-DateOrText([string]$value) {
  if (-not $value) { return '' }
  if ($value -match '^\d+(\.\d+)?$') {
    $n = [double]$value
    if ($n -gt 20000 -and $n -lt 80000) {
      return ([datetime]'1899-12-30').AddDays([math]::Floor($n)).ToString('yyyy-MM-dd')
    }
  }
  $parsed = [datetime]::MinValue
  if ([datetime]::TryParse($value, [ref]$parsed)) { return $parsed.ToString('yyyy-MM-dd') }
  return $value
}

function Num([string]$value) {
  if (-not $value) { return 0 }
  $n = 0.0
  if ([double]::TryParse($value, [Globalization.NumberStyles]::Any, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { return [math]::Round($n, 2) }
  return 0
}

$root = 'C:\Users\DELL\company-performance-dashboard\scripts\_xlsx\xl\worksheets'
$merchants = New-Object System.Collections.Generic.List[object]
$mrows = Read-Sheet (Join-Path $root 'sheet14.xml')
$maxM = ($mrows.Keys | Measure-Object -Maximum).Maximum
for ($r = 2; $r -le $maxM; $r++) {
  $name = (Cell $mrows $r 1).Trim()
  if (-not $name) { continue }
  $joined = Excel-DateOrText (Cell $mrows $r 14)
  if (-not $joined -or $joined -notmatch '^\d{4}-') { $joined = Excel-DateOrText (Cell $mrows $r 4) }
  $month = (Cell $mrows $r 16).Trim()
  if (-not $month -and $joined -match '^\d{4}-\d{2}') { $month = $joined.Substring(0, 7) }
  $merchants.Add(@{
    name = $name
    owner = (Cell $mrows $r 2).Trim()
    status = (Cell $mrows $r 3).Trim()
    joined = $joined
    month = $month
    code = (Cell $mrows $r 7).Trim()
    activation = (Cell $mrows $r 8).Trim()
    tpv = (Num (Cell $mrows $r 9))
    activity = (Cell $mrows $r 10).Trim()
    fees = (Num (Cell $mrows $r 11))
    transactions = [int](Num (Cell $mrows $r 12))
    rep = $(if ((Cell $mrows $r 17).Trim()) { (Cell $mrows $r 17).Trim() } else { 'Unassigned' })
    onboarded = (Num (Cell $mrows $r 18))
  })
}

$partners = New-Object System.Collections.Generic.List[object]
$prows = Read-Sheet (Join-Path $root 'sheet15.xml')
$maxP = ($prows.Keys | Measure-Object -Maximum).Maximum
for ($r = 2; $r -le $maxP; $r++) {
  $name = (Cell $prows $r 1).Trim()
  if (-not $name) { continue }
  $joined = Excel-DateOrText (Cell $prows $r 8)
  if (-not $joined -or $joined -notmatch '^\d{4}-') { $joined = Excel-DateOrText (Cell $prows $r 6) }
  $month = (Cell $prows $r 10).Trim()
  if (-not $month -and $joined -match '^\d{4}-\d{2}') { $month = $joined.Substring(0, 7) }
  $rep = (Cell $prows $r 11).Trim()
  if (-not $rep) { $rep = 'Unassigned' }
  $partners.Add(@{
    name = $name
    status = (Cell $prows $r 4).Trim()
    type = (Cell $prows $r 5).Trim()
    joined = $joined
    month = $month
    rep = $rep
    onboarded = (Num (Cell $prows $r 12))
  })
}

$assignments = New-Object System.Collections.Generic.List[object]
$srows = Read-Sheet (Join-Path $root 'sheet16.xml')
$maxS = ($srows.Keys | Measure-Object -Maximum).Maximum
for ($r = 2; $r -le $maxS; $r++) {
  $merchant = (Cell $srows $r 2).Trim()
  if (-not $merchant) { continue }
  $rep = (Cell $srows $r 4).Trim()
  if (-not $rep) { $rep = 'Unassigned' }
  $assignments.Add(@{
    merchant = $merchant
    code = (Cell $srows $r 3).Trim()
    rep = $rep
  })
}

$mapRows = Read-Sheet (Join-Path $root 'sheet6.xml')
$repMap = New-Object System.Collections.Generic.List[object]
$maxMap = ($mapRows.Keys | Measure-Object -Maximum).Maximum
for ($r = 2; $r -le $maxMap; $r++) {
  $name = (Cell $mapRows $r 1).Trim()
  if (-not $name) { continue }
  $rep = (Cell $mapRows $r 2).Trim()
  if (-not $rep) { $rep = 'Unassigned' }
  $repMap.Add(@{
    name = $name
    rep = $rep
    type = (Cell $mapRows $r 3).Trim()
  })
}

$pipeRows = Read-Sheet (Join-Path $root 'sheet12.xml')
$pipeline = New-Object System.Collections.Generic.List[object]
$maxPipe = ($pipeRows.Keys | Measure-Object -Maximum).Maximum
for ($r = 2; $r -le $maxPipe; $r++) {
  $project = (Cell $pipeRows $r 1).Trim()
  if (-not $project) { continue }
  $mrrRaw = (Cell $pipeRows $r 5).Trim()
  $pipeline.Add(@{
    project = $project
    value = (Cell $pipeRows $r 2).Trim()
    owner = (Cell $pipeRows $r 3).Trim()
    status = (Cell $pipeRows $r 4).Trim()
    mrr = $(if ($mrrRaw -match '^\d') { Num $mrrRaw } else { $null })
    mrrLabel = $mrrRaw
    goLive = (Excel-DateOrText (Cell $pipeRows $r 6))
  })
}

$setupRows = Read-Sheet (Join-Path $root 'sheet7.xml')
$reps = New-Object System.Collections.Generic.List[string]
$others = New-Object System.Collections.Generic.List[string]
for ($r = 4; $r -le 40; $r++) {
  $rep = (Cell $setupRows $r 5).Trim()
  $other = (Cell $setupRows $r 7).Trim()
  if ($rep) { $reps.Add($rep) }
  if ($other) { $others.Add($other) }
}

$payload = @{
  source = 'RukaPay DataSet.xlsx'
  excluded = 'Transactions'
  merchants = $merchants.ToArray()
  partners = $partners.ToArray()
  assignments = $assignments.ToArray()
  repMap = $repMap.ToArray()
  pipeline = $pipeline.ToArray()
  setup = @{
    merchantsPerRepPerWeek = 3
    grossWeekly = 10700000
    grossAppliesTo = 'Company total'
    reps = $reps.ToArray()
    otherLabels = $others.ToArray()
  }
}

Add-Type -AssemblyName System.Web.Extensions
$serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$serializer.MaxJsonLength = 67108864
$json = $serializer.Serialize($payload)
$out = 'C:\Users\DELL\company-performance-dashboard\data\masters.js'
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText($out, "window.MASTERS = $json;`n", $utf8)
Write-Output ("merchants={0} partners={1} assignments={2} repMap={3} pipeline={4} reps={5}" -f $merchants.Count, $partners.Count, $assignments.Count, $repMap.Count, $pipeline.Count, ($reps -join ', '))
Write-Output ("others=" + ($others -join ', '))
