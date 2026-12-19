(() => {
  const user = JSON.parse(localStorage.getItem("nxture_user") || "null");
  const token = localStorage.getItem("nxture_token");
  if (!user || !token || !["admin","faculty","student"].includes(user.role)) return;
  const host = document.querySelector("main") || document.body;
  const panel = document.createElement("section");
  panel.id = "nxture-event-gallery";
  panel.style.cssText = "margin:24px;padding:22px;border:1px solid #dce8e4;border-radius:18px;background:#fff;color:#20332f";
  panel.innerHTML = '<div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:center"><div><small style="letter-spacing:1.5px;color:#168477;font-weight:800">EVENT MEDIA & REPORTS</small><h2 style="margin:6px 0">Event gallery</h2><p style="margin:0;color:#71817d">Browse event photos and manage the gallery within your access.</p></div><select id="nxture-gallery-event" style="min-width:220px;padding:11px;border:1px solid #d8e4e0;border-radius:9px"><option value="">Select an event</option></select></div><div id="nxture-gallery-tools" style="margin-top:16px"></div><div id="nxture-gallery-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;margin-top:16px"></div><p id="nxture-gallery-status" role="status" style="color:#687b75"></p>';
  host.appendChild(panel);
  const select=panel.querySelector("#nxture-gallery-event"),tools=panel.querySelector("#nxture-gallery-tools"),grid=panel.querySelector("#nxture-gallery-grid"),status=panel.querySelector("#nxture-gallery-status");
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const headers={Authorization:"Bearer "+token};
  let events=[];
  async function loadEvents(){
    const url=user.role==="admin"?"/api/admin/dashboard":user.role==="faculty"?"/api/faculty/dashboard":"/api/student/dashboard";
    const response=await fetch(url,{headers:headers});const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.message||"Could not load events.");
    events=Array.isArray(data.events)?data.events:[];
    events.forEach(e=>{const option=document.createElement("option");option.value=e.id;option.textContent=e.title+" · "+(e.date||"");select.appendChild(option);});
  }
  function renderPhotos(photos){
    if(!photos.length){grid.innerHTML='<p style="color:#71817d">No photos have been added to this event gallery yet.</p>';return;}
    grid.innerHTML=photos.map(p=>'<article style="border:1px solid #e2ebe7;border-radius:13px;overflow:hidden;background:#fbfdfc"><img src="'+esc(p.imageUrl)+'" alt="'+esc(p.caption||"Event photo")+'" loading="lazy" style="width:100%;height:150px;object-fit:cover;display:block"><div style="padding:11px"><p style="margin:0 0 8px;font-size:13px">'+esc(p.caption||"No caption")+'</p>'+(user.role!=="student"?'<small style="color:'+(p.isPublished?'#168477':'#a46b25')+'">'+(p.isPublished?'Visible to students':'Hidden from students')+'</small><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:9px"><button data-toggle="'+p.id+'" data-published="'+(p.isPublished?1:0)+'" style="padding:7px 9px;border:1px solid #d8e4e0;border-radius:7px;background:white;cursor:pointer">'+(p.isPublished?'Hide':'Publish')+'</button><button data-delete="'+p.id+'" style="padding:7px 9px;border:1px solid #efd6d3;border-radius:7px;background:white;color:#a33;cursor:pointer">Delete</button></div>':'')+'</div></article>').join("");
    grid.querySelectorAll("[data-toggle]").forEach(b=>b.onclick=async()=>{await mutate("/api/events/"+select.value+"/gallery/"+b.dataset.toggle,"PATCH",{isPublished:b.dataset.published!=="1"});});
    grid.querySelectorAll("[data-delete]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this event photo permanently?"))await mutate("/api/events/"+select.value+"/gallery/"+b.dataset.delete,"DELETE");});
  }
  async function loadGallery(){
    const id=select.value;grid.innerHTML="";tools.innerHTML="";status.textContent="";
    if(!id)return;
    try{
      if(user.role!=="student"){
        tools.innerHTML='<form id="nxture-gallery-upload" style="display:flex;gap:9px;flex-wrap:wrap;align-items:center"><input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required><input name="caption" maxlength="240" placeholder="Photo caption (optional)" style="padding:10px;border:1px solid #d8e4e0;border-radius:8px;min-width:190px"><button type="submit" style="padding:10px 14px;border:0;border-radius:8px;background:#173f38;color:#fff;cursor:pointer">Upload photo</button><button type="button" id="nxture-report" style="padding:10px 14px;border:1px solid #d8e4e0;border-radius:8px;background:#fff;cursor:pointer">Download event report PDF</button></form>';
        tools.querySelector("#nxture-gallery-upload").onsubmit=async ev=>{ev.preventDefault();const form=ev.currentTarget,fd=new FormData(form);status.textContent="Uploading photo…";try{const r=await fetch("/api/events/"+id+"/gallery",{method:"POST",headers:headers,body:fd});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"Upload failed.");form.reset();status.textContent=d.message;await loadGallery();}catch(e){status.textContent=e.message;}};
        tools.querySelector("#nxture-report").onclick=async()=>{status.textContent="Generating PDF report…";try{const r=await fetch("/api/reports/events/"+id+".pdf",{headers:headers});if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.message||"Report generation failed.");}const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="NXTURE-event-report.pdf";a.click();URL.revokeObjectURL(url);status.textContent="Report downloaded.";}catch(e){status.textContent=e.message;}};
      }
      const r=await fetch("/api/events/"+id+"/gallery",{headers:headers}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"Unable to load gallery.");renderPhotos(Array.isArray(d.photos)?d.photos:[]);
    }catch(e){status.textContent=e.message;}
  }
  async function mutate(url,method,body){
    try{const r=await fetch(url,{method,headers:Object.assign({"Content-Type":"application/json"},headers),...(body?{body:JSON.stringify(body)}:{})}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"Action failed.");status.textContent=d.message||"Updated.";await loadGallery();}catch(e){status.textContent=e.message;}
  }
  select.addEventListener("change",loadGallery);
  loadEvents().catch(e=>status.textContent=e.message);
})();