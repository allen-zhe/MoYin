const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {discoverFolders} = require('../electron/discoverFolders');

async function run() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(),'moyin-discover-'));
  const nt = path.join(base,'nt_data');
  const expected = [
    'xwechat_files/account1/msg/file', 'xwechat_files/account2/msg/file',
    'WeChat Files/user/FileStorage/File',
    'Tencent Files/123456/FileRecv', 'Tencent Files/123456/nt_qq/nt_data/File',
    'TencentFiles/234567/nt_qq_abc/nt_data/File','nt_data/345678/File',
  ];
  const ignored = [
    'xwechat_files/all_users/msg/file','xwechat_files/account3/msg/attach',
    'WeChat Files/All Users/FileStorage/File','Tencent Files/other/FileRecv',
    'Tencent Files/123456/nt_qq/nt_data/Pic','TencentFiles/234567/nt_qq_abc/nt_data/File/Global',
  ];
  try {
    for (const name of [...expected,...ignored]) await fs.mkdir(path.join(base,name),{recursive:true});
    const results = await discoverFolders([base,base,nt,path.join(base,'missing')]);
    assert.deepEqual(results.map(row=>row.dir).sort(),expected.map(p=>path.join(base,p)).sort());
    assert.deepEqual(await discoverFolders([path.join(base,'missing')]),[]);
    console.log('PASS: WeChat 3/4, multiple accounts, classic QQ, NT variants, exclusions, duplicate and missing roots');
  } finally {
    await fs.rm(base,{recursive:true,force:true});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
