'use client';
import {useEffect,useState,useRef,type ReactNode} from 'react';
import {DndContext,closestCorners,KeyboardSensor,PointerSensor,useDraggable,useDroppable,useSensor,useSensors} from '@dnd-kit/core';
import type {cards} from '../lib/schema';
import {taskGroups,taskStatusLabel,type TaskBoard} from '../lib/task-board';
import {workflows} from '../lib/workflow';
import {SavedViews} from './saved-views';
import {Button} from './ui/button';
type Card=typeof cards.$inferSelect;
function TaskDrag({card,disabled,children}:{card:Card;disabled:boolean;children:ReactNode}){
 const drag=useDraggable({id:card.id,disabled});
 return <div className="task-draggable" ref={drag.setNodeRef} style={drag.transform?{transform:`translate3d(${drag.transform.x}px, ${drag.transform.y}px, 0)`,position:'relative',zIndex:10}:undefined}>
 <button type="button" className="task-drag-handle" aria-label={'Move '+card.title} disabled={disabled} {...drag.listeners} {...drag.attributes}>⠿ <span>Drag to move</span></button>{children}</div>;
}
function TaskColumn({status,label,children}:{status:string;label:string;children:ReactNode}){
 const drop=useDroppable({id:status});
 return <section ref={drop.setNodeRef} className={'column'+(drop.isOver?' task-drop-active':'')} aria-label={label+' column'}><h3>{label}</h3>{children}</section>;
}
export function TaskWorkspace({cards,config,productId,userId,canEdit,busy,open,move,assign,quickAdd,bulk,classify,preview,review}:{review?:(cardId:string,approved:boolean,feedback:string)=>Promise<void>;cards:Card[];config:TaskBoard;productId:string;userId:string;canEdit:boolean;busy:boolean;preview:boolean;open:(card?:Card,status?:string)=>void;move:(card:Card,status:string)=>Promise<string|undefined>;assign:(card:Card,assigneeId:string)=>Promise<void>;quickAdd:(title:string,client:string,agency:string)=>Promise<void>;classify:(ids:string[],client:string,agency:string)=>Promise<void>;bulk:(ids:string[],status:string)=>Promise<void>}){
 const [client,setClient]=useState(''),[agency,setAgency]=useState(''),[query,setQuery]=useState(''),[view,setView]=useState(config.defaultView),[showDone,setShowDone]=useState(false),[loaded,setLoaded]=useState(false),[ids,setIds]=useState<string[]>([]),[status,setStatus]=useState('Backlog'),[batchClient,setBatchClient]=useState(''),[batchAgency,setBatchAgency]=useState(''),[title,setTitle]=useState(''),[error,setError]=useState('');
 const [density,setDensity]=useState<"comfortable"|"compact"|"condensed">("comfortable");
 const [editing,setEditing]=useState("");
 const [feedback,setFeedback]=useState("");
 const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor));
 const [notice,setNotice]=useState('');
 const [approvedTask,setApprovedTask]=useState('');
 const lock=useRef(false);const [saving,setSaving]=useState(false);
 const [people,setPeople]=useState<Record<string,string>>({}),[members,setMembers]=useState<string[]>([]);
 const key='projectkanban:task-view:'+userId+':'+productId;
 useEffect(()=>{try{const v=JSON.parse(localStorage.getItem(key)??'null');if(v){if(["comfortable","compact","condensed"].includes(v.density))setDensity(v.density);setClient(typeof v.client==='string'?v.client:'');setAgency(typeof v.agency==='string'?v.agency:'');setQuery(typeof v.query==='string'?v.query:'');if(v.layoutVersion===2&&['clients','agency','list','status'].includes(v.view))setView(v.view);setShowDone(v.showDone===true);}}catch{}setLoaded(true);},[key]);
 useEffect(()=>{if(loaded)try{localStorage.setItem(key,JSON.stringify({layoutVersion:2,density,client,agency,query,view,showDone}));}catch{}},[key,loaded,density,client,agency,query,view,showDone]);
 useEffect(()=>{if(!config.showAgency){setAgency('');if(view==='agency')setView('clients');}},[config.showAgency,view]);
 useEffect(()=>{setIds([]);},[client,agency,query,view,showDone]);
 useEffect(()=>{if(preview)return;let active=true;fetch('/api/collaboration?product='+productId).then(async r=>{if(!r.ok)return;const d=await r.json();if(active){setMembers(d.members);setPeople(d.people);}}).catch(()=>{});return()=>{active=false;};},[productId,preview]);
 const agencies=[...new Set(cards.map(c=>c.execution?.work?.agency??'').filter(Boolean))].sort();
 const clients=[...new Set(cards.filter(c=>!agency||c.execution?.work?.agency===agency).map(c=>c.execution?.work?.client??'').filter(Boolean))].sort();
 const visible=cards.filter(c=>(showDone||!['Done','Closed'].includes(c.status))&&(!client||c.execution?.work?.client===client)&&(!agency||c.execution?.work?.agency===agency)&&[c.title,c.description,c.responsible,c.execution?.work?.client,c.execution?.work?.agency].join(' ').toLowerCase().includes(query.toLowerCase()));
 async function act(fn:()=>Promise<void|string>){
  if(lock.current)return;
  lock.current=true;
  setSaving(true);
  setError('');
  setNotice('');
  setApprovedTask('');
  try {
   setNotice((await fn())??'Changes saved.');
  } catch(error) {
   setError(error instanceof Error?error.message:'Could not save.');
  } finally {
   lock.current=false;
   setSaving(false);
  }
 }
 function decide(cardId:string,approved:boolean) {
  if (!review) return;
  void act(async () => {
    await review(cardId, approved, approved ? "" : feedback.trim());
    if (approved) setApprovedTask(cardId);
    setEditing("");
    setFeedback("");
    return approved ? "Approved. Moved to "+config.statusLabels.Done+"." : "Changes requested. Moved to "+config.statusLabels["In Progress"]+".";
  });
 }
 const row=(c:Card)=><article className={view==='status'?'task-row task-card':'task-row'} key={c.id}>
 {canEdit&&<input type="checkbox" aria-label={'Select '+c.title} checked={ids.includes(c.id)} onChange={e=>setIds(current=>e.target.checked?[...current,c.id]:current.filter(id=>id!==c.id))}/>}
 <div className="task-row-title"><button title={c.title} onClick={()=>open(c)}>{c.title}</button><small>{c.execution?.work?.client||'No '+config.clientLabel.toLowerCase()}{config.showAgency&&c.execution?.work?.agency?' · '+c.execution.work.agency:''}{c.execution?.work?.dueDate?' · Due '+c.execution.work.dueDate:''}</small></div>
 {view==="status" && density!=="comfortable" && <span className="task-person">{people[c.execution?.work?.assigneeId??""] || c.responsible}</span>}
 <select aria-label={'Assignee for '+c.title} disabled={saving||busy||!canEdit||preview} value={c.execution?.work?.assigneeId??''} onChange={e=>void act(()=>assign(c,e.target.value))}><option value="">{c.responsible?c.responsible+' (name only)':'Unassigned'}</option>{members.map(id=><option key={id} value={id}>{people[id]??id}</option>)}</select>
 <select aria-label={'Status for '+c.title} disabled={saving||busy||!canEdit||preview} value={c.status} onChange={e=>void act(()=>move(c,e.target.value))}>{workflows[c.kind as 'development'|'bug'].map(s=><option key={s} value={s}>{taskStatusLabel(s,config)}</option>)}</select>
 {review && c.status==="Review" && (editing===c.id ?
   <form className="task-feedback" onSubmit={e=>{e.preventDefault();decide(c.id,false);}}>
    <label>What needs to change?
     <textarea autoFocus required maxLength={4000} rows={3} value={feedback} onChange={e=>setFeedback(e.target.value)} />
    </label>
    <div className="task-decisions">
     <button type="submit" disabled={saving||busy||!feedback.trim()}>Send feedback</button>
     <button type="button" disabled={saving} onClick={()=>{setEditing("");setFeedback("");}}>Cancel</button>
    </div>
   </form> :
   <div className="task-decisions">
    <button type="button" disabled={saving||busy} onClick={()=>decide(c.id,true)}>Approve</button>
    <button type="button" disabled={saving||busy} onClick={()=>{setEditing(c.id);setFeedback("");}}>Request changes</button>
   </div>)}
 </article>;
 return <section aria-label="Client task workspace" className="task-workspace" data-density={density}><div className="toolbar"><h2>{config.title}</h2><label>Layout<select value={view} onChange={e=>setView(e.target.value as typeof view)}><option value="clients">By {config.clientLabel.toLowerCase()}</option>{config.showAgency&&<option value="agency">By {config.agencyLabel.toLowerCase()}</option>}<option value="list">All tasks</option><option value="status">Cards and columns</option></select></label>
 <label>Density<select value={density} onChange={e=>setDensity(e.target.value as typeof density)}>
   <option value="comfortable">Comfortable</option>
   <option value="compact">Compact</option>
   <option value="condensed">Condensed</option>
 </select></label>
 {config.showAgency&&<label>{config.agencyLabel}<select value={agency} onChange={e=>{setAgency(e.target.value);setClient('');}}><option value="">All agencies</option>{agencies.map(a=><option key={a}>{a}</option>)}</select></label>}
 <label>{config.clientLabel}<select value={client} onChange={e=>setClient(e.target.value)}><option value="">All clients</option>{clients.map(c=><option key={c}>{c}</option>)}</select></label><label>Search tasks<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Task, client, or notes"/></label><label className="checkbox"><input type="checkbox" checked={showDone} onChange={e=>setShowDone(e.target.checked)}/>Show completed ({cards.filter(c=>['Done','Closed'].includes(c.status)).length})</label></div>
 {!preview&&<SavedViews storageKey={'projectkanban-views:'+userId+':'+productId} board="development" filter={query} phase="" tag="" responsible="" client={client} agency={agency} taskView={view} showDone={showDone} apply={v=>{setQuery(v.filter);setClient(v.client??'');setAgency(v.agency??'');setView(v.taskView??config.defaultView);setShowDone(v.showDone??false);}}/>}
 {canEdit&&<form className="actions" onSubmit={e=>{e.preventDefault();void act(async()=>{await quickAdd(title,client,agency);setTitle('');});}}><label>New task<input required maxLength={180} value={title} onChange={e=>setTitle(e.target.value)} placeholder="What needs to get done?"/></label><Button type="submit" disabled={saving||busy||preview||!title.trim()}>Quick add</Button><p>Uses the selected client and agency. Open a task to set or change them.</p></form>}
 {canEdit&&ids.length>0&&<div className="actions"><label>Move {ids.length} selected<select value={status} onChange={e=>setStatus(e.target.value)}>{workflows.development.map(s=><option key={s} value={s}>{taskStatusLabel(s,config)}</option>)}</select></label><Button disabled={saving||busy} onClick={()=>void act(async()=>{await bulk(ids,status);setIds([]);})}>Apply status</Button><label>{config.clientLabel}<input value={batchClient} maxLength={120} onChange={e=>setBatchClient(e.target.value)}/></label>{config.showAgency&&<label>{config.agencyLabel}<input value={batchAgency} maxLength={120} onChange={e=>setBatchAgency(e.target.value)}/></label>}<Button disabled={saving||busy||(!batchClient.trim()&&!batchAgency.trim())} onClick={()=>void act(async()=>{await classify(ids,batchClient,batchAgency);setIds([]);})}>Set client and agency</Button><small>Replaces these fields on selected tasks; blank fields clear their existing value.</small></div>}
 {saving&&<p className="save-notice" role="status">Saving changes…</p>}{!saving&&notice&&<p className="save-notice" role="status">{notice}
   {approvedTask && !showDone && <> Completed tasks are hidden.{" "}
    <button type="button" className="show-approved" onClick={()=>setShowDone(true)}>Show completed</button>
   </>}
 </p>}
 {error&&<p className="error" role="alert">{error}</p>}
 {view==='status'?<DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={({active,over})=>{if(!over||!canEdit||preview||saving||busy)return;const card=visible.find(c=>c.id===active.id),destination=String(over.id);if(card&&card.status!==destination&&workflows.development.includes(destination as typeof workflows.development[number]))void act(()=>move(card,destination));}}><div className="board">{workflows.development.map(s=><TaskColumn key={s} status={s} label={taskStatusLabel(s,config)}>{visible.filter(c=>c.status===s).map(c=><TaskDrag key={c.id} card={c} disabled={!canEdit||preview||saving||busy}>{row(c)}</TaskDrag>)}{canEdit&&<Button variant="ghost" onClick={()=>open(undefined,s)}>Add task</Button>}</TaskColumn>)}</div></DndContext>:taskGroups(visible,view).map(group=><section className="task-group" key={JSON.stringify([group.agency,group.client])}>{view!=='list'&&<h3>{view==='clients'?(group.client||'No client assigned'):(group.agency||'No agency assigned')}{view==='clients'&&config.showAgency&&group.agency&&<small> · {group.agency}</small>} <span className="count">{group.items.length}</span></h3>}{group.items.map(row)}</section>)}
 {!visible.length&&<p>No tasks match this view. {cards.some(c=>['Done','Closed'].includes(c.status))?'Turn on Show completed to see historical work.':'Add a task to get started.'}</p>}
 </section>;
}
