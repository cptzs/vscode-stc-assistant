'use strict';
// Fixed Windows PowerShell program. User input is framed on stdin only.
module.exports=String.raw`$ErrorActionPreference='Stop'
$inputStream=[IO.StreamReader]::new([Console]::OpenStandardInput(),[Text.Encoding]::ASCII)
$utf8=[Text.UTF8Encoding]::new($false,$true)
$serial=$null
try {
  $cfg=$inputStream.ReadLine()
  if($cfg -cnotmatch '^OPEN (COM[1-9]\d{0,3}|LOOP) (\d{3,7}) ([78]) (None|Even|Odd) (One|Two)$'){throw 'Invalid port configuration'}
  $port=$Matches[1];$baud=[int]$Matches[2];$bits=[int]$Matches[3]
  $parity=[System.IO.Ports.Parity]$Matches[4]
  $stops=[System.IO.Ports.StopBits]$Matches[5]
  if($baud -notin @(${require('./baud-rates').rates.join(',')})){throw 'Invalid baud rate'}
  if($port -ne 'LOOP'){
    $serial=[System.IO.Ports.SerialPort]::new($port,$baud,$parity,$bits,$stops)
    $serial.Handshake=[System.IO.Ports.Handshake]::None
    $serial.DtrEnable=$false
    $serial.RtsEnable=$false
    $serial.ReadTimeout=250
    $serial.WriteTimeout=2000
    $serial.ReadBufferSize=65536
    $serial.Open()
  }
  [Console]::WriteLine('OPENED')
  $buffer=New-Object byte[] 16384
  $request=$inputStream.ReadLineAsync()
  while($true){
    if($request.IsCompleted){
      $line=$request.GetAwaiter().GetResult()
      if($null -eq $line -or $line -ceq 'CLOSE'){break}
      if($line.Length -gt 22000 -or $line -cnotmatch '^SEND (RAW|GBK) ([A-Za-z0-9+/]+=*)$'){throw 'Invalid command'}
      $data=[Convert]::FromBase64String($Matches[2])
      if($Matches[1] -ceq 'GBK'){
        try{
          $gbk=[Text.Encoding]::GetEncoding(936,[Text.EncoderFallback]::ExceptionFallback,[Text.DecoderFallback]::ExceptionFallback)
          $data=$gbk.GetBytes($utf8.GetString($data))
        }catch{[Console]::WriteLine('ENCODING');$request=$inputStream.ReadLineAsync();continue}
      }
      if($data.Length -lt 1 -or $data.Length -gt 16384){throw 'Invalid length'}
      if($null -ne $serial){$serial.Write($data,0,$data.Length)}
      [Console]::WriteLine('TX '+[Convert]::ToBase64String($data))
      if($port -eq 'LOOP'){[Console]::WriteLine('RX '+[Convert]::ToBase64String($data))}
      $request=$inputStream.ReadLineAsync()
    }
    if($port -eq 'LOOP'){[Threading.Thread]::Sleep(5);continue}
    if(!$serial.IsOpen){throw 'Port closed'}
    $available=$serial.BytesToRead
    if($available -gt 0){
      $count=$serial.Read($buffer,0,[Math]::Min($buffer.Length,$available))
      if($count -gt 0){[Console]::WriteLine('RX '+[Convert]::ToBase64String($buffer,0,$count))}
    }else{[Threading.Thread]::Sleep(10)}
  }
}catch{
  $e=$_.Exception.GetBaseException()
  [Console]::WriteLine('ERR '+[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($e.Message)))
}finally{
  if($null -ne $serial){$serial.Dispose()}
  [Console]::WriteLine('CLOSED')
}`;
