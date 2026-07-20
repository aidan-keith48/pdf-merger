const { PDFDocument } = PDFLib;

let files = [];              // {id, name, size, bytes:Uint8Array, pages:number|null, error:string|null}
let uid = 0;
let dragIndex = null;

const $ = id => document.getElementById(id);
const listEl=$('list'), emptyEl=$('empty'), mergeBtn=$('mergeBtn'),
      clearBtn=$('clearBtn'), statusEl=$('status'),
      fileCountEl=$('fileCount'), pageCountEl=$('pageCount');

function escapeHtml(s){
  return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function fmtSize(b){
  if(b<1024) return b+' B';
  if(b<1024*1024) return (b/1024).toFixed(0)+' KB';
  return (b/1024/1024).toFixed(1)+' MB';
}
function setStatus(msg,type){ statusEl.textContent=msg||''; statusEl.className='status'+(type?' '+type:''); }

async function addFiles(fileList){
  const incoming=[...fileList].filter(f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name));
  const skipped=[...fileList].length-incoming.length;
  for(const f of incoming){
    const bytes=new Uint8Array(await f.arrayBuffer());
    const entry={id:++uid,name:f.name,size:f.size,bytes,pages:null,error:null};
    try{
      const doc=await PDFDocument.load(bytes,{ignoreEncryption:true});
      entry.pages=doc.getPageCount();
    }catch(e){ entry.error='Could not read this PDF — it may be corrupted or password-protected.'; }
    files.push(entry);
  }
  render();
  if(skipped>0) setStatus(skipped+' non-PDF file'+(skipped>1?'s were':' was')+' skipped.','err');
  else if(incoming.length) setStatus('');
}

function move(i,dir){
  const j=i+dir;
  if(j<0||j>=files.length) return;
  [files[i],files[j]]=[files[j],files[i]];
  render();
}
function remove(i){ files.splice(i,1); render(); setStatus(''); }

function render(){
  listEl.innerHTML='';
  emptyEl.style.display = files.length? 'none':'block';

  files.forEach((f,i)=>{
    const li=document.createElement('li');
    li.className='row'+(f.error?' bad':'');
    li.draggable=true;
    li.dataset.i=i;

    const sub = f.error
      ? `<div class="sub err">${f.error}</div>`
      : `<div class="sub">${f.pages} page${f.pages===1?'':'s'} · ${fmtSize(f.size)}</div>`;

    li.innerHTML=`
      <span class="handle" title="Drag to reorder">⠿</span>
      <span class="pos">${i+1}</span>
      <div class="meta">
        <div class="name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</div>
        ${sub}
      </div>
      <div class="rowbtns">
        <button class="iconbtn up" title="Move up" aria-label="Move up" ${i===0?'disabled':''}>↑</button>
        <button class="iconbtn down" title="Move down" aria-label="Move down" ${i===files.length-1?'disabled':''}>↓</button>
        <button class="iconbtn rm" title="Remove" aria-label="Remove">✕</button>
      </div>`;

    li.querySelector('.up').onclick   = ()=>move(i,-1);
    li.querySelector('.down').onclick = ()=>move(i, 1);
    li.querySelector('.rm').onclick   = ()=>remove(i);

    li.addEventListener('dragstart',e=>{ dragIndex=i; li.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; });
    li.addEventListener('dragend',  ()=>{ dragIndex=null; li.classList.remove('dragging'); document.querySelectorAll('.row.over').forEach(r=>r.classList.remove('over')); });
    li.addEventListener('dragover', e=>{ e.preventDefault(); if(dragIndex!==null && dragIndex!==i) li.classList.add('over'); });
    li.addEventListener('dragleave',()=> li.classList.remove('over'));
    li.addEventListener('drop', e=>{
      e.preventDefault(); li.classList.remove('over');
      if(dragIndex===null||dragIndex===i) return;
      const moved=files.splice(dragIndex,1)[0];
      files.splice(i,0,moved);
      dragIndex=null; render();
    });

    listEl.appendChild(li);
  });

  const valid=files.filter(f=>!f.error);
  const totalPages=valid.reduce((s,f)=>s+(f.pages||0),0);
  fileCountEl.textContent=files.length;
  pageCountEl.textContent=totalPages;

  clearBtn.disabled=files.length===0;
  mergeBtn.disabled=valid.length<1;
  mergeBtn.textContent = valid.length<1 ? 'Add PDFs to merge'
    : `Merge ${valid.length} PDF${valid.length>1?'s':''} → download`;
}

async function merge(){
  const valid=files.filter(f=>!f.error);
  if(valid.length<1) return;
  mergeBtn.disabled=true; clearBtn.disabled=true;
  setStatus('Merging…','busy');
  try{
    const out=await PDFDocument.create();
    for(const f of valid){
      const src=await PDFDocument.load(f.bytes,{ignoreEncryption:true});
      const pages=await out.copyPages(src,src.getPageIndices());
      pages.forEach(p=>out.addPage(p));
    }
    const bytes=await out.save();
    const blob=new Blob([bytes],{type:'application/pdf'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download='merged.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
    setStatus(`Merged ${valid.length} PDFs (${out.getPageCount()} pages) → saved as merged.pdf`,'ok');
  }catch(e){
    console.error(e);
    setStatus('Something went wrong while merging. One of the files may be unreadable.','err');
  }finally{
    render();
  }
}

// wiring
const drop=$('drop'), input=$('fileInput');
drop.onclick=()=>input.click();
drop.onkeydown=e=>{ if(e.key==='Enter'||e.key===' '){e.preventDefault();input.click();} };
input.onchange=e=>{ addFiles(e.target.files); input.value=''; };
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('hot');}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('hot');}));
drop.addEventListener('drop',e=>{ if(e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
// let files dropped anywhere on the page (but not interfere with reordering)
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{
  if(e.target.closest('.row')) return;         // that's a reorder, ignore
  e.preventDefault();
  if(e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
});
mergeBtn.onclick=merge;
clearBtn.onclick=()=>{ files=[]; render(); setStatus(''); };

render();
