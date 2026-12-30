'use strict';
// Offline design check only. Never load a project, execute steps or access a probe.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const spec = require('./commands.v1.json');
const names = Object.keys(spec.commands);
const types = new Set([...Object.keys(spec.types), ...Object.keys(spec.enums),
  ...Object.values(spec.commands).flatMap(c => c.refs)]);
const text = x => typeof x === 'string' && x.trim().length > 0;
const record = x => x && typeof x === 'object' && !Array.isArray(x);
const identifier = x => text(x) && /^[A-Za-z][A-Za-z0-9_-]*$/.test(x);
const exact = (obj, keys) => {
  assert(record(obj), 'expected object');
  for (const key of Object.keys(obj)) assert(keys.includes(key), 'unknown field ' + key);
};
for (const [name, def] of Object.entries(spec.commands)) {
  assert(def.effects.length && def.effects.every(text), name);
  for (const arg of Object.keys(def.required)) assert(!Object.hasOwn(def.optional, arg), name);
  for (const type of Object.values({...def.required, ...def.optional}))
    assert(types.has(type), name + ' invalid type ' + type);
}
function validate(book) {
  exact(book, ['protocol','part','requires','inputs','steps']);
  assert.equal(book.protocol, spec.protocol);
  assert(text(book.part) && Array.isArray(book.requires) && book.requires.every(text));
  assert(record(book.inputs) && Array.isArray(book.steps) && book.steps.length > 0);
  const fields = new Map(), sessions = new Map(), effects = new Set();
  for (const [name, type] of Object.entries(book.inputs)) {
    assert(identifier(name) && types.has(type), 'invalid input ' + name);
    fields.set('@input.' + name, type);
  }
  const ids = new Set(['input']);
  for (const step of book.steps) {
    exact(step, ['id','cmd','args']);
    const {id, cmd, args} = step;
    assert(identifier(id) && !ids.has(id), 'invalid or duplicate id ' + id);
    ids.add(id);
    assert(text(cmd) && names.includes(cmd) && !cmd.startsWith('workflow '), 'unknown or nested command ' + cmd);
    const def = spec.commands[cmd];
    for (const e of def.effects) effects.add(e);
    const params = {...def.required, ...def.optional};
    exact(args, Object.keys(params));
    for (const key of Object.keys(def.required)) assert(Object.hasOwn(args,key), id + ' missing ' + key);
    for (const [key, value] of Object.entries(args)) {
      const type = params[key], msg = id + ' invalid ' + key + ' (expected ' + type + ')';
      if (text(value) && value.startsWith('@')) {
        assert.equal(fields.get(value), type, msg);
      } else if (type === 'uint') assert(Number.isSafeInteger(value) && value > 0, msg);
      else if (type === 'bool') assert.equal(typeof value, 'boolean', msg);
      else if (spec.enums[type]) assert(spec.enums[type].includes(value), msg);
      else assert(type === 'text' && text(value), msg);
      if (key === 'approval' || key === 'consent') assert(value.startsWith('@input.'), 'never embed approval');
    }
    const prefix = '@' + id + '.';
    if (cmd.endsWith(' open') && def.refs.includes('session')) {
      sessions.set(prefix + 'session', {kind: cmd.split(' ')[0], stop: cmd === 'debug open' ? prefix + 'stopId' : null});
    }
    if (args.session) {
      const s = sessions.get(args.session);
      assert(s && (cmd.startsWith('serial ') ? s.kind === 'serial' : s.kind === 'debug' || cmd === 'capabilities'), id + ' wrong session');
      if (args.stop) assert.equal(args.stop, s.stop, id + ' stale stop');
      if (cmd === 'debug continue') s.stop = null;
      if (cmd === 'debug wait' || cmd === 'debug pause') assert(!s.stop, id + ' already stopped');
      if (['debug wait','debug pause','debug step'].includes(cmd)) s.stop = prefix + 'stopId';
      if (cmd.endsWith(' close')) sessions.delete(args.session);
    }
    for (const field of def.refs) fields.set(prefix + field, field);
  }
  assert.equal(sessions.size, 0, 'session left open on success path');
  return {part:book.part,steps:book.steps.length,effects:[...effects]};
}
function read(name) {
  return JSON.parse(fs.readFileSync(name, 'utf8').replace(/^\uFEFF/, ''));
}
const examples = ['f103-edit','f103-debug','stc8-uart'].map(s => path.join(__dirname, s + '.json'));
const files = process.argv.length > 2 ? process.argv.slice(2) : examples;
const results = files.map(file => ({file:path.basename(file),...validate(read(file))}));
function reject(index, id, change, pattern) {
  const book = read(examples[index]);
  change(book.steps.find(s => s.id === id));
  assert.throws(() => validate(book), pattern);
}
reject(0,'save',s => delete s.args.base, /missing base/);
reject(1,'plan',s => s.args.artifact = '@program.receipt', /invalid artifact/);
reject(1,'program',s => s.args.plan = '@compile.artifactId', /invalid plan/);
reject(1,'program',s => s.args.approval = 'yes', /never embed/);
reject(1,'phase',s => s.args.stop = '@attach.stopId', /stale stop/);
reject(1,'fault',s => s.args.access = 'poll', /invalid access/);
reject(1,'finish',s => s.cmd = 'debug quit', /unknown or nested/);
reject(2,'monitor',s => s.args.baud = 128000, /invalid baud/);
reject(2,'send',s => s.args.extra = true, /unknown field/);
console.log(JSON.stringify({mode:'static-only',commands:names.length,results,negativeTests:9},null,2));
