param(
  [string]$WorkbookPath = $null,
  [string]$ProjectionPath = (Join-Path $PSScriptRoot '..\assets\mock\provozy.projection.json'),
  [ValidateSet('daily', 'manual')]
  [string]$Mode = 'daily',
  [string]$WorksheetName = 'GTH Provozy'
)

$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
if ([string]::IsNullOrWhiteSpace($WorkbookPath)) {
  $workbookCandidate = Get-ChildItem -LiteralPath $repoRoot -File -Filter '*.xlsx' | Select-Object -First 1
  if ($null -eq $workbookCandidate) {
    throw "Workbook not found in repo root: $repoRoot"
  }
  $WorkbookPath = $workbookCandidate.FullName
}

$ErrorActionPreference = 'Stop'

function Normalize-Text {
  param([object]$Value)

  if ($null -eq $Value) { return '' }

  $text = [string]$Value
  if ([string]::IsNullOrWhiteSpace($text)) { return '' }

  $text = $text.Trim().ToLowerInvariant().Normalize([System.Text.NormalizationForm]::FormD)
  $builder = New-Object System.Text.StringBuilder

  foreach ($char in $text.ToCharArray()) {
    $category = [System.Globalization.CharUnicodeInfo]::GetUnicodeCategory($char)
    if ($category -ne [System.Globalization.UnicodeCategory]::NonSpacingMark) {
      [void]$builder.Append($char)
    }
  }

  return (($builder.ToString() -replace '\s+', ' ').Trim())
}

function Clean-Value {
  param([object]$Value)

  if ($null -eq $Value) { return $null }

  $text = [string]$Value
  if ([string]::IsNullOrWhiteSpace($text)) { return $null }
  return $text.Trim()
}

function Convert-ExcelDate {
  param([object]$Value)

  $text = Clean-Value $Value
  if ($null -eq $text) { return $null }
  if ($text -match '^\d{4}-\d{2}-\d{2}$') { return $text }

  $numeric = 0.0
  if ([double]::TryParse($text, [ref]$numeric) -and $numeric -gt 0) {
    try {
      return [datetime]::FromOADate($numeric).ToString('yyyy-MM-dd')
    } catch {
      return $text
    }
  }

  return $text
}

function Get-ColumnName {
  param([string]$CellRef)
  return [regex]::Match($CellRef, '^[A-Z]+').Value
}

function Convert-ColumnNameToIndex {
  param([string]$ColumnName)

  $index = 0
  foreach ($char in $ColumnName.ToCharArray()) {
    $index = $index * 26 + ([int][char]$char - 64)
  }
  return $index
}

function Read-SharedStrings {
  param([xml]$SharedStringsXml)

  $ns = New-Object System.Xml.XmlNamespaceManager($SharedStringsXml.NameTable)
  $ns.AddNamespace('x', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main')
  $strings = @()

  foreach ($si in $SharedStringsXml.SelectNodes('//x:si', $ns)) {
    $strings += $si.InnerText
  }

  return $strings
}

function Get-CellValue {
  param(
    [System.Xml.XmlElement]$Cell,
    [object[]]$SharedStrings
  )

  if ($null -eq $Cell) { return $null }

  $type = $Cell.GetAttribute('t')
  $valueNode = $Cell.SelectSingleNode('./*[local-name()="v"]')
  $inlineNode = $Cell.SelectSingleNode('./*[local-name()="is"]')

  if ($type -eq 's') {
    if ($null -eq $valueNode) { return $null }
    return $SharedStrings[[int]$valueNode.InnerText]
  }

  if ($type -eq 'inlineStr' -and $null -ne $inlineNode) {
    return $inlineNode.InnerText
  }

  if ($null -ne $valueNode) {
    return $valueNode.InnerText
  }

  return $null
}

function Get-SheetPath {
  param(
    [string]$ExtractPath,
    [string]$TargetWorksheetName
  )

  [xml]$workbookXml = Get-Content -LiteralPath (Join-Path $ExtractPath 'xl\workbook.xml') -Encoding UTF8
  [xml]$relsXml = Get-Content -LiteralPath (Join-Path $ExtractPath 'xl\_rels\workbook.xml.rels') -Encoding UTF8
  $workbookNs = New-Object System.Xml.XmlNamespaceManager($workbookXml.NameTable)
  $workbookNs.AddNamespace('x', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main')
  $workbookNs.AddNamespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')
  $relsNs = New-Object System.Xml.XmlNamespaceManager($relsXml.NameTable)
  $relsNs.AddNamespace('r', 'http://schemas.openxmlformats.org/package/2006/relationships')

  $sheetNode = $workbookXml.SelectNodes('//x:sheet', $workbookNs) | Where-Object { $_.GetAttribute('name') -eq $TargetWorksheetName } | Select-Object -First 1
  if ($null -eq $sheetNode) {
    throw "Worksheet not found: $TargetWorksheetName"
  }

  $relId = $sheetNode.GetAttribute('r:id')
  $relNode = $relsXml.SelectNodes('//r:Relationship', $relsNs) | Where-Object { $_.Id -eq $relId } | Select-Object -First 1
  if ($null -eq $relNode) {
    throw "Worksheet relation not found for: $TargetWorksheetName"
  }

  return (Join-Path $ExtractPath ('xl\' + ($relNode.Target -replace '/', '\')))
}

function Get-SourceRows {
  param(
    [string]$WorkbookFile,
    [string]$TargetWorksheetName
  )

  $extractPath = Join-Path $env:TEMP ("gth-provozy-" + [guid]::NewGuid().ToString('N'))
  $zipPath = Join-Path $env:TEMP ("gth-provozy-" + [guid]::NewGuid().ToString('N') + '.zip')
  New-Item -ItemType Directory -Path $extractPath | Out-Null

  try {
    Copy-Item -LiteralPath $WorkbookFile -Destination $zipPath
    Expand-Archive -LiteralPath $zipPath -DestinationPath $extractPath -Force
    $sheetPath = Get-SheetPath -ExtractPath $extractPath -TargetWorksheetName $TargetWorksheetName
    [xml]$sheetXml = Get-Content -LiteralPath $sheetPath -Encoding UTF8
    [xml]$sharedStringsXml = Get-Content -LiteralPath (Join-Path $extractPath 'xl\sharedStrings.xml') -Encoding UTF8
    $sharedStrings = Read-SharedStrings -SharedStringsXml $sharedStringsXml

    $ns = New-Object System.Xml.XmlNamespaceManager($sheetXml.NameTable)
    $ns.AddNamespace('x', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main')
    $rows = @()

    foreach ($row in $sheetXml.SelectNodes('//x:sheetData/x:row', $ns)) {
      if ([int]$row.r -lt 2) { continue }

      $cells = @{}
      foreach ($cell in $row.c) {
        $cells[(Get-ColumnName $cell.r)] = Get-CellValue -Cell $cell -SharedStrings $sharedStrings
      }

      $source = [ordered]@{
        Firma = Clean-Value $cells.M
        CisloProvozu = Clean-Value $cells.N
        NazevProvozu = Clean-Value $cells.O
        Ulice = Clean-Value $cells.P
        Mesto = Clean-Value $cells.Q
        Kraj = Clean-Value $cells.R
        PSC = Clean-Value $cells.S
        ManazerProvozu = Clean-Value $cells.T
        EmailProvozu = Clean-Value $cells.U
        MobilProvozu = Clean-Value $cells.V
        OblastniManazer = Clean-Value $cells.W
        FinancniUcetni = Clean-Value $cells.X
        MzdovaUcetni = Clean-Value $cells.Y
        Hygienik = Clean-Value $cells.Z
        ICP = Clean-Value $cells.AA
        DatumZahajeni = Convert-ExcelDate $cells.AB
        DatumUkonceni = Convert-ExcelDate $cells.AC
      }

      if ([string]::IsNullOrWhiteSpace($source.CisloProvozu) -and [string]::IsNullOrWhiteSpace($source.NazevProvozu)) {
        continue
      }

      $rows += [pscustomobject]$source
    }

    return $rows
  } finally {
    if (Test-Path -LiteralPath $zipPath) {
      Remove-Item -LiteralPath $zipPath -Force
    }
    Remove-Item -LiteralPath $extractPath -Recurse -Force
  }
}

function Build-SourceKey {
  param($Row)

  $cislo = Normalize-Text $Row.CisloProvozu
  $icp = Normalize-Text $Row.ICP
  $nazev = Normalize-Text $Row.NazevProvozu
  $ulice = Normalize-Text $Row.Ulice
  $psc = Normalize-Text $Row.PSC
  $mesto = Normalize-Text $Row.Mesto

  if ($cislo -and $icp) { return "cislo:$cislo|icp:$icp" }
  if ($cislo -and $nazev -and $psc) { return "cislo:$cislo|nazev:$nazev|psc:$psc" }
  if ($cislo -and $nazev -and $ulice) { return "cislo:$cislo|nazev:$nazev|ulice:$ulice" }
  if ($cislo -and $nazev -and $mesto) { return "cislo:$cislo|nazev:$nazev|mesto:$mesto" }
  return (($cislo, $nazev, $ulice, $mesto, $psc, $icp) | Where-Object { $_ }) -join '|'
}

function Build-Title {
  param($Row)
  return (@($Row.CisloProvozu, $Row.NazevProvozu) | Where-Object { $_ }) -join ' - '
}

function Derive-StavProvozu {
  param(
    [string]$DatumUkonceni,
    [datetime]$Today = (Get-Date)
  )

  if ([string]::IsNullOrWhiteSpace($DatumUkonceni)) { return 'Aktivni' }

  $parsed = [datetime]::MinValue
  if ([datetime]::TryParseExact($DatumUkonceni, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::AssumeUniversal, [ref]$parsed)) {
    $todayUtc = [datetime]::SpecifyKind($Today.Date, [System.DateTimeKind]::Utc)
    if ($parsed.ToUniversalTime() -le $todayUtc) { return 'Archivni' }
  }

  return 'Aktivni'
}

function Build-SearchText {
  param($Row, [string]$StavProvozu)

  $parts = @(
    Build-Title $Row
    $Row.Firma
    $Row.CisloProvozu
    $Row.NazevProvozu
    $Row.Ulice
    $Row.Mesto
    $Row.Kraj
    $Row.PSC
    $Row.ManazerProvozu
    $Row.EmailProvozu
    $Row.MobilProvozu
    $Row.OblastniManazer
    $Row.FinancniUcetni
    $Row.MzdovaUcetni
    $Row.Hygienik
    $Row.ICP
    $StavProvozu
  ) | ForEach-Object { Normalize-Text $_ } | Where-Object { $_ }

  return ($parts -join ' ')
}

function Build-SourceSignature {
  param($Row)

  $parts = @(
    $Row.Firma
    $Row.CisloProvozu
    $Row.NazevProvozu
    $Row.Ulice
    $Row.Mesto
    $Row.Kraj
    $Row.PSC
    $Row.ManazerProvozu
    $Row.EmailProvozu
    $Row.MobilProvozu
    $Row.OblastniManazer
    $Row.FinancniUcetni
    $Row.MzdovaUcetni
    $Row.Hygienik
    $Row.ICP
    $Row.DatumZahajeni
    $Row.DatumUkonceni
  ) | ForEach-Object { Normalize-Text $_ }

  return ($parts -join '|')
}

function Get-Sha256Hex {
  param([string]$Text)

  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
    $hash = $sha.ComputeHash($bytes)
    return (($hash | ForEach-Object { $_.ToString('x2') }) -join '')
  } finally {
    $sha.Dispose()
  }
}

function Convert-ToProjectionItem {
  param($Row)

  $sourceKey = Build-SourceKey $Row
  $sourceSignature = Build-SourceSignature $Row
  $sourceHash = Get-Sha256Hex $sourceSignature
  $stavProvozu = Derive-StavProvozu $Row.DatumUkonceni

  return [pscustomobject][ordered]@{
    title = Build-Title $Row
    sourceKey = $sourceKey
    firma = $Row.Firma
    cisloProvozu = $Row.CisloProvozu
    nazevProvozu = $Row.NazevProvozu
    ulice = $Row.Ulice
    mesto = $Row.Mesto
    kraj = $Row.Kraj
    psc = $Row.PSC
    manazerProvozu = $Row.ManazerProvozu
    emailProvozu = $Row.EmailProvozu
    mobilProvozu = $Row.MobilProvozu
    oblastniManazer = $Row.OblastniManazer
    financniUcetni = $Row.FinancniUcetni
    mzdovaUcetni = $Row.MzdovaUcetni
    hygienik = $Row.Hygienik
    icp = $Row.ICP
    datumZahajeni = $Row.DatumZahajeni
    datumUkonceni = $Row.DatumUkonceni
    stavProvozu = $stavProvozu
    isActive = ($stavProvozu -eq 'Aktivni')
    searchText = Build-SearchText $Row $stavProvozu
    sourceHash = $sourceHash
  }
}

function Archive-MissingItem {
  param($Item)

  return [pscustomobject][ordered]@{
    title = $Item.title
    sourceKey = $Item.sourceKey
    firma = $Item.firma
    cisloProvozu = $Item.cisloProvozu
    nazevProvozu = $Item.nazevProvozu
    ulice = $Item.ulice
    mesto = $Item.mesto
    kraj = $Item.kraj
    psc = $Item.psc
    manazerProvozu = $Item.manazerProvozu
    emailProvozu = $Item.emailProvozu
    mobilProvozu = $Item.mobilProvozu
    oblastniManazer = $Item.oblastniManazer
    financniUcetni = $Item.financniUcetni
    mzdovaUcetni = $Item.mzdovaUcetni
    hygienik = $Item.hygienik
    icp = $Item.icp
    datumZahajeni = $Item.datumZahajeni
    datumUkonceni = $Item.datumUkonceni
    stavProvozu = 'Archivni'
    isActive = $false
    searchText = "$($Item.searchText) archivni".Trim()
    sourceHash = $Item.sourceHash
  }
}

if (!(Test-Path -LiteralPath $WorkbookPath)) {
  throw "Workbook not found: $WorkbookPath"
}

$sourceRows = Get-SourceRows -WorkbookFile $WorkbookPath -TargetWorksheetName $WorksheetName
$currentItems = @()
foreach ($row in $sourceRows) {
  $currentItems += Convert-ToProjectionItem $row
}

$existingPayload = $null
if (Test-Path -LiteralPath $ProjectionPath) {
  $existingRaw = Get-Content -LiteralPath $ProjectionPath -Raw -Encoding UTF8
  if (-not [string]::IsNullOrWhiteSpace($existingRaw)) {
    $existingPayload = $existingRaw | ConvertFrom-Json
  }
}

$existingItems = @()
if ($existingPayload -and $existingPayload.items) {
  $existingItems = @($existingPayload.items)
}

$existingByKey = @{}
foreach ($item in $existingItems) {
  $existingByKey[$item.sourceKey] = $item
}

$seen = @{}
$items = @()
$created = 0
$updated = 0
$skipped = 0
$archived = 0
$errors = 0

foreach ($item in $currentItems) {
  if ($seen.ContainsKey($item.sourceKey)) {
    $errors++
    continue
  }

  $seen[$item.sourceKey] = $true
  $previous = $existingByKey[$item.sourceKey]

  if ($null -eq $previous) {
    $created++
    $items += $item
    continue
  }

  $prevSignature = ($previous | ConvertTo-Json -Depth 8 -Compress)
  $currentSignature = ($item | ConvertTo-Json -Depth 8 -Compress)
  if ($prevSignature -eq $currentSignature) {
    $skipped++
    $items += $previous
    continue
  }

  $updated++
  $items += $item
}

foreach ($item in $existingItems) {
  if ($seen.ContainsKey($item.sourceKey)) { continue }
  $archived++
  $items += (Archive-MissingItem $item)
}

$items = @($items | Sort-Object sourceKey)
$summary = [ordered]@{
  total = $items.Count
  active = @($items | Where-Object { $_.isActive }).Count
  created = $created
  updated = $updated
  archived = $archived
  skipped = $skipped
  errors = $errors
}

$payload = [ordered]@{
  meta = [ordered]@{
    sourceWorkbook = (Resolve-Path -LiteralPath $WorkbookPath).Path
    worksheet = $WorksheetName
    mode = $Mode
    syncedAt = (Get-Date).ToString('o')
    total = $summary.total
    active = $summary.active
    created = $summary.created
    updated = $summary.updated
    archived = $summary.archived
    skipped = $summary.skipped
    errors = $summary.errors
  }
  items = $items
}

$payload | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $ProjectionPath -Encoding utf8

Write-Host ("Synced {0} rows. Created={1} Updated={2} Archived={3} Skipped={4} Errors={5}" -f $summary.total, $summary.created, $summary.updated, $summary.archived, $summary.skipped, $summary.errors)
Write-Output ($summary | ConvertTo-Json -Compress)
