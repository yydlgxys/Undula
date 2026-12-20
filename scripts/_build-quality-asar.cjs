const asar=require('@electron/asar');const fs=require('fs');const path=require('path');const {execSync}=require('child_process');
const root='C:/Users/张林铠/Desktop/Undula';
const stage='C:/undula-build/stagegood';
if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true,force:true});fs.mkdirSync(stage,{recursive:true});
asar.extractAll('C:/Users/Public/UndulaApp4/resources/app.asar',stage);
// replace code dirs with latest source
for(const d of ['electron','web','build']){const dst=path.join(stage,d);if(fs.existsSync(dst))fs.rmSync(dst,{recursive:true,force:true});fs.cpSync(path.join(root,d),dst,{recursive:true});}
fs.copyFileSync(path.join(root,'package.json'),path.join(stage,'package.json'));
// copy production dependency tree
const lines=execSync('npm ls --omit=dev --parseable --all',{cwd:root,stdio:['ignore','pipe','ignore']}).toString().split(/\r?\n/).filter(Boolean);
let copied=0;
for(const p of lines){const abs=path.resolve(p);if(!abs.startsWith(path.resolve(root,'node_modules')))continue;const rel=path.relative(root,abs);const dst=path.join(stage,rel);if(fs.existsSync(dst))continue;fs.mkdirSync(path.dirname(dst),{recursive:true});fs.cpSync(abs,dst,{recursive:true});copied++;}
console.log('copied deps',copied);
asar.createPackage(stage,'C:/undula-build/app-quality.asar').then(()=>{const l=asar.listPackage('C:/undula-build/app-quality.asar');console.log('asar entries',l.length,'express',l.some(x=>x.includes('node_modules\\\\express\\\\')),'size',fs.statSync('C:/undula-build/app-quality.asar').size)}).catch(e=>{console.error(e);process.exit(1)});
