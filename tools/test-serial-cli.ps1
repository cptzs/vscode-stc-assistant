#requires -Version 7.2
# Only talks to the built-in LOOP echo service, never opens a hardware port.
param([Parameter(Mandatory)][string]$Launcher)
$ErrorActionPreference='Stop'
$OutputEncoding=[Text.UTF8Encoding]::new()
function Invoke-SerialTest([string[]]$Arguments,[int]$Expected=0){
    $raw=& $Launcher --format json serial @Arguments
    if ($LASTEXITCODE -ne $Expected) {throw "Unexpected exit $LASTEXITCODE $raw"}
    $reply=$raw|ConvertFrom-Json
    if($reply.ok -ne ($Expected -eq 0)){throw 'Response/exit mismatch'}
    $reply.data
}
$open=@('open','--port','LOOP','--baud','230400','--approval')
$r=Invoke-SerialTest ($open+'READ')
try{
    if(!$r.simulated -or $r.writable){throw 'Unexpected serial access'}
    $null=Invoke-SerialTest @('send','--session',$r.session,'--encoding','utf8','--input','PING') 7
    $null=Invoke-SerialTest ($open+'TX') 6
}finally{
    $null=Invoke-SerialTest @('close','--session',$r.session)
}
$r=Invoke-SerialTest ($open+'TX')
$s=$r.session
try{
    $exchange=Invoke-SerialTest @('exchange','--session',$s,'--encoding','utf8','--input','串口 PING','--eol','crlf','--duration-ms','1200','--until','PING')
    if(!$exchange.matched -or $exchange.data -cne '串口 PING'){throw 'Wrong text reply'}
    $tail=Invoke-SerialTest @('read','--session',$s,'--duration-ms','500','--encoding','hex','--until','0D0A')
    if(!$tail.matched -or $tail.data -cne '0D0A'){throw 'CRLF missing'}
    $sent='00 AA FF 10'|& $Launcher --format json serial send --session $s --encoding hex --input -|ConvertFrom-Json
    if($LASTEXITCODE -or $sent.data.bytes -ne 4){throw 'HEX stdin failed'}
    $rx=Invoke-SerialTest @('read','--session',$s,'--duration-ms','1000','--encoding','hex','--until','FF 10')
    if(!$rx.matched -or $rx.data -cne '00AAFF10'){throw 'Binary echo differs'}
    $null=Invoke-SerialTest @('send','--session',$s,'--encoding','gbk','--input','中文')
    $gbk=Invoke-SerialTest @('read','--session',$s,'--duration-ms','1000','--encoding','gbk','--until','文')
    if(!$gbk.matched -or $gbk.data -cne '中文'){throw 'GBK mismatch'}
    $stat=Invoke-SerialTest @('status','--session',$s)
    if($stat.rx -ne $stat.tx -or !$stat.tx -or $stat.dropped -or $stat.unread){throw 'Bad serial statistics'}
    $null=Invoke-SerialTest @('clear','--session',$s)
    $poll=Invoke-SerialTest @('read','--session',$s,'--duration-ms','40','--until','NOT_EXPECTED')
    if($poll.matched -or $poll.reason -ne 'timeout' -or $poll.tx){throw 'Receive timeout mismatch'}
}finally{
    $end=Invoke-SerialTest @('close','--session',$s)
    if($end.phase -ne 'closed'){throw 'Failed to close'}
}
$null=Invoke-SerialTest @('status','--session',$s) 6
"PASS packaged CLI serial LOOP $($stat.rx) bytes UTF-8 GBK HEX stdin framing timeout close and read-only mode"
