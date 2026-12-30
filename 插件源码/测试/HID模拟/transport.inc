// Test substitute for Windows HID reads and writes. Built only in a separate
// test directory. The test main has NO path to device enumeration or Win32 HID.
 std::vector<BYTE> emuFlash;
 BYTE regs[256]{},ram[16384]{},request[65]{},bits=0;
 unsigned partReads=0,emuPc=0xff0000,breakAt=0,emuModel=0,uidReads=0;
 std::string fault;
 BYTE div=1;
 unsigned tuning=0,vrReads=0;
 bool g12case=false,highBand=false;
 BYTE initialTrim=0;
 void readFixture(){
    std::ifstream config("sim-config.txt");
    std::string name;config>>name>>fault;
    require(name=="F874"||name=="F7E3"||name=="F8D1","missing-fixture");
    emuModel=number(name,16);
    std::ifstream bin("sim-flash.bin",std::ios::binary);
    emuFlash.resize(0x40000);
    require(bin.read(reinterpret_cast<char*>(emuFlash.data()),0x40000).good(),"flash-fixture");
    regs[0x9d]=emuModel==0xf7e3?2:1;
    regs[0x9f]=fault=="clock"?0x42:0x83;
    regs[0xf5]=12;
    g12case=emuModel==0xf7e3&&fault.rfind("g12-",0)==0;
    if(g12case){
        regs[0x9d]=0x81;regs[0x9f]=0xaa;regs[0xf5]=1;regs[0xea]=7;
        regs[0xa6]=0x20; // measured G12 VRTRIM and CHIPID22
        if(fault=="g12-fine")regs[0x9e]=1;
        if(fault=="g12-div")div=3;
        highBand=fault.rfind("g12-high",0)==0;
        if(highBand){
            regs[0x9d]=0x83;regs[0xa6]=0x18;
            initialTrim=fault=="g12-high-above"?0x5c:fault=="g12-high-below"?0x42:
                fault=="g12-high-changed"&&request[8]==3?0x46:0x45;
            regs[0x9f]=initialTrim;
        }
    }
 }
 void saveFixture(){
    std::ofstream f("sim-flash.bin",std::ios::binary);
    f.write(reinterpret_cast<const char*>(emuFlash.data()),0x40000);
    require(f.good(),"flash-save");
 }
 void advance(){
    const bool big=emuModel==0xf8d1;
    const unsigned c=big?256u:64u,loop=big?32u:22u;
    if(emuPc==0xff0000){emuPc+=3;return;}
    const unsigned at=emuPc-0xff0000;
    if(at==loop)emuPc+=big?4:2;
    else if(at==loop+(big?4:2))emuPc++;
    else if(at==loop+(big?5:3)){++ram[c];emuPc+=big?4:2;}
    else if(at==loop+(big?9:5))emuPc+=big?4:3;
    else if(at==loop+(big?13:8)){ram[c+1]=ram[c];emuPc+=big?4:3;}
    else emuPc=0xff0000+loop;
 }
 void transfer(bool output,BYTE* data){
    if(output){
      memcpy(request,data,65);
      unsigned sum=0;for(auto v:request)sum+=v;
      require(data[0]==0&&data[1]==0x5a&&!(sum&255),"emu-checksum");
      std::ofstream log("sim-trace.txt",std::ios::app);
      log<<encode(Bytes(data+1,data+65))<<"\n";return;
    }
    unsigned op=request[2],a=u32(Bytes(request+3,request+7));
    BYTE len=request[7],v=request[8];
    if(fault=="g12-lost"&&regs[0x9f]==0x48)throw std::runtime_error("sim-lost");
    Bytes ret;
    auto sendPC=[&]{for(int i=3;i>=0;--i)ret.push_back(static_cast<BYTE>(emuPc>>(8*i)));};
    switch(op){
      case 0x80:readFixture();ret={1,1,1,6,0x55,0x45};break;
      case 0x81:
        if(g12case){
          require(regs[0xea]==7&&regs[0xba]==0&&regs[0xf5]==1&&regs[0x9d]==(highBand?0x83:0x81)&&
              regs[0x9f]==(highBand?initialTrim:0xaa)&&regs[0xa6]==(highBand?0x18:0x20)&&div==(fault=="g12-div"?3:1),"sim-reg-restore");
          std::ofstream("sim-restored.txt",std::ios::app)<<"ok\n";
        }else require(regs[0xea]==0&&regs[0xba]==0&&regs[0xf5]==12,"sim-reg-restore");
        break;
      case 0x83:ret={bits};break;
      case 0x84:
        if(breakAt){
           if(emuPc==0xff0000){ram[emuModel==0xf8d1?256:64]=32;}
           emuPc=breakAt;bits=2;
        }else bits=1;
        break;
      case 0x85:bits=0;advance();sendPC();break;
      case 0x86:bits=0;break;
      case 0x87:sendPC();break;
      case 0x88:require(a+len<=sizeof(ram),"sim-ram");ret=Bytes(ram+a,ram+a+len);break;
      case 0x89:
        if(a<0x20000){require(regs[0xea]!=0,"sim-clock");ret=Bytes(len,0x5a);break;}
        require(regs[0xea]&&regs[0xba]&128,"sim-xfr");
        if(a==0x7efde0){
          ++uidReads;
          ret={static_cast<BYTE>(emuModel>>8),static_cast<BYTE>(emuModel),3,4,5,6,7};
          if((fault=="swap"&&uidReads>=3)||(fault=="unstable"&&uidReads==2))ret.back()++;
          ret.resize(len);
        }else if(a==0x7efdfa){
          ret={static_cast<BYTE>(fault=="swap-limit"?++partReads:fault=="partition"?255:fault=="short"?96:fault=="minimum"||g12case?0:emuModel==0xf874?214:emuModel==0xf7e3?7:3)};
        }else if(a==0x7efe00)ret={0,div};
        else if(g12case&&a==0x7efe01)ret={div};
        else if(g12case&&a==0x7efdeb){
          ret={0x28,0x48,0x7b,0xb0,0xe9,0x43,0x5c,0x73,0x9c,0xc3};
          if(fault=="g12-invalid")ret[1]=0;
          ret.resize(len);
        }
        else if(highBand&&a==0x7efdf0&&len==2)ret={0x43,0x5c};
        else if(highBand&&a==0x7efdf8&&len==1){
          ++vrReads;ret={0x18};
          if(fault=="g12-high-vr"||(fault=="g12-high-swap"&&vrReads==4))ret[0]++;
        }
        else if(g12case&&a==0x7efdf6&&len==2){
          ++vrReads;ret={0x20,0x1c};
          if(fault=="g12-vr")ret[1]=255;
          if(fault=="g12-wrongvr")ret[0]=0x42;
          if(fault=="g12-change"&&vrReads==4)ret[1]++;
        }
        else if(a==0x7efdeb)ret={122,131,144,152,170,89,102,111,116,121};
        else require(false,"sim-reg");
        break;
      case 0x8b:require(a<256,"sim-sfr");ret={regs[a]};break;
      case 0x8f:throw std::runtime_error("sim-forbidden-xfr-write");
      case 0x91:require(a<256,"sim-sfr");
        if(highBand){
          require(a==0xba||a==0x9f||a==0xf5,"sim-high-unexpected-register");
          if(a==0x9f){
            require(div==1&&regs[0x9d]==0x83&&regs[0xa6]==0x18&&!bits&&(v==0x43||v==initialTrim),"sim-high-trim");
            ++tuning;
          }
        }else if(a==0x9f||a==0xa6)require(g12case&&div==1&&regs[0x9d]==0x81&&!bits,"sim-transition");
        if(a==0x9d){
          require(g12case&&div==1&&!bits&&(v==0x81||v==0x82),"sim-band");
          if(v==0x82)require(regs[0x9f]==0x48&&regs[0xa6]==0x1c,"sim-trim");
          ++tuning;
        }
        regs[a]=v;
        if(fault=="g12-high-mismatch"&&a==0x9f&&v==0x43)regs[a]=initialTrim;
        if(fault=="g12-high-restore"&&a==0x9f&&v==initialTrim)regs[a]=0x43;
        if(fault=="g12-mismatch"&&a==0x9d&&v==0x82)regs[a]=0x81;
        if(fault=="g12-restore"&&a==0x9f&&v==0xaa)regs[a]=0x55;
        if(fault=="g12-tps"&&a==0xf5&&v==24)regs[a]=1;
        break;
      case 0x8c:{
        require(a>=0xfc0000&&a+len<=0x1000000,"sim-address");
        auto ptr=emuFlash.data()+(a-0xfc0000);
        ret=Bytes(ptr,ptr+len);break;
      }
      case 0x93:case 0x92:{
        const unsigned lower=emuModel==0xf874?0xff0000:emuModel==0xf7e3?0xfe2000:0xfc4800;
        const unsigned upper=emuModel==0xf874?0xffd600:0xfffe00;
        require(!bits&&a>=lower&&a<upper&&regs[0xea]&&regs[0xf5]==(highBand?35:24),"sim-target");
        if(highBand)require(tuning>=3&&div==1&&regs[0x9d]==0x83&&regs[0x9f]==0x43&&regs[0xa6]==0x18,"sim-35");
        else if(g12case)require(tuning>=3&&div==1&&regs[0x9d]==0x82&&regs[0x9f]==0x48&&regs[0xa6]==0x1c,"sim-24");
        auto ptr=emuFlash.data()+(a-0xfc0000);
        if(op==0x93){
          require(a%512==0&&a+512<=upper,"sim-alignment");
          std::fill_n(ptr,512,static_cast<BYTE>(255));if(fault=="erase")*ptr=1;
        }else{
          require(len&&len<=56&&a+len<=upper,"sim-block");
          for(unsigned i=0;i<len;++i)ptr[i]&=request[8+i];
          if(fault=="verify"||fault=="g12-verify")*ptr^=1;
        }
        saveFixture();break;
      }
      case 0x94:breakAt=v?a:0;break;
      default:require(false,"sim-op");
    }
    data[0]=0;data[1]=0xa5;data[2]=0;data[3]=static_cast<BYTE>(ret.size());
    if(!ret.empty())memcpy(data+4,ret.data(),ret.size());
    unsigned sum=0;for(unsigned i=1;i<64;++i)sum+=data[i];
    data[64]=static_cast<BYTE>(0u-sum);
    if(fault=="badpacket"&&op==0x8c)data[64]^=1;
 }
