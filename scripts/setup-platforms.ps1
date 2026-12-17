<#
.SYNOPSIS
  Automated One-Step Platform Provisioner for WHERE IS MY BUS?
  Account Email: bhaganh143@gmail.com
  You only sign in when prompted by GitHub / Supabase; this script handles git init,
  GitHub repo creation, Supabase DB migrations, Edge Functions, GitHub Secrets, and APK CI trigger!
#>
param(
  [string]$RepoName = "where-is-my-bus",
  [string]$SupabaseProjectRef = "",
  [string]$SupabaseUrl = "",
  [string]$SupabaseAnonKey = ""
)

$ErrorActionPreference = "Stop"
$OwnerEmail = "bhaganh143@gmail.com"

Write-Host "=== WHERE IS MY BUS? Automated Platform Setup ($OwnerEmail) ===" -ForegroundColor Cyan

# 1. Configure repo-local git identity
git config user.name "WHERE IS MY BUS Admin"
git config user.email $OwnerEmail

# 2. Authenticate GitHub (user signs in with bhaganh143@gmail.com)
Write-Host "[1/5] Checking GitHub authentication..." -ForegroundColor Yellow
Write-Host "If not signed into the GitHub account for $OwnerEmail, run: gh auth login --web"
gh auth status

# 3. Create GitHub repository & push code (triggers GitHub Actions Android APK build!)
$remoteExists = git remote 2>$null | Select-String "origin"
if (-not $remoteExists) {
  Write-Host "[2/5] Creating GitHub repository '$RepoName' and pushing..." -ForegroundColor Yellow
  gh repo create $RepoName --public --source=. --remote=origin --push
} else {
  Write-Host "[2/5] Pushing latest commits to origin..." -ForegroundColor Yellow
  git push -u origin main
}

# 4. Supabase login, link, push 29-table migrations & deploy Edge Functions
Write-Host "[3/5] Supabase Setup (sign in with $OwnerEmail when browser opens)..." -ForegroundColor Yellow
supabase.cmd login

if ($SupabaseProjectRef) {
  supabase.cmd link --project-ref $SupabaseProjectRef
  supabase.cmd db push
  supabase.cmd functions deploy sync-changes
  supabase.cmd functions deploy aggregate-live-tracking
} else {
  Write-Host "Pass -SupabaseProjectRef YOUR_REF to automatically link, push 3 SQL migrations, and deploy Edge Functions." -ForegroundColor DarkYellow
}

# 5. Configure GitHub Actions Secrets for Automated APK Builds
if ($SupabaseUrl -and $SupabaseAnonKey) {
  Write-Host "[4/5] Configuring GitHub Actions Secrets..." -ForegroundColor Yellow
  gh secret set VITE_SUPABASE_URL --body $SupabaseUrl
  gh secret set VITE_SUPABASE_ANON_KEY --body $SupabaseAnonKey
  Write-Host "[5/5] Triggering GitHub Actions Android APK Workflow..." -ForegroundColor Green
  gh workflow run "Build Android APK (Debug & Signed Release)"
} else {
  Write-Host "[4/5] Debug APK workflow already triggered on push! Add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY secrets to bind live Supabase into the APK." -ForegroundColor Green
}

Write-Host "=== Done! Check GitHub Actions tab to download your Android APK. ===" -ForegroundColor Cyan
