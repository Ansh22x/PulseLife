Add-Type -AssemblyName System.Drawing

$srcPath = "E:\Projects\pulse-life-web\app\icon.png"
$srcImg = [System.Drawing.Image]::FromFile($srcPath)

function Resize-Image($img, $w, $h, $destPath) {
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($img, 0, 0, $w, $h)
    $bmp.Save($destPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $bmp.Dispose()
}

$androidRes = "E:\Projects\pulse-life-web\android\app\src\main\res"
$sizes = @(
    @{ dir = "mipmap-mdpi"; icon = 48; fg = 108 },
    @{ dir = "mipmap-hdpi"; icon = 72; fg = 162 },
    @{ dir = "mipmap-xhdpi"; icon = 96; fg = 216 },
    @{ dir = "mipmap-xxhdpi"; icon = 144; fg = 324 },
    @{ dir = "mipmap-xxxhdpi"; icon = 192; fg = 432 }
)

foreach ($item in $sizes) {
    $dir = Join-Path $androidRes $item.dir
    $iconSize = $item.icon
    $fgSize = $item.fg
    Resize-Image $srcImg $iconSize $iconSize (Join-Path $dir "ic_launcher.png")
    Resize-Image $srcImg $iconSize $iconSize (Join-Path $dir "ic_launcher_round.png")
    Resize-Image $srcImg $fgSize $fgSize (Join-Path $dir "ic_launcher_foreground.png")
    Write-Host "Created icons in $($item.dir)"
}

$iosIcon = "E:\Projects\pulse-life-web\ios\App\App\Assets.xcassets\AppIcon.appiconset\AppIcon-512@2x.png"
Resize-Image $srcImg 1024 1024 $iosIcon
Write-Host "Created iOS AppIcon-512@2x.png"

$srcImg.Dispose()
Write-Host "All icons generated successfully!"
