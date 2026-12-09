param(
  [switch]$LoginSmokeTest
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $ProjectRoot

function Convert-SecureStringToPlainText([SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

try {
  if (-not (Test-Path 'server/.env')) {
    Copy-Item 'server/.env.example' 'server/.env'
    Write-Host 'server/.env dibuat dari contoh konfigurasi PostgreSQL lokal.'
  }

  Write-Host 'Menjalankan migrasi dan seed pada PostgreSQL lokal...'
  npm run db:migrate
  if ($LASTEXITCODE -ne 0) { throw 'Migrasi PostgreSQL lokal gagal. Periksa server/.env dan layanan PostgreSQL.' }
  npm run db:seed
  if ($LASTEXITCODE -ne 0) { throw 'Seed PostgreSQL lokal gagal.' }

  $health = $null
  for ($attempt = 0; $attempt -lt 15; $attempt++) {
    try {
      $health = Invoke-RestMethod 'http://localhost:4000/api/health' -TimeoutSec 3
      if ($health.status -eq 'ok' -and $health.database -eq 'connected') { break }
    } catch { }
    Start-Sleep -Seconds 2
  }
  if ($health.status -ne 'ok' -or $health.database -ne 'connected') {
    throw 'API lokal belum tersambung. Jalankan npm run server:dev di terminal API.'
  }
  Write-Host 'LULUS: API tersambung ke PostgreSQL lokal.'

  $web = Invoke-WebRequest 'http://localhost:5173/' -UseBasicParsing -TimeoutSec 5
  if ([int]$web.StatusCode -ne 200) { throw "Frontend Vite mengembalikan HTTP $($web.StatusCode). Jalankan npm run dev di terminal frontend." }
  Write-Host 'LULUS: frontend lokal mengembalikan HTTP 200.'

  $anonymousStatus = 0
  try {
    $null = Invoke-RestMethod 'http://localhost:5173/api/auth/me' -TimeoutSec 5
    $anonymousStatus = 200
  } catch {
    if ($_.Exception.Response) { $anonymousStatus = [int]$_.Exception.Response.StatusCode }
    else { throw }
  }
  if ($anonymousStatus -ne 401) { throw "Tes sesi anonim mengembalikan HTTP $anonymousStatus, seharusnya 401." }
  Write-Host 'LULUS: API lewat proxy Vite menolak sesi anonim (HTTP 401).'

  Write-Host 'Menjalankan unit test server dan build frontend...'
  npm run test:server
  if ($LASTEXITCODE -ne 0) { throw 'Unit test server gagal.' }
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Build frontend gagal.' }
  Write-Host 'LULUS: unit test server dan build frontend.'

  if ($LoginSmokeTest) {
    $identifier = Read-Host 'Username atau email akun yang akan diuji'
    $securePassword = Read-Host 'Kata sandi (input disamarkan)' -AsSecureString
    $password = Convert-SecureStringToPlainText $securePassword
    $session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
    try {
      $body = @{ identifier = $identifier; password = $password } | ConvertTo-Json -Compress
      $null = Invoke-RestMethod 'http://localhost:5173/api/auth/login' -Method Post -ContentType 'application/json' -Body $body -WebSession $session
      $current = Invoke-RestMethod 'http://localhost:5173/api/auth/me' -WebSession $session
      if (-not $current.user.roles -or $current.user.roles.Count -lt 1) { throw 'Login berhasil tetapi akun tidak memiliki role.' }
      Write-Host "LULUS: login sebagai $($current.user.roles -join ', ')."
      $null = Invoke-RestMethod 'http://localhost:5173/api/auth/logout' -Method Post -WebSession $session
      Write-Host 'LULUS: logout berhasil.'
    } finally {
      $password = $null
      $body = $null
      $session = $null
    }
  }

  Write-Host ''
  Write-Host 'Pemeriksaan lokal selesai. Buka http://localhost:5173.'
} finally {
  Pop-Location
}
