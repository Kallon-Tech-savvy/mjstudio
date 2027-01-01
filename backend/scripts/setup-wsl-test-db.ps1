param(
  [string]$Distro = "Ubuntu",
  [string]$Password = "mjstudio_test_password"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command wsl -ErrorAction SilentlyContinue)) {
  throw "WSL is required for this setup alternative."
}

$distroCheck = wsl -d $Distro -e bash -lc "printf ready" 2>$null
if ($LASTEXITCODE -ne 0 -or $distroCheck -ne "ready") {
  throw "WSL distribution '$Distro' is not available."
}

Write-Host "Installing PostgreSQL 16 in WSL '$Distro'..."
wsl -d $Distro -e bash -lc "apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql-16"
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL installation failed."
}

Write-Host "Starting PostgreSQL cluster..."
wsl -d $Distro -e bash -lc "pg_ctlcluster 16 main start || true"
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL cluster could not be started."
}

$sqlPassword = $Password.Replace("'", "''")
$passwordCommand = "printf '%s\n' `"ALTER USER postgres PASSWORD '$sqlPassword';`" | sudo -u postgres psql -v ON_ERROR_STOP=1"
$passwordEncoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($passwordCommand))
wsl -d $Distro -e bash -lc "echo $passwordEncoded | base64 -d | bash"
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL password could not be set."
}

$databaseCommand = "sudo -u postgres psql -tAc `"SELECT 1 FROM pg_database WHERE datname='mjstudio_test';`" | grep -q 1 || sudo -u postgres createdb mjstudio_test"
$databaseEncoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($databaseCommand))
wsl -d $Distro -e bash -lc "echo $databaseEncoded | base64 -d | bash"
if ($LASTEXITCODE -ne 0) {
  throw "Test database mjstudio_test could not be created."
}

$testUrl = "postgresql://postgres:$Password@localhost:5432/mjstudio_test"
Write-Host ""
Write-Host "Local PostgreSQL test database is ready."
Write-Host "TEST_DATABASE_URL=$testUrl"
Write-Host "DATABASE_URL=$testUrl"
Write-Host ""
Write-Host "Run migrations with:"
Write-Host "  `$env:DATABASE_URL='$testUrl'; npm --prefix backend run migrate"
Write-Host "Run focused database tests with:"
Write-Host "  `$env:TEST_DATABASE_URL='$testUrl'; npm --prefix backend run test:database -- tests/database/package-limit.test.ts"
