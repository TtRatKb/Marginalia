import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore,now,uid,fingerprint,detectBook,MAX_BOOK,addSource,removeSource,saveProgress,exportBackup,readBackup,mergeBackup,validateManifest} from '../src/store.js';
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
  const {documentDraft,saveDocument}=await import('../src/documents.js');
  const draft=documentDraft();draft.title='Independent reflection';draft.blocks[0].text='A thought';
  await db.change(s=>saveDocument(s,draft,null,timestamp));
  const combined=await readBackup(await exportBackup(db)),combinedDb=await openStore(uid());
  await combinedDb.change((s,f)=>mergeBackup(s,f,combined));assert.deepEqual(await combinedDb.read(),await db.read());combinedDb.close();
  await fresh.change(s=>removeTheory(s,theoryId));assert.equal((await fresh.read()).annotations.length,1);
  await fresh.change(s=>removeAnnotation(s,annotation.id));assert.equal((await fresh.read()).annotations.length,0);
  await db.change((s,f)=>removeSource(s,f,id));assert.equal((await db.read()).theories.length,0);assert.equal((await db.read()).documents.length,1);
  db.close();fresh.close();
});

test('Second Brain documents preserve stable blocks, history, text search, and schema 8 backup compatibility',async()=>{
  const {documentDraft,makeBlock,saveDocument,restoreDocumentRevision,deleteDocument,findDocuments}=await import('../src/documents.js');
  const db=await openStore(uid()),fresh=await openStore(uid());
  const draft=documentDraft();draft.title='My teaching notes';draft.blocks[0].text='Original insight';
  const check=makeBlock('check');check.text='Try warmup';check.checked=true;draft.blocks.push(check);
  const a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z',c='2026-01-03T10:00:00Z';
  await db.change(s=>saveDocument(s,draft,null,a));
  const first=(await db.read()).documents[0];assert.equal(first.revisions.length,0);
  draft.blocks.reverse();draft.blocks[1].text='Updated insight';
  await db.change(s=>saveDocument(s,draft,a,b));let state=await db.read();
  assert.equal(state.documents[0].blocks[0].id,check.id);assert.equal(state.documents[0].revisions[0].blocks[0].text,'Original insight');
  assert.equal(findDocuments(state,'teaching updated').length,1);assert.equal(findDocuments(state,'original').length,0);
  await assert.rejects(db.change(s=>saveDocument(s,draft,a,c)),/changed/);
  const historical=state.documents[0].revisions[0].id;
  await db.change(s=>restoreDocumentRevision(s,draft.id,historical,b,c));state=await db.read();
  assert.equal(state.documents[0].blocks[0].text,'Original insight');assert.equal(state.documents[0].revisions.length,2);
  await db.change(s=>saveDocument(s,documentDraft(state.documents[0]),c,c));assert.deepEqual(await db.read(),state);
  const backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/Document ID conflict/);assert.deepEqual(await fresh.read(),state);
  const corrupted={...structuredClone(state),schemaVersion:8,exportedAt:c};corrupted.documents[0].blocks.push({...corrupted.documents[0].blocks[0]});
  assert.throws(()=>validateManifest(corrupted),/Invalid/);
  assert.throws(()=>validateManifest({...state,schemaVersion:7,exportedAt:c}),/Invalid/);
  await fresh.change(s=>deleteDocument(s,draft.id,c));assert.deepEqual((await fresh.read()).documents,[]);
  db.close();fresh.close();
});

test('Thoughts preserve canonical embedded content, revisions, source references and v9 backups',async()=>{
  const {saveThought,deleteThought,restoreThoughtRevision}=await import('../src/thoughts.js');
  const {documentDraft,makeBlock,saveDocument,findDocuments}=await import('../src/documents.js');
  const {removeAnnotation}=await import('../src/theories.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),blob=new Blob([makePdf()]),sourceId=uid(),annotationId=uid(),thoughtId=uid();
  const a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z',c='2026-01-03T10:00:00Z';
  const book={id:sourceId,kind:'pdf',title:'Book',filename:'book.pdf',fileFingerprint:await fingerprint(blob),createdAt:a,updatedAt:a};
  const thought={id:thoughtId,title:'Insight',body:'Original wording',sources:[{sourceId,annotationId}]};
  const doc=documentDraft();doc.title='Study';doc.blocks=[makeBlock('thought',thoughtId)];
  await db.change((s,f)=>{addSource(s,f,book,blob);s.annotations.push({id:annotationId,sourceId,kind:'pageNote',anchor:{version:1,format:'pdf',page:1},body:'Source note',createdAt:a,updatedAt:a});saveThought(s,thought,null,a);saveDocument(s,doc,null,a);});
  await db.change(s=>saveThought(s,{...thought,body:'Revised wording'},a,b));
  let state=await db.read();assert.equal(findDocuments(state,'revised').length,1);assert.equal(findDocuments(state,'original').length,0);
  assert.equal(state.documents[0].blocks[0].thoughtId,thoughtId);assert.equal(state.documents[0].blocks[0].text,undefined);
  await assert.rejects(db.change(s=>removeAnnotation(s,annotationId)),/linked to a thought/);
  await assert.rejects(db.change((s,f)=>removeSource(s,f,sourceId)),/linked to a thought/);
  await assert.rejects(db.change(s=>deleteThought(s,thoughtId,b)),/referenced/);
  await db.change(s=>restoreThoughtRevision(s,thoughtId,state.thoughts[0].revisions[0].id,b,c));
  state=await db.read();assert.equal(state.thoughts[0].body,'Original wording');assert.equal(state.thoughts[0].revisions.length,2);
  const backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const invalid={schemaVersion:9,exportedAt:a,...structuredClone(state)};invalid.documents[0].blocks[0].thoughtId='unknown';assert.throws(()=>validateManifest(invalid),/Invalid/);
  const wrongSource={schemaVersion:9,exportedAt:a,...structuredClone(state)};wrongSource.thoughts[0].sources[0].annotationId='unknown';assert.throws(()=>validateManifest(wrongSource),/Invalid/);
  await db.change(s=>saveDocument(s,{...doc,blocks:[]},a,b));await assert.rejects(db.change(s=>deleteThought(s,thoughtId,c)),/history/);
  await db.change(s=>saveThought(s,{...thought,sources:[]},c,b));await db.change((s,f)=>removeSource(s,f,sourceId));assert.equal((await db.read()).thoughts.length,1);
  db.close();fresh.close();
});

test('Topics, typed connections and derived backlinks preserve IDs, reject invalid relations and round-trip v10',async()=>{
  const {saveTopic,deleteTopic,addConnection,removeConnection,connectionsFor}=await import('../src/connections.js');
  const {saveThought,deleteThought}=await import('../src/thoughts.js');
  const {documentDraft,makeBlock,saveDocument,deleteDocument}=await import('../src/documents.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z';
  const thought={id:uid(),title:'Observation',body:'A concept',sources:[]},doc=documentDraft(),topic={id:uid(),title:'Learning',description:'Teaching ideas'};
  doc.title='Notebook';doc.blocks=[makeBlock('thought',thought.id)];
  const t={kind:'thought',id:thought.id},d={kind:'document',id:doc.id},p={kind:'topic',id:topic.id};
  let related,membership;
  await db.change(s=>{saveThought(s,thought,null,a);saveDocument(s,doc,null,a);saveTopic(s,topic,null,a);related=addConnection(s,{from:t,to:d,type:'related',note:'Same idea'},a);membership=addConnection(s,{from:d,to:p,type:'belongs-to',note:''},a);});
  let state=await db.read();
  assert.equal(connectionsFor(state,d).incoming[0].id,related.id);assert.equal(connectionsFor(state,p).incoming[0].id,membership.id);
  assert.deepEqual(connectionsFor(state,t).embedded,[d]);assert.deepEqual(connectionsFor(state,d).embedded,[t]);
  await assert.rejects(db.change(s=>addConnection(s,{from:d,to:t,type:'related',note:''},b)),/already exists/);
  await assert.rejects(db.change(s=>addConnection(s,{from:t,to:t,type:'supports',note:''},b)),/different items/);
  await assert.rejects(db.change(s=>addConnection(s,{from:p,to:d,type:'belongs-to',note:''},b)),/valid connection/);
  await assert.rejects(db.change(s=>saveTopic(s,{id:uid(),title:' learning ',description:''},null,b)),/already exists/);
  await assert.rejects(db.change(s=>deleteTopic(s,topic.id,a)),/connections/);
  await assert.rejects(db.change(s=>deleteDocument(s,doc.id,a)),/connections/);
  await db.change(s=>saveTopic(s,{...topic,title:'Learning science'},a,b));
  state=await db.read();assert.equal(state.connections.find(c=>c.id===membership.id).to.id,topic.id);
  const backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/Topic conflict/);assert.deepEqual(await fresh.read(),state);
  const invalid={schemaVersion:10,exportedAt:a,...structuredClone(state)};invalid.connections[0].to.id='missing';assert.throws(()=>validateManifest(invalid),/Invalid/);
  const duplicate={schemaVersion:10,exportedAt:a,...structuredClone(state)};duplicate.connections.push({...duplicate.connections[0],id:uid()});assert.throws(()=>validateManifest(duplicate),/Invalid/);
  await db.change(s=>{removeConnection(s,membership.id);removeConnection(s,related.id);deleteTopic(s,topic.id,b);deleteDocument(s,doc.id,a);deleteThought(s,thought.id,a);});
  assert.equal((await db.read()).topics.length,0);assert.equal((await db.read()).connections.length,0);
  db.close();fresh.close();
});

test('Organization supports nested folders, multiple spaces and tags, stable assignments and safe v11 backup',async()=>{
  const {saveGroup,deleteGroup,setEntityGroups,groupsFor,matchesGroup}=await import('../src/organization.js');
  const {saveThought,deleteThought}=await import('../src/thoughts.js');
  const {documentDraft,saveDocument}=await import('../src/documents.js');
  const {saveTopic}=await import('../src/connections.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z';
  const parent={id:uid(),kind:'folder',title:'Work'},child={id:uid(),kind:'folder',title:'Maths',parentId:parent.id},spaceA={id:uid(),kind:'space',title:'Teaching'},spaceB={id:uid(),kind:'space',title:'Personal Growth'},tag={id:uid(),kind:'tag',title:'Insight'},collection={id:uid(),kind:'collection',title:'Resources'};
  const doc=documentDraft();doc.title='Study';const t={id:uid(),title:'Observation',body:'Thought',sources:[]},topic={id:uid(),title:'Learning',description:''};
  const d={kind:'document',id:doc.id},te={kind:'thought',id:t.id},tp={kind:'topic',id:topic.id};
  await db.change(s=>{saveDocument(s,doc,null,a);saveThought(s,t,null,a);saveTopic(s,topic,null,a);for(const g of [parent,child,spaceA,spaceB,tag,collection])saveGroup(s,g,null,a);
    setEntityGroups(s,d,[child.id,spaceA.id,spaceB.id,tag.id,collection.id],[],a);setEntityGroups(s,te,[spaceA.id],[],a);setEntityGroups(s,tp,[spaceA.id],[],a);});
  let state=await db.read();assert.equal(matchesGroup(state,d,parent.id),true);assert.equal(matchesGroup(state,d,spaceB.id),true);assert.equal(matchesGroup(state,te,spaceB.id),false);assert.equal(state.documents.length,1);assert.equal(state.thoughts.length,1);
  const old=groupsFor(state,d);const stable=state.memberships.find(m=>m.groupId===spaceA.id&&m.entity.id===doc.id).id;
  await assert.rejects(db.change(s=>saveGroup(s,{...parent,parentId:child.id},a,b)),/cycles/);
  await assert.rejects(db.change(s=>setEntityGroups(s,d,[parent.id,child.id],old,b)),/at most one folder/);
  await assert.rejects(db.change(s=>deleteGroup(s,parent.id,a)),/child folders/);
  await db.change(s=>setEntityGroups(s,d,[parent.id,spaceA.id,spaceB.id,tag.id],old,b));
  state=await db.read();assert.equal(state.memberships.find(m=>m.groupId===spaceA.id&&m.entity.id===doc.id).id,stable);
  const backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/Organization conflict/);assert.deepEqual(await fresh.read(),state);
  const invalid={schemaVersion:11,exportedAt:a,...structuredClone(state)};invalid.memberships[0].entity.id='unknown';assert.throws(()=>validateManifest(invalid),/Invalid/);
  const badFolder={schemaVersion:11,exportedAt:a,...structuredClone(state)};badFolder.groups.find(g=>g.id===parent.id).parentId=child.id;assert.throws(()=>validateManifest(badFolder),/Invalid/);
  await db.change(s=>{deleteGroup(s,spaceB.id,a);deleteThought(s,t.id,a);});state=await db.read();assert.equal(state.documents.length,1);assert.equal(state.memberships.some(m=>m.groupId===spaceB.id||m.entity.id===t.id),false);
  db.close();fresh.close();
});

test('Global search respects earlier reads and deterministic rules apply, suggest, undo and restore safely',async()=>{
  const {searchLocal}=await import('../src/search.js');
  const {saveRule,runAutomaticRules,ruleSuggestions,applyRuleSuggestion,undoRuleAction}=await import('../src/organization-rules.js');
  const {saveGroup,setEntityGroups,groupsFor,deleteGroup}=await import('../src/organization.js');
  const {saveThought}=await import('../src/thoughts.js');
  const {documentDraft,makeBlock,saveDocument}=await import('../src/documents.js');
  const {ensureReadingSession,startReread}=await import('../src/store.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z';
  const blob=new Blob([makePdf()]),sourceId=uid(),annotationId=uid(),book={id:sourceId,kind:'pdf',title:'Learning book',author:'A Teacher',filename:'learning.pdf',fileFingerprint:await fingerprint(blob),createdAt:a,updatedAt:a};
  const thought={id:uid(),title:'Teaching insight',body:'Practice retrieval daily',sources:[{sourceId,annotationId}]},doc=documentDraft();doc.title='Study plan';doc.blocks=[makeBlock('thought',thought.id)];
  const tag={id:uid(),kind:'tag',title:'Study'},space={id:uid(),kind:'space',title:'Teaching'},collection={id:uid(),kind:'collection',title:'Ideas'},f1={id:uid(),kind:'folder',title:'One'},f2={id:uid(),kind:'folder',title:'Two'};
  const d={kind:'document',id:doc.id},t={kind:'thought',id:thought.id};
  const rule=(name,groupId,entityKind,field,match,term,mode)=>({id:uid(),name,groupId,entityKind,field,match,term,mode,enabled:true});
  const auto=rule('Study title',space.id,'document','title','exact','Study plan','auto'),suggest=rule('Retrieval',collection.id,'thought','text','contains','retrieval','suggest'),folder1=rule('Folder one',f1.id,'thought','title','exact',thought.title,'auto'),folder2=rule('Folder two',f2.id,'thought','title','exact',thought.title,'auto');
  await db.change((s,f)=>{addSource(s,f,book,blob);const read=ensureReadingSession(s,sourceId);s.annotations.push({id:annotationId,sourceId,sessionId:read.id,kind:'pageNote',anchor:{version:1,format:'pdf',page:1},body:'Hidden earlier note',createdAt:a,updatedAt:a});startReread(s,sourceId);
    saveThought(s,thought,null,a);saveDocument(s,doc,null,a);for(const g of [tag,space,collection,f1,f2])saveGroup(s,g,null,a);
    setEntityGroups(s,d,[tag.id],[],a);for(const r of [auto,suggest,folder1,folder2])saveRule(s,r,null,a);assert.equal(runAutomaticRules(s,undefined,a),1);});
  let state=await db.read();assert.deepEqual(new Set(groupsFor(state,d)),new Set([tag.id,space.id]));assert.equal(searchLocal(state,'retrieval').filter(x=>x.kind==='document').length,1);assert.equal(searchLocal(state,'study',{kind:'document'}).length,1);
  assert.equal(searchLocal(state,'hidden earlier').length,0);assert.equal(searchLocal(state,'hidden earlier',{includeEarlier:true})[0].id,annotationId);
  assert.equal(ruleSuggestions(state).filter(p=>p.ambiguous).length,2);
  await db.change(s=>{assert.equal(applyRuleSuggestion(s,suggest.id,t,b),true);assert.equal(applyRuleSuggestion(s,folder1.id,t,b),true);});
  state=await db.read();const action=state.ruleActions.find(a=>a.ruleId===auto.id);
  await db.change(s=>{undoRuleAction(s,action.id,b);assert.equal(runAutomaticRules(s,undefined,b),0);});
  state=await db.read();assert.deepEqual(groupsFor(state,d),[tag.id]);assert.equal(state.ruleActions.find(a=>a.id===action.id).undoneAt,b);assert.equal(state.documents[0].blocks[0].thoughtId,thought.id);
  const backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const invalid={schemaVersion:12,exportedAt:a,...structuredClone(state)};invalid.rules[0].groupId='missing';assert.throws(()=>validateManifest(invalid),/Invalid/);
  await assert.rejects(db.change(s=>saveRule(s,{...auto,id:uid(),match:'contains'},null,b)),/exact matches/);
  await db.change(s=>deleteGroup(s,space.id,a));state=await db.read();assert.equal(state.rules.some(r=>r.groupId===space.id),false);assert.equal(state.ruleActions.some(r=>r.groupId===space.id),false);assert.equal(state.documents.length,1);
  db.close();fresh.close();
});

test('Attachment references, metadata, original bytes and schema 13 are preserved; deletion and invalid restore are atomic',async()=>{
  const {detectAttachment,attachmentKey,addAttachment,updateAttachment,removeAttachment}=await import('../src/attachments.js');
  const {documentDraft,makeBlock,saveDocument,deleteDocument}=await import('../src/documents.js');
  const {saveThought,deleteThought}=await import('../src/thoughts.js');
  const {searchLocal}=await import('../src/search.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z';
  const blob=new Blob([makePdf()],{type:'application/pdf'}),id=uid();
  assert.equal(await detectAttachment(blob,'notes.pdf'),'pdf');
  await assert.rejects(detectAttachment(blob,'notes.png'),/mismatched/);
  await assert.rejects(detectAttachment(new Blob(['<svg/>']),'notes.svg'),/Unsupported/);
  const item={id,kind:'pdf',title:'Handwritten notes',description:'Original scan',filename:'notes.pdf',size:blob.size,fileFingerprint:await fingerprint(blob),createdAt:a,updatedAt:a};
  const draft=documentDraft();draft.title='Study plan';draft.blocks=[makeBlock('attachment',id)];
  const thought={id:uid(),title:'My insight',body:'Remember this',sources:[],attachmentIds:[id]};
  await db.change((s,f)=>{addAttachment(s,f,item,blob);saveDocument(s,draft,null,a);saveThought(s,thought,null,a);});
  await assert.rejects(db.change((s,f)=>addAttachment(s,f,{...item,id:uid()},blob)),/already saved/);
  await db.change(s=>{updateAttachment(s,id,a,{title:'Handwritten notes',description:'Unique diagram'},b);saveDocument(s,{...draft,blocks:[makeBlock()]},a,b);});
  await assert.rejects(db.change((s,f)=>removeAttachment(s,f,id,b)),/referenced/);
  await db.change(s=>deleteThought(s,thought.id,a));
  await assert.rejects(db.change((s,f)=>removeAttachment(s,f,id,b)),/history/);
  await db.change(s=>saveThought(s,thought,null,a));
  const state=await db.read();
  assert.equal(searchLocal(state,'unique diagram',{kind:'attachment'})[0].id,id);
  assert.equal(searchLocal(state,'unique diagram',{kind:'thought'})[0].id,thought.id);
  const zipBlob=await exportBackup(db),backup=await readBackup(zipBlob);
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  assert.equal(await fingerprint(await fresh.file(attachmentKey(id))),item.fileFingerprint);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/Attachment conflict/);assert.deepEqual(await fresh.read(),state);
  const bad={schemaVersion:13,exportedAt:a,...structuredClone(state)};bad.thoughts[0].attachmentIds=['missing'];assert.throws(()=>validateManifest(bad),/Invalid/);
  const zip=await JSZip.loadAsync(await zipBlob.arrayBuffer());zip.file('attachments/'+id,'damaged');await assert.rejects(readBackup(await zip.generateAsync({type:'blob'})),/integrity/);
  await db.change((s,f)=>{deleteThought(s,thought.id,a);deleteDocument(s,draft.id,b);removeAttachment(s,f,id,b);});
  assert.equal(await db.file(attachmentKey(id)),undefined);db.close();fresh.close();
});

test('PDF freehand anchors validate and round-trip with existing text, page notes and attachment metadata',async()=>{
  const {validPdfInkAnchor}=await import('../src/pdf-geometry.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00Z',id=uid(),blob=new Blob([makePdf()]);
  const source={id,kind:'pdf',title:'Ink',filename:'ink.pdf',fileFingerprint:await fingerprint(blob),createdAt:a,updatedAt:a};
  const ink={version:3,format:'pdf',page:1,width:.018,points:[{x:.1,y:.3},{x:.2,y:.32},{x:.5,y:.3}]};
  assert.equal(validPdfInkAnchor(ink),true);assert.equal(validPdfInkAnchor({...ink,points:[{x:1.1,y:.3},{x:.2,y:.4}]}),false);assert.equal(validPdfInkAnchor({...ink,points:[ink.points[0],ink.points[0]]}),false);
  await db.change((s,f)=>{addSource(s,f,source,blob);s.annotations.push({id:uid(),sourceId:id,kind:'highlight',anchor:ink,body:'My hand-drawn note',createdAt:a,updatedAt:a},{id:uid(),sourceId:id,kind:'highlight',anchor:{version:2,format:'pdf',page:1,rects:[{left:.1,right:.2,top:.1,bottom:.2}]},textSnippet:'Original text',createdAt:a,updatedAt:a},{id:uid(),sourceId:id,kind:'pageNote',anchor:{version:1,format:'pdf',page:2},body:'Page note',createdAt:a,updatedAt:a});});
  const state=await db.read(),backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  const old={schemaVersion:13,exportedAt:a,...structuredClone(state),attachments:[]};assert.throws(()=>validateManifest(old),/Invalid/);
  const bad={...old,schemaVersion:14};bad.annotations[0].anchor.points[0].x=-1;assert.throws(()=>validateManifest(bad),/Invalid/);
  await db.change(s=>{s.attachments=[];});const withAttachments=await readBackup(await exportBackup(db));assert.deepEqual(withAttachments.data.attachments,[]);
  db.close();fresh.close();
});

test('Garden is a derived filtered view with voluntary rediscovery and no mutation',async()=>{
  const {gardenItems,nextRediscovery}=await import('../src/garden.js');
  const {saveThought}=await import('../src/thoughts.js');const {documentDraft,saveDocument}=await import('../src/documents.js');const {saveTopic}=await import('../src/connections.js');const {saveGroup,setEntityGroups}=await import('../src/organization.js');
  const db=await openStore(uid()),a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z',thought={id:uid(),title:'Remember this',body:'Practice retrieval daily',sources:[]},doc=documentDraft(),topic={id:uid(),title:'Learning',description:'Recall'},group={id:uid(),kind:'space',title:'Teaching'};
  doc.title='Study plan';await db.change(s=>{saveThought(s,thought,null,a);saveDocument(s,doc,null,b);saveTopic(s,topic,null,b);saveGroup(s,group,null,a);setEntityGroups(s,{kind:'thought',id:thought.id},[group.id],[],a);});
  const state=await db.read(),before=structuredClone(state),all=gardenItems(state);
  assert.equal(all.length,3);assert.equal(gardenItems(state,{query:'retrieval',group:group.id})[0].id,thought.id);assert.equal(gardenItems(state,{kind:'document'})[0].id,doc.id);assert.equal(gardenItems(state,{sort:'oldest'})[0].id,thought.id);
  const seen=new Set();assert.equal(new Set([nextRediscovery(all,seen,()=>0).key,nextRediscovery(all,seen,()=>0).key,nextRediscovery(all,seen,()=>0).key]).size,3);
  assert.deepEqual(state,before);db.close();
});

test('Idea lifecycle is opt-in, keeps original IDs and histories, supports reflection edits and safe schema 15 backup',async()=>{
  const {saveIdeaLifecycle,lifecycleOf,ideaStatus,deleteIdeaReflection,clearIdeaLifecycle}=await import('../src/idea-lifecycle.js');
  const {saveThought,deleteThought}=await import('../src/thoughts.js');
  const {gardenItems}=await import('../src/garden.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00Z',b='2026-01-02T10:00:00Z',c='2026-01-03T10:00:00Z',d='2026-01-04T10:00:00Z';
  const t={id:uid(),title:'Use retrieval',body:'Original thought',sources:[]},entity={kind:'thought',id:t.id};
  await db.change(s=>saveThought(s,t,null,a));const original=await db.read();
  assert.equal(ideaStatus(original,entity),'captured');assert.equal(original.ideaLifecycles,undefined);
  await db.change(s=>saveIdeaLifecycle(s,entity,null,{status:'captured'},a));assert.deepEqual(await db.read(),original);
  await db.change(s=>saveIdeaLifecycle(s,entity,null,{status:'want-to-try',text:'Try it in class'},b));
  let state=await db.read(),r=lifecycleOf(state,entity),reflectionId=r.reflections[0].id;
  await db.change(s=>saveIdeaLifecycle(s,entity,b,{status:'trying',text:'Tried it in class',reflectionId},c));
  await assert.rejects(db.change(s=>saveIdeaLifecycle(s,entity,b,{status:'worked'},d)),/changed/);
  await db.change(s=>saveIdeaLifecycle(s,entity,c,{status:'worked',text:'Students recalled it'},d));
  state=await db.read();r=lifecycleOf(state,entity);
  assert.deepEqual(state.thoughts,original.thoughts);assert.equal(r.reflections.length,2);assert.equal(r.reflections[0].id,reflectionId);assert.equal(r.reflections[0].createdAt,b);
  assert.equal(r.reflections[0].updatedAt,c);assert.equal(gardenItems(state,{status:'worked',query:'students recalled'})[0].id,t.id);
  assert.equal(gardenItems(state,{status:'captured'}).length,0);
  await assert.rejects(db.change(s=>deleteThought(s,t.id,a)),/saved status or reflections/);
  const zip=await exportBackup(db),backup=await readBackup(zip);
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/Lifecycle conflict/i);assert.deepEqual(await fresh.read(),state);
  const manifest={schemaVersion:15,exportedAt:a,...structuredClone(state)};manifest.ideaLifecycles[0].entity.id='missing';assert.throws(()=>validateManifest(manifest),/Invalid/);
  const bad={schemaVersion:14,exportedAt:a,...structuredClone(state)};assert.throws(()=>validateManifest(bad),/Invalid/);
  await db.change(s=>deleteIdeaReflection(s,entity,d,reflectionId,'2026-01-05T10:00:00Z'));state=await db.read();assert.equal(lifecycleOf(state,entity).reflections.length,1);
  await db.change(s=>clearIdeaLifecycle(s,entity,lifecycleOf(s,entity).updatedAt));assert.equal(ideaStatus(await db.read(),entity),'captured');await db.change(s=>deleteThought(s,t.id,a));
  assert.equal((await db.read()).thoughts.length,0);db.close();fresh.close();
});

test('Active recall is opt-in, preserves original ideas and schedules, guards deletion and restores schema 16',async()=>{
  const {saveRecallCard,reviewRecallCard,pauseRecallCard,deleteRecallCard,recallCardsOf,recallInterval,isRecallDue}=await import('../src/recall.js');
  const {saveThought,deleteThought}=await import('../src/thoughts.js');
  const {saveIdeaLifecycle}=await import('../src/idea-lifecycle.js');
  const db=await openStore(uid()),fresh=await openStore(uid()),a='2026-01-01T10:00:00.000Z',b='2026-01-01T10:10:00.000Z',c='2026-01-02T10:10:00.000Z';
  const t={id:uid(),title:'Retrieval',body:'Original thought',sources:[]},entity={kind:'thought',id:t.id},id=uid();
  await db.change(s=>saveThought(s,t,null,a));const original=await db.read();
  assert.equal(original.recallCards,undefined);assert.equal(recallCardsOf(original).length,0);
  await db.change(s=>saveRecallCard(s,{id,entity,question:'What is retrieval?',answer:'Remember without prompts'},null,a));
  let card=(await db.read()).recallCards[0];assert.equal(isRecallDue(card,a),true);
  await db.change(s=>reviewRecallCard(s,id,1,'again',a));
  card=(await db.read()).recallCards[0];assert.equal(card.dueAt,b);assert.equal(card.intervalMinutes,10);assert.equal(isRecallDue(card,a),false);
  await assert.rejects(db.change(s=>reviewRecallCard(s,id,2,'good',a)),/not due/);
  await assert.rejects(db.change(s=>reviewRecallCard(s,id,1,'good',b)),/changed/);
  await db.change(s=>reviewRecallCard(s,id,2,'good',b));
  await db.change(s=>pauseRecallCard(s,id,3,true,b));card=(await db.read()).recallCards[0];
  assert.equal(card.dueAt,c);assert.equal(isRecallDue(card,c),false);
  await db.change(s=>pauseRecallCard(s,id,4,false,b));
  await db.change(s=>saveRecallCard(s,{id,entity,question:'Define retrieval',answer:'Recall from memory'},5,b));
  card=(await db.read()).recallCards[0];assert.equal(card.id,id);assert.equal(card.dueAt,c);assert.equal(card.reviews.length,2);
  assert.equal(recallCardsOf(await db.read(),{entity,query:'define memory',now:c,dueOnly:true}).length,1);
  await db.change(s=>reviewRecallCard(s,id,6,'easy',c));card=(await db.read()).recallCards[0];assert.equal(card.intervalMinutes,4320);
  assert.equal(recallInterval(0,'hard'),360);assert.equal(recallInterval(365*1440,'easy'),365*1440);
  assert.deepEqual((await db.read()).thoughts,original.thoughts);
  await assert.rejects(db.change(s=>deleteThought(s,t.id,a)),/learning cards/);
  await db.change(s=>saveIdeaLifecycle(s,entity,null,{status:'want-to-try',text:'Try it'},a));
  const state=await db.read(),backup=await readBackup(await exportBackup(db));
  await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),state);
  await assert.rejects(fresh.change((s,f)=>mergeBackup(s,f,backup)),/Recall card conflict/i);assert.deepEqual(await fresh.read(),state);
  const manifest={schemaVersion:16,exportedAt:a,...structuredClone(state)};manifest.recallCards[0].entity.id='missing';assert.throws(()=>validateManifest(manifest),/Invalid/);
  assert.throws(()=>validateManifest({schemaVersion:15,exportedAt:a,...state}),/Invalid/);
  await db.change(s=>deleteRecallCard(s,id,7));assert.equal((await db.read()).recallCards.length,0);assert.deepEqual((await db.read()).thoughts,original.thoughts);
  db.close();fresh.close();
});

test('EPUB import distinguishes empty files from oversized books and accepts valid local EPUB data',async()=>{
  await assert.rejects(detectBook(new Blob([]),'empty.epub'),/0 bytes.*download/i);
  await assert.rejects(detectBook({size:MAX_BOOK+1024*1024},'large.epub'),/251.0 MB.*250 MB/);
  const local=new Blob([await makeEpub()],{type:'application/epub+zip'});
  assert.equal(await detectBook(local,'local.epub'),'epub');
  // Exercise the new size gate without allocating hundreds of MB.
  const large={size:120*1024*1024,slice:local.slice.bind(local),arrayBuffer:local.arrayBuffer.bind(local)};
  assert.equal(await detectBook(large,'large.epub'),'epub');
});

test('Book ZIP import extracts original EPUB/PDF files, ignores Mac metadata, and supports zipped EPUB packages',async()=>{
  const {expandBookFile}=await import('../src/book-import.js');
  const epub=await makeEpub(),pdf=makePdf(),zip=new JSZip();
  zip.file('Books/garden.epub',epub);zip.file('Books/sample.pdf',pdf);zip.file('__MACOSX/._garden.epub','bad');
  const collect=async file=>{const out=[];for await(const item of expandBookFile(file))out.push(item);return out;};
  const items=await collect(new File([await zip.generateAsync({type:'uint8array'})],'books.zip'));
  assert.deepEqual(items.map(i=>i.file.name),['garden.epub','sample.pdf']);
  assert.deepEqual(new Uint8Array(await items[0].file.arrayBuffer()),epub);
  assert.deepEqual(new Uint8Array(await items[1].file.arrayBuffer()),pdf);
  const wrapped=await collect(new File([epub],'garden.zip'));assert.equal(wrapped[0].file.name,'garden.epub');assert.equal(await detectBook(wrapped[0].file,wrapped[0].file.name),'epub');
  const pkg=new JSZip(),source=await JSZip.loadAsync(epub);
  for(const entry of Object.values(source.files))if(!entry.dir)pkg.file('Garden.epub/'+entry.name,await entry.async('uint8array'));
  const rebuilt=await collect(new File([await pkg.generateAsync({type:'uint8array'})],'package.zip'));assert.equal(rebuilt[0].file.name,'Garden.epub');assert.equal(await detectBook(rebuilt[0].file,rebuilt[0].file.name),'epub');
  const rebuiltZip=await JSZip.loadAsync(await rebuilt[0].file.arrayBuffer());assert.equal(await rebuiltZip.file('first.xhtml').async('string'),await source.file('first.xhtml').async('string'));
  const noBooks=new JSZip();noBooks.file('notes.txt','text');await assert.rejects(collect(new File([await noBooks.generateAsync({type:'uint8array'})],'notes.zip')),/No EPUB or PDF/);
});

test('Manual Bridge v1 exports only selected context, validates JSON, and imports selected records atomically',async()=>{
  const {parseBridge,bridgePreview,applyBridge,makeBridgePrompt}=await import('../src/bridge.js');
  const {saveThought}=await import('../src/thoughts.js');
  const db=await openStore(uid()),t=now(),book=uid(),note=uid(),thought=uid();
  const pdf=new Blob([makePdf()]);const fp=await fingerprint(pdf);
  await db.change((s,f)=>{
    addSource(s,f,{id:book,kind:'pdf',title:'Private book',filename:'private.pdf',fileFingerprint:fp,createdAt:t,updatedAt:t},pdf);
    s.annotations.push({id:note,kind:'pageNote',sourceId:book,anchor:{version:1,format:'pdf',page:1},body:'PRIVATE NOTE',createdAt:t,updatedAt:t});
    saveThought(s,{id:thought,title:'Selected idea',body:'Selected wording',sources:[{sourceId:book,annotationId:note}]},null,t);
    saveThought(s,{id:uid(),title:'Private idea',body:'SECRET UNSELECTED',sources:[]},null,t);
  });
  const state=await db.read();
  const prompt=makeBridgePrompt(state,['thought:'+thought],'My dictation');
  assert.match(prompt,/Selected wording/);assert.match(prompt,/My dictation/);assert.ok(prompt.includes(note));assert.doesNotMatch(prompt,/PRIVATE NOTE|SECRET UNSELECTED|private\.pdf|fileFingerprint/);
  const passage=makeBridgePrompt(state,['annotation:'+note]);assert.match(passage,/PRIVATE NOTE/);assert.match(passage,/Private book/);
  const envelope=records=>JSON.stringify({format:'marginalia-bridge',schemaVersion:1,records});
  assert.throws(()=>parseBridge('not json'),/Invalid JSON/);
  assert.throws(()=>parseBridge(JSON.stringify({format:'marginalia-bridge',schemaVersion:2,records:[]})),/v1/);
  assert.throws(()=>parseBridge(envelope([{kind:'document',title:'Invalid',blocks:[null]}])),/Record 1/);
  assert.throws(()=>parseBridge(envelope([{kind:'thought',title:'Bad',body:'Bad',id:'forged'}])),/Record 1/);
  assert.throws(()=>parseBridge(envelope([{kind:'thought',title:'Bad',body:'Bad',sources:[{sourceId:book,annotationId:note},{sourceId:book,annotationId:note}]}])),/Record 1/);
  const records=parseBridge(envelope([{kind:'thought',title:'Added',body:'<script>literal text</script>',sources:[{sourceId:book,annotationId:note}]},{kind:'document',title:'Skipped',blocks:[{type:'paragraph',text:'not saved'}]}]));
  const choices=[{mode:'add',guard:bridgePreview(state,records[0],'add').guard},{mode:'skip',guard:null}];
  await db.change(s=>assert.equal(applyBridge(s,records,choices,t),1));
  const saved=await db.read();assert.equal(saved.thoughts.length,3);assert.equal(saved.thoughts.at(-1).body,'<script>literal text</script>');assert.equal(saved.documents,undefined);
  assert.deepEqual(saved.annotations,state.annotations);assert.deepEqual(saved.sources,state.sources);
  await assert.rejects(db.change(s=>applyBridge(s,records,choices,t)),/identical thought/);
  const invalid=parseBridge(envelope([{kind:'thought',title:'Would add',body:'Rollback'},{kind:'assignment',entity:{kind:'book',id:book},groupId:'missing'}]));
  await assert.rejects(db.change(s=>applyBridge(s,invalid,invalid.map(()=>({mode:'add',guard:null})),t)),/missing/);
  assert.deepEqual(await db.read(),saved);
  const fresh=await openStore(uid()),backup=await readBackup(await exportBackup(db));await fresh.change((s,f)=>mergeBackup(s,f,backup));assert.deepEqual(await fresh.read(),saved);
  db.close();fresh.close();
});

test('Bridge merge and replace preserve stable identities, original versions, links and learning history; stale proposals and duplicate updates fail',async()=>{
  const {parseBridge,bridgePreview,applyBridge}=await import('../src/bridge.js');
  const {saveThought}=await import('../src/thoughts.js');
  const {saveDocument,makeBlock}=await import('../src/documents.js');
  const {saveRecallCard,reviewRecallCard}=await import('../src/recall.js');
  const {saveTopic}=await import('../src/connections.js');
  const {saveGroup}=await import('../src/organization.js');
  const db=await openStore(uid()),t='2026-12-29T10:00:00.000Z',later='2026-12-29T11:00:00.000Z',thought=uid(),doc=uid(),card=uid(),topic=uid(),group=uid();
  const entity={kind:'thought',id:thought},embedded=makeBlock('thought',thought),paragraph={...makeBlock(),text:'Original paragraph'};
  await db.change(s=>{
    saveThought(s,{id:thought,title:'Original thought',body:'Original body',sources:[]},null,t);
    saveDocument(s,{id:doc,title:'Original document',blocks:[paragraph,embedded]},null,t);
    saveRecallCard(s,{id:card,entity,question:'Old question',answer:'Old answer'},null,t);
    reviewRecallCard(s,card,1,'good',t);
    saveTopic(s,{id:topic,title:'Knowledge',description:''},null,t);
    saveGroup(s,{id:group,kind:'tag',title:'Learning'},null,t);
  });
  const before=await db.read(),target=id=>({id,updatedAt:t});
  const records=parseBridge(JSON.stringify({format:'marginalia-bridge',schemaVersion:1,records:[
    {kind:'thought',target:target(thought),title:'Proposed title',body:'Append me'},
    {kind:'document',target:target(doc),title:'Revised document',blocks:[{type:'heading',text:'New heading'},{type:'check',text:'Try it',checked:false}]},
    {kind:'recall',target:{...target(card),revision:2},entity,question:'Revised question',answer:'Revised answer'},
    {kind:'connection',from:entity,to:{kind:'topic',id:topic},type:'belongs-to',note:'Related'},
    {kind:'assignment',entity,groupId:group}
  ]}));
  const modes=['merge','replace','replace','add','add'],choices=records.map((r,i)=>({mode:modes[i],guard:bridgePreview(before,r,modes[i]).guard}));
  assert.match(bridgePreview(before,records[0],'merge').after,/Original body\n\nAppend me/);
  assert.match(bridgePreview(before,records[1],'replace').after,/Linked thought: Original thought/);
  await assert.rejects(db.change(s=>applyBridge(s,[records[0],records[0]],[choices[0],choices[0]],later)),/one update/);
  assert.deepEqual(await db.read(),before);
  await db.change(s=>assert.equal(applyBridge(s,records,choices,later),5));
  const after=await db.read(),a=after.thoughts[0],d=after.documents[0],c=after.recallCards[0];
  assert.equal(a.id,thought);assert.equal(a.title,'Original thought');assert.equal(a.body,'Original body\n\nAppend me');assert.equal(a.revisions[0].body,'Original body');
  assert.equal(d.id,doc);assert.equal(d.title,'Revised document');assert.deepEqual(d.blocks.at(-1),embedded);assert.deepEqual(d.revisions[0].blocks,[paragraph,embedded]);
  assert.equal(c.id,card);assert.equal(c.question,'Revised question');assert.equal(c.dueAt,before.recallCards[0].dueAt);assert.deepEqual(c.reviews,before.recallCards[0].reviews);
  assert.equal(after.connections.length,1);assert.equal(after.memberships[0].groupId,group);
  await assert.rejects(db.change(s=>applyBridge(s,records,choices,later)),/changed since export/);
  assert.deepEqual(await db.read(),after);db.close();
});
