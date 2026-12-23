# Optional Windows x64 runtime. Use -Archive with a previously downloaded b13597 ZIP.
param([string]$Archive = '')
$ErrorActionPreference = 'Stop'
$runtime = Join-Path $PSScriptRoot 'runtime'
$null = New-Item -ItemType Directory -Force -Path $runtime
$repository = 'https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/resolve/main/'
$release = 'https://github.com/ggml-org/llama.cpp/releases/download/b13597/llama-b13597-bin-win-vulkan-x64.zip'
$archiveHash = 'b9531afc45a429641f093ec10a77d03a9674661e942383cefca9a3a0089d8383'

function Confirm-File([string]$FilePath, [string]$Hash) {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $FilePath).Hash -ne $Hash) {
        throw "SHA-256 mismatch for $FilePath. Check the download before retrying."
    }
}
function Get-VerifiedFile([string]$Name, [string]$Url, [string]$Hash) {
    $destination = Join-Path $runtime $Name
    if (Test-Path -LiteralPath $destination -PathType Leaf) {
        Confirm-File $destination $Hash
    } else {
        $partial = Join-Path $runtime ([guid]::NewGuid().ToString() + '.download')
        try {
            Write-Host "Downloading $Name"
            & curl.exe --fail --location --retry 3 --proto '=https' --output $partial $Url
            if ($LASTEXITCODE -ne 0) { throw "Download failed for $Name" }
            Confirm-File $partial $Hash
            Move-Item -LiteralPath $partial -Destination $destination
        } finally {
            if (Test-Path -LiteralPath $partial -PathType Leaf) { Remove-Item -LiteralPath $partial }
        }
    }
    Write-Host "Verified $Name"
}

if (-not $Archive) {
    Get-VerifiedFile 'llama-b13597.zip' $release $archiveHash
    $Archive = Join-Path $runtime 'llama-b13597.zip'
}
Confirm-File $Archive $archiveHash
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Archive).Path)
try {
    foreach ($entry in $zip.Entries) {
        if ($entry.Name -notmatch '^(ggml[-\w]*\.dll|libomp\.dll|llama(-common)?\.dll|mtmd\.dll|llama-mtmd-cli\.exe|LICENSE-LLVM-OpenMP)$') { continue }
        $target = Join-Path $runtime $entry.Name
        if (Test-Path -LiteralPath $target -PathType Leaf) {
            $stream = $entry.Open()
            try { $expected = (Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash }
            finally { $stream.Dispose() }
            Confirm-File $target $expected
        } else {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $false)
        }
    }
} finally { $zip.Dispose() }
$weights = 'Qwen3VL-2B-Instruct-Q4_K_M.gguf'
$projector = 'mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf'
Get-VerifiedFile $weights ($repository + $weights) '089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae'
Get-VerifiedFile $projector ($repository + $projector) 'f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82'
Write-Host 'Local vision runtime ready. Restart the Talpidae service.'
