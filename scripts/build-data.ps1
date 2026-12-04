# Rebuilds data/performance.js from the source workbooks.
# Reads the files in place. Does not copy customer phone numbers into the dashboard.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$CsvFiles = @(
  "C:\Users\DELL\Downloads\January 2026.csv",
  "C:\Users\DELL\Downloads\February 2026.csv",
  "C:\Users\DELL\Downloads\March 2026.csv"
)
$SalesWorkbook = "C:\Users\DELL\Downloads\Sales REp.xlsx"
$DirectoryWorkbook = "C:\Users\DELL\Downloads\merchants_and_partners.xlsx"
$OutFile = Join-Path $Root "data\performance.js"

function To-Number($value) {
  if ($null -eq $value) { return 0.0 }
  $text = ([string]$value).Trim()
  if (-not $text) { return 0.0 }
  $text = $text -replace ",", ""
  $parsed = 0.0
  if ([double]::TryParse($text, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$parsed)) {
    return $parsed
  }
  return 0.0
}

function Parse-TxnDate($value) {
  if ($null -eq $value) { return $null }
  $text = ([string]$value).Trim().Trim('"')
  if (-not $text) { return $null }
  $parsed = [datetime]::MinValue
  $styles = [Globalization.DateTimeStyles]::None
  $culture = [Globalization.CultureInfo]::InvariantCulture
  if ([datetime]::TryParseExact($text, "dd/MM/yyyy, HH:mm:ss", $culture, $styles, [ref]$parsed)) {
    return $parsed
  }
  return $null
}

function Normalize-Name($value) {
  if ($null -eq $value) { return "" }
  $text = ([string]$value).ToUpper().Trim()
  $text = [regex]::Replace($text, "[^A-Z0-9 ]", " ")
  $text = [regex]::Replace($text, "\s+", " ").Trim()
  return $text
}

function Round-2($value) {
  return [math]::Round([double]$value, 2)
}

function New-Bucket($key, $label, $start, $end) {
  return @{
    key = $key
    label = $label
    start = $start
    end = $end
    attempts = 0
    success = 0
    failed = 0
    other = 0
    volume = 0.0
    revenue = 0.0
    subsidies = 0.0
    telecom = 0.0
    partnerFee = 0.0
    tax = 0.0
    totalFee = 0.0
    customers = @{}
    byType = @{}
    byChannel = @{}
    byPartner = @{}
  }
}

function Add-Dim($map, $name, $volume, $revenue) {
  if (-not $name) { $name = "Unspecified" }
  if (-not $map.ContainsKey($name)) {
    $map[$name] = @{ name = $name; orders = 0; volume = 0.0; revenue = 0.0 }
  }
  $map[$name].orders += 1
  $map[$name].volume += $volume
  $map[$name].revenue += $revenue
}

function Dim-List($map) {
  $list = New-Object System.Collections.Generic.List[object]
  foreach ($item in $map.Values) {
    $list.Add(@{
      name = [string]$item.name
      orders = [int]$item.orders
      volume = (Round-2 $item.volume)
      revenue = (Round-2 $item.revenue)
    })
  }
  $array = $list.ToArray()
  [Array]::Sort($array, [Comparison[object]]{
    param($a, $b)
    $byRevenue = ([double]$b.revenue).CompareTo([double]$a.revenue)
    if ($byRevenue -ne 0) { return $byRevenue }
    return [string]::Compare([string]$a.name, [string]$b.name, [StringComparison]::Ordinal)
  })
  return $array
}

$script:contactIds = @{}
$script:nextContactId = 1
function Get-ContactId([string]$contact) {
  if (-not $script:contactIds.ContainsKey($contact)) {
    $script:contactIds[$contact] = $script:nextContactId
    $script:nextContactId++
  }
  return [int]$script:contactIds[$contact]
}

function Export-Bucket($bucket, [bool]$includeCustomerIds = $false) {
  $exported = @{
    key = $bucket.key
    label = $bucket.label
    start = $bucket.start
    end = $bucket.end
    attempts = $bucket.attempts
    success = $bucket.success
    failed = $bucket.failed
    other = $bucket.other
    volume = (Round-2 $bucket.volume)
    revenue = (Round-2 $bucket.revenue)
    subsidies = (Round-2 $bucket.subsidies)
    netIncome = (Round-2 ($bucket.revenue - $bucket.subsidies))
    telecom = (Round-2 $bucket.telecom)
    partnerFee = (Round-2 $bucket.partnerFee)
    tax = (Round-2 $bucket.tax)
    totalFee = (Round-2 $bucket.totalFee)
    customers = $bucket.customers.Count
    byType = @(Dim-List $bucket.byType)
    byChannel = @(Dim-List $bucket.byChannel)
    byPartner = @(Dim-List $bucket.byPartner)
  }
  if ($includeCustomerIds) {
    $idList = New-Object System.Collections.Generic.List[int]
    foreach ($id in @($bucket.customers.Keys)) { [void]$idList.Add([int]$id) }
    $idList.Sort()
    $exported.customerIds = $idList.ToArray()
  }
  return $exported
}

$rows = New-Object System.Collections.Generic.List[object]
foreach ($file in $CsvFiles) {
  if (-not (Test-Path $file)) { throw "Missing transaction file: $file" }
  foreach ($row in (Import-Csv -Path $file)) {
    $rows.Add($row)
  }
}

$dayMap = @{}
$weekMap = @{}
$monthMap = @{}
$yearMap = @{}
$parsed = 0
$skipped = 0

foreach ($row in $rows) {
  $when = Parse-TxnDate $row.'Date & Time'
  if ($null -eq $when) { $skipped++; continue }
  $parsed++

  $dayKey = $when.ToString("yyyy-MM-dd")
  $monthKey = $when.ToString("yyyy-MM")
  $yearKey = $when.ToString("yyyy")
  # RukaPay weeks run Saturday through the following Friday.
  $daysSinceSaturday = ([int]$when.DayOfWeek + 1) % 7
  $weekStart = $when.Date.AddDays(-$daysSinceSaturday)
  $weekEnd = $weekStart.AddDays(6)
  $weekKey = $weekStart.ToString("yyyy-MM-dd")

  if (-not $dayMap.ContainsKey($dayKey)) {
    $dayMap[$dayKey] = New-Bucket $dayKey ($when.ToString("d MMM")) $dayKey $dayKey
  }
  if (-not $weekMap.ContainsKey($weekKey)) {
    $label = "{0} – {1}" -f $weekStart.ToString("d MMM"), $weekEnd.ToString("d MMM")
    $weekMap[$weekKey] = New-Bucket $weekKey $label ($weekStart.ToString("yyyy-MM-dd")) ($weekEnd.ToString("yyyy-MM-dd"))
  }
  if (-not $monthMap.ContainsKey($monthKey)) {
    $monthMap[$monthKey] = New-Bucket $monthKey ($when.ToString("MMMM yyyy")) ($when.ToString("yyyy-MM-01")) ($when.AddDays(1 - $when.Day).AddMonths(1).AddDays(-1).ToString("yyyy-MM-dd"))
  }
  if (-not $yearMap.ContainsKey($yearKey)) {
    $yearMap[$yearKey] = New-Bucket $yearKey $yearKey "$yearKey-01-01" "$yearKey-12-31"
  }

  $buckets = @($dayMap[$dayKey], $weekMap[$weekKey], $monthMap[$monthKey], $yearMap[$yearKey])
  $status = ([string]$row.Status).Trim().ToUpper()
  foreach ($bucket in $buckets) { $bucket.attempts++ }

  if ($status -eq "SUCCESS") {
    $amount = To-Number $row.Amount
    $fee = To-Number $row.'RukaPay Fee'
    $positive = 0.0
    $subsidy = 0.0
    if ($fee -ge 0) { $positive = $fee } else { $subsidy = [math]::Abs($fee) }
    $telecom = To-Number $row.'Telecom Fee'
    $partnerFee = To-Number $row.'Partner Fee'
    $tax = To-Number $row.'Government Tax'
    $totalFee = To-Number $row.'Total Fee'
    $contact = ([string]$row.'Sender Contact').Trim()
    $contactId = $null
    if ($contact) { $contactId = Get-ContactId $contact }
    $typeName = ([string]$row.Type).Trim()
    $channelName = ([string]$row.Channel).Trim()
    $partnerName = ([string]$row.Partner).Trim()
    if (-not $typeName) { $typeName = "Unspecified" }
    if (-not $channelName) { $channelName = "Unspecified" }
    if (-not $partnerName) { $partnerName = "Unspecified" }

    foreach ($bucket in $buckets) {
      $bucket.success++
      $bucket.volume += $amount
      $bucket.revenue += $positive
      $bucket.subsidies += $subsidy
      $bucket.telecom += $telecom
      $bucket.partnerFee += $partnerFee
      $bucket.tax += $tax
      $bucket.totalFee += $totalFee
      if ($null -ne $contactId) { $bucket.customers[$contactId] = $true }
      Add-Dim $bucket.byType $typeName $amount $positive
      Add-Dim $bucket.byChannel $channelName $amount $positive
      Add-Dim $bucket.byPartner $partnerName $amount $positive
    }
  }
  elseif ($status -eq "FAILED") {
    foreach ($bucket in $buckets) { $bucket.failed++ }
  }
  else {
    foreach ($bucket in $buckets) { $bucket.other++ }
  }
}

# Sales assignments. Transactions have no merchant code, so a sale is
# attributed only when the sender or receiver name matches a merchant name.
$excel = $null
$workbook = $null
$repMerchants = @{}
$merchantIndex = @{}
$collisions = 0
try {
  $excel = New-Object -ComObject Excel.Application
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $workbook = $excel.Workbooks.Open($SalesWorkbook, 0, $true)
  $sheet = $workbook.Worksheets.Item(1)
  $used = $sheet.UsedRange
  $rowCount = $used.Rows.Count
  for ($r = 4; $r -le $rowCount; $r++) {
    $merchant = ([string]$used.Cells.Item($r, 2).Text).Trim()
    if (-not $merchant) { continue }
    $rep = ([string]$used.Cells.Item($r, 4).Text).Trim()
    if (-not $rep) { $rep = "Unassigned" }
    $key = Normalize-Name $merchant
    if (-not $repMerchants.ContainsKey($rep)) {
      $repMerchants[$rep] = New-Object System.Collections.Generic.List[string]
    }
    $repMerchants[$rep].Add($merchant)
    if ($key.Length -ge 4) {
      if ($merchantIndex.ContainsKey($key) -and $merchantIndex[$key].rep -ne $rep) { $collisions++ }
      $merchantIndex[$key] = @{ rep = $rep; merchant = $merchant }
    }
  }
}
finally {
  if ($workbook) { $workbook.Close($false) | Out-Null }
  if ($excel) { $excel.Quit() | Out-Null }
  if ($workbook) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($workbook) }
  if ($excel) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
  $excel = $null
  $workbook = $null
  [GC]::Collect()
}

function New-RepMonth { return @{ orders = 0; volume = 0.0; revenue = 0.0; customers = @{} } }
$repStats = @{}
foreach ($rep in $repMerchants.Keys) {
  $repStats[$rep] = @{ months = @{}; merchantsHit = @{} }
}
$attributedOrders = 0
$attributedVolume = 0.0
$matchedMerchants = @{}

foreach ($row in $rows) {
  if (([string]$row.Status).Trim().ToUpper() -ne "SUCCESS") { continue }
  $when = Parse-TxnDate $row.'Date & Time'
  if ($null -eq $when) { continue }
  $sender = Normalize-Name $row.'Sender Name'
  $receiver = Normalize-Name $row.'Receiver Name'
  $hit = $null
  if ($receiver -and $merchantIndex.ContainsKey($receiver)) { $hit = $merchantIndex[$receiver] }
  elseif ($sender -and $merchantIndex.ContainsKey($sender)) { $hit = $merchantIndex[$sender] }
  if ($null -eq $hit) { continue }

  $rep = $hit.rep
  $monthKey = $when.ToString("yyyy-MM")
  if (-not $repStats.ContainsKey($rep)) { $repStats[$rep] = @{ months = @{}; merchantsHit = @{} } }
  if (-not $repStats[$rep].months.ContainsKey($monthKey)) { $repStats[$rep].months[$monthKey] = New-RepMonth }
  $cell = $repStats[$rep].months[$monthKey]
  $amount = To-Number $row.Amount
  $fee = To-Number $row.'RukaPay Fee'
  if ($fee -lt 0) { $fee = 0 }
  $cell.orders++
  $cell.volume += $amount
  $cell.revenue += $fee
  $contact = ([string]$row.'Sender Contact').Trim()
  if ($contact) { $cell.customers[$contact] = $true }
  $repStats[$rep].merchantsHit[$hit.merchant] = $true
  $matchedMerchants[$hit.merchant] = $true
  $attributedOrders++
  $attributedVolume += $amount
}

$salesItems = New-Object System.Collections.Generic.List[object]
foreach ($rep in $repMerchants.Keys) {
  $monthsOut = @{}
  $totalOrders = 0
  $totalVolume = 0.0
  $totalRevenue = 0.0
  $totalCustomers = @{}
  if ($repStats.ContainsKey($rep)) {
    foreach ($monthKey in $repStats[$rep].months.Keys) {
      $cell = $repStats[$rep].months[$monthKey]
      $monthsOut[$monthKey] = @{
        orders = $cell.orders
        volume = (Round-2 $cell.volume)
        revenue = (Round-2 $cell.revenue)
        customers = $cell.customers.Count
      }
      $totalOrders += $cell.orders
      $totalVolume += $cell.volume
      $totalRevenue += $cell.revenue
      foreach ($id in $cell.customers.Keys) { $totalCustomers[$id] = $true }
    }
  }
  $names = $repMerchants[$rep].ToArray()
  [Array]::Sort($names, [StringComparer]::OrdinalIgnoreCase)
  $active = @()
  if ($repStats.ContainsKey($rep)) {
    $active = @($repStats[$rep].merchantsHit.Keys)
    [Array]::Sort($active, [StringComparer]::OrdinalIgnoreCase)
  }
  $group = "field"
  if ($rep -in @("N/A (test/internal)", "Testing Account", "Duplicate", "Service Provider")) { $group = "internal" }
  elseif ($rep -eq "CEO") { $group = "house" }
  elseif ($rep -eq "Unassigned") { $group = "unassigned" }
  $salesItems.Add(@{
    rep = $rep
    group = $group
    merchants = $names.Count
    activeMerchants = $active.Count
    activeNames = $active
    merchantNames = $names
    months = $monthsOut
    total = @{
      orders = $totalOrders
      volume = (Round-2 $totalVolume)
      revenue = (Round-2 $totalRevenue)
      customers = $totalCustomers.Count
    }
  })
}

function Read-DirectorySheet($workbook, $sheetName) {
  $sheet = $workbook.Worksheets.Item($sheetName)
  $used = $sheet.UsedRange
  $rowsOut = New-Object System.Collections.Generic.List[object]
  $cols = [Math]::Min(7, $used.Columns.Count)
  for ($r = 2; $r -le $used.Rows.Count; $r++) {
    $name = ([string]$used.Cells.Item($r, 1).Text).Trim()
    if (-not $name) { continue }
    $cells = @()
    for ($c = 2; $c -le $cols; $c++) { $cells += ([string]$used.Cells.Item($r, $c).Text).Trim() }
    $rowsOut.Add(@{ name = $name; cells = $cells })
  }
  return $rowsOut.ToArray()
}

$directoryMerchants = @()
$directoryPartners = @()
$directoryBook = $null
try {
  if (-not $excel) {
    $excel = New-Object -ComObject Excel.Application
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
  }
  $directoryBook = $excel.Workbooks.Open($DirectoryWorkbook, 0, $true)
  foreach ($item in (Read-DirectorySheet $directoryBook "Merchants")) {
    $directoryMerchants += @{
      name = $item.name
      paymentType = $item.cells[0]
      location = $item.cells[1]
      contact = $item.cells[2]
      salesVolume = $item.cells[3]
      status = $item.cells[4]
      notes = $item.cells[5]
    }
  }
  foreach ($item in (Read-DirectorySheet $directoryBook "Partners")) {
    $directoryPartners += @{
      name = $item.name
      partnershipType = $item.cells[0]
      duration = $item.cells[1]
      agreements = $item.cells[2]
      notes = $item.cells[3]
    }
  }
}
finally {
  if ($directoryBook) { $directoryBook.Close($false) | Out-Null }
  if ($excel) { $excel.Quit() | Out-Null }
  if ($directoryBook) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($directoryBook) }
  if ($excel) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
  $excel = $null
  [GC]::Collect()
}

function Sort-Key($map, [bool]$includeCustomerIds = $false) {
  $keys = @($map.Keys)
  [Array]::Sort($keys, [StringComparer]::Ordinal)
  $list = New-Object System.Collections.Generic.List[object]
  foreach ($key in $keys) { $list.Add((Export-Bucket $map[$key] $includeCustomerIds)) }
  return $list.ToArray()
}

$payload = @{
  currency = "UGX"
  company = "RukaPay"
  range = @{ start = "2026-01-01"; end = "2026-03-31" }
  sources = @(
    "January 2026.csv",
    "February 2026.csv",
    "March 2026.csv",
    "Sales REp.xlsx",
    "merchants_and_partners.xlsx"
  )
  directory = @{
    merchants = $directoryMerchants
    partners = $directoryPartners
    salesVolumeFilled = @($directoryMerchants | Where-Object { $_.salesVolume }).Count
  }
  coverage = @{
    rows = $rows.Count
    parsed = $parsed
    skipped = $skipped
    merchants = ($repMerchants.Values | ForEach-Object { $_.Count } | Measure-Object -Sum).Sum
    merchantsMatched = $matchedMerchants.Count
    attributedOrders = $attributedOrders
    attributedVolume = (Round-2 $attributedVolume)
    nameCollisions = $collisions
  }
  grains = @{
    day = @(Sort-Key $dayMap $true)
    week = @(Sort-Key $weekMap)
    month = @(Sort-Key $monthMap)
    year = @(Sort-Key $yearMap)
  }
  sales = $(
    $salesArray = $salesItems.ToArray()
    [Array]::Sort($salesArray, [Comparison[object]]{
      param($a, $b)
      $byRevenue = ([double]$b.total.revenue).CompareTo([double]$a.total.revenue)
      if ($byRevenue -ne 0) { return $byRevenue }
      return [string]::Compare([string]$a.rep, [string]$b.rep, [StringComparison]::Ordinal)
    })
    $salesArray
  )
}

Add-Type -AssemblyName System.Web.Extensions
$serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$serializer.MaxJsonLength = 67108864
$json = $serializer.Serialize($payload)
New-Item -ItemType Directory -Force -Path (Split-Path $OutFile) | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText($OutFile, "window.PERFORMANCE = $json;`n", $utf8)

$year = $payload.grains.year[0]
Write-Output ("days={0} weeks={1} months={2} success={3} volume={4} revenue={5} subsidies={6} attributedOrders={7} matchedMerchants={8}" -f `
  $payload.grains.day.Count, $payload.grains.week.Count, $payload.grains.month.Count, `
  $year.success, $year.volume, $year.revenue, $year.subsidies, $attributedOrders, $matchedMerchants.Count)
