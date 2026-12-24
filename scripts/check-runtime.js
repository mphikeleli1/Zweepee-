import { readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root=path.resolve("src");
async function collect(dir) {
  const entries=await readdir(dir,{withFileTypes:true});
  const files=[];
  for(const entry of entries) {
    const full=path.join(dir,entry.name);
    if(entry.isDirectory()) files.push(...await collect(full));
    else if(entry.isFile()&&entry.name.endsWith(".js")) files.push(full);
  }
  return files;
}

const files=(await collect(root)).sort();
if(!files.length) throw new Error("Runtime source tree is empty");
for(const file of files) {
  execFileSync(process.execPath,["--check",file],{stdio:"inherit"});
}
execFileSync(process.execPath,["--test","test/architectureBoundary.test.js"],{stdio:"inherit"});
process.stdout.write("Runtime syntax and architecture boundary checks passed.\n");
