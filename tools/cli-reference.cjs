'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const spec=require('../插件源码/cli-spec');
const {commands,protocol,errors}=spec.schema();
const version=require('../插件源码/mcu.package.json').version;
const file=path.join(__dirname,'../docs/3.0.0/CLI命令表.md');
const lines=['# CLI 命令表 · '+version,'',
  '由 `node .\\tools\\cli-reference.cjs` 根据运行时定义生成。共 '+Object.keys(commands).length+' 条命令。协议 `'+protocol+'`。用 `schema --command "命令名"` 查询参数类型与可选值。通用参数为 `--format json` 和 `--project 工程目录`。','',
  '见 [Agent 使用和环境管理](CLI能力与环境.md)。返回字段是可能出现的关键字段，具体可用性以工程、设备和会话为准。','',
  '用 `capabilities` 核对型号和接口。按 `effectsByInterface` 选择影响与确认参数。未要求确认参数的命令仍须事前获得相应的设备操作许可。'];
let group;
for(const c of Object.values(commands)){
  if(c.group!==group){
    group=c.group;
    lines.push('','## '+group,'','| 调用格式 | 用途 | 影响与确认 | 可能返回的字段 |','| --- | --- | --- | --- |');
  }
  lines.push('| `'+c.usage+'` | '+c.title+' | '+spec.describeEffects(c).replaceAll('|','\\|')+' | '+c.resultFields.join('、')+' |');
}
lines.push('','## 非零退出码','',...Object.entries(errors).map(([code,reason])=>'- '+code+'　'+reason),'');
const text=lines.join('\n');
if(process.argv.includes('--check'))assert.equal(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'),text,'请重新运行 node .\\tools\\cli-reference.cjs');
else fs.writeFileSync(file,text,'utf8');
console.log('PASS CLI reference '+version+' '+Object.keys(commands).length);
