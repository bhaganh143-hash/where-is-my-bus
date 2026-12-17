<#
.SYNOPSIS
  Optional Periodic Backup / Disaster Recovery Export from Supabase to Neon PostgreSQL.
  DATABASE RULE: Supabase remains the single authoritative live database.
  Neon is used strictly for periodic exports / staging / disaster recovery—NOT a live writable master.
.NOTES
  Owner email: bhaganh143@gmail.com
  Requires pg_dump and psql in PATH plus SUPABASE_DB_URL and NEON_BACKUP_DATABASE_URL env vars.
#>
param(
  [string]$BackupDir = ".\backups"
)

$ErrorActionPreference = "Stop"

if (-not $env:SUPABASE_DB_URL) {
  Write-Error "SUPABASE_DB_URL is not set. Export it before running backup."
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$dumpFile = Join-Path $BackupDir "where_is_my_bus_snapshot_$timestamp.sql"

Write-Host "[1/2] Exporting authoritative Supabase schema & directory snapshot to $dumpFile ..."
pg_dump --no-owner --no-privileges --schema=public --exclude-table=public.location_reports --exclude-table=public.journey_sessions $env:SUPABASE_DB_URL -f $dumpFile

Write-Host "Snapshot saved (raw private passenger GPS tables excluded for privacy)."

if ($env:NEON_BACKUP_DATABASE_URL) {
  Write-Host "[2/2] Restoring snapshot into optional Neon disaster-recovery database..."
  psql $env:NEON_BACKUP_DATABASE_URL -f $dumpFile
  Write-Host "Neon disaster-recovery sync completed."
} else {
  Write-Host "[2/2] NEON_BACKUP_DATABASE_URL not set; local SQL snapshot retained at $dumpFile."
}
