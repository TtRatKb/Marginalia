import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore,now,uid,fingerprint,detectBook,addSource,removeSource,saveProgress,exportBackup,readBackup,mergeBackup,validateManifest} from '../src/store.js';
import {makeEpub,makePdf} from './fixtures.js';
test('Local persistence, independent annotations, categories, complete ZIP restore and atomic duplicate rejection',async()=>{
  const db=await openStore(uid()), blob=new Blob([await makeEpub()]), timestamp=now();
  const id=uid(), source={id,kind:'epub',title:'Garden',filename:'garden.epub',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const anchor={version:1,format:'epub',cfi:'epubcfi(/6/2!/4/2/1:0)'};
  await db.change((s,f)=>{addSource(s,f,source,blob);saveProgress(s,id,anchor,42);s.annotations.push(...['highlight','comment','tab'].map(kind=>({id:uid(),sourceId:id,kind,anchor,body:'My thought',...(kind==='tab'?{categoryId:'fiction-favourite'}:{}),createdAt:timestamp,updatedAt:timestamp})));});
  await db.change(s=>{s.tabCategories[0].color='#123456';});
  const before=await db.read();assert.equal(before.annotations.length,3);assert.equal(before.tabCategories[0].id,'fiction-favourite');
  const backup=await readBackup(await exportBackup(db));const fresh=await openStore(uid());
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),before);
  assert.equal(await fingerprint(await fresh.file(id)),source.fileFingerprint);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/already/);assert.deepEqual(await fresh.read(),before);
  await fresh.change((s,f)=>removeSource(s,f,id));assert.equal((await fresh.read()).annotations.length,0);assert.equal(await fresh.file(id),undefined);
  db.close();fresh.close();
});
test('Rejects malformed files and manifest references',async()=>{
  assert.equal(await detectBook(new Blob([makePdf()]),'sample.pdf'),'pdf');
  await assert.rejects(detectBook(new Blob(['bad']),'bad.pdf'),/Unsupported/);
  await assert.rejects(detectBook(new Blob([makePdf()]),'sample.epub'),/extension/);
  assert.throws(()=>validateManifest({schemaVersion:0}),/Invalid/);
  const db=await openStore(uid());const baseline=await db.read();
  await assert.rejects(db.change(s=>{s.sources.push({id:'bad'});throw Error('abort');}),/abort/);
  assert.deepEqual((await db.read()).sources,baseline.sources);db.close();
});
