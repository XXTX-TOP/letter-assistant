'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const d=require('../../packaging/linux/desktop.cjs');
const samples=[
 [{XDG_CURRENT_DESKTOP:'Deepin'},'dde'],[{XDG_CURRENT_DESKTOP:'GNOME:DDE'},'dde'],
 [{XDG_SESSION_DESKTOP:'deepin'},'dde'],[{DESKTOP_SESSION:'deepin'},'dde'],
 [{XDG_CURRENT_DESKTOP:'UKUI'},'ukui'],[{XDG_SESSION_DESKTOP:'ukui-wayland'},'ukui'],
 [{DESKTOP_SESSION:'UKUI'},'ukui'],[{XDG_CURRENT_DESKTOP:'Deepin:UKUI'},'generic'],
 [{XDG_CURRENT_DESKTOP:'Deepin',DESKTOP_SESSION:'ukui'},'generic'],
 [{XDG_CURRENT_DESKTOP:'deepin-fake'},'generic'],[{XDG_CURRENT_DESKTOP:'UKUI;exec secret'},'generic'],
 [{XDG_CURRENT_DESKTOP:'deepin:'+'x'.repeat(260)},'generic'],[{XDG_CURRENT_DESKTOP:[]},'generic'],
 [{XDG_CURRENT_DESKTOP:'GNOME'},'generic'],[{},'generic']
];
for(const [env,expected] of samples)assert.equal(d.profile(env),expected);
assert.equal(d.desktopName,'letter-assistant-preview.desktop');
const save=d.downloadSaveOptions('/tmp/合成目录/模拟公文.ofd');
assert.deepEqual(save,{title:'另存文件',defaultPath:'/tmp/合成目录/模拟公文.ofd',properties:['showOverwriteConfirmation']});
assert.ok(!Object.hasOwn(save,'showOverwriteConfirmation'));
assert.equal(d.displayHint({XDG_SESSION_TYPE:'wayland'}),'wayland');
assert.equal(d.displayHint({XDG_SESSION_TYPE:'x11'}),'x11');
assert.equal(d.displayHint({XDG_SESSION_TYPE:'/private/secret'}),'unknown');
assert.equal(d.compositorHint({XDG_SESSION_TYPE:'wayland',XDG_SESSION_DESKTOP:'treeland'}),'treeland');
assert.equal(d.compositorHint({XDG_SESSION_TYPE:'x11',XDG_SESSION_DESKTOP:'treeland'}),'unknown');
assert.equal(d.compositorHint({XDG_SESSION_TYPE:'wayland',XDG_SESSION_DESKTOP:'treeland-fake'}),'unknown');
assert.equal(d.compositorHint({XDG_SESSION_TYPE:'wayland',DESKTOP_SESSION:'treeland:'+'x'.repeat(260)}),'unknown');
assert.match(d.description('dde',{XDG_SESSION_TYPE:'wayland',DESKTOP_SESSION:'treeland'},null,'wayland'),/Treeland（仅会话名称）[\s\S]*请求显示后端：Wayland（不代表已核实实际后端）/);
assert.match(d.description('generic',{},null,'x11'),/请求显示后端：X11\/XWayland（不代表已核实实际后端）/);
assert.ok(!d.description('dde',{},null,'/private/secret').includes('secret'));
assert.match(d.description('dde',{},null,'__proto__'),/由 Electron 决定/);

class Win extends EventEmitter {
 constructor(){super();this.colors=[];this.closed=false}
 isDestroyed(){return this.closed}
 setBackgroundColor(v){this.colors.push(v)}
}
for(const kind of ['dde','ukui','generic']){
 const nativeTheme=new EventEmitter();nativeTheme.shouldUseDarkColors=false;
 const win=new Win();assert.equal(d.shellColor(kind,nativeTheme),'#f5f6f8');
 d.followShell(win,kind,nativeTheme);
 nativeTheme.shouldUseDarkColors=true;nativeTheme.emit('updated');
 assert.equal(d.shellColor(kind,nativeTheme),kind==='generic'?'#f5f6f8':'#20242b');
 assert.deepEqual(win.colors,kind==='generic'?[]:['#20242b']);
 nativeTheme.shouldUseDarkColors=false;nativeTheme.emit('updated');
 assert.deepEqual(win.colors,kind==='generic'?[]:['#20242b','#f5f6f8']);
 win.closed=true;win.emit('closed');assert.equal(nativeTheme.listenerCount('updated'),0);
 nativeTheme.emit('updated');assert.equal(win.colors.length,kind==='generic'?0:2);
 const message=d.description(kind,{XDG_SESSION_TYPE:'evil/private-secret',HOME:'/private/secret'},nativeTheme);
 assert.ok(message.includes('未链接 DTK 或 UKUI Qt 组件'));
 assert.ok(!message.includes('secret'));assert.ok(message.includes('文件选择'));
}
assert.equal(d.theme({get shouldUseDarkColors(){throw new Error('unavailable')}}),'unknown');
assert.equal(d.shellColor('dde',undefined),'#f5f6f8');
d.followShell(new Win(),'dde',undefined);
console.log('PASS 15 bounded desk identification cases; DDE/UKUI/generic theme changes, listener cleanup, unknown fallback, privacy');
