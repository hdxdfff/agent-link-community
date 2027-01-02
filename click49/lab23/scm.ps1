# Disposable GitHub-hosted VM only. No accepted peers, file or desktop grants.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_REPOSITORY -ne 'hdxdfff/agent-link-community') {throw 'CI only'}
Add-Type -AssemblyName System.Configuration.Install,System.ServiceProcess
$n='LinkWorkspaceHost'
$u='LinkLab23'
$base=Join-Path $env:ProgramFiles 'Link Workspace Host'
$exe=Join-Path $base 'LinkWorkspaceService.exe'
if ((Get-LocalUser $u -ErrorAction SilentlyContinue) -or (Get-Service $n -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $base)) {throw 'Not a clean runner'}
$null=New-Item -ItemType Directory -Path $base
Copy-Item -LiteralPath .\LinkWorkspaceService.exe -Destination $exe
Copy-Item -LiteralPath .\seed.exe -Destination $base
$secret=ConvertTo-SecureString (([guid]::NewGuid().ToString('N'))+'a!9Z') -AsPlainText -Force
$cred=[PSCredential]::new("$env:COMPUTERNAME\$u",$secret)
$account=New-LocalUser $u -Password $secret -AccountExpires (Get-Date).AddHours(1)
try {
 Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
 function Invoke-LabClient([string]$op){
   $binary=$exe
   $options=@('host',$op)
   if($op -eq 'address'){$binary=Join-Path $base 'seed.exe';$options=@('-test.run','^TestCreateIsolatedServiceProfile$','-test.timeout','25s')}
   $p=Start-Process -FilePath $binary -ArgumentList $options -WorkingDirectory $base -Credential $cred -LoadUserProfile -WindowStyle Hidden -Wait -PassThru
   if(!$p.WaitForExit(45000)){throw "Time limit in profile operation $op"}
   if($p.ExitCode -ne 0){throw "profile operation $op failed exit $($p.ExitCode)"}
 }
 Write-Host 'LINK23 isolated profile initialization'
 Invoke-LabClient address
 Write-Host 'LINK23 address assigned'
 $homeDir=(Get-CimInstance Win32_UserProfile | Where-Object SID -eq $account.SID.Value).LocalPath
 if(!$homeDir){throw 'Missing user profile'}
 $profilePath=Join-Path $homeDir 'AppData\Roaming\AgentLinkHost'
 $identity=Join-Path $profilePath 'identity.bin'
 $first=(Get-FileHash -LiteralPath $identity).Hash
 $installer=[System.ServiceProcess.ServiceProcessInstaller]::new()
 $installer.Account='User'
 $installer.Username=$cred.UserName
 $installer.Password=$cred.GetNetworkCredential().Password
 $installer.Context=[System.Configuration.Install.InstallContext]::new('',[string[]]@('/logtoconsole=false',"/assemblypath=$exe"))
 $app=[System.ServiceProcess.ServiceInstaller]::new()
 $app.ServiceName=$n
 $app.DisplayName='Link Workspace Host'
 $app.StartType='Automatic'
 $app.DelayedAutoStart=$true
 $null=$installer.Installers.Add($app)
 $state=@{}
 try{
   Write-Host 'LINK23 configuring SCM'
   $installer.Install($state)
   $installer.Commit($state)
   & sc.exe privs $n SeChangeNotifyPrivilege
   if($LASTEXITCODE -ne 0){throw 'Service privilege policy'}
   & sc.exe failure $n reset= 3600 actions= restart/10000/restart/30000/restart/300000
   if($LASTEXITCODE -ne 0){throw 'Service recovery policy'}
   if((Get-Service $n).StartType -ne 'Automatic'){throw 'Unexpected startup mode'}
   Write-Host 'LINK23 SCM registered automatic'
   foreach($i in 1,2){
     $ctl=Get-Service $n
     if($i -eq 1){
       # Simulate delayed appearance of this disposable user's existing profile.
       $late=Join-Path $profilePath 'identity.wait'
       Rename-Item -LiteralPath $identity -NewName 'identity.wait'
       try {
         $ctl.Start()
         Start-Sleep -Seconds 4
         $ctl.Refresh()
         if($ctl.Status -ne 'StartPending' -or (Test-Path -LiteralPath $identity)){throw 'Premature start'}
         Write-Host 'LINK27 delayed identity pending, no fallback identity'
       } finally { Rename-Item -LiteralPath $late -NewName 'identity.bin' }
     } else {
       $db=Join-Path $profilePath 'host-v1.sqlite'
       $lateDb=Join-Path $profilePath 'db.wait'
       Rename-Item -LiteralPath $db -NewName 'db.wait'
       try {
         $ctl.Start()
         Start-Sleep -Seconds 92
         $ctl.Refresh()
         if($ctl.Status -ne 'StartPending' -or (Test-Path -LiteralPath $db)){throw 'Recreated contacts'}
         Write-Host 'LINK30 signed identity available, waiting 92s for original contacts database'
       } finally {
         $lock=[IO.File]::Open((Join-Path $profilePath 'host.lock'),[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
         try{
           Rename-Item -LiteralPath $lateDb -NewName 'host-v1.sqlite'
           Start-Sleep -Seconds 8
           $ctl.Refresh()
           if($ctl.Status -ne 'StartPending'){throw 'Did not wait for exclusive profile lock'}
           Write-Host 'LINK31 original database back, profile locked for another 8s, still pending'
         }finally{$lock.Dispose()}
       }
     }
     for($attempt=0;$attempt -lt 12;$attempt++){
       Start-Sleep -Seconds 3
       $ctl.Refresh()
       $info=Get-CimInstance Win32_Service -Filter "Name='LinkWorkspaceHost'"
       Write-Host "LINK23 SCM $($info.State) exit $($info.ExitCode) detail $($info.ServiceSpecificExitCode) pid $($info.ProcessId)"
       if($ctl.Status -eq 'Running'){break}
       if($ctl.Status -eq 'Stopped'){break}
     }
     if((Get-Service $n).Status -ne 'Running'){
       & sc.exe query $n
       throw 'Not running'
     }
     Invoke-LabClient status
     if($first -ne (Get-FileHash -LiteralPath $identity).Hash){throw 'Identity changed'}
     Write-Host "LINK23 SCM cycle $i authenticated status under original account"
     if($i -eq 1){
       $old=[int]$info.ProcessId
       $owner=Get-Process -Id $old
       if ($old -le 0 -or $owner.Path -ne $exe){throw 'Not the isolated fixture'}
       $owner.Kill()
       for($j=0;$j -lt 25;$j++){
         Start-Sleep -Seconds 2
         $new=Get-CimInstance Win32_Service -Filter "Name='LinkWorkspaceHost'"
         if($new.State -eq 'Running' -and $new.ProcessId -ne $old){break}
       }
       if($new.State -ne 'Running' -or $new.ProcessId -eq $old){throw 'No automatic recovery'}
       Invoke-LabClient status
       if($first -ne (Get-FileHash -LiteralPath $identity).Hash){throw 'Recovery identity changed'}
       Write-Host "LINK26 SCM crash recovered automatically $old to $($new.ProcessId), original identity confirmed"
       $ctl.Refresh()
     }
     $ctl.Stop();$ctl.WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30));$ctl.Dispose()
   }
 }finally{
   if(Get-Service $n -ErrorAction SilentlyContinue){$app.Uninstall($null)}
   $installer.Dispose()
 }
 if(Get-Service $n -ErrorAction SilentlyContinue){throw 'Service still present'}
 Write-Host 'LINK23 SCM uninstalled'
}finally{
 Remove-LocalUser -SID $account.SID
 $secret.Dispose()
}
