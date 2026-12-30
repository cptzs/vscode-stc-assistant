// Packet framing and checksum tests.
//
// The framing is what turns a stream of bytes into commands, and getting it
// wrong is silent: a malformed packet is not rejected by the chip, it simply
// produces no answer, which is indistinguishable from a dead board. These tests
// pin the exact bytes.

#include "test.h"

#include "newisp/chip_logic.h"
#include "newisp/protocol_factory.h"
#include "newisp/session.h"
#include "newisp/serial_channel.h"
#include "newisp/stc_protocol.h"
#include "newisp/assistant_erase.h"

#include <memory>

using namespace stc;

// MakeProbeList is part of the chip logic, not the protocol layer.
using newisp::MakeProbeList;

namespace {

    // Build a packet with the base framing and check it byte for byte.
    //
    // The base layout is
    //   46 B9 <dir> <len hi> <len lo> <payload...> <cs hi> <cs lo> 16
    // where len counts the payload plus the six bytes from <dir> through the
    // checksum, and cs is the 16-bit sum of everything from <dir> onward.
    void TestBasePacketLayout()
    {
        auto proto = CreateProtocol("STC32G12K128", false);
        CHECK(proto != nullptr);
        if (!proto) return;

        // The 0x03 erase command with no 5A A5 marker.
        std::vector<uint8_t> payload = { 0x03, 0x00 };
        auto pkt = proto->BuildPacket(payload);

        // Two header bytes + direction + two length bytes + payload + two
        // checksum bytes + terminator = 10.
        // len = payload (2) + 6 = 8 -> 0x0008
        CHECK_EQ(pkt.size(), (size_t)10);
        CHECK_EQ((int)pkt[0], 0x46);
        CHECK_EQ((int)pkt[1], 0xB9);
        CHECK_EQ((int)pkt[2], 0x6A);   // direction: host -> chip
        CHECK_EQ((int)pkt[3], 0x00);
        CHECK_EQ((int)pkt[4], 0x08);
        CHECK_EQ((int)pkt[5], 0x03);
        CHECK_EQ((int)pkt[6], 0x00);

        // Checksum over 6A 00 08 03 00 = 0x0075
        uint16_t cs = (uint16_t)(0x6A + 0x00 + 0x08 + 0x03 + 0x00);
        CHECK_EQ((int)pkt[7], (cs >> 8) & 0xFF);
        CHECK_EQ((int)pkt[8], cs & 0xFF);
        CHECK_EQ((int)pkt[9], 0x16);
    }

    void TestEpilogueAppendsTrailer()
    {
        auto proto = CreateProtocol("STC32G12K128", false);
        if (!proto) return;

        auto plain = proto->BuildPacket({ 0x01 });
        auto padded = proto->BuildPacket({ 0x01 }, 0x6A, 3);

        CHECK_EQ(padded.size(), plain.size() + 3);
        // The trailer is 0x66 repeated; the ISP uses it as a drain marker.
        CHECK_EQ((int)padded[padded.size() - 1], 0x66);
        CHECK_EQ((int)padded[padded.size() - 2], 0x66);
        CHECK_EQ((int)padded[padded.size() - 3], 0x66);
    }

    // The parser must accept a packet the chip would send, for every family.
    //
    // Note the direction byte: BuildPacket defaults to 0x6A (host -> chip),
    // while ParsePacket only accepts 0x68 (chip -> host). That asymmetry is
    // deliberate -- the two directions genuinely use different length and
    // checksum conventions in the STC89 family -- so a naive "build then parse
    // what I built" round trip is wrong for those protocols. The reply is built
    // with the chip's direction instead.
    void TestParseOfChipRepliesForEveryProtocol()
    {
        for (bool useHid : { false, true }) {
            auto list = MakeProbeList(useHid);
            for (auto& proto : list) {
                std::vector<uint8_t> payload = { 0x50, 0x01, 0x02, 0x03, 0x04 };
                auto packet = proto->ProbeBuild(payload, 0x68);

                std::vector<uint8_t> parsed;
                size_t consumed = 0;
                bool ok = proto->ProbeParse(packet, parsed, consumed);

                if (!ok) {
                    ::newisp_test::Report(__FILE__, __LINE__,
                        "parse failed for protocol " +
                        proto->Params().name + (useHid ? " (hid)" : " (uart)"));
                    continue;
                }
                CHECK_EQ(consumed, packet.size());
                CHECK_EQ(parsed.size(), payload.size());
                for (size_t i = 0; i < payload.size() && i < parsed.size(); ++i) {
                    CHECK_EQ((int)parsed[i], (int)payload[i]);
                }
            }
        }
    }

    // The host-direction build must produce the documented header, and the
    // legacy STC89 framing must differ from the base layout.
    //
    // Note which class is which: CreateProtocol() maps every STC89/90 name to
    // ProtocolStc89A (the newer 0x50-status variant, which shares the base
    // framing). The *legacy* ProtocolStc89 is only reachable from the probe
    // list. The two really do frame differently, so the test names the class.
    //
    // With a 2-byte payload:
    //   base  46 B9 6A 00 08 <2 bytes> <cs hi> <cs lo> 16   = 10 bytes
    //   stc89 46 B9 6A 00 07 <2 bytes> <cs>            16   =  9 bytes
    void TestHostDirectionFramingPerFamily()
    {
        auto base = CreateProtocol("STC32G12K128", false);
        CHECK(base != nullptr);
        if (!base) return;

        ProtocolStc89 legacy;

        std::vector<uint8_t> payload = { 0x03, 0x00 };

        auto basePkt = base->BuildPacket(payload);
        CHECK_EQ((int)basePkt[2], 0x6A);
        CHECK_EQ((int)basePkt[4], (int)(payload.size() + 6));
        CHECK_EQ(basePkt.size(), (size_t)10);
        CHECK_EQ((int)basePkt[basePkt.size() - 1], 0x16);

        auto stc89Pkt = legacy.BuildPacket(payload);
        CHECK_EQ((int)stc89Pkt[2], 0x6A);
        CHECK_EQ((int)stc89Pkt[4], (int)(payload.size() + 5));
        CHECK_EQ(stc89Pkt.size(), (size_t)9);
        CHECK_EQ((int)stc89Pkt[stc89Pkt.size() - 1], 0x16);

        // The legacy checksum is a single byte, which is the whole difference.
        CHECK_EQ(stc89Pkt.size(), basePkt.size() - 1);
    }

    // The 89A variant that the factory does return shares the base framing.
    void TestStc89aUsesBaseFraming()
    {
        auto proto = CreateProtocol("STC89C516RD", false);
        CHECK(proto != nullptr);
        if (!proto) return;

        ProtocolParams params = proto->Params();
        CHECK_STREQ(params.name, "stc89a");

        std::vector<uint8_t> payload = { 0x03, 0x00 };
        auto pkt = proto->BuildPacket(payload);
        CHECK_EQ((int)pkt[4], (int)(payload.size() + 6));
        CHECK_EQ(pkt.size(), (size_t)10);
    }

    void TestParserSkipsLeadingNoise()
    {
        // The wakeup byte 0x7F is spammed before the chip answers, and the
        // reply may be preceded by leftovers from a previous round. The parser
        // has to find the packet in the middle of that.
        auto proto = CreateProtocol("STC32G12K128", false);
        if (!proto) return;

        auto packet = proto->BuildPacket({ 0x03, 0x00 });

        std::vector<uint8_t> stream = { 0x7F, 0x7F, 0x00, 0xFF };
        stream.insert(stream.end(), packet.begin(), packet.end());

        std::vector<uint8_t> parsed;
        size_t consumed = 0;
        CHECK(proto->ProbeParse(stream, parsed, consumed));
        CHECK_EQ(consumed, stream.size());   // consumed through the packet end
        CHECK_EQ(parsed.size(), (size_t)2);
        CHECK_EQ((int)parsed[0], 0x03);
    }

    void TestParserRejectsBadChecksum()
    {
        auto proto = CreateProtocol("STC32G12K128", false);
        if (!proto) return;

        auto packet = proto->BuildPacket({ 0x03, 0x00 });
        packet[7] ^= 0xFF;   // corrupt the checksum

        std::vector<uint8_t> parsed;
        size_t consumed = 0;
        CHECK(!proto->ProbeParse(packet, parsed, consumed));
    }

    void TestParserRejectsLostTrailer()
    {
        auto proto = CreateProtocol("STC32G12K128", false);
        if (!proto) return;

        auto packet = proto->BuildPacket({ 0x03, 0x00 });
        // Replace the 0x16 terminator with something else.
        packet[packet.size() - 1] = 0x00;

        std::vector<uint8_t> parsed;
        size_t consumed = 0;
        CHECK(!proto->ProbeParse(packet, parsed, consumed));
    }

    void TestParserWaitsForCompletePacket()
    {
        // A packet that arrives split across two reads must not parse until the
        // tail is present. This is the case the serial handshake depends on.
        auto proto = CreateProtocol("STC32G12K128", false);
        if (!proto) return;

        auto packet = proto->BuildPacket({ 0x50, 0x01, 0x02 });

        std::vector<uint8_t> parsed;
        size_t consumed = 0;

        std::vector<uint8_t> partial(packet.begin(), packet.end() - 1);
        CHECK(!proto->ProbeParse(partial, parsed, consumed));

        CHECK(proto->ProbeParse(packet, parsed, consumed));
        CHECK_EQ(parsed.size(), (size_t)3);
    }

    void TestStatusParsingRejectsWrongFamily()
    {
        // Every protocol sees every reply during probing, so the status decoder
        // is what actually identifies the chip. A packet that parses as framing
        // but carries another family's signature must be rejected.
        //
        // The 0x50 status packet with magic 0xF743 belongs to the STC8H family,
        // so the STC12 decoder (which expects magic 0xD0..0xE6) must refuse it.
        std::vector<uint8_t> status(32, 0);
        status[0] = 0x50;
        // 24 MHz big endian
        status[1] = 0x01; status[2] = 0x6E; status[3] = 0x36; status[4] = 0x00;
        status[17] = 0x72;
        status[18] = 0x55;
        status[20] = 0xF7;
        status[21] = 0x43;

        ProtocolStc12 stc12;
        McuStatus out12{};
        CHECK(!stc12.ParseStatus(status, out12));

        ProtocolStc32Uart stc32;
        McuStatus out32{};
        CHECK(stc32.ParseStatus(status, out32));
        CHECK_EQ(out32.magic, 0xF743);
        CHECK_EQ(out32.clockHz, 24000000u);
        CHECK_EQ((int)out32.bslVersion, 0x72);
    }

    void TestStatusParsingRejectsImplausibleClock()
    {
        // A clock outside 5 kHz .. 60 MHz means this is not a valid reply, even
        // if the framing and magic look right. Accepting it would make the tool
        // compute nonsense trim values and brick the chip.
        std::vector<uint8_t> status(32, 0);
        status[0] = 0x50;
        status[1] = 0xFF; status[2] = 0xFF; status[3] = 0xFF; status[4] = 0xFF;
        status[17] = 0x72;
        status[20] = 0xF7;
        status[21] = 0x43;

        ProtocolStc32Uart stc32;
        McuStatus out{};
        CHECK(!stc32.ParseStatus(status, out));
    }

} // namespace


// Offline transport: only MCU replies are simulated. Exercise real ProgramOptions framing.
struct AssistantLoop : stcisp::IChannel {
    std::vector<uint8_t> written,reply;
    std::string name="in-memory";
    bool hid=false;
    bool Open(const std::string&,uint32_t,bool) override{return false;}
    void Close() override{}
    bool IsOpen() const override{return true;}
    bool Reopen(uint32_t,bool) override{return false;}
    bool SetBaudRate(uint32_t) override{return true;}
    bool SetParity(bool) override{return true;}
    bool SetDtr(bool) override{return false;}
    bool SetRts(bool) override{return false;}
    bool PulseReset(int,uint32_t,uint32_t) override{return false;}
    bool Write(const std::vector<uint8_t>& frame) override{written=frame;return true;}
    std::vector<uint8_t> Read(size_t,uint32_t) override{auto copy=reply;reply.clear();return copy;}
    void Flush() override{}
    stcisp::ChannelKind Kind() const override{return hid?stcisp::ChannelKind::Hid:static_cast<stcisp::ChannelKind>(0);}
    bool EvenParity() const override{return true;}
    uint32_t CurrentBaud() const override{return 115200;}
    const std::string& PortName() const override{return name;}
};
struct ParityLink : AssistantLoop {
    bool actual=false,setWorks=true,reopenWorks=true,acceptButIgnore=false,wrongBaud=false,ignoreReopen=false;
    uint32_t CurrentBaud() const override {return wrongBaud && reopenCalls ? 9600 : 115200;}
    int setCalls=0,reopenCalls=0;
    uint32_t reopenedBaud=0;
    bool SetParity(bool even) override {
        ++setCalls;
        if(!setWorks)return false;
        if(!acceptButIgnore)actual=even;
        return true;
    }
    bool Reopen(uint32_t baud,bool even) override {
        ++reopenCalls;reopenedBaud=baud;
        if(!reopenWorks)return false;
        if(!ignoreReopen)actual=even;
        return true;
    }
    bool EvenParity() const override {return actual;}
};
void TestSerialParityRecovery() {
    using stcisp::CheckLine;
    using stcisp::LineState;
    CHECK(CheckLine(2400,true,2400,8,0,2,true)==LineState::Verified);
    CHECK(CheckLine(2400,true,2400,8,0,2,false)==LineState::FramedOnly);
    CHECK(CheckLine(2400,true,2400,8,0,0,true)==LineState::Mismatch);
    CHECK(CheckLine(2400,true,2400,8,0,1,true)==LineState::Mismatch);
    CHECK(CheckLine(2400,true,9600,8,0,2,true)==LineState::Mismatch);
    CHECK(CheckLine(2400,true,2400,7,0,2,true)==LineState::Mismatch);
    CHECK(CheckLine(2400,true,2400,8,2,2,true)==LineState::Mismatch);
    CHECK(CheckLine(2400,false,2400,8,0,0,false)==LineState::Verified);
    const newisp::LogFn ignore=[](const std::string&){};
    for(bool badRate:{false,true}){
        ParityLink link;link.setWorks=false;link.wrongBaud=badRate;link.ignoreReopen=!badRate;
        CHECK(!newisp::ConfigureSerial(link,true,ignore));
        CHECK_EQ(link.reopenCalls,1);
    }
    {
        ParityLink link;link.actual=true;
        CHECK(newisp::ConfigureSerial(link,true,ignore));
        CHECK_EQ(link.setCalls,0);CHECK_EQ(link.reopenCalls,0);
    }
    {
        ParityLink link;
        CHECK(newisp::ConfigureSerial(link,true,ignore));
        CHECK_EQ(link.setCalls,1);CHECK_EQ(link.reopenCalls,0);CHECK(link.EvenParity());
    }
    {
        ParityLink link;link.setWorks=false;
        CHECK(newisp::ConfigureSerial(link,true,ignore));
        CHECK_EQ(link.setCalls,1);CHECK_EQ(link.reopenCalls,1);
        CHECK_EQ(link.reopenedBaud,115200u);CHECK(link.EvenParity());
    }
    {
        ParityLink link;link.acceptButIgnore=true;
        CHECK(newisp::ConfigureSerial(link,true,ignore));
        CHECK_EQ(link.setCalls,1);CHECK_EQ(link.reopenCalls,1);CHECK(link.EvenParity());
    }
    {
        ParityLink link;link.setWorks=false;link.reopenWorks=false;
        CHECK(!newisp::ConfigureSerial(link,true,ignore));
        CHECK_EQ(link.setCalls,1);CHECK_EQ(link.reopenCalls,1);CHECK(!link.EvenParity());
    }
}
struct AssistantUart : stc::ProtocolStc32Uart {
    void calibrated(uint32_t freq) {m_trimValid=true;m_trimFreq=freq;m_trimAdj=110;m_trimRange=16;m_trimDivider=1;}
};
void TestAssistantOptions() {
    for(unsigned id:{0xf7f4u,0xf874u,0xf7e3u,0xf8d1u})
    for(bool usb:{false,true}){
        if(usb && id==0xf7f4u)continue;
        for(bool useReset:{false,true})
        for(const std::string mode:{"","uart","usb","swd0","swd1","swd2","swd3"}){
            if(!mode.empty() && (usb || id==0xf7f4))continue;
            AssistantLoop io;io.hid=usb;
            AssistantUart serial;
            stc::ProtocolStc32Hid hid;
            stc::IStcProtocol& dev=usb?static_cast<stc::IStcProtocol&>(hid):static_cast<stc::IStcProtocol&>(serial);
            const uint32_t hz=!usb&&id==0xf874?52000000u:24000000u;
            auto& s=dev.m_status;s.magic=static_cast<uint16_t>(id);s.bslVersion=0x74;
            s.clockHz=hz;s.userTargetFreq=hz;
            s.msr[0]=0x71;s.msr[1]=0xbf;s.msr[2]=0xaf;s.msr[3]=0xf7;s.msr[4]=0xfe;
            CHECK(newisp::AssistantReset(useReset?"reset":"io",s.msr[2],s.msr[2]));
            dev.assistantInterface=mode;serial.calibrated(hz);
            dev.SetEepromSplit(8192,newisp::AssistantChip(s.magic).capacity);
            std::vector<uint8_t> rx;
            io.reply=dev.ProbeBuild({0x04,0x54},0x68);
            // Test the actual emitted bytes, independent of the app's mode list.
            const bool g12Blocked=id==0xf7e3 && (usb || (!mode.empty() && mode!="uart"));
            if(g12Blocked || (id==0xf8d1 && mode=="usb")){
                CHECK(!dev.ProgramOptions(io,rx,[](const std::string&){}));
                CHECK(io.written.empty());
                continue;
            }
            CHECK(dev.ProgramOptions(io,rx,[](const std::string&){}));
            const size_t start=5u+3u+(dev.Params().need5AA5?2u:0u);
            CHECK(io.written.size()>=start+40u+3u);
            if(io.written.size()<start+40u+3u)continue;
            CHECK_EQ(io.written[5],4);
            const auto opt=io.written.data()+start;
            CHECK_EQ(io.written.size(),start+(id==0xf8d1?41u:40u)+3u);
            if(id==0xf8d1)CHECK_EQ(opt[40],0xff);
            const bool swd=(mode.rfind("swd",0)==0);
            if(id!=0xf7f4)CHECK_EQ(opt[34],swd?(0x1e+64*(mode.back()-'0')):0x3e);
            CHECK_EQ(opt[32],mode=="uart"||(mode.rfind("swd",0)==0)?0x61:0x71);CHECK_EQ(opt[36],0xbf);CHECK_EQ(opt[37],useReset?0xbf:0xaf);CHECK_EQ(opt[38],0xf7);
            CHECK_EQ(opt[39],id==0xf7f4?0xe0:id==0xf874?0xb8:id==0xf7e3?7:3);
            const auto got=(uint32_t(opt[24])<<24)|(uint32_t(opt[25])<<16)|(uint32_t(opt[26])<<8);
            CHECK_EQ(got,hz&0xffffff00u);
            if(!usb)CHECK_EQ(opt[27],hz&0xffu);
        }
    }
}



// STC Assistant 2.13.0. Replay sanitized sample counts with a monotonic
// virtual clock. No physical device, no time-based sleeps during calibration.
struct CalClock : AssistantUart {
    uint32_t measured() const {return m_trimFreq;}
    mutable uint64_t ms=0;
    uint64_t Tick() const override { return ms; }
    void Delay(uint32_t n) const override { ms+=n; }
};
struct CalLink : AssistantLoop {
    CalClock chip;
    int requests=0,second=0,negotiated=0,pulses=0;
    int drop=0,split=3;
    bool partial=false,bad=false,echo=false,late=false,shortWrite=false,noSecond=false,readFault=false;
    uint64_t ready=0;
    std::vector<uint8_t> coarse{0,8,7,13,12,233,11,201,21,89,31,178,55,202,44,231,87,161};
    std::vector<uint8_t> fine{0,12,72,197,72,227,73,13,73,58,73,94,73,160,73,196,73,238,74,24,74,51,74,90,74,144};
    uint32_t CurrentBaud()const override{return 2400;}
    bool ReadFailed()const override{return readFault&&requests>0;}
    bool SetBaudRate(uint32_t n)override{++negotiated;return n==115200;}
    bool Write(const std::vector<uint8_t>& frame)override{
        if(frame.size()==1){CHECK_EQ(frame[0],0xFE);++pulses;return true;}
        CHECK(frame.size()>=9);if(frame.size()<9)return false;
        if(frame[5]==1){reply=chip.ProbeBuild({1},0x68);ready=chip.ms;return true;}
        CHECK_EQ(frame[5],0);
        bool first=frame[6]==8;
        if(first){++requests;if(shortWrite)return false;if(requests<=drop)return true;}
        else{++second;if(noSecond)return true;}
        ready=chip.ms+(late&&first?2170:552);
        reply=chip.ProbeBuild(first?coarse:fine,0x68);
        if(partial)reply.resize(8);
        if(echo)reply=frame;
        if(bad)reply[9]^=1;
        return true;
    }
    std::vector<uint8_t> Read(size_t,uint32_t)override{
        if(chip.ms<ready||reply.empty())return {};
        size_t take=std::min(reply.size(),size_t(split));
        std::vector<uint8_t> v(reply.begin(),reply.begin()+take);
        reply.erase(reply.begin(),reply.begin()+take);return v;
    }
    bool run(){
        chip.m_status.userTargetFreq=45000000;
        chip.m_status.magic=0xf7f4;chip.m_status.bslVersion=0x74;
        std::vector<uint8_t> rx;
        bool success=chip.Handshake(*this,rx,115200,[](const std::string&){});
        CHECK_EQ(negotiated,success?1:0);
        CHECK(chip.ms<6000);
        return success;
    }
};
// Exercise the production wake loop with delayed USB chunks and no serial device.
struct SplitStatus : AssistantLoop {
    unsigned wakes=0,firstBytes=1,gap=114;
    bool failRead=false;
    bool ReadFailed() const override {return failRead && wakes>0;}
    uint64_t start=0;
    bool Open(const std::string&,uint32_t,bool) override{return true;}
    bool Write(const std::vector<uint8_t>& b) override{
        if(b.size()!=1||b[0]!=0x7f||++wakes!=1)return false;
        start=newisp::NowMs();
        std::vector<uint8_t> payload(22,0);
        payload[0]=0x50;payload[1]=0x01;payload[2]=0x6e;payload[3]=0x36;
        payload[17]=0x74;payload[18]='U';payload[20]=0xf7;payload[21]=0xf4;
        reply=ProtocolStc8Uart().ProbeBuild(payload,0x68);
        return true;
    }
    std::vector<uint8_t> Read(size_t,uint32_t) override {
        if(reply.empty())return {};
        if(firstBytes && reply.size()==30){
            std::vector<uint8_t> part(reply.begin(),reply.begin()+firstBytes);
            reply.erase(reply.begin(),reply.begin()+firstBytes);
            return part;
        }
        if(newisp::NowMs()-start<gap)return {};
        auto out=reply;reply.clear();return out;
    }
};
#if defined(_WIN32)
// Simulate the assistant using actual Windows byte pipes. Neither side opens a device.
struct ResetPipes {
    HANDLE oldIn=GetStdHandle(STD_INPUT_HANDLE),oldErr=GetStdHandle(STD_ERROR_HANDLE);
    HANDLE input=nullptr,answer=nullptr,events=nullptr,output=nullptr;
    ResetPipes(){
        CHECK(CreatePipe(&input,&answer,nullptr,0));
        CHECK(CreatePipe(&events,&output,nullptr,0));
        CHECK(SetStdHandle(STD_INPUT_HANDLE,input));
        CHECK(SetStdHandle(STD_ERROR_HANDLE,output));
    }
    ~ResetPipes(){
        SetStdHandle(STD_INPUT_HANDLE,oldIn);
        SetStdHandle(STD_ERROR_HANDLE,oldErr);
        for(HANDLE h:{input,answer,events,output})if(h)CloseHandle(h);
    }
    bool reply(const std::string& value){
        DWORD n=0;
        return WriteFile(answer,value.data(),static_cast<DWORD>(value.size()),&n,nullptr)&&n==value.size();
    }
    bool request(const std::string& expected){
        const auto start=newisp::NowMs();
        DWORD n=0;
        for(;;){
            if(!PeekNamedPipe(events,nullptr,0,nullptr,&n,nullptr))return false;
            if(n>=expected.size())break;
            if(newisp::NowMs()-start>=2000)return false;
            newisp::SleepMs(1);
        }
        char data[64];
        return n==expected.size()&&n<=sizeof(data)&&ReadFile(events,data,n,&n,nullptr)&&
            std::string(data,n)==expected;
    }
    bool quiet(){
        DWORD n=0;
        return PeekNamedPipe(events,nullptr,0,nullptr,&n,nullptr)&&n==0;
    }
};
struct SyncDriver : SplitStatus {
    bool parity=false,noise=false,open=false,flushed=false;
    unsigned opens=0,dtr=0;
    bool Open(const std::string&,uint32_t baud,bool p) override{
        ++opens;parity=p;open=(baud==2400);return open;
    }
    void Close() override{open=false;}
    bool IsOpen()const override{return open;}
    bool EvenParity()const override{return parity;}
    uint32_t CurrentBaud()const override{return 2400;}
    bool PulseReset(int,uint32_t,uint32_t)override{++dtr;return false;}
    void Flush()override{flushed=true;}
    std::vector<uint8_t> Read(size_t len,uint32_t timeout)override{
        if(noise)return {0x46};
        return SplitStatus::Read(len,timeout);
    }
};
// Replay every reset phase against the real wake/parse loop. These are host
// scheduling bounds with a synthetic 4 ms write, not a measured boot window.
struct ManualDriver : SyncDriver {
    uint64_t ms=0,releaseAt=0,answerAt=0,firstAt=0;
    unsigned firstDelay=30;
    bool truncate=false;
    std::vector<uint64_t> tx;
    bool Write(const std::vector<uint8_t>& data) override {
        if(data.size()!=1 || data[0]!=0x7F || !open || !flushed)return false;
        tx.push_back(ms);
        ms+=4;
        if(ms-4<releaseAt)return true;
        // SplitStatus::Write fails on any new pulse while the reply is pending.
        answerAt=ms+firstDelay;
        return SplitStatus::Write(data);
    }
    std::vector<uint8_t> Read(size_t,uint32_t) override {
        if(reply.empty() || ms<answerAt)return {};
        if(!firstAt){
            firstAt=ms;
            const uint8_t head=reply.front();
            reply.erase(reply.begin());
            return {head};
        }
        if(truncate || ms-firstAt<125)return {};
        auto rest=reply;reply.clear();return rest;
    }
    newisp::SessionResult run(const char* tag,std::string& logs,uint64_t cancelAt=60000){
        auto protos=newisp::MakeProbeList(false);
        std::atomic<bool> stop{false};
        std::vector<uint8_t> rx;
        return newisp::ConnectSerial(*this,"memory",rx,protos,
            [&](const std::string& s){logs+=s+'\n';},stop,tag,
            {[&]{return ms;},[&](uint32_t n){ms+=n;if(ms>=cancelAt)stop.store(true);}});
    }
};
void TestManualReset(){
    _putenv_s("STC_ASSISTANT_RESET_SYNC","");
    _putenv_s("STC_ASSISTANT_EVENTS","1");
    _putenv_s("STC_ASSISTANT_MCU","STC8A8K64D4");
    _putenv_s("STC_ASSISTANT_ERASE_GATE","1");
    for(const char* tag:{"detect","burn"}){
        for(unsigned offset=0;offset<184;++offset){
            std::string logs;
            ManualDriver io;io.releaseAt=offset;
            auto r=io.run(tag,logs);
            CHECK(r.got);CHECK_EQ(r.st.magic,0xf7f4);
            CHECK_EQ(io.opens,1u);CHECK_EQ(io.dtr,1u);CHECK_EQ(io.wakes,1u);
            CHECK_EQ(io.tx.size(),size_t(1+(offset+33)/34));
            CHECK_EQ(io.tx.back(),uint64_t((offset+33)/34)*34);
            CHECK_EQ(io.firstAt,io.tx.back()+34);
            CHECK(logs.find("wake_tx=1 round=1 wait_ms=30")!=std::string::npos);
            CHECK(logs.find("RESET_WAIT")==std::string::npos);
        }
    }
    {
        std::string logs;
        ManualDriver io;io.releaseAt=33000;
        auto r=io.run("burn",logs);
        CHECK(r.got);CHECK_EQ(io.opens,1u);CHECK_EQ(io.dtr,1u);
    }
    {
        std::string logs;
        ManualDriver io;io.truncate=true;
        auto r=io.run("burn",logs);
        CHECK(!r.got && r.handshakeError=="partial_frame");CHECK(!io.open);
        CHECK_EQ(io.tx.size(),size_t(1));
    }
    {
        std::string logs;
        ManualDriver io;io.releaseAt=5000;
        auto r=io.run("detect",logs,70);
        CHECK(!r.got && r.handshakeError=="cancelled");CHECK(!io.open);
        CHECK_EQ(io.tx.size(),size_t(3));
    }
    _putenv_s("STC_ASSISTANT_ERASE_GATE","");
    for(const char* mcu:{"STC8A8K64D4","STC32G12K128","STC32G144K246","STC32F12K54"}){
        _putenv_s("STC_ASSISTANT_MCU",mcu);
        std::string logs;
        ManualDriver io;io.releaseAt=1;io.firstDelay=140;
        const bool ungated=std::string(mcu)=="STC8A8K64D4";
        auto r=io.run(ungated?"burn":"detect",logs);
        CHECK(r.got);CHECK_EQ(io.tx.size(),size_t(2));
        CHECK_EQ(io.tx.back(),uint64_t(184));
        CHECK(logs.find("wake_tx=1 round=1 wait_ms=180")!=std::string::npos);
    }
    _putenv_s("STC_ASSISTANT_MCU","");
    _putenv_s("STC_ASSISTANT_EVENTS","");
}
void TestResetSync(){
    using newisp::AssistantGate;
    using newisp::AssistantPipeGrant;
    _putenv_s("STC_ASSISTANT_RESET_SYNC","1");
    _putenv_s("STC_ASSISTANT_EVENTS","1");
    _putenv_s("STC_ASSISTANT_MCU","STC8A8K64D4");
    _putenv_s("STC_ASSISTANT_ERASE_GATE","1");
    const std::string ack="STC_RESET_RELEASED\n",grant="STC_ERASE_OK\n";
    for(const std::string action:{"detect","burn","cancel","eof","wrong","early","extra","crlf","noise","noack","badchip","nogate"}){
        ResetPipes pipes;
        SyncDriver driver;
        auto protocols=newisp::MakeProbeList(false);
        std::vector<uint8_t> rx;
        std::atomic<bool> stop{false};
        std::string logs;
        bool answered=false;
        if(action=="badchip")_putenv_s("STC_ASSISTANT_MCU","STC32G12K128");
        if(action=="nogate")_putenv_s("STC_ASSISTANT_ERASE_GATE","");
        if(action=="early")CHECK(pipes.reply(ack));
        driver.noise=action=="noise";
        const bool expectRequest=!driver.noise&&action!="early"&&action!="badchip"&&action!="nogate";
        std::thread parent;
        if(expectRequest)parent=std::thread([&]{
            if(!pipes.request("STC_RESET_REQUEST\n"))return;
            if(action=="eof"){CloseHandle(pipes.answer);pipes.answer=nullptr;}
            else if(action=="cancel")stop.store(true);
            else if(action=="noack"){ /* Hold the pipe open until timeout. */ }
            else if(action=="wrong"){if(!pipes.reply(grant))return;}
            else if(action=="extra"){if(!pipes.reply(ack+grant))return;}
            else if(action=="crlf"){if(!pipes.reply("STC_RESET_RELEASED\r\n"))return;}
            else {
                if(!pipes.reply(ack.substr(0,5)))return;
                newisp::SleepMs(8);
                if(!pipes.reply(ack.substr(5)))return;
            }
            answered=true;
        });
        auto result=newisp::ConnectSerial(driver,"memory",rx,protocols,
            [&](const std::string& s){logs+=s+'\n';},stop,action=="detect"?"detect":"burn");
        if(parent.joinable())parent.join();
        if(action=="badchip")_putenv_s("STC_ASSISTANT_MCU","STC8A8K64D4");
        if(action=="nogate")_putenv_s("STC_ASSISTANT_ERASE_GATE","1");
        CHECK_EQ(expectRequest,answered);CHECK(pipes.quiet());CHECK_EQ(driver.dtr,0u);
        CHECK_EQ(driver.opens,action=="badchip"||action=="nogate"?0u:1u);
        CHECK_EQ(driver.flushed,driver.opens==1);
        if(action=="detect"||action=="burn"){
            CHECK(result.got);CHECK_EQ(driver.wakes,1u);CHECK_EQ(result.st.magic,0xf7f4);
            const auto wait=logs.find("event=RESET_WAIT t="),released=logs.find("event=RESET_RELEASED t=");
            const auto wake=logs.find("wake_tx=1 round=1 wait_ms=180");
            CHECK(wait<released && released<wake && wake!=std::string::npos);
            CHECK(logs.find(" round=1 bsl=7.4U")!=std::string::npos);
            if(action=="burn"){
                std::thread authorize([&]{answered=pipes.request("STC_CONFIRM_ERASE\n")&&pipes.reply(grant);});
                CHECK(AssistantPipeGrant(AssistantGate::Erase,stop)==nullptr);
                authorize.join();CHECK(answered);CHECK(pipes.quiet());
            }
        }else{
            const char* error=action=="cancel"?"cancelled":action=="eof"?"reset_pipe":
                action=="noise"?"reset_unexpected":action=="noack"?"reset_timeout":
                action=="badchip"||action=="nogate"?"reset_config":"reset_ack";
            CHECK(!result.got);CHECK(!driver.open);CHECK_EQ(driver.wakes,0u);
            CHECK_STREQ(result.handshakeError,error);
        }
    }
    {
        ResetPipes pipes;std::atomic<bool> stop{false};
        CHECK(pipes.reply(grant));
        const auto error=AssistantPipeGrant(AssistantGate::Erase,stop);
        CHECK(error&&std::string(error)=="reset_ack");CHECK(pipes.quiet());
    }
    _putenv_s("STC_ASSISTANT_RESET_SYNC","");
    _putenv_s("STC_ASSISTANT_EVENTS","");
    _putenv_s("STC_ASSISTANT_MCU","");
    _putenv_s("STC_ASSISTANT_ERASE_GATE","");
    SyncDriver manual;std::vector<uint8_t> rx;std::atomic<bool> stop{false};
    auto protocols=newisp::MakeProbeList(false);
    CHECK(newisp::ConnectSerial(manual,"memory",rx,protocols,[](const std::string&){},stop,"burn").got);
    CHECK_EQ(manual.dtr,1u);CHECK_EQ(manual.wakes,1u);
}
#endif
void TestAssistantCalibration(){
    for(bool readFailure:{true,false}){
        SplitStatus driver;driver.firstBytes=27;driver.gap=2000;driver.failRead=readFailure;
        auto protocols=newisp::MakeProbeList(false);
        std::vector<uint8_t> rx;std::atomic<bool> stop{false};
        std::string logs;
        auto result=newisp::ConnectSerial(driver,"memory",rx,protocols,[&](const std::string& s){logs+=s;},stop,"burn");
        CHECK(!result.got && !result.openFailed);
        CHECK(result.handshakeError==(readFailure?"read_error":"partial_frame"));
        CHECK(logs.find(readFailure?"phase=0 result=read_error":"phase=0 result=partial_frame rx=27 wake=1")!=std::string::npos);
        CHECK_EQ(driver.wakes,1u);
    }
    for(unsigned chunk:{0u,1u,5u,18u,27u,29u}){
        SplitStatus driver;
        driver.firstBytes=chunk;driver.gap=chunk?114:140;
        auto protocols=newisp::MakeProbeList(false);
        std::vector<uint8_t> rx;
        std::atomic<bool> stop{false};
        auto result=newisp::ConnectSerial(driver,"memory",rx,protocols,[](const std::string&){},stop,"burn");
        CHECK(result.got);CHECK_EQ(result.st.magic,0xf7f4);CHECK_EQ(driver.wakes,1u);
        CHECK(rx.empty());
    }
    {
        SplitStatus driver;driver.firstBytes=5;driver.gap=2000;
        auto protocols=newisp::MakeProbeList(false);
        std::vector<uint8_t> rx;std::atomic<bool> stop{false};
        CHECK(!newisp::ConnectSerial(driver,"memory",rx,protocols,[](const std::string&){},stop,"burn").got);
        CHECK_EQ(driver.wakes,1u);
    }
    // 15 anonymized STC8A8K64D4 45 MHz calibration samples, no code or identifiers.
    {CalLink c;c.coarse={0,8,7,13,12,233,11,204,21,92,31,178,55,214,44,237,87,182};c.fine={0,12,72,191,72,221,73,1,73,46,73,88,73,148,73,193,73,247,74,27,74,54,74,96,74,135};CHECK(c.run());CHECK_EQ(c.chip.measured(),44961600u);}
    {CalLink c;c.coarse={0,8,7,13,12,230,11,204,21,86,31,178,55,199,44,234,87,170};c.fine={0,12,72,185,72,212,72,251,73,40,73,91,73,148,73,187,73,229,74,15,74,45,74,87,74,123};CHECK(c.run());CHECK_EQ(c.chip.measured(),44947200u);}
    {CalLink c;c.coarse={0,8,7,10,12,233,11,201,21,86,31,184,55,217,44,240,87,179};c.fine={0,12,72,194,72,221,73,10,73,52,73,97,73,157,73,190,73,229,74,27,74,48,74,99,74,138};CHECK(c.run());CHECK_EQ(c.chip.measured(),44976000u);}
    {CalLink c;c.coarse={0,8,7,13,12,236,11,201,21,92,31,181,55,208,44,237,87,182};c.fine={0,12,72,191,72,215,72,251,73,43,73,91,73,145,73,196,73,238,74,27,74,48,74,93,74,132};CHECK(c.run());CHECK_EQ(c.chip.measured(),44954400u);}
    {CalLink c;c.coarse={0,8,7,13,12,233,11,204,21,92,31,184,55,217,44,252,87,188};c.fine={0,12,72,197,72,227,73,13,73,58,73,94,73,160,73,196,73,238,74,24,74,51,74,90,74,144};CHECK(c.run());CHECK_EQ(c.chip.measured(),44990400u);}
    {CalLink c;c.coarse={0,8,7,13,12,236,11,204,21,92,31,181,55,208,44,246,87,182};c.fine={0,12,72,191,72,218,73,10,73,52,73,97,73,154,73,193,73,235,74,27,74,48,74,99,74,132};CHECK(c.run());CHECK_EQ(c.chip.measured(),44976000u);}
    {CalLink c;c.coarse={0,8,7,13,12,233,11,204,21,92,31,175,55,208,44,237,87,185};c.fine={0,12,72,200,72,215,73,7,73,49,73,103,73,154,73,205,73,241,74,30,74,51,74,93,74,141};CHECK(c.run());CHECK_EQ(c.chip.measured(),44968800u);}
    {CalLink c;c.coarse={0,8,7,13,12,233,11,201,21,89,31,178,55,202,44,231,87,161};c.fine={0,12,72,191,72,215,73,4,73,43,73,88,73,142,73,196,73,232,74,24,74,45,74,87,74,126};CHECK(c.run());CHECK_EQ(c.chip.measured(),44954400u);}
    {CalLink c;c.coarse={0,8,7,13,12,233,11,201,21,89,31,178,55,202,44,234,87,164};c.fine={0,12,72,188,72,206,72,254,73,43,73,85,73,145,73,190,73,232,74,15,74,45,74,93,74,126};CHECK(c.run());CHECK_EQ(c.chip.measured(),44954400u);}
    {CalLink c;c.coarse={0,8,7,13,12,230,11,204,21,89,31,181,55,211,44,237,87,176};c.fine={0,12,72,191,72,221,73,1,73,58,73,91,73,154,73,190,73,238,74,30,74,54,74,93,74,138};CHECK(c.run());CHECK_EQ(c.chip.measured(),44990400u);}
    {CalLink c;c.coarse={0,8,7,13,12,230,11,204,21,89,31,181,55,202,44,231,87,167};c.fine={0,12,72,191,72,212,72,254,73,43,73,91,73,145,73,181,73,235,74,15,74,42,74,90,74,132};CHECK(c.run());CHECK_EQ(c.chip.measured(),44954400u);}
    {CalLink c;c.coarse={0,8,7,13,12,233,11,201,21,86,31,178,55,205,44,243,87,167};c.fine={0,12,72,188,72,212,72,254,73,40,73,91,73,145,73,190,73,232,74,24,74,42,74,96,74,135};CHECK(c.run());CHECK_EQ(c.chip.measured(),44947200u);}
    {CalLink c;c.coarse={0,8,7,10,12,233,11,201,21,86,31,178,55,199,44,237,87,170};c.fine={0,12,72,182,72,203,72,248,73,43,73,82,73,139,73,184,73,229,74,24,74,45,74,87,74,129};CHECK(c.run());CHECK_EQ(c.chip.measured(),44954400u);}
    {CalLink c;c.coarse={0,8,7,13,12,233,11,201,21,86,31,178,55,205,44,237,87,167};c.fine={0,12,72,185,72,215,72,254,73,34,73,79,73,148,73,190,73,232,74,27,74,57,74,90,74,135};CHECK(c.run());CHECK_EQ(c.chip.measured(),45040800u);}
    {CalLink c;c.coarse={0,8,7,13,12,230,11,201,21,89,31,181,55,202,44,246,87,179};c.fine={0,12,72,185,72,209,72,245,73,40,73,82,73,139,73,184,73,232,74,18,74,42,74,81,74,126};CHECK(c.run());CHECK_EQ(c.chip.measured(),45048000u);}
    for(int i=0;i<90;i++){
        CalLink c;c.split=1+(i%34);c.drop=i%3==0?1:0;
        CHECK(c.run());CHECK_EQ(c.requests,1+c.drop);CHECK_EQ(c.second,1);
    }
    {CalLink c;c.drop=2;CHECK(!c.run());CHECK_EQ(c.requests,2);CHECK_EQ(c.second,0);}
    {CalLink c;c.noSecond=true;CHECK(!c.run());CHECK_EQ(c.requests,1);CHECK_EQ(c.second,1);}
    {CalLink c;c.bad=true;CHECK(!c.run());CHECK_EQ(c.requests,1);}
    {CalLink c;c.partial=true;CHECK(!c.run());CHECK_EQ(c.requests,1);}
    {CalLink c;c.late=true;CHECK(!c.run());CHECK_EQ(c.requests,1);}
    {CalLink c;c.echo=true;CHECK(!c.run());CHECK_EQ(c.requests,1);}
    {CalLink c;c.shortWrite=true;CHECK(!c.run());CHECK_EQ(c.requests,1);CHECK_EQ(c.pulses,0);}
    {CalLink c;c.readFault=true;CHECK(!c.run());CHECK_EQ(c.requests,1);}
}


void RunProtocolFramingTests()
{
#if defined(_WIN32)
    TestManualReset();
    TestResetSync();
#endif
    TestSerialParityRecovery(); TestAssistantCalibration(); TestAssistantOptions(); TestBasePacketLayout();
    TestEpilogueAppendsTrailer();
    TestParseOfChipRepliesForEveryProtocol();
    TestHostDirectionFramingPerFamily();
    TestStc89aUsesBaseFraming();
    TestParserSkipsLeadingNoise();
    TestParserRejectsBadChecksum();
    TestParserRejectsLostTrailer();
    TestParserWaitsForCompletePacket();
    TestStatusParsingRejectsWrongFamily();
    TestStatusParsingRejectsImplausibleClock();
}
