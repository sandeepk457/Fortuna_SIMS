param(
    [ValidateSet("Local", "Prod")]
    [string]$Target = "Local",
    [string]$Database = "fortuna_sims_db",
    [switch]$SkipBackup
)

$ErrorActionPreference = "Stop"

$AppRoot = Join-Path $PSScriptRoot ".."
$BackendEnv = Join-Path $AppRoot "backend\.env.local"
$WebEnv = Join-Path $AppRoot ".env.local"
$ChangesFile = Join-Path $AppRoot "database\fortuna_sims_db_changes.sql"
$BackupFolder = Join-Path $PSScriptRoot "backups"
$Timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$LocalUser = "postgres"
$PasswordFromPrompt = $false
$JwtResult = "already set"
$ApiResult = "already set"

$ReadinessSql = @"
SELECT u.role,
       count(*) AS users,
       count(s.email) AS can_sign_in,
       count(*) FILTER (WHERE COALESCE(u.status, 'Active') <> 'Active') AS not_active,
       COALESCE((SELECT string_agg(p.permission, ', ' ORDER BY p.permission)
                 FROM cycle_count_role_permissions p
                 WHERE p.role = u.role), '-') AS cycle_count_rights
FROM user_master u
LEFT JOIN users_signup s ON s.email = u.email
GROUP BY u.role
ORDER BY u.role;
"@

function Set-EnvValue {
    param([string]$Path, [string]$Name, [string]$Value, [int]$MinLength)
    $Text = ""
    if (Test-Path $Path) {
        $Text = [IO.File]::ReadAllText($Path)
    }
    $Pattern = "(?m)^$Name=(.*?)\r?$"
    $Found = [regex]::Match($Text, $Pattern)
    if ($Found.Success -and $Found.Groups[1].Value.Trim().Length -ge $MinLength) {
        return "already set"
    }
    $Eol = "`r`n"
    if ($Text.Length -gt 0 -and $Text -notmatch "`r`n") {
        $Eol = "`n"
    }
    if ($Found.Success) {
        $Text = [regex]::Replace($Text, "(?m)^$Name=.*?(?=\r?$)", "$Name=$Value")
        $Result = "updated"
    }
    else {
        if ($Text.Length -gt 0 -and !$Text.EndsWith("`n")) {
            $Text += $Eol
        }
        $Text += "$Name=$Value$Eol"
        $Result = "added"
    }
    [IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
    return $Result
}

try {
    $PgBin = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
        Sort-Object { [int]($_.Directory.Parent.Name -replace '\D.*$', '') } -Descending |
        Select-Object -First 1 -ExpandProperty DirectoryName
    if (!$PgBin) {
        throw "PostgreSQL tools not found under C:\Program Files\PostgreSQL."
    }
    $Psql = Join-Path $PgBin "psql.exe"
    $PgDump = Join-Path $PgBin "pg_dump.exe"
    $PgRestore = Join-Path $PgBin "pg_restore.exe"
    if (!(Test-Path $ChangesFile)) {
        throw "Changes file not found: $ChangesFile"
    }

    if ($Target -eq "Prod") {
        if ([string]::IsNullOrWhiteSpace($env:NEON_DATABASE_URL)) {
            throw "NEON_DATABASE_URL is not configured."
        }
        $Conn = @("--dbname=$env:NEON_DATABASE_URL")
        $Name = "PROD (" + ([uri]$env:NEON_DATABASE_URL).Host + ")"
        $Backup = Join-Path $BackupFolder "FortunaSIMS_Neon_BeforeChanges_$Timestamp.dump"
        $SkipBackup = $false
    }
    else {
        $Conn = @("-h", "localhost", "-p", "5432", "-U", $LocalUser, "-d", $Database)
        $Name = $Database
        $Backup = Join-Path $BackupFolder "FortunaSIMS_Local_BeforeChanges_$Timestamp.dump"

        Write-Host "`nLocal settings (git-ignored files)" -ForegroundColor Yellow
        $Bytes = New-Object byte[] 48
        [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($Bytes)
        $Secret = -join ($Bytes | ForEach-Object { $_.ToString("x2") })
        $JwtResult = Set-EnvValue -Path $BackendEnv -Name "JWT_SECRET" -Value $Secret -MinLength 32
        Write-Host "  backend\.env.local  JWT_SECRET: $JwtResult"
        $ApiResult = Set-EnvValue -Path $WebEnv -Name "NEXT_PUBLIC_API_URL" -Value "http://localhost:5000" -MinLength 1
        Write-Host "  .env.local          NEXT_PUBLIC_API_URL: $ApiResult"

        if ([string]::IsNullOrEmpty($env:PGPASSWORD)) {
            $PasswordSecure = Read-Host "`nEnter LOCAL PostgreSQL password" -AsSecureString
            $env:PGPASSWORD = (New-Object System.Net.NetworkCredential("", $PasswordSecure)).Password
            $PasswordFromPrompt = $true
        }
    }

    & $Psql @Conn -X -q -t -c "SELECT 1" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Cannot connect to $Name."
    }

    if (!$SkipBackup) {
        New-Item -ItemType Directory -Path $BackupFolder -Force | Out-Null
        Write-Host "`nBacking up $Name ..." -ForegroundColor Yellow
        & $PgDump @Conn -Fc --no-owner --no-privileges -f $Backup
        if ($LASTEXITCODE -ne 0 -or !(Test-Path $Backup) -or (Get-Item $Backup).Length -eq 0) {
            throw "Backup failed. No change was made."
        }
        & $PgRestore --list $Backup | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Backup verification failed. No change was made."
        }
        Write-Host "Backup verified: $Backup" -ForegroundColor Green
    }

    if ($Target -eq "Prod") {
        Write-Host "`nWARNING: this changes the PRODUCTION database $Name." -ForegroundColor Red
        $Confirmation = Read-Host "Type APPLY PROD to continue"
        if ($Confirmation -cne "APPLY PROD") {
            Write-Host "Cancelled. $Name was not changed." -ForegroundColor Yellow
            return
        }
    }

    Write-Host "`nApplying database changes to $Name ..." -ForegroundColor Yellow
    & $Psql @Conn -X -q -v ON_ERROR_STOP=1 -c "SET client_min_messages TO warning" -f $ChangesFile
    if ($LASTEXITCODE -ne 0) {
        throw "Changes failed and were rolled back. $Name is unchanged."
    }
    Write-Host "$Name is up to date." -ForegroundColor Green

    Write-Host "`nSign-in check (Cycle Count needs status Active and a role with rights)" -ForegroundColor Yellow
    & $Psql @Conn -X -P pager=off -c $ReadinessSql
    if ($LASTEXITCODE -ne 0) {
        throw "Sign-in check failed."
    }

    if ($Target -eq "Prod") {
        Write-Host "PROD backend also needs the JWT_SECRET environment variable (32+ characters) on its server, then a restart." -ForegroundColor Cyan
    }
    elseif ($JwtResult -ne "already set" -or $ApiResult -ne "already set") {
        Write-Host "Settings changed: restart the backend (npm start) and the web app (npm run dev), then sign in again." -ForegroundColor Cyan
    }
}
catch {
    Write-Host "`nERROR: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    if ($PasswordFromPrompt) {
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    }
}
