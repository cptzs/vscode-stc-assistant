#pragma once
// STC Assistant 1.7, GPL-3.0. Values checked against AiCube-ISP 6.97D
// configuration exports. Keep programming granularity and byte encoding separate.
#include <algorithm>
#include <vector>
#include <cstdint>
#include <string>
#include "newisp/assistant_target.h"
namespace newisp {
struct AssistantProfile {
    uint32_t capacity, step, unit;
    std::vector<uint32_t> clocks;
    bool permits(uint32_t hz) const {
        return !hz || std::find(clocks.begin(),clocks.end(),hz)!=clocks.end();
    }
};
inline AssistantProfile AssistantChip(uint16_t id) {
    switch(id){
    case 0xF7F4: return {65536u, 512u, 256u, {5529600u, 6000000u, 11059200u, 12000000u, 18432000u, 20000000u, 22118400u, 24000000u, 27000000u, 30000000u, 33177600u, 35000000u, 36864000u, 40000000u, 44236800u, 45000000u}};
    case 0xF874: return {55296u, 512u, 256u, {5529600u, 6000000u, 11059200u, 12000000u, 22118400u, 24000000u, 30000000u, 32000000u, 40000000u, 45158400u, 48000000u, 50803200u, 52000000u, 56000000u}};
    case 0xF7E3: return {131072u, 1024u, 1024u, {5529600u, 6000000u, 11059200u, 12000000u, 18432000u, 20000000u, 22118400u, 24000000u, 27000000u, 30000000u, 33177600u, 35000000u}};
    case 0xF8D1: return {251904u, 2048u, 2048u, {5529600u, 6000000u, 11059200u, 12000000u, 18432000u, 20000000u, 22118400u, 24000000u, 30000000u, 32000000u, 40000000u, 45158400u, 48000000u, 49152000u, 50803200u, 55296000u, 60000000u}};
    default: return {0,0,0,{}};
    }
}
inline bool AssistantSplit(uint16_t id,uint32_t bytes,uint8_t before,uint8_t& after) {
    const auto profile=AssistantChip(id);
    if(!profile.capacity || bytes>=profile.capacity || bytes%profile.step)return false;
    if(bytes==0){after=before;return true;}
    // G status packets and ISP option packets use (EEPROM / step) - 1.
    // Only the CFG file and legacy F/A use the program-space boundary.
    if(id==0xf7e3 || id==0xf8d1){
        after=static_cast<uint8_t>(bytes/profile.step-1);
        return true;
    }
    const auto split=(profile.capacity-bytes)/profile.unit;
    if(!split||split>255)return false;
    after=static_cast<uint8_t>(split);
    return true;
}
inline bool AssistantReset(const std::string& mode,uint8_t before,uint8_t& after) {
    if(mode=="keep")after=before;
    else if(mode=="reset")after=static_cast<uint8_t>(before|0x10u);
    else if(mode=="io")after=static_cast<uint8_t>(before&0xefu);
    else return false;
    return true;
}
inline uint32_t AssistantCodeSize(uint16_t id,uint8_t wire) {
    auto p=AssistantChip(id);
    if(!p.capacity)return 0;
    if(id==0xf7e3 || id==0xf8d1){
        const uint32_t ee=(wire+1u)*p.step;
        return ee<p.capacity?p.capacity-ee:0;
    }
    return wire*p.unit<=p.capacity ? wire*p.unit : 0;
}
// A one-shot choice is supplied only to a confirmed serial burn. No chip
// option is changed by reading a project, enumerating ports or inspecting HEX.
inline bool AssistantInterface(uint16_t id,bool hid,const std::string& mode) {
    if(id==0xf7e3)return !hid && (mode.empty() || mode=="uart");
    if(mode.empty())return true;
    if(hid || (id!=0xf874 && id!=0xf7e3 && id!=0xf8d1))return false;
    if(mode=="uart")return true;
    if(mode=="usb")return AssistantCanProgram(id,true);
    return mode.size()==4 && mode.substr(0,3)=="swd" &&
           mode.back()>='0' && mode.back()<='3';
}
inline bool AssistantOptions(uint16_t id,uint32_t bytes,const uint8_t (&msr)[5],
        std::vector<uint8_t>& options,const std::string& mode="",uint32_t hz=0) {
    if(!AssistantInterface(id,false,mode) || (options.size()!=40 && !(id==0xf8d1&&options.size()==41)))return false;
    uint8_t split;
    if(!AssistantSplit(id,bytes,msr[4],split))return false;
    options[32]=msr[0];
    options[36]=msr[1];options[37]=msr[2];options[38]=msr[3];options[39]=split;
    if(id!=0xf7f4){
        // 6.97D normal ISP vs SWD-ICE. Never select the serial/USB monitor.
        const bool swd=mode.rfind("swd",0)==0;
        options[34]=swd?static_cast<uint8_t>(0x1e | ((mode.back()-'0')<<6)):0x3e;
        options[35]=0x3f;
        options[38]|=0x80;
        if(!mode.empty()){
            const bool usb=mode=="usb";
            options[32]=static_cast<uint8_t>((msr[0]&0xefu)|(usb?0x10u:0u));
        }
        if(id==0xf874 && hz)options[23]=(hz<=0x3216440u)?1:2;
        // Stock G144 teaching layout without a separate user system area.
        if(id==0xf8d1){options.resize(41);options[40]=0xff;}
    }
    return true;
}
inline bool AssistantCloseClock(uint32_t requested,uint32_t measured) {
    const auto delta=requested>measured?requested-measured:measured-requested;
    return requested && measured && static_cast<uint64_t>(delta)*100<=requested;
}
}
