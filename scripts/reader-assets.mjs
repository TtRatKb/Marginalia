import {cp,mkdir} from 'node:fs/promises';
const root=new URL('../public/reader-assets/',import.meta.url);
await mkdir(root,{recursive:true});
for(const dir of ['cmaps','standard_fonts']){
  await cp(new URL('../node_modules/pdfjs-dist/'+dir+'/',import.meta.url),new URL(dir+'/',root),{recursive:true});
}
