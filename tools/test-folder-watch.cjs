const { watchFolders } = require('../electron/folderWatch');
const { normalizeState } = require('../electron/defaults');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, label) {
  for (let i=0; i<100; i++) {
    if (check()) return;
    await sleep(60);
  }
  assert.fail(label);
}
async function run() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(),'moyin-watch-'));
  const dirs = ['xwechat_files', 'in [2]', 'three'].map(d=>path.join(base,d));
  const state = normalizeState({settings:{watchDir:dirs[0],watchPaused:true}});
  assert.deepEqual(state.settings.watchDirs,[dirs[0]]);
  assert.equal(state.settings.watchPaused,true);
  const received = [], checkpoints = new Map(), seen = new Map();
  const write = (i, name, text='sample') => {
    const file = path.join(dirs[i], name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, text);
  };
  let watcher;
  const start = async () => {
    const ready = new Set();
    watcher = watchFolders([...dirs, dirs[0],path.join(base,'missing')], {
      extensions:new Set(['.pdf','.docx']), checkpoints, delay:120,
      save(){}, seen:(file,st)=>seen.get(file)===st.mtimeMs,
      prepare:async file=>path.basename(file),
      deliver(file,st,name){seen.set(file,st.mtimeMs);received.push(name);},
      status(dir,msg){if(msg==='监听中'||msg==='找不到目录')ready.add(dir);else console.error(msg);},
    });
    await until(()=>ready.size===4,'startup');
  };
  try {
    dirs.forEach(d=>fs.mkdirSync(d));
    write(0,'acct/msg/file/2026-12/old.pdf');
    await sleep(200);
    await start();
    write(0,'acct/msg/file/2027-01/next.pdf');
    write(0,'new/msg/file/2027-01/new.pdf');
    write(0,'all_users/msg/file/skip.pdf');
    write(0,'acct/msg/attach/skip.pdf');
    write(1,'a/b/c/d/e/test.docx');
    write(1,'a/b/c/d/e/~$ignore.docx');
    write(2,'x.pdf');
    await until(()=>received.length>=4,'recursive delivery '+received);
    await sleep(300);
    assert.deepEqual(received.sort(),['new.pdf','next.pdf','test.docx','x.pdf']);
    write(2,'x.pdf','updated');
    await until(()=>received.length===5,'overwrite');
    watcher.close();
    await sleep(100);
    write(1,'offline/new.pdf');
    await sleep(300);
    assert.equal(received.length,5);
    await start();
    await until(()=>received.length===6,'resume');
    await sleep(300);
    assert.equal(received.length,6);
    console.log('PASS: migration, 3 roots, missing dir, deep files, new month/account, cache exclusion, overwrite, pause/resume');
  } finally {
    watcher?.close();
    await sleep(150);
    fs.rmSync(base,{recursive:true,force:true});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1});
