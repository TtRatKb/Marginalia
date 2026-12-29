import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore,now,uid,fingerprint,detectBook,addSource,removeSource,saveProgress,exportBackup,readBackup,mergeBackup,validateManifest} from '../src/store.js';
import {makeEpub,makePdf} from './fixtures.js';
test('Local persistence, independent annotations, categories, complete ZIP restore and atomic duplicate rejection',async()=>{
  const db=await openStore(uid()), blob=new Blob([await makeEpub()]), timestamp=now();
  const id=uid(), source={id,kind:'epub',title:'Garden',filename:'garden.epub',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const anchor={version:1,format:'epub',cfi:'epubcfi(/6/2!/4/2/1:0)'};
  await db.change((s,f)=>{addSource(s,f,source,blob);saveProgress(s,id,anchor,42);s.annotations.push(...['highlight','comment','tab'].map(kind=>({id:uid(),sourceId:id,kind,anchor:kind==='highlight'?{...anchor,href:'first.xhtml',prefix:'First chapter',suffix:'Next paragraph'}:anchor,body:'My thought',...(kind==='tab'?{categoryId:'fiction-favourite'}:{}),createdAt:timestamp,updatedAt:timestamp})));});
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

test('PDF text anchors round-trip while legacy backups keep their original IDs and page anchors',async()=>{
  const db=await openStore(uid()),blob=new Blob([makePdf()]),id=uid(),timestamp=now();
  const source={id,kind:'pdf',title:'PDF',filename:'book.pdf',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const pageAnchor={version:1,format:'pdf',page:2};
  const base={id:uid(),sourceId:id,kind:'pageNote',anchor:pageAnchor,body:'Legacy note',createdAt:timestamp,updatedAt:timestamp};
  await db.change((s,f)=>{addSource(s,f,source,blob);saveProgress(s,id,pageAnchor,100);s.annotations.push(base);});
  const old=await db.read();
  assert.deepEqual(validateManifest({schemaVersion:1,exportedAt:timestamp,...old}),old);
  const legacyZip=new JSZip();legacyZip.file('manifest.json',JSON.stringify({schemaVersion:1,exportedAt:timestamp,...old}));legacyZip.file('books/'+id,await blob.arrayBuffer());
  const oldBackup=await readBackup(await legacyZip.generateAsync({type:'blob'})),legacy=await openStore(uid());
  await legacy.change((s,f)=>mergeBackup(s,f,oldBackup));assert.deepEqual(await legacy.read(),old);legacy.close();
  const textMark={...base,id:uid(),kind:'highlight',body:undefined,textSnippet:'test',anchor:{version:2,format:'pdf',page:1,rects:[{left:.1,top:.2,right:.3,bottom:.4}]}};
  await db.change(s=>s.annotations.push(textMark));
  const state=await db.read(),backup=await readBackup(await exportBackup(db));
  const fresh=await openStore(uid());await fresh.change((s,f)=>mergeBackup(s,f,backup));
  assert.deepEqual((await fresh.read()).annotations,JSON.parse(JSON.stringify(state.annotations)));
  assert.throws(()=>validateManifest({schemaVersion:1,exportedAt:timestamp,...state}),/Invalid/);
  const malformed=structuredClone(state);malformed.annotations[1].anchor.rects[0].right=1.1;
  assert.throws(()=>validateManifest({schemaVersion:2,exportedAt:timestamp,...malformed}),/Invalid/);
  db.close();fresh.close();
});

test('Tab Studio designs, semantic categories and per-book sets survive backups without replacing annotation IDs',async()=>{
  const {tabStyle,categoriesForBook}=await import('../src/tab-studio.js');
  const db=await openStore(uid()),blob=new Blob([makePdf()]),id=uid(),timestamp=now();
  const source={id,kind:'pdf',title:'Studio',filename:'studio.pdf',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp,tabSetId:'set-one'};
  const annotation={id:uid(),sourceId:id,kind:'tab',categoryId:'fiction-favourite',anchor:{version:1,format:'pdf',page:1},createdAt:timestamp,updatedAt:timestamp};
  await db.change((s,f)=>{
    addSource(s,f,source,blob);s.annotations.push(annotation);
    s.tabDesigns=[{id:'design-one',name:'Rose',color:'#cb819a',shape:'flag',opacity:65,createdAt:timestamp}];
    s.tabSets=[{id:'set-one',name:'Romance',categoryIds:['fiction-favourite'],createdAt:timestamp}];
    s.tabCategories[0].designId='design-one';
  });
  const state=await db.read();
  assert.equal(tabStyle(state.tabCategories[0],state.tabDesigns).color,'#cb819a');
  assert.deepEqual(categoriesForBook(state,source).map(c=>c.id),['fiction-favourite']);
  assert.equal(categoriesForBook(state,source,'fiction-theory').length,2);
  const backup=await readBackup(await exportBackup(db)),fresh=await openStore(uid());
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const invalid=structuredClone(state);invalid.tabDesigns[0].shape='invalid';
  assert.throws(()=>validateManifest({schemaVersion:3,exportedAt:timestamp,...invalid}),/Invalid/);
  invalid.tabDesigns[0].shape='flag';invalid.sources[0].tabSetId='missing';
  assert.throws(()=>validateManifest({schemaVersion:3,exportedAt:timestamp,...invalid}),/Invalid/);
  const conflict=await openStore(uid());
  await conflict.change(s=>{s.tabDesigns=[{...state.tabDesigns[0],color:'#000000'}];s.tabSets=[];});
  const baseline=await conflict.read();
  await assert.rejects(conflict.change((s,f)=>mergeBackup(s,f,backup)),/conflict/i);
  assert.deepEqual(await conflict.read(),baseline);
  db.close();fresh.close();conflict.close();
});

test('Reaction annotations coexist with other types and restore without changing anchors or IDs',async()=>{
  const db=await openStore(uid()),blob=new Blob([makePdf()]),id=uid(),timestamp=now();
  const source={id,kind:'pdf',title:'Reactions',filename:'reactions.pdf',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const anchor={version:2,format:'pdf',page:1,rects:[{left:.1,top:.2,right:.3,bottom:.4}]};
  const base={sourceId:id,anchor,textSnippet:'A test reaction',createdAt:timestamp,updatedAt:timestamp};
  await db.change((s,f)=>{addSource(s,f,source,blob);s.annotations.push({...base,id:uid(),kind:'highlight'},{...base,id:uid(),kind:'reaction',emoji:'❤️'},{...base,id:uid(),kind:'reaction',emoji:'😂'});});
  const state=await db.read(),backup=await readBackup(await exportBackup(db)),fresh=await openStore(uid());
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const manifest={schemaVersion:4,exportedAt:timestamp,...state};
  assert.deepEqual(validateManifest(manifest),state);
  assert.throws(()=>validateManifest({...manifest,schemaVersion:3,tabDesigns:[],tabSets:[]}),/Invalid/);
  const invalid=structuredClone(manifest);invalid.annotations[1].emoji='<script>';assert.throws(()=>validateManifest(invalid),/Invalid/);
  invalid.annotations[1].emoji='❤️';invalid.annotations[1].anchor={version:1,format:'pdf',page:1};assert.throws(()=>validateManifest(invalid),/Invalid/);
  invalid.annotations[1].anchor=anchor;invalid.annotations[1].textSnippet='';assert.throws(()=>validateManifest(invalid),/Invalid/);
  db.close();fresh.close();
});

test('Legacy progress and annotations become Read 1, rereads isolate state, and session backups restore atomically',async()=>{
  const {ensureReadingSession,startReread,activeSession,selectReadingSession,setSessionFinished,sessionAnnotations,sessionsFor}=await import('../src/store.js');
  const db=await openStore(uid()),blob=new Blob([makePdf()]),id=uid(),timestamp=now();
  const source={id,kind:'pdf',title:'Rereads',filename:'rereads.pdf',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const page=n=>({version:1,format:'pdf',page:n}),original={id:uid(),sourceId:id,kind:'tab',categoryId:'fiction-favourite',anchor:page(2),body:'Original tab',createdAt:timestamp,updatedAt:timestamp};
  await db.change((s,f)=>{addSource(s,f,source,blob);saveProgress(s,id,page(2),100);s.annotations.push(original);});
  const old=await db.read();
  await db.change(s=>ensureReadingSession(s,id));
  const migrated=await db.read(),first=activeSession(migrated,id);
  assert.deepEqual(first.progress,old.progress[0]);assert.deepEqual(migrated.annotations[0],{...original,sessionId:first.id});
  await db.change(s=>{setSessionFinished(s,id,first.id,true);startReread(s,id);});
  const clean=await db.read(),second=activeSession(clean,id);
  assert.equal(second.number,2);assert.equal(clean.progress.length,0);assert.deepEqual(sessionAnnotations(clean,id),[]);assert.equal(sessionAnnotations(clean,id,true)[0].id,original.id);
  await db.change(s=>{
    saveProgress(s,id,page(1),50,second.id);
    saveProgress(s,id,page(2),100,first.id); // stale reader relocation
    s.annotations.push({...original,id:uid(),sessionId:second.id,body:'Reread tab'});
  });
  const before=await db.read();assert.equal(before.progress[0].location.page,1);
  assert.equal(sessionAnnotations(before,id).length,1);assert.equal(sessionAnnotations(before,id,true).length,2);
  assert.ok(sessionsFor(before,id)[0].completedAt);
  await db.change(s=>selectReadingSession(s,id,first.id));
  const prior=await db.read();assert.equal(prior.progress[0].location.page,2);assert.equal(sessionAnnotations(prior,id,true).length,1);
  await db.change(s=>selectReadingSession(s,id,second.id));
  const expected=await db.read(),backup=await readBackup(await exportBackup(db)),fresh=await openStore(uid());
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),expected);
  const manifest={schemaVersion:5,exportedAt:timestamp,...expected};
  assert.deepEqual(validateManifest(manifest),expected);
  const invalid=structuredClone(manifest);invalid.annotations[0].sessionId='unknown';assert.throws(()=>validateManifest(invalid),/Invalid/);
  const invalidProgress=structuredClone(manifest);invalidProgress.progress[0].location=page(2);assert.throws(()=>validateManifest(invalidProgress),/Invalid/);
  const invalidSession=structuredClone(manifest);invalidSession.readingSessions[1].number=1;assert.throws(()=>validateManifest(invalidSession),/Invalid/);
  await fresh.change((s,f)=>removeSource(s,f,id));assert.equal((await fresh.read()).readingSessions.length,0);
  db.close();fresh.close();
});

test('Reading Memories scopes reads, recognises favourite tabs, and round-trips explicit favourites',async()=>{
  const {memoriesFor,isFavourite,toggleFavourite}=await import('../src/memories.js');
  const {ensureReadingSession,startReread}=await import('../src/store.js');
  const db=await openStore(uid()),blob=new Blob([makePdf()]),id=uid(),timestamp=now(),anchor={version:1,format:'pdf',page:1};
  const source={id,kind:'pdf',title:'Memories',filename:'memories.pdf',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const old={id:uid(),sourceId:id,kind:'tab',categoryId:'fiction-favourite',anchor,body:'Favourite moment',createdAt:timestamp,updatedAt:timestamp};
  const note={id:uid(),sourceId:id,kind:'pageNote',anchor,body:'Personal thought',createdAt:timestamp,updatedAt:timestamp};
  await db.change((s,f)=>{addSource(s,f,source,blob);s.annotations.push(old,note);});
  let state=await db.read();assert.equal(memoriesFor(state,id).counts.favourites,1);
  assert.equal(isFavourite(old),true);
  await db.change(s=>{toggleFavourite(s,old.id,timestamp);toggleFavourite(s,note.id,timestamp);ensureReadingSession(s,id);startReread(s,id);});
  state=await db.read();const first=state.readingSessions[0];
  assert.equal(memoriesFor(state,id).counts.all,0);
  assert.deepEqual(memoriesFor(state,id,first.id,'favourites').items.map(a=>a.id),[note.id]);
  assert.equal(memoriesFor(state,id,first.id,'notes').counts.notes,2);
  assert.equal(memoriesFor(state,id,'unknown'),null);
  const backup=await readBackup(await exportBackup(db)),fresh=await openStore(uid());
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const invalid={schemaVersion:6,exportedAt:timestamp,...structuredClone(state)};invalid.annotations[0].favourite='yes';
  assert.throws(()=>validateManifest(invalid),/Invalid/);
  const oldSchema={schemaVersion:5,exportedAt:timestamp,...state};assert.throws(()=>validateManifest(oldSchema),/Invalid/);
  db.close();fresh.close();
});

test('Theory Tracker keeps evidence linked to the same read, protects references and restores without copying annotations',async()=>{
  const {ensureReadingSession,startReread}=await import('../src/store.js');
  const {saveTheory,removeTheory,removeAnnotation,theoriesFor}=await import('../src/theories.js');
  const db=await openStore(uid()),blob=new Blob([makePdf()]),id=uid(),timestamp=now(),anchor={version:1,format:'pdf',page:1};
  const source={id,kind:'pdf',title:'Mystery',filename:'mystery.pdf',fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
  const annotation={id:uid(),sourceId:id,kind:'pageNote',anchor,body:'A clue',createdAt:timestamp,updatedAt:timestamp};
  let theoryId=uid(),read1,read2;
  await db.change((s,f)=>{
    addSource(s,f,source,blob);read1=ensureReadingSession(s,id).id;s.annotations.push({...annotation,sessionId:read1});
    saveTheory(s,{id:theoryId,sourceId:id,sessionId:read1,title:'Hidden key',claim:'The key is hidden nearby.',status:'open',resolution:'',evidence:[{annotationId:annotation.id,stance:'supports',note:'The door was locked.'}]},timestamp);
    read2=startReread(s,id).id;
  });
  const first=await db.read();
  assert.equal(theoriesFor(first,id,read2).length,0);
  assert.equal(theoriesFor(first,id,read1).length,1);
  await assert.rejects(db.change(s=>removeAnnotation(s,annotation.id)),/linked to a theory/);
  assert.deepEqual(await db.read(),first);
  await assert.rejects(db.change(s=>saveTheory(s,{...first.theories[0],id:uid(),sessionId:read2},timestamp)),/valid evidence/);
  await db.change(s=>saveTheory(s,{...s.theories[0],status:'confirmed',resolution:'The key was under the mat.'},timestamp));
  const state=await db.read();assert.equal(state.theories[0].resolvedAt,timestamp);assert.equal(state.annotations.length,1);
  const backup=await readBackup(await exportBackup(db)),fresh=await openStore(uid());
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const invalid={schemaVersion:7,exportedAt:timestamp,...structuredClone(state)};invalid.theories[0].evidence[0].annotationId='unknown';
  assert.throws(()=>validateManifest(invalid),/Invalid/);
  const wrongRead={schemaVersion:7,exportedAt:timestamp,...structuredClone(state)};wrongRead.theories[0].sessionId=read2;
  assert.throws(()=>validateManifest(wrongRead),/Invalid/);
  await fresh.change(s=>removeTheory(s,theoryId));assert.equal((await fresh.read()).annotations.length,1);
  await fresh.change(s=>removeAnnotation(s,annotation.id));assert.equal((await fresh.read()).annotations.length,0);
  await db.change((s,f)=>removeSource(s,f,id));assert.equal((await db.read()).theories.length,0);
  db.close();fresh.close();
});
