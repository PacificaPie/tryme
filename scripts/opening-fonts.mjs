// Run explicitly when the fixed opening's copy changes; never part of a build.
// Google Fonts text subsets retain the original families, weights and shapes.
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {tokenizer} from 'acorn';
const root=new URL('../public/opening/',import.meta.url);
export async function openingFontText(){
 let text=Array.from({length:95},(_,i)=>String.fromCharCode(32+i)).join('');
 async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true})){
  const file=new URL(entry.name+(entry.isDirectory()?'/':''),dir);
  if(entry.isDirectory()){if(entry.name!=='fonts')await walk(file);}
  else if(entry.name.endsWith('.js')){for(const token of tokenizer(await readFile(file,'utf8'),{ecmaVersion:'latest'}))if(token.type.label==='string')text+=token.value;}
  else if(entry.name==='index.html')text+=(await readFile(file,'utf8')).replace(/<style>[\s\S]*?<\/style>/g,'').replace(/<[^>]*>/g,'');
 }}
 await walk(root);return [...new Set(text)].filter(c=>c.codePointAt(0)>=32).sort().join('');
}
export async function vendorOpeningFonts(){
 const text=await openingFontText(),dir=new URL('fonts/',root);await mkdir(dir,{recursive:true});
 const families=[['Big Shoulders Display','wght@700;900','bigshouldersdisplay'],['Instrument Serif','ital@0;1','instrumentserif'],['JetBrains Mono','wght@400;500','jetbrainsmono'],['Jost','wght@400','jost'],['Noto Sans SC','wght@300;400','notosanssc'],['Noto Serif SC','wght@600;900','notoserifsc']];
 const files=new Map(),manifest={text,fonts:[]},css=['/* Fixed opening only. Regenerate with node scripts/opening-fonts.mjs. */'];
 const ua='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
 async function get(url,headers={}){const r=await fetch(url,{headers});if(!r.ok)throw Error(`${r.status} ${url}`);return r;}
 for(const [family,axes,slug]of families){
  const api=new URL('https://fonts.googleapis.com/css2');api.searchParams.set('family',family+':'+axes);api.searchParams.set('text',text);api.searchParams.set('display','swap');
  const sheet=await(await get(api,{'User-Agent':ua})).text();
  for(const block of sheet.matchAll(/@font-face\s*\{([^}]+)\}/g)){
   const style=block[1].match(/font-style:\s*([^;]+)/)[1],weight=block[1].match(/font-weight:\s*([^;]+)/)[1],url=block[1].match(/url\(([^)]+)\)/)[1];
   const bytes=Buffer.from(await(await get(url)).arrayBuffer());if(bytes.toString('ascii',0,4)!=='wOF2')throw Error('Expected WOFF2 '+family);
   const hash=createHash('sha256').update(bytes).digest('hex');
   const file=files.get(hash)||`${slug}-${style}-${weight}.woff2`;files.set(hash,file);await writeFile(new URL(file,dir),bytes);
   css.push(`@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:swap;src:url('./${file}') format('woff2')}`);
   manifest.fonts.push({family,style,weight,file,url,bytes:bytes.length,sha256:hash});
  }
  const licenseURL=`https://raw.githubusercontent.com/google/fonts/main/ofl/${slug}/OFL.txt`;
  await writeFile(new URL(`OFL-${slug}.txt`,dir),(await(await get(licenseURL)).text()).replace(/[ \t]+$/gm,''));
 }
 await writeFile(new URL('fonts.css',dir),css.join('\n')+'\n');await writeFile(new URL('manifest.json',dir),JSON.stringify(manifest,null,2)+'\n');
 console.log(`${manifest.fonts.length} faces, ${[...new Map(manifest.fonts.map(f=>[f.file,f.bytes])).values()].reduce((n,b)=>n+b,0)} bytes, ${text.length} unique characters`);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await vendorOpeningFonts();
