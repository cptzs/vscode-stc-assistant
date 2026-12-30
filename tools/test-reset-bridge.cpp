// Test-only peer. No UART, HID or flash transport is linked.
#include "newisp/assistant_erase.h"
#include <cstdio>
#include <cstring>

int main(int argc,char** argv) {
    using namespace newisp;
    const bool burn=argc==2 && std::strcmp(argv[1],"burn")==0;
    if(!AssistantSyncRequested() || argc!=2 || (!burn && std::strcmp(argv[1],"detect")!=0))return 2;
    const std::atomic<bool> stop{false};
    if(AssistantPipeGrant(AssistantGate::Reset,stop))return 3;
    std::puts("RELEASE_SEEN");std::fflush(stdout);
    if(burn){
        if(AssistantPipeGrant(AssistantGate::Erase,stop))return 4;
        std::puts("SEPARATE_ERASE_SEEN");
    }
    return 0;
}
