Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
Write-Output "=== Voix SAPI (System.Speech) ==="
$s.GetInstalledVoices() | ForEach-Object { Write-Output ($_.VoiceInfo.Name + " | " + $_.VoiceInfo.Culture + " | " + $_.VoiceInfo.Gender) }
Write-Output "=== Voix OneCore (registre) ==="
$paths = @(
  "HKLM:\SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens\*",
  "HKLM:\SOFTWARE\Microsoft\Speech\Voices\Tokens\*"
)
foreach ($p in $paths) {
  Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | ForEach-Object { Write-Output ($_.PSChildName + " | " + $_.'(default)') }
}
Write-Output "=== Langue systeme ==="
(Get-UICulture).Name
