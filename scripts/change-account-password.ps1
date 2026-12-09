param(
  [Parameter(Mandatory = $true)]
  [ValidateRange(1, 2147483647)]
  [int]$AccountId
)

$ErrorActionPreference = 'Stop'
$BaseUrl = 'http://localhost:5173'

function Convert-SecureStringToPlainText([SecureString]$Value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

$adminIdentifier = Read-Host 'Username atau email Admin'
$adminPasswordSecure = Read-Host 'Kata sandi Admin (input disamarkan)' -AsSecureString
$newPasswordSecure = Read-Host 'Kata sandi baru (minimal 12 karakter, input disamarkan)' -AsSecureString
if ($newPasswordSecure.Length -lt 12) { throw 'Kata sandi baru harus minimal 12 karakter.' }
if ($newPasswordSecure.Length -gt 200) { throw 'Kata sandi baru maksimal 200 karakter.' }

$confirmation = Read-Host "Ketik UBAH untuk mengganti kata sandi akun ID $AccountId"
if ($confirmation -cne 'UBAH') { throw 'Perubahan dibatalkan.' }

$adminPassword = Convert-SecureStringToPlainText $adminPasswordSecure
$newPassword = Convert-SecureStringToPlainText $newPasswordSecure
$session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()

try {
  $loginBody = @{ identifier = $adminIdentifier; password = $adminPassword } | ConvertTo-Json -Compress
  $null = Invoke-RestMethod "$BaseUrl/api/auth/login" -Method Post -ContentType 'application/json' -Body $loginBody -WebSession $session

  $current = Invoke-RestMethod "$BaseUrl/api/auth/me" -WebSession $session
  if ($current.user.roles -notcontains 'admin') { throw 'Akun yang masuk tidak memiliki role Admin.' }

  $accounts = Invoke-RestMethod "$BaseUrl/api/master/users" -WebSession $session
  $target = $accounts.items | Where-Object { [int]$_.id -eq $AccountId } | Select-Object -First 1
  if (-not $target) { throw "Akun ID $AccountId tidak ditemukan." }
  if ($target.status -ne 'active') { throw "Akun ID $AccountId tidak aktif; aktifkan dulu sebelum mengubah kata sandi." }

  $updateBody = @{ password = $newPassword } | ConvertTo-Json -Compress
  $null = Invoke-RestMethod "$BaseUrl/api/master/users/$AccountId" -Method Patch -ContentType 'application/json' -Body $updateBody -WebSession $session
  Write-Host "Kata sandi akun ID $AccountId berhasil diubah. Hash bcrypt dan audit dicatat oleh API."

  $null = Invoke-RestMethod "$BaseUrl/api/auth/logout" -Method Post -WebSession $session
} finally {
  $adminPassword = $null
  $newPassword = $null
  $loginBody = $null
  $updateBody = $null
  $session = $null
}
