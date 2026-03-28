# PowerShell script to merge all project files with their filenames into a single text output file

$OutputFile = "merged_files_output.txt"
$ExcludeFiles = @("merged_files_output.txt", "merge-files.js", "merge-files.ps1", "node_modules", ".git")
$ExcludeExtensions = @(".png", ".jpg", ".jpeg", ".gif", ".ico", ".svg", ".webp", ".xlsx", ".xls", ".doc", ".docx", ".pdf", ".zip", ".rar", ".exe", ".dll", ".bin", ".woff", ".woff2", ".ttf", ".mp3", ".mp4", ".avi", ".mov", ".wav")
$IncludeExtensions = @(".js", ".json", ".html", ".css", ".txt", ".md", ".xml", ".yaml", ".yml", ".ts", ".tsx", ".jsx", ".vue", ".py", ".java", ".cpp", ".c", ".h", ".hpp", ".cs", ".php", ".rb", ".go", ".rs", ".swift", ".kt", ".scala", ".sh", ".bat", ".ps1")

function ShouldIncludeFile {
    param([string]$FilePath)
    
    $FileName = Split-Path -Leaf $FilePath
    $Extension = [System.IO.Path]::GetExtension($FilePath).ToLower()
    
    # Check exclude list
    foreach ($excluded in $ExcludeFiles) {
        if ($FileName -like "*$excluded*") {
            return $false
        }
    }
    
    # Check binary extensions
    if ($ExcludeExtensions -contains $Extension) {
        return $false
    }
    
    # Check include extensions
    if ($Extension -and ($IncludeExtensions -contains $Extension)) {
        return $true
    }
    
    # Include files without extensions or known text files
    $KnownTextFiles = @("manifest", "README", "LICENSE", ".gitignore", ".env")
    foreach ($known in $KnownTextFiles) {
        if ($FileName -like "*$known*") {
            return $true
        }
    }
    
    return $true
}

function GetAllFiles {
    param([string]$DirPath, [System.Collections.ArrayList]$ArrayOfFiles = @())
    
    try {
        $Files = Get-ChildItem -Path $DirPath -File -Recurse -ErrorAction SilentlyContinue
        
        foreach ($File in $Files) {
            if (ShouldIncludeFile $File.FullName) {
                $ArrayOfFiles.Add($File.FullName) | Out-Null
            }
        }
    }
    catch {
        Write-Warning "Could not process directory: $DirPath - $($_.Exception.Message)"
    }
    
    return $ArrayOfFiles
}

# Main execution
$ProjectRoot = Get-Location
Write-Host "`n📁 Scanning directory: $ProjectRoot`n" -ForegroundColor Cyan

$AllFiles = GetAllFiles -DirPath $ProjectRoot

if ($AllFiles.Count -eq 0) {
    Write-Host "❌ No files found to merge." -ForegroundColor Red
    exit
}

Write-Host "✅ Found $($AllFiles.Count) file(s) to merge:`n" -ForegroundColor Green
for ($i = 0; $i -lt $AllFiles.Count; $i++) {
    $RelativePath = $AllFiles[$i].Replace($ProjectRoot.Path + "\", "").Replace($ProjectRoot.Path + "/", "")
    Write-Host "  $($i + 1). $RelativePath" -ForegroundColor Gray
}

Write-Host "`n📝 Merging files into $OutputFile...`n" -ForegroundColor Cyan

# Create output content
$OutputContent = "=" * 80 + "`n"
$OutputContent += "PROJECT FILES MERGED OUTPUT`n"
$OutputContent += "Generated: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`n"
$OutputContent += "Project Root: $ProjectRoot`n"
$OutputContent += "Total Files: $($AllFiles.Count)`n"
$OutputContent += "=" * 80 + "`n`n"

# Process each file
for ($i = 0; $i -lt $AllFiles.Count; $i++) {
    $FilePath = $AllFiles[$i]
    $RelativePath = $FilePath.Replace($ProjectRoot.Path + "\", "").Replace($ProjectRoot.Path + "/", "")
    $FileName = Split-Path -Leaf $FilePath
    
    try {
        $FileContent = Get-Content -Path $FilePath -Raw -Encoding UTF8 -ErrorAction Stop
        $FileSize = (Get-Item $FilePath).Length
        
        $OutputContent += "`n" + "=" * 80 + "`n"
        $OutputContent += "FILE $($i + 1)/$($AllFiles.Count): $RelativePath`n"
        $OutputContent += "File Name: $FileName`n"
        $OutputContent += "Full Path: $FilePath`n"
        $OutputContent += "File Size: $FileSize bytes`n"
        $OutputContent += "=" * 80 + "`n`n"
        $OutputContent += $FileContent
        $OutputContent += "`n`n"
        
        Write-Host "  ✓ Processed: $RelativePath" -ForegroundColor Green
    }
    catch {
        $OutputContent += "`n" + "=" * 80 + "`n"
        $OutputContent += "FILE $($i + 1)/$($AllFiles.Count): $RelativePath`n"
        $OutputContent += "[ERROR: Could not read file - $($_.Exception.Message)]`n"
        $OutputContent += "=" * 80 + "`n`n"
        
        Write-Host "  ⚠ Error reading: $RelativePath - $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

# Add footer
$OutputContent += "`n" + "=" * 80 + "`n"
$OutputContent += "END OF MERGED FILES`n"
$OutputContent += "Total Files Merged: $($AllFiles.Count)`n"
$OutputContent += "Generated: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`n"
$OutputContent += "=" * 80 + "`n"

# Write output file
try {
    $OutputContent | Out-File -FilePath $OutputFile -Encoding UTF8 -NoNewline
    $OutputSize = (Get-Item $OutputFile).Length
    Write-Host "`n✅ Successfully merged $($AllFiles.Count) file(s) into $OutputFile" -ForegroundColor Green
    Write-Host "📊 Output file size: $([math]::Round($OutputSize / 1KB, 2)) KB`n" -ForegroundColor Cyan
}
catch {
    Write-Host "`n❌ Error writing output file: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

