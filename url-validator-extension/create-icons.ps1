Add-Type -AssemblyName System.Drawing

# Create 128x128 icon
$bmp128 = New-Object System.Drawing.Bitmap(128, 128)
$graphics128 = [System.Drawing.Graphics]::FromImage($bmp128)
$graphics128.SmoothingMode = 'AntiAlias'
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush([System.Drawing.Point]::new(0,0), [System.Drawing.Point]::new(128,128), [System.Drawing.Color]::FromArgb(102, 126, 234), [System.Drawing.Color]::FromArgb(118, 75, 162))
$graphics128.FillRectangle($brush, 0, 0, 128, 128)
$font = New-Object System.Drawing.Font('Arial', 60, [System.Drawing.FontStyle]::Bold)
$whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$graphics128.DrawString('V', $font, $whiteBrush, 20, 20)
$bmp128.Save('icon128.png', [System.Drawing.Imaging.ImageFormat]::Png)
$graphics128.Dispose()
$bmp128.Dispose()

# Create 48x48 icon
$bmp48 = New-Object System.Drawing.Bitmap(48, 48)
$graphics48 = [System.Drawing.Graphics]::FromImage($bmp48)
$graphics48.SmoothingMode = 'AntiAlias'
$brush2 = New-Object System.Drawing.Drawing2D.LinearGradientBrush([System.Drawing.Point]::new(0,0), [System.Drawing.Point]::new(48,48), [System.Drawing.Color]::FromArgb(102, 126, 234), [System.Drawing.Color]::FromArgb(118, 75, 162))
$graphics48.FillRectangle($brush2, 0, 0, 48, 48)
$font2 = New-Object System.Drawing.Font('Arial', 22, [System.Drawing.FontStyle]::Bold)
$graphics48.DrawString('V', $font2, $whiteBrush, 7, 7)
$bmp48.Save('icon48.png', [System.Drawing.Imaging.ImageFormat]::Png)
$graphics48.Dispose()
$bmp48.Dispose()

# Create 16x16 icon
$bmp16 = New-Object System.Drawing.Bitmap(16, 16)
$graphics16 = [System.Drawing.Graphics]::FromImage($bmp16)
$graphics16.SmoothingMode = 'AntiAlias'
$brush3 = New-Object System.Drawing.Drawing2D.LinearGradientBrush([System.Drawing.Point]::new(0,0), [System.Drawing.Point]::new(16,16), [System.Drawing.Color]::FromArgb(102, 126, 234), [System.Drawing.Color]::FromArgb(118, 75, 162))
$graphics16.FillRectangle($brush3, 0, 0, 16, 16)
$font3 = New-Object System.Drawing.Font('Arial', 8, [System.Drawing.FontStyle]::Bold)
$graphics16.DrawString('V', $font3, $whiteBrush, 3, 2)
$bmp16.Save('icon16.png', [System.Drawing.Imaging.ImageFormat]::Png)
$graphics16.Dispose()
$bmp16.Dispose()

Write-Host "Icons created successfully!"
