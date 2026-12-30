#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <setupapi.h>
#include <hidsdi.h>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <vector>
#include <algorithm>
#include <iostream>
#include <sstream>
#include <charconv>
#include <string>
#include <stdexcept>
#pragma comment(lib,"hid.lib")
#pragma comment(lib,"setupapi.lib")
struct File {
 HANDLE h;
 ~File(){ if(h && h!=INVALID_HANDLE_VALUE) CloseHandle(h); }
};
void require(bool ok,const char* why){ if(!ok) throw std::runtime_error(why); }
struct DeviceList{
 HDEVINFO set;
 ~DeviceList(){if(set!=INVALID_HANDLE_VALUE)SetupDiDestroyDeviceInfoList(set);}
};
std::wstring findLink(){
 GUID hid{};HidD_GetHidGuid(&hid);
 DeviceList list{SetupDiGetClassDevsW(&hid,nullptr,nullptr,DIGCF_PRESENT|DIGCF_DEVICEINTERFACE)};
 require(list.set!=INVALID_HANDLE_VALUE,"enumeration");
 std::vector<std::wstring> paths;
 for(DWORD i=0;;++i) {
  SP_DEVICE_INTERFACE_DATA it{};it.cbSize=sizeof(it);
  if(!SetupDiEnumDeviceInterfaces(list.set,nullptr,&hid,i,&it)){
    require(GetLastError()==ERROR_NO_MORE_ITEMS,"enumeration");break;
  }
  DWORD length=0;
  SetupDiGetDeviceInterfaceDetailW(list.set,&it,nullptr,0,&length,nullptr);
  require(length>=sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W) && length<65536,"device-path");
  std::vector<BYTE> buf(length);
  auto d=reinterpret_cast<PSP_DEVICE_INTERFACE_DETAIL_DATA_W>(buf.data());
  d->cbSize=sizeof(*d);
  require(SetupDiGetDeviceInterfaceDetailW(list.set,&it,d,length,nullptr,nullptr)!=0,"device-detail");
  std::wstring path=d->DevicePath;
  auto lc=path;for(auto& ch:lc) ch=static_cast<wchar_t>(towlower(ch));
  if(lc.find(L"hid#vid_34bf&pid_1005&mi_00#")!=std::wstring::npos)paths.push_back(path);
 }
 require(!paths.empty(),"no-link1d");
 require(paths.size()==1,"multiple-link1d");
 return paths[0];
}
void checkLink(HANDLE dev){
 HIDD_ATTRIBUTES a{}; a.Size=sizeof(a);
 require(HidD_GetAttributes(dev,&a) && a.VendorID==0x34bf && a.ProductID==0x1005,"wrong-device");
 wchar_t product[126]{};
 require(HidD_GetProductString(dev,product,sizeof(product)) && !_wcsicmp(product,L"STC-USB-Link1D"),"wrong-product");
 PHIDP_PREPARSED_DATA pre=nullptr;
 require(HidD_GetPreparsedData(dev,&pre)!=FALSE,"hid-descriptor");
 HIDP_CAPS caps{}; auto result=HidP_GetCaps(pre,&caps);
 HidD_FreePreparsedData(pre);
 printf("{\"event\":\"link\",\"name\":\"STC-USB-Link1D\",\"id\":\"34BF:1005\",\"input\":%u,\"output\":%u}\n",caps.InputReportByteLength,caps.OutputReportByteLength);
 require(result==HIDP_STATUS_SUCCESS && caps.InputReportByteLength==65 && caps.OutputReportByteLength==65 && caps.UsagePage==12 && caps.Usage==1,"hid-format");
}

// One synchronous transaction at a time. Report ID 0 precedes the 64-byte payload.
// Private packet interface. Programming and debug are separate, bounded sessions. Addresses in commands are physical 24-bit CODE addresses.
// F stores code first. G reserves EEPROM from the LOW end of the array.
// The reset vector for all three profiles stays at FF:0000.
struct Profile {
 const wchar_t *name;
 unsigned id,capacity,partitionUnit,edata;
 bool low;
};
constexpr Profile targets[]={
 {L"STC32F12K54",0xf874,54*1024,256,4096,false},
 {L"STC32G12K128",0xf7e3,128*1024,1024,4096,true},
 {L"STC32G144K246",0xf8d1,246*1024,2048,16384,true}
};
const Profile* selectTarget(const wchar_t* name){
 for(const auto& p:targets)if(!wcscmp(p.name,name))return &p;
 return nullptr;
}
class Link {
 HANDLE h;
 bool traceClock=false;
 const char* phase="connect";
 void transfer(bool output,BYTE* data) {
    File event{CreateEventW(nullptr,TRUE,FALSE,nullptr)};
    require(event.h!=nullptr,"event");
    OVERLAPPED o{};o.hEvent=event.h;
    DWORD n=0;
    BOOL ok=output ? WriteFile(h,data,65,&n,&o):ReadFile(h,data,65,&n,&o);
    if(!ok){
        require(GetLastError()==ERROR_IO_PENDING, output?"write-error":"read-error");
        if(WaitForSingleObject(event.h,1900)!=WAIT_OBJECT_0){
            CancelIoEx(h,&o); GetOverlappedResult(h,&o,&n,TRUE);
            throw std::runtime_error("timeout");
        }
        require(GetOverlappedResult(h,&o,&n,FALSE)!=FALSE,"io");
    }
    require(n==65,"partial-report");
 }
 std::vector<BYTE> tx(BYTE op,int size=-1,unsigned addr=0,BYTE len=0,BYTE value=0,const BYTE* payload=nullptr) {
    BYTE packet[65]={0,0x5a,op,static_cast<BYTE>(addr>>24),static_cast<BYTE>(addr>>16),
        static_cast<BYTE>(addr>>8),static_cast<BYTE>(addr),len,value};
    require(len<=56,"packet-length");
    if(payload)memcpy(packet+8,payload,len);
    unsigned sum=0;
    for(int i=1;i<64;++i)sum+=packet[i];
    packet[64]=static_cast<BYTE>(0u-sum);
    if(traceClock)fprintf(stderr,"%llu %s op=%02X addr=%06X len=%u val=%02X\n",
        GetTickCount64(),phase,op,addr,len,value);
    transfer(true,packet);
    BYTE reply[65]{};
    transfer(false,reply);
    if(traceClock)fprintf(stderr,"  status=%02X size=%u first=%02X\n",
        reply[2],reply[3],reply[3]&&addr!=0x7efde0?reply[4]:0);
    sum=0;for(auto x:reply)sum+=x;
    require(reply[0]==0 && reply[1]==0xa5 && !(sum&255) && reply[3]<=60,"bad-report");
    require(reply[2]==0,"command-rejected");
    require(size<0||size==reply[3],"response-size");
    return {reply+4,reply+4+reply[3]};
 }
 BYTE status(){return tx(0x83,1)[0];}
 BYTE sfr(BYTE address){return tx(0x8b,1,address,1)[0];}
 void set(BYTE addr,BYTE v){
    require(addr==0xba || addr==0xea || addr==0xf5 ||
            (model&&model->id==0xf7e3&&(addr==0x9f||addr==0xa6||addr==0x9d)),"sfr");
    tx(0x91,0,addr,1,v);
    require(sfr(addr)==v,"sfr-readback");
 }
 bool restore(BYTE addr,BYTE v)noexcept {
    for(int i=0;i<2;++i){
        try{set(addr,v);return true;}catch(...){}
    }
    return false;
 }
 unsigned readModel(){
    const auto data=tx(0x89,2,0x7efde0,2);
    return (static_cast<unsigned>(data[0])<<8)|data[1];
 }
public:
 explicit Link(HANDLE handle):h(handle){}
 void identify(int khz,BYTE selector) {
    bool entered=false,paused=false,changeClock=false,changeXfr=false;
    BYTE clock=0,sw=0,old=0;
    unsigned first=0,again=0,pc=0;
    const char* error=nullptr;
    try{
        ULONGLONG start=GetTickCount64();
        entered=true;
        const auto ack=tx(0x80,-1,0,1,selector);
        require(ack.size()>=6 && ack[3]==6 && ack[4]==0x55 && ack[5]==0x45,"handshake");
        printf("{\"event\":\"connected\",\"requestedKHz\":%d,\"ms\":%llu}\n",khz,GetTickCount64()-start);
        old=status();
        if(old&1){ paused=true;tx(0x86); }
        require(!(status()&1),"halt-failed");
        auto bytes=tx(0x87,4);
        for(auto c:bytes)pc=(pc<<8)|c;
        clock=sfr(0xea);sw=sfr(0xba);
        require(clock<=7,"unsupported-ckcon");
        if(!clock){changeClock=true;set(0xea,1);}
        if(!(sw&128)){changeXfr=true;set(0xba,static_cast<BYTE>(sw|128));}
        first=readModel();again=readModel();
        require(first==again && first && first!=65535,"invalid-id");
    }catch(const std::runtime_error& e){
        // All exceptions thrown by tx and require carry static error names.
        printf("{\"event\":\"request-error\",\"reason\":\"%s\"}\n",e.what());
        error="identification";
    }catch(...){error="internal";}
    bool xfrOk=!changeXfr || restore(0xba,sw);
    bool clockOk=!changeClock || restore(0xea,clock);
    bool runOk=false,closed=false;
    try{
        if(paused && xfrOk && clockOk)tx(0x84);
        runOk=((old^status())&1)==0;
    }catch(...){}
    if(entered){try{tx(0x81,0);closed=true;}catch(...){}}
    printf("{\"event\":\"cleanup\",\"xfr\":%s,\"clock\":%s,\"cpu\":%s,\"disconnected\":%s}\n",
           xfrOk?"true":"false",clockOk?"true":"false",runOk?"true":"false",closed?"true":"false");
    require(clockOk&&xfrOk,"register-restore-failed");
    require(runOk&&closed,"disconnect-or-run-state");
    if(error)throw std::runtime_error(error);
    const char* name=first==0xf874?"STC32F12K54":first==0xf7e3?"STC32G12K128":first==0xf8d1?"STC32G144K246":"unknown";
    printf("{\"event\":\"identified\",\"model\":\"%s\",\"id\":\"%04X\",\"repeat\":\"%04X\","
           "\"pc\":\"%06X\",\"initiallyRunning\":%s,\"ckcon\":%u,\"pSw2\":%u,\"flashWritten\":false}\n",
        name,first,again,pc,(old&1)?"true":"false",clock,sw);
 }
private:
 static constexpr unsigned code=0xff0000,sector=512;
 using Bytes=std::vector<BYTE>;
 const Profile* model=nullptr;
 unsigned limit=0,begin=0,end=0;
 Bytes chip;
 BYTE partition=0;
 void bounds(BYTE value){
    // Preserve the raw CHIPID26 for identity checks. G counts EEPROM units
    // minus one, F counts program units. Validate before unsigned subtraction.
    if(model->low){
        const unsigned reserved=(static_cast<unsigned>(value)+1u)*model->partitionUnit;
        require(reserved<model->capacity,"bad-limit");
        limit=model->capacity-reserved;
    }else{
        require(value!=0 && value<=model->capacity/model->partitionUnit,"bad-limit");
        limit=static_cast<unsigned>(value)*model->partitionUnit;
    }
    require(limit%sector==0,"bad-limit");
    begin=model->low?0x1000000-limit:code;
    // On G the compiler reserves FFFFF0..FFFFFF. Never erase that entire page.
    end=model->low?0x1000000-sector:code+limit;
    require(begin<=code&&end>=code+sector,"partition-over-reset");
    partition=value;
 }
 void range(unsigned addr){
    require(addr>=begin && addr<end && addr%sector==0 && end-addr>=sector,"out-of-code");
 }
 Bytes identity(){
    auto id=tx(0x89,7,0x7efde0,7);
    require(((static_cast<unsigned>(id[0])<<8)|id[1])==model->id,"wrong-model");
    return id;
 }
 BYTE part(){return tx(0x89,1,0x7efdfa,1)[0];}
 BYTE waitCycles=0,clkSel=0,clkDiv=0,ircBand=0,irTrim=0,rstCfg=0;
 bool armed=false;
 static unsigned u32(const Bytes& b){
    require(b.size()==4,"pc-length");
    unsigned x=0;for(auto v:b)x=(x<<8)|v;return x;
 }
 unsigned pc(){return u32(tx(0x87,4));}
 void halted(){require(!(status()&1),"cpu-not-halted");}
 void clear(){
    if(armed){tx(0x94,0,0,1,0);armed=false;}
 }
 static std::string encode(const Bytes& data){
    static const char hex[]="0123456789abcdef";
    std::string out;out.reserve(data.size()*2);
    for(BYTE b:data){out+=hex[b>>4];out+=hex[b&15];}
    return out;
 }
 static unsigned number(const std::string& s,int base=10){
    unsigned v=0;const char* end=s.data()+s.size();
    auto r=std::from_chars(s.data(),end,v,base);
    require(r.ec==std::errc()&&r.ptr==end,"number");return v;
 }
 static Bytes decode(const std::string& data){
    require(data.size()==sector*2,"bad-sector");
    Bytes result;
    for(unsigned j=0;j<sector;++j)result.push_back(static_cast<BYTE>(number(data.substr(j*2,2),16)));
    return result;
 }
 // Match the active IRC against THIS family’s factory calibration table.
 // Do not infer the core frequency from the HID speed or modify the oscillator.
 BYTE timing(){
    const auto src=tx(0x89,2,0x7efe00,2);
    clkSel=src[0];clkDiv=src[1];ircBand=sfr(0x9d);irTrim=sfr(0x9f);rstCfg=sfr(0xff);
    if((clkSel&15)!=0 || clkDiv>1 || !irTrim || irTrim==255)return 0;
    const BYTE band=ircBand&3;
    const auto tbl=tx(0x89,10,0x7efdeb,10);
    constexpr BYTE f12[]={22,24,40,45,48,51,52,56,60,64};
    constexpr BYTE g12[]={22,24,27,30,33,35,37,40,44,48};
    constexpr BYTE g144[]={22,24,40,45,48,49,51,55,60,64};
    const bool small=model->id==0xf7e3;
    const BYTE* mhz=small?g12:(model->id==0xf8d1?g144:f12);
    const unsigned count=small?6:9; // Only within supported device profiles.
    BYTE match=0;
    for(unsigned j=0;j<count;++j){
        const unsigned selected=small?(j<5?2u:3u):(j<2?1u:2u);
        if(band!=selected||tbl[j]!=irTrim)continue;
        if(match)return 0;
        match=mhz[j];
    }
    if(match)return match;
    if(model->id==0xf874&&band==2&&irTrim==0x80&&tbl[6]==0x81)return 52;
    return 0;
 }
 // G12 manual 11.4.4 and 11.5.4. Never substitute the last ISP setting,
 // the old IAP_TPS or the SWD speed for the frequency at the reset vector.
 struct Clock {
    BYTE source,div,band,fine,trim,vr,tps;
    bool operator==(const Clock& b)const{
        return source==b.source&&div==b.div&&band==b.band&&fine==b.fine&&
               trim==b.trim&&vr==b.vr&&tps==b.tps;
    }
 };
 Clock originalClock{};
 Bytes calibration;
 BYTE temporaryMHz=0;
 bool tested=false,slowLink=false;
 Clock snapshot(){
    const auto src=tx(0x89,2,0x7efe00,2);
    return {src[0],src[1],sfr(0x9d),sfr(0x9e),sfr(0x9f),sfr(0xa6),sfr(0xf5)};
 }
 Bytes factory(){
    if((ircBand&3)==3){
        // Same-band 35 MHz trim and its 36.864 MHz neighbour, plus VRTRIM.
        auto t=tx(0x89,2,0x7efdf0,2);
        t.push_back(tx(0x89,1,0x7efdf8,1)[0]);
        return t;
    }
    auto t=tx(0x89,3,0x7efdeb,3); // 22.1184, 24, 27 MHz
    const auto vr=tx(0x89,2,0x7efdf6,2); // 10 / 27 MHz band voltage calibration
    t.push_back(vr[1]);t.push_back(vr[0]);
    return t;
 }
 void candidate(){
    if(model->id!=0xf7e3||waitCycles||clkSel!=0||clkDiv>1||
       ((ircBand&0x3f)!=1&&(ircBand&0x3f)!=3)||!irTrim||irTrim==255)return;
    const auto s=snapshot();
    const auto t=factory();
    if(!(snapshot()==s)||s.source!=clkSel||s.div!=clkDiv||s.band!=ircBand||
       s.trim!=irTrim||s.fine!=0||t!=factory()||!t[0]||t[0]>=t[1]||
       !s.vr||s.vr==255)return;
    if((s.band&3)==3){
        // Dynamic ISP calibration does not have to equal CHIPID16. Never
        // assign TPS by proximity. Move down to the exact factory code.
        if(t[1]==255||s.vr!=t[2]||s.trim<=t[0]||s.trim>=t[1])return;
        temporaryMHz=35;
    }else{
        if(t[1]>=t[2]||t[2]==255||!t[3]||t[3]==255||s.vr!=t[4]||t[1]>=s.trim)return;
        temporaryMHz=24;
    }
    originalClock=s;calibration=t;
 }
 void validateTarget(){
    halted();require(pc()==code,"reset-pc");
    require(identity()==chip&&part()==partition,"target-changed");
    require(factory()==calibration,"calibration-changed");
 }
 void tune(const Clock& s){
    const Clock now=snapshot();
    if(temporaryMHz==35){
        require(now.source==s.source&&now.div==s.div&&now.fine==0&&now.band==s.band&&
                now.vr==s.vr&&now.vr==calibration[2]&&
                (now.trim==originalClock.trim||now.trim==calibration[0]),"clock-changed");
        if(now.trim!=s.trim)set(0x9f,s.trim);
        if(now.tps!=s.tps)set(0xf5,s.tps);
        require(snapshot()==s,"clock-readback");
        return;
    }
    require(now.source==s.source&&now.div==s.div&&now.fine==s.fine&&
            (now.band&0xfc)==(s.band&0xfc)&&((now.band&3)==1||(now.band&3)==2),"clock-changed");
    // Keep CLKDIV untouched. Selecting /4 made SWD return all ones on G12.
    // Change both trims only in the lower band. Restore in the reverse order,
    // so the original larger IRTRIM can never be applied to the higher band.
    const bool down=(s.band&3)==1;
    if(down&&now.band!=s.band)set(0x9d,s.band);
    if(now.trim!=s.trim||now.vr!=s.vr){
        require(sfr(0x9d)==originalClock.band,"clock-changed");
        if(down&&now.vr!=s.vr)set(0xa6,s.vr);
        if(now.trim!=s.trim)set(0x9f,s.trim);
        if(!down&&now.vr!=s.vr)set(0xa6,s.vr);
    }
    if(!down&&now.band!=s.band){
        require(sfr(0x9f)==s.trim&&sfr(0xa6)==s.vr,"clock-changed");
        set(0x9d,s.band);
    }
    if(now.tps!=s.tps)set(0xf5,s.tps);
    require(snapshot()==s,"clock-readback");
 }
 bool revertClock()noexcept{
    for(int n=0;n<2;++n){
        try{
            halted();require(pc()==code&&identity()==chip,"target-changed");
            tune(originalClock);
            return true;
        }catch(const std::exception& e){
            if(traceClock)fprintf(stderr,"recovery %d failed: %s\n",n+1,e.what());
        }catch(...){}
    }
    return false;
 }
 Clock writeClock()const{
    Clock temp=originalClock;
    if(temporaryMHz==35)temp.trim=calibration[0];
    else{
        temp.band=static_cast<BYTE>((temp.band&0xfc)|2);
        temp.trim=calibration[1];temp.vr=calibration[3];
    }
    temp.tps=temporaryMHz;
    return temp;
 }
 template<class Operation> void temporaryClock(Operation work){
    require(!calibration.empty()&&model->id==0xf7e3,"unknown-timing");
    require(slowLink,"clock-speed");
    halted();require(pc()==code,"reset-pc");
    const BYTE ck=sfr(0xea),sw=sfr(0xba);
    require(ck<=7,"unsupported-ckcon");
    bool touched=false;
    try{
        if(!ck)set(0xea,1);
        if(!(sw&128))set(0xba,static_cast<BYTE>(sw|128));
        validateTarget();
        require(snapshot()==originalClock,"clock-changed");
        const Clock temp=writeClock();
        touched=true;
        phase="switch";tune(temp);
        validateTarget();
        require(snapshot()==temp,"clock-readback");
        phase="verify";work();
        phase="restore";tune(originalClock);
        touched=false;
        validateTarget();
        require(snapshot()==originalClock,"register-restore-failed");
        if(!(sw&128))set(0xba,sw);
        if(!ck)set(0xea,ck);
        require(sfr(0xea)==ck&&sfr(0xba)==sw,"register-restore-failed");
    }catch(...){
        if(traceClock){
            try{throw;}catch(const std::exception& e){fprintf(stderr,"failure %s: %s\n",phase,e.what());}
            catch(...){fprintf(stderr,"failure %s\n",phase);}
        }
        phase="cleanup";
        const bool restored=!touched||revertClock();
        const bool x=(sw&128)||restore(0xba,sw);
        const bool c=ck||restore(0xea,ck);
        if(traceClock)fprintf(stderr,"verified clock=%d xfr=%d ckcon=%d\n",restored,x,c);
        require(restored&&x&&c,"register-restore-failed");throw;
    }
 }
 void checkClock(const std::vector<std::string>& args){
    require(args.size()==3&&args[0]=="clock"&&args[1]==encode(chip)&&number(args[2])==limit,"target-changed");
    temporaryClock([]{});
    tested=true;
    const auto& s=originalClock;
    const auto temp=writeClock();
    printf("{\"event\":\"clock-checked\",\"uid\":\"%s\",\"limit\":%u,\"original\":{\"clkSel\":%u,\"clkDiv\":%u,"
           "\"ircBand\":%u,\"fine\":%u,\"irTrim\":%u,\"vrTrim\":%u,\"iapTps\":%u},"
           "\"temporary\":{\"ircBand\":%u,\"irTrim\":%u,\"vrTrim\":%u,\"iapTps\":%u},"
           "\"restored\":true,\"flashWritten\":false}\n",encode(chip).c_str(),limit,s.source,s.div,s.band,s.fine,s.trim,
           s.vr,s.tps,temp.band,temp.trim,temp.vr,temp.tps);
 }
 void connect(BYTE selector,int khz){
    const auto ack=tx(0x80,-1,0,1,selector);
    require(ack.size()>=6 && ack[3]==6 && ack[4]==0x55 && ack[5]==0x45,"handshake");
    halted();require(pc()==code,"reset-pc");
    const BYTE clock=sfr(0xea),sw=sfr(0xba);
    require(clock<=7,"unsupported-ckcon");
    try{
        if(!clock)set(0xea,1);
        if(!(sw&128))set(0xba,static_cast<BYTE>(sw|128));
        chip=identity();
        require(identity()==chip,"wrong-model");
        const BYTE high=part();
        require(high==part(),"bad-limit");
        bounds(high);
        waitCycles=timing();
        candidate();
        if(!(sw&128))set(0xba,sw);
        if(!clock)set(0xea,clock);
    }catch(...){
        const bool x=(sw&128)||restore(0xba,sw);
        const bool c=clock||restore(0xea,clock);
        require(c&&x,"register-restore-failed");throw;
    }
    printf("{\"event\":\"ready\",\"id\":\"%04X\",\"uid\":\"%s\",\"khz\":%d,\"limit\":%u,\"timing\":%u,"
           "\"begin\":%u,\"end\":%u,\"partition\":%u,\"edata\":%u,"
           "\"clkSel\":%u,\"clkDiv\":%u,\"ircBand\":%u,\"irTrim\":%u,\"rstCfg\":%u,\"temporary24\":%s,"
           "\"temporaryMHz\":%u,\"temporaryTrim\":%u}\n",
           model->id,encode(chip).c_str(),khz,limit,waitCycles,begin,end,partition,model->edata,
           clkSel,clkDiv,ircBand,irTrim,rstCfg,temporaryMHz==24?"true":"false",
           temporaryMHz,temporaryMHz?writeClock().trim:0);
 }
 Bytes readSector(unsigned offset){
    range(offset);
    Bytes b;
    for(unsigned n=0;n<sector;){
        const auto len=static_cast<BYTE>(std::min(56u,sector-n));
        const auto partData=tx(0x8c,len,offset+n,len);
        b.insert(b.end(),partData.begin(),partData.end());n+=len;
    }
    return b;
 }
 void program(unsigned offset,const Bytes& before,const Bytes& after){
    range(offset);
    if(!waitCycles){
        require(tested,"unknown-timing");
        temporaryClock([&]{
            require(readSector(offset)==before,"changed-before-erase");
            writeSector(offset,after);
        });
        return;
    }
    halted();require(pc()==code,"reset-pc");
    const BYTE clock=sfr(0xea),original=sfr(0xf5),sw=sfr(0xba);
    require(clock<=7,"unsupported-ckcon");
    try{
        if(!clock)set(0xea,1);
        if(!(sw&128))set(0xba,static_cast<BYTE>(sw|128));
        require(identity()==chip&&part()==partition,"target-changed");
        require(timing()==waitCycles,"unknown-timing");
        if(!(sw&128))set(0xba,sw);
        require(readSector(offset)==before,"changed-before-erase");
        set(0xf5,waitCycles);
        writeSector(offset,after);
        set(0xf5,original);
        if(!clock)set(0xea,clock);
    }catch(...){
        const bool x=(sw&128)||restore(0xba,sw);
        const bool t=restore(0xf5,original);
        const bool c=clock||restore(0xea,clock);
        require(c&&t&&x,"register-restore-failed");throw;
    }
 }
 void writeSector(unsigned offset,const Bytes& after){
        tx(0x93,0,offset);
        Sleep(80); // The Link1D acknowledges before the array settles.
        require(readSector(offset)==Bytes(sector,0xff),"not-blank");
        for(unsigned n=0;n<sector;){
            const auto len=static_cast<BYTE>(std::min(56u,sector-n));
            auto start=after.data()+n;
            if(!std::all_of(start,start+len,[](BYTE b){return b==255;})){
                tx(0x92,0,offset+n,len,0,start);
                Sleep(25);
                const auto actual=tx(0x8c,len,offset+n,len);
                require(std::equal(actual.begin(),actual.end(),start),"write-check-failed");
            }
            n+=len;
        }
        require(readSector(offset)==after,"verify-failed");
 }

 void report(){
    BYTE state=status();
    if(state&1){printf("{\"event\":\"state\",\"running\":true,\"bits\":%u}\n",state);return;}
    printf("{\"event\":\"state\",\"running\":false,\"bits\":%u,\"pc\":%u}\n",state,pc());
 }
 void data(const Bytes& b){printf("{\"event\":\"data\",\"hex\":\"%s\"}\n",encode(b).c_str());}
 void execute(const std::vector<std::string>& a,bool prog){
    const std::string& op=a.at(0);
    const auto n=a.size();
    if(op=="read"&&n==2){
        halted();data(readSector(number(a[1])));
    }else if(prog&&op=="put"&&n==4){
        program(number(a[1]),decode(a[2]),decode(a[3]));
        puts("{\"event\":\"written\"}");
    }else if(op=="state"&&n==1){
        report();
    }else if(op=="go"&&n==1){
        halted();
        tx(0x84,0);Sleep(4);report();
    }else if(!prog&&op=="halt"&&n==1){
        if(status()&1)tx(0x86,0);
        halted();report();
    }else if(!prog&&op=="step"&&n==1){
        halted();clear();
        const auto ack=tx(0x85,4);
        halted();require(pc()==u32(ack),"step-pc");report();
    }else if(!prog&&op=="break"&&n==2){
        halted();
        const unsigned off=number(a[1]);require(off>=begin&&off<end,"out-of-code");
        clear();armed=true;tx(0x94,0,off,1,1);report();
    }else if(!prog&&op=="clear"&&n==1){
        halted();clear();report();
    }else if(!prog&&op=="sfr"&&n==2){
        halted();const unsigned addr=number(a[1]);
        require(addr>=128&&addr<=255,"out-of-sfr");
        data(Bytes{sfr(static_cast<BYTE>(addr))});
    }else if(!prog&&op=="xram"&&n==3){
        halted();const unsigned addr=number(a[1]),len=number(a[2]);
        const unsigned size=model->id==0xf8d1?131072u:model->id==0xf7e3?8192u:4096u;
        require(len>=1&&len<=56&&addr<=size-len,"out-of-xram");
        const BYTE clock=sfr(0xea);
        Bytes b;
        try{
            if(!clock)set(0xea,1);
            b=tx(0x89,static_cast<int>(len),addr,static_cast<BYTE>(len));
        }catch(...){
            require(clock||restore(0xea,clock),"register-restore-failed");throw;
        }
        require(clock||restore(0xea,clock),"register-restore-failed");
        data(b);
    }else if(!prog&&op=="ram"&&n==3){
        halted();const unsigned addr=number(a[1]),len=number(a[2]);
        require(len>=1&&len<=56&&addr<=model->edata-len,"out-of-edata");
        data(tx(0x88,static_cast<int>(len),addr,static_cast<BYTE>(len)));
    }else throw std::runtime_error("bad-command");
 }
public:
 void session(int khz,BYTE selector,bool prog,const Profile& profile,bool clockOnly){
    model=&profile;
    slowLink=khz==100;traceClock=clockOnly;
    require(!clockOnly||slowLink,"clock-speed");
    try{
        connect(selector,khz);
        for(std::string line;std::getline(std::cin,line);){
            require(line.size()<2200,"line-length");
            std::istringstream row(line);
            std::vector<std::string> args;
            for(std::string s;row>>s;)args.push_back(s);
            require(!args.empty(),"empty");
            if(clockOnly){checkClock(args);break;}
            if(args.size()==1&&args[0]=="end")break;
            if(prog&&args[0]=="clock"){checkClock(args);continue;}
            execute(args,prog);
        }
        require(!clockOnly||tested,"missing-clock-check");
        if(armed&&status()&1)tx(0x86,0);
        clear();
    }catch(...){
        try{if(armed&&status()&1)tx(0x86,0);clear();}catch(...){}
        try{tx(0x81,0);}catch(...){}
        throw;
    }
    tx(0x81,0);puts("{\"event\":\"closed\"}");
 }

};
int wmain(int argc,wchar_t**argv){
    setvbuf(stdout,nullptr,_IONBF,0);
    if(argc==1){puts("STC Link1D | --list or --identify <1000|600|300|100>. Identification may reset or pause the connected MCU.");return 0;}
    try{
        bool list=argc==2&&!wcscmp(argv[1],L"--list");
        const Profile* selected=argc==4?selectTarget(argv[3]):nullptr;
        bool prog=selected&&!wcscmp(argv[1],L"--program");
        bool debug=selected&&!wcscmp(argv[1],L"--debug");
        bool clockOnly=selected&&selected->id==0xf7e3&&!wcscmp(argv[1],L"--clock-check");
        require(list || prog || debug || clockOnly || (argc==3&&!wcscmp(argv[1],L"--identify")),"usage");
        int index=list?1:!wcscmp(argv[2],L"1000")?0:!wcscmp(argv[2],L"600")?1:
            !wcscmp(argv[2],L"300")?2:!wcscmp(argv[2],L"100")?3:-1;
        require(index>=0,"speed");
        require(!selected || selected->id!=0xf7e3,"g12-swd-suspended");
        auto path=findLink();
        File lease{list?nullptr:CreateMutexW(nullptr,TRUE,L"Local\\STCAssistantLink1D")};
        require(list || (lease.h!=nullptr && GetLastError()!=ERROR_ALREADY_EXISTS),"link-busy");
        File file{CreateFileW(path.c_str(),list?0:GENERIC_READ|GENERIC_WRITE,
            FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_FLAG_OVERLAPPED,nullptr)};
        require(file.h!=INVALID_HANDLE_VALUE,"link-busy");
        checkLink(file.h);
        if(!list){
            SetConsoleCtrlHandler(nullptr,TRUE);
            constexpr int speeds[]={1000,600,300,100};
            Link tool(file.h);
            if(prog||debug||clockOnly)tool.session(speeds[index],static_cast<BYTE>(index),prog,*selected,clockOnly);
            else tool.identify(speeds[index],static_cast<BYTE>(index));
        }
        return 0;
    }catch(const std::runtime_error &e){
        printf("{\"event\":\"error\",\"reason\":\"%s\"}\n",e.what());return 2;
    }catch(...){puts("{\"event\":\"error\",\"reason\":\"internal\"}");return 3;}
}
