const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { hashFiles } = require('../electron/fileHashes');

async function main() {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'moyin-duplicates-'));
  try {
    const a=path.join(dir,'source.pdf'), b=path.join(dir,'copy.pdf');
    const data=Buffer.alloc(32*1024*1024,123);
    await fs.writeFile(a,data);
    await fs.copyFile(a,b);
    const expected=createHash('sha256').update(data).digest('hex');
    console.time('Two 32 MiB files');
    assert.deepEqual(await hashFiles([a,b,a,dir,path.join(dir,'missing')]),[expected,expected,expected,null,null]);
    console.timeEnd('Two 32 MiB files');
    const stat=await fs.stat(b);
    data[0]=0;
    await fs.writeFile(b,data);
    await fs.utimes(b,stat.atime,stat.mtime);
    assert.notEqual((await hashFiles([b]))[0],expected);
    await fs.unlink(b);
    assert.deepEqual(await hashFiles([b]),[null]);
    console.log('File hash and replacement checks passed');
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
main().catch(e=>{console.error(e);process.exitCode=1});
