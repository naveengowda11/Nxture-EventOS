let currentEvent = null;

const state = {
  user: null,
  events: [],
  registrations: [],
  attendance: [],
  certificates: [],
  notifications: []
};

const elements = {
  userName: document.getElementById("user-name"),
  userCollege: document.getElementById("user-college"),
  welcomeName: document.getElementById("welcome-name"),
  userAvatar: document.getElementById("user-avatar"),
  profileAvatar: document.getElementById("profile-avatar"),
  profileName: document.getElementById("profile-name"),
  profileEmail: document.getElementById("profile-email"),
  profileStudentId: document.getElementById("profile-student-id"),
  profileDepartment: document.getElementById("profile-department"),
  profileYear: document.getElementById("profile-year"),
  registeredCount: document.getElementById("registered-count"),
  upcomingCount: document.getElementById("upcoming-count"),
  attendedCount: document.getElementById("attended-count"),
  certificateCount: document.getElementById("certificate-count"),
  registrationBadge: document.getElementById("registration-badge"),
  notificationCount: document.getElementById("notification-count"),
  eventsGrid: document.getElementById("events-grid"),
  search: document.getElementById("event-search"),
  filter: document.getElementById("event-filter"),
  toast: document.getElementById("toast")
};

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem("nxture_user") || "null");
  } catch {
    return null;
  }
}

function initials(user) {
  const first = (user?.firstName || "").trim();
  const last = (user?.lastName || "").trim();

  if (first || last) {
    return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
  }

  return "S";
}

function displayName(user) {
  const name = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();
  return name || "Student";
}

function renderUser(user) {
  const name = displayName(user);
  const college = user?.college || "College information unavailable";

  elements.userName.textContent = name;
  elements.welcomeName.textContent = user?.firstName || "Student";
  elements.userCollege.textContent = college;
  elements.userAvatar.textContent = initials(user);
  elements.profileAvatar.textContent = initials(user);
  elements.profileName.textContent = name;
  elements.profileEmail.textContent = user?.email || "Email unavailable";
  elements.profileStudentId.textContent = user?.studentId || "—";
  elements.profileDepartment.textContent = user?.department || "—";
  elements.profileYear.textContent = user?.year ? `${user.year}${user.year === 1 ? "st" : user.year === 2 ? "nd" : user.year === 3 ? "rd" : "th"} Year` : "—";
}

function renderStats() {
  const registered = state.registrations.length;
  const attended = state.attendance.length;
  const certificates = state.certificates.length;

  // Upcoming events are based on real event data returned by the backend.
  // With no backend data, this remains zero instead of inventing events.
  const upcoming = state.events.filter((event) => {
    if (!event?.date) return false;
    return new Date(event.date) >= new Date();
  }).length;

  elements.registeredCount.textContent = registered;
  elements.upcomingCount.textContent = upcoming;
  elements.attendedCount.textContent = attended;
  elements.certificateCount.textContent = certificates;
  elements.registrationBadge.textContent = registered;
  elements.notificationCount.textContent = String(state.notifications.filter(n => !n.readAt).length);
}

function renderEvents() {
  const searchTerm = elements.search.value.trim().toLowerCase();
  const filter = elements.filter.value;
  const filtered = state.events.filter(event => {
    const searchable=[event.title,event.description,event.category,event.venue,event.responsibleFacultyName].filter(Boolean).join(" ").toLowerCase();
    return (!searchTerm || searchable.includes(searchTerm)) && (filter === "all" || String(event.category||"").toLowerCase() === filter);
  });
  if (!filtered.length) { elements.eventsGrid.innerHTML=`<div class="empty-state"><div class="empty-state-icon">+</div><h4>No upcoming events</h4><p>Events available to you, including inter-college events, will appear here once they are published.</p></div>`; return; }
  elements.eventsGrid.innerHTML=filtered.map(event=>`<article class="event-card">${event.imageUrl?`<img class="event-poster" src="${escapeHtml(event.imageUrl)}" alt="${escapeHtml(event.title||"Event")}">`:""}<div class="event-card-top"><span class="event-category">${escapeHtml(event.category||"Event")}</span><span class="event-date">${formatDate(event.date)}</span></div><div style="font-size:12px;color:#6d7b76;margin-top:5px">${escapeHtml(event.college||"Organizer")} · ${escapeHtml(String(event.participationType||"college").toLowerCase().replaceAll("-","_")==="inter_college"?"Inter-college":String(event.participationType||"college").toLowerCase().replaceAll("-","_")==="open"?"Open to all colleges":"College event")}</div><h4>${escapeHtml(event.title||"Untitled event")}</h4><p>${escapeHtml(event.description||"No event description available.")}</p><div class="event-meta"><span>⌖ ${escapeHtml(event.venue||"Venue unavailable")}</span><span>◷ ${escapeHtml(event.time||"Time unavailable")}</span></div><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0">${event.isPaid?`<span class="paid-tag">₹${escapeHtml(event.registrationFee)} registration</span>`:`<span class="paid-tag" style="background:#eef7f4;color:#16796b">Free</span>`}<span style="font-size:12px;color:#778681">${Number(event.registrationCount||0)}${event.capacity?` / ${event.capacity}`:""} registered</span></div><button class="event-register" data-event-id="${escapeHtml(String(event.id))}">View & Register →</button></article>`).join("");
  elements.eventsGrid.querySelectorAll(".event-register").forEach(button=>button.addEventListener("click",()=>openEventModal(button.dataset.eventId)));
}

function renderStudentPhases(phases){const phaseBox=document.getElementById("student-modal-phase-list");if(!phases.length){phaseBox.innerHTML='<div class="phase-empty">The organizer has not added phase information yet.</div>';return;}phaseBox.innerHTML=phases.map((phase,i)=>{const dates=[phase.startDate?escapeHtml(formatDate(phase.startDate)):"",phase.endDate?escapeHtml(formatDate(phase.endDate)):""].filter(Boolean).join(" → ");const result=phase.resultPublished?`<div class="phase-result"><strong>${escapeHtml(phase.resultTitle||"Result published")}</strong><p>${escapeHtml(phase.resultDetails||"")}</p>${phase.resultUrl?"<a href=\""+escapeHtml(phase.resultUrl)+"\" target=\"_blank\" rel=\"noopener\">Open result →</a>":""}</div>`:"";return `<div class="student-phase"><div class="phase-dot">${i+1}</div><div><h4>${escapeHtml(phase.phaseName||("Phase "+(i+1)))} <span class="phase-status">${escapeHtml(phase.status||"upcoming")}</span></h4><p>${escapeHtml(phase.description||"")}</p><small>${dates}</small>${result}</div></div>`;}).join("");}

function openEventModal(id){
  const event=state.events.find(item=>String(item.id)===String(id)); if(!event)return;
  currentEvent=event; document.getElementById("student-modal-title").textContent=event.title||"Event"; document.getElementById("student-modal-category").textContent=event.category||"Event"; document.getElementById("student-modal-description").textContent=event.description||"";
  const image=document.getElementById("student-modal-image"); if(event.imageUrl){image.src=event.imageUrl;image.hidden=false;}else{image.hidden=true;image.removeAttribute("src");}
  const participationType=String(event.participationType||"college").toLowerCase().replaceAll("-","_"); const reach=participationType==="inter_college"?"Inter-college":participationType==="open"?"Open to all colleges":"Organizing college only";
  document.getElementById("student-modal-meta").innerHTML=`<span><strong>Organizer</strong><br>${escapeHtml(event.college||"—")}</span><span><strong>Participation</strong><br>${escapeHtml(reach)}</span><span><strong>Date</strong><br>${escapeHtml(formatDate(event.date))}</span><span><strong>Time</strong><br>${escapeHtml(event.time||"—")}</span><span><strong>Venue</strong><br>${escapeHtml(event.venue||"—")}</span><span><strong>Responsible faculty</strong><br>${escapeHtml(event.responsibleFacultyName||"—")}</span>`;
  const info=[[
    "Objectives",event.objectives],["Prize details",event.prizes],["Certificate details",event.certificateDetails],["Participation details",event.participationDetails],["Eligibility",event.eligibility],["Rules & guidelines",event.rules]
  ].filter(x=>x[1]);
  document.getElementById("student-modal-info").innerHTML=info.length?info.map(([title,text])=>`<div class="event-info-card"><h4>${escapeHtml(title)}</h4><p>${escapeHtml(text)}</p></div>`).join(""):"";
  renderStudentPhases(Array.isArray(event.phases)?event.phases:[]);
  const teamMode=event.registrationMode==="team";const teamPanel=document.getElementById("student-team-registration"),createTeamButton=document.getElementById("student-team-create"),individualButton=document.getElementById("student-modal-register");teamPanel.hidden=!teamMode;individualButton.hidden=teamMode;createTeamButton.hidden=!teamMode;document.getElementById("student-team-content").innerHTML="";document.getElementById("student-team-search-area").hidden=true;if(teamMode)loadEventTeam(event.id);
  const submissionPanel=document.getElementById("student-phase-submission"),phaseSelect=document.getElementById("student-submission-phase"),registered=state.registrations.some(r=>String(r.eventId)===String(event.id));
  const activePhases=(event.phases||[]).filter(phaseCanAcceptWork);
  submissionPanel.hidden=teamMode||!registered||!activePhases.length;
  phaseSelect.innerHTML=activePhases.map(p=>`<option value="${p.id}">${escapeHtml(p.phaseName)}</option>`).join("");
  document.getElementById("student-submission-message").textContent="";
  document.getElementById("student-phase-submission-form").onsubmit=async ev=>{ev.preventDefault();const file=document.getElementById("student-submission-file").files[0];if(!file)return;const body=new FormData();body.append("submission",file);body.append("notes",document.getElementById("student-submission-notes").value);const msg=document.getElementById("student-submission-message");msg.textContent="Uploading…";try{const response=await fetch(`/api/student/events/${event.id}/phases/${phaseSelect.value}/submissions`,{method:"POST",headers:{Authorization:"Bearer "+localStorage.getItem("nxture_token")},body});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||"Unable to submit work.");msg.textContent=data.message||"Submission uploaded.";ev.currentTarget.reset();}catch(error){msg.textContent=error.message;}};
  const paymentBox=document.getElementById("student-payment-box"), ref=document.getElementById("student-payment-reference"), qr=document.getElementById("student-payment-qr");
  ref.value=""; document.getElementById("student-modal-message").textContent="";
  if(event.isPaid){paymentBox.hidden=false;document.getElementById("student-payment-fee").textContent=`Registration fee: ₹${event.registrationFee}`;qr.src=event.paymentQrUrl||"";qr.hidden=!event.paymentQrUrl;}else paymentBox.hidden=true;
  document.getElementById("student-event-modal").hidden=false;
}
function closeEventModal(){document.getElementById("student-event-modal").hidden=true;currentEvent=null;}
async function registerCurrentEvent(){
  if(!currentEvent)return; const message=document.getElementById("student-modal-message"),button=document.getElementById("student-modal-register"), ref=document.getElementById("student-payment-reference");
  const body={}; if(currentEvent.isPaid){body.paymentReference=ref.value.trim();if(!body.paymentReference){message.textContent="Enter the payment transaction/UTR reference after paying.";return;}}
  button.disabled=true; message.textContent="Submitting registration...";
  try{const response=await fetch(`/api/student/events/${currentEvent.id}/register`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${localStorage.getItem("nxture_token")}`},body:JSON.stringify(body)});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||"Unable to register.");message.textContent=data.message||"Registration successful.";await loadDashboardData();}catch(error){message.textContent=error.message;}finally{button.disabled=false;}
}

function renderRegistrations(){
  const box=document.getElementById("registration-empty");
  if(!state.registrations.length){box.innerHTML=`<div class="empty-state-icon">✓</div><h4>No registrations yet</h4><p>Your event registrations, payment status and updates will appear here.</p>`;return;}
  box.innerHTML=state.registrations.map(reg=>{
    const paymentStatus=String(reg.paymentStatus||"not_required").toLowerCase();
    const paymentLabel=paymentStatus==="verified"?"Payment Verified":paymentStatus==="rejected"?"Payment Rejected":paymentStatus==="submitted"?"Payment Pending":"";
    const publishedPhases=(reg.phases||[]).filter(p=>p.resultPublished);const latestPhase=publishedPhases[publishedPhases.length-1];
    return `<div class="registration-row"><div class="registration-row-main"><div><strong>${escapeHtml(reg.eventTitle||"Event")}</strong><span class="registration-status">${escapeHtml(reg.status||"registered")}</span>${reg.isPaid&&paymentLabel?`<span class="registration-status">${escapeHtml(paymentLabel)}</span>`:""}</div><p>${escapeHtml(reg.organizerCollege||"")} · ${escapeHtml(formatDate(reg.date))} • ${escapeHtml(reg.time||"")} • ${escapeHtml(reg.venue||"")}</p>${reg.isPaid?`<small>Payment reference: ${escapeHtml(reg.paymentReference||"Pending")}</small>`:""}${latestPhase?`<div class="phase-result" style="margin-top:8px"><strong>${escapeHtml(latestPhase.phaseName)} update:</strong> ${escapeHtml(latestPhase.resultTitle||"Result published")}</div>`:""}</div><button class="qr-button" type="button" data-registration-id="${escapeHtml(String(reg.id))}" ${(!reg.qrImage||(reg.isPaid&&String(reg.paymentStatus||"").toLowerCase()!=="verified"))?'disabled':''}>${reg.isPaid&&String(reg.paymentStatus||"").toLowerCase()!=="verified"?'QR after payment verification':'Show QR'}</button></div>`;
  }).join("");
  box.querySelectorAll(".qr-button").forEach(button=>button.addEventListener("click",()=>openRegistrationQr(button.dataset.registrationId)));
}

function openRegistrationQr(id){
  const reg=state.registrations.find(item=>String(item.id)===String(id));
  if(!reg||!reg.qrImage)return;
  document.getElementById("student-qr-title").textContent=reg.eventTitle||"Event Registration";
  document.getElementById("student-registration-qr").src=reg.qrImage;
  document.getElementById("student-qr-id").textContent=`Registration ID: NXT-${reg.id}`;
  document.getElementById("student-qr-modal").hidden=false;
}

function closeRegistrationQr(){document.getElementById("student-qr-modal").hidden=true;}

function renderCertificates(){
  const box=document.getElementById("student-certificates-list");
  if(!box)return;
  if(!state.certificates.length){box.innerHTML=`<div class="empty-state"><div class="empty-state-icon">◇</div><h4>No certificates yet</h4><p>Certificates issued after attendance will appear here.</p></div>`;return;}
  box.innerHTML=state.certificates.map(c=>`<div class="registration-row"><div class="registration-row-main"><div><strong>${escapeHtml(c.eventTitle||"Event")}</strong><span class="registration-status">Issued</span></div><p>Issued: ${escapeHtml(formatDate(c.issuedAt))}</p><small>Certificate ID: NXT-${escapeHtml(String(c.verificationCode||c.id||"").toUpperCase())}</small></div><div style="display:flex;gap:8px;align-items:center">${c.certificateUrl?`<a class="qr-button" href="${escapeHtml(c.certificateUrl)}" target="_blank" rel="noopener">Download</a>`:""}${c.verificationCode?`<a class="qr-button" href="certificate-verify.html?code=${encodeURIComponent(c.verificationCode)}" target="_blank" rel="noopener">Verify</a>`:""}</div></div>`).join("");
}

function formatDate(value) {
  if (!value) return "Date unavailable";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");

  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    elements.toast.classList.remove("show");
  }, 2800);
}

async function loadDashboardData() {
  const token = localStorage.getItem("nxture_token");

  /*
    These endpoints are the fixed contracts for the backend layer.
    The dashboard never creates local fake event/registration data.
  */
  if (!token) {
    // The frontend can still be previewed without authentication.
    // Once backend auth is active, this route will be protected by the server.
    renderStats();
    renderEvents();
    renderRegistrations();
    renderCertificates();
    return;
  }

  try {
    const response = await fetch("/api/student/dashboard", {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error("Unable to load dashboard data.");
    }

    const data = await response.json();

    if (data.profile && data.profile.role === "student") {
      state.user = data.profile;
      localStorage.setItem("nxture_user", JSON.stringify(data.profile));
      renderUser(data.profile);
    }

    state.events = Array.isArray(data.events) ? data.events : [];
    state.registrations = Array.isArray(data.registrations) ? data.registrations : [];
    state.attendance = Array.isArray(data.attendance) ? data.attendance : [];
    state.certificates = Array.isArray(data.certificates) ? data.certificates : [];
    state.notifications = Array.isArray(data.notifications) ? data.notifications : [];

    renderStats();
    renderEvents();
    renderRegistrations();
    renderCertificates();
    loadTeamInvitations();
    loadParticipantEventWork();
  } catch {
    // Keep zero/empty values. Never replace unavailable data with dummy data.
    state.events = [];
    state.registrations = [];
    state.attendance = [];
    state.certificates = [];
    state.notifications = [];
    renderStats();
    renderEvents();
    renderRegistrations();
    renderCertificates();
    loadTeamInvitations();
  }
}

document.getElementById("refresh-event-work")?.addEventListener("click",async()=>{await loadDashboardData();});
window.setInterval(()=>{if(document.visibilityState==="visible"&&localStorage.getItem("nxture_token"))loadParticipantEventWork();},60000);
document.getElementById("student-modal-close").addEventListener("click",closeEventModal);
document.getElementById("student-modal-cancel").addEventListener("click",closeEventModal);
document.getElementById("student-modal-register").addEventListener("click",registerCurrentEvent);
document.getElementById("student-team-create").addEventListener("click",createEventTeam);
document.getElementById("student-team-search").addEventListener("input",searchTeamStudents);
document.getElementById("student-event-modal").addEventListener("click",e=>{if(e.target.id==="student-event-modal")closeEventModal();});
document.getElementById("student-qr-close").addEventListener("click",closeRegistrationQr);
document.getElementById("student-qr-close-action").addEventListener("click",closeRegistrationQr);
document.getElementById("student-qr-modal").addEventListener("click",e=>{if(e.target.id==="student-qr-modal")closeRegistrationQr();});

document.getElementById("logout-button").addEventListener("click", () => {
  localStorage.removeItem("nxture_token");
  localStorage.removeItem("nxture_user");
  window.location.href = "login.html";
});



function phaseDateLabel(phase){const a=phase.startDate?formatDate(phase.startDate):"";const b=phase.endDate?formatDate(phase.endDate):"";return [a,b].filter(Boolean).join(" → ")||"Schedule not announced";}
function phaseCanAcceptWork(phase){if(String(phase.status||"").toLowerCase()!=="active")return false;const now=Date.now();if(phase.startDate){const d=new Date(phase.startDate);if(!Number.isNaN(d.getTime())&&now<d.getTime())return false;}if(phase.endDate){const d=new Date(/^\d{4}-\d{2}-\d{2}$/.test(phase.endDate)?phase.endDate+"T23:59:59":phase.endDate);if(!Number.isNaN(d.getTime())&&now>d.getTime())return false;}return true;}
async function loadParticipantEventWork(){
 const root=document.getElementById("participant-event-work-list");if(!root)return;
 if(!state.registrations.length){root.innerHTML='<div class="work-empty"><strong>No registered events yet.</strong><span>Register for an event to see its phase schedule and requirements here.</span></div>';return;}
 root.innerHTML='<div class="work-loading">Loading your event tasks…</div>';
 const cards=await Promise.all(state.registrations.map(async reg=>{
  const phases=Array.isArray(reg.phases)?reg.phases:[],teamMode=String(reg.registrationMode||"individual").toLowerCase()==="team";let submissions=[],team=null,members=[];
  try{
   if(teamMode){const td=await teamApi("/api/student/events/"+reg.eventId+"/team");team=td.team||null;members=td.members||[];if(team){const sd=await teamApi("/api/student/events/"+reg.eventId+"/team/submissions");submissions=sd.submissions||[];}}
   else{const response=await fetch("/api/student/events/"+reg.eventId+"/submissions",{headers:{Authorization:"Bearer "+localStorage.getItem("nxture_token")}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||"Could not load submissions.");submissions=data.submissions||[];}
  }catch(error){return '<article class="participant-event-card"><h4>'+escapeHtml(reg.eventTitle||"Event")+'</h4><p class="work-error-text">'+escapeHtml(error.message)+'</p></article>';}
  const captain=team&&Number(team.captainId)===Number(state.user?.id),accepted=members.filter(m=>m.status==="accepted");
  const phaseCards=phases.length?phases.map((phase,index)=>{
   const related=submissions.filter(x=>Number(x.phaseId)===Number(phase.id)).sort((a,b)=>new Date(b.submittedAt||0)-new Date(a.submittedAt||0)),latest=related[0],open=phaseCanAcceptWork(phase),allowed=teamMode?Boolean(captain&&open):open;
   const status=latest?"Submitted":open?"Submission open":String(phase.status||"upcoming").replaceAll("_"," ");
   const history=related.length?'<div class="participant-submission-history">'+related.map(x=>'<div class="participant-submission-item"><div><strong>Version '+Number(x.submissionNumber||1)+' · '+escapeHtml(x.fileName||"Submission")+'</strong><small>'+escapeHtml(x.submittedAt||"")+(x.submittedBy?" · "+escapeHtml(x.submittedBy):"")+'</small>'+(x.evaluationStatus==="evaluated"?'<p class="participant-feedback">Faculty feedback: '+(x.score!==null&&x.score!==undefined?escapeHtml(String(x.score)+"/100 · "):"")+escapeHtml(x.evaluationRemarks||"Reviewed")+'</p>':"")+'</div><a href="'+escapeHtml(x.fileUrl||"#")+'" target="_blank" rel="noopener">View file ↗</a></div>').join("")+'</div>':'<p class="work-no-submission">No deliverable submitted for this phase yet.</p>';
   const form=allowed?'<form class="participant-phase-form" data-event-id="'+Number(reg.eventId)+'" data-phase-id="'+Number(phase.id)+'" data-team="'+(teamMode?"1":"0")+'"><label>Upload deliverable <input name="submission" type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.zip" required></label><label>Notes (optional) <input name="notes" type="text" maxlength="500" placeholder="Add a note for reviewers"></label><button class="primary-button" type="submit">'+(latest?"Upload resubmission":"Submit phase deliverable")+'</button><small class="participant-upload-message" aria-live="polite"></small></form>':(teamMode&&!team?'<p class="work-no-submission">Join or create a team for this event before submitting.</p>':teamMode&&!captain?'<p class="work-no-submission">Only the team captain submits deliverables. You can view the history here.</p>':!open?'<p class="work-no-submission">Submission opens when the coordinator marks this phase active and within its scheduled dates.</p>':"");
   return '<article class="participant-phase-card"><div class="participant-phase-top"><div><span class="phase-index">PHASE '+(index+1)+'</span><h5>'+escapeHtml(phase.phaseName||("Phase "+(index+1)))+'</h5></div><span class="work-state '+(latest?"work-submitted":open?"work-open":"work-pending")+'">'+escapeHtml(status)+'</span></div><p class="participant-phase-instructions">'+escapeHtml(phase.description||"The coordinator has not added instructions yet.")+'</p><small class="participant-deadline">Schedule: '+escapeHtml(phaseDateLabel(phase))+'</small>'+form+history+'</article>';
  }).join(""):'<div class="work-empty"><strong>Phase schedule not published yet.</strong><span>Phase requirements will appear once the coordinator adds them.</span></div>';
  const teamNote=teamMode?'<div class="participant-team-note">'+(team?("Team #"+Number(team.id)+" · "+accepted.length+" accepted member(s) · "+(captain?"You are the captain":"Captain-led submissions")):"You are not yet part of an accepted team.")+'</div>':"";
  return '<article class="participant-event-card"><div class="participant-event-head"><div><span class="section-label">'+(teamMode?"TEAM EVENT":"INDIVIDUAL EVENT")+'</span><h4>'+escapeHtml(reg.eventTitle||"Event")+'</h4><p>'+escapeHtml(reg.organizerCollege||"")+' · '+escapeHtml(formatDate(reg.date))+'</p></div><span class="work-state">'+phases.length+' phase(s)</span></div>'+teamNote+'<div class="participant-phase-grid">'+phaseCards+'</div></article>';
 }));
 root.innerHTML=cards.join("");
 root.querySelectorAll(".participant-phase-form").forEach(form=>form.addEventListener("submit",async ev=>{
  ev.preventDefault();const f=ev.currentTarget,button=f.querySelector("button"),msg=f.querySelector(".participant-upload-message"),file=f.querySelector('input[type="file"]').files[0];if(!file)return;
  const body=new FormData();body.append("submission",file);body.append("notes",f.querySelector('input[name="notes"]').value);button.disabled=true;msg.textContent="Uploading…";
  const eventId=f.dataset.eventId,phaseId=f.dataset.phaseId,isTeam=f.dataset.team==="1",url=isTeam?"/api/student/events/"+eventId+"/phases/"+phaseId+"/team-submissions":"/api/student/events/"+eventId+"/phases/"+phaseId+"/submissions";
  try{const response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+localStorage.getItem("nxture_token")},body});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||"Unable to upload deliverable.");msg.textContent=data.message||"Deliverable submitted.";await loadParticipantEventWork();}catch(error){msg.textContent=error.message;button.disabled=false;}
 }));
}
async function teamApi(url,options={}){const response=await fetch(url,{...options,headers:{...(options.body instanceof FormData?{}:{"Content-Type":"application/json"}),Authorization:"Bearer "+localStorage.getItem("nxture_token"),...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||"Team request failed.");return data;}
async function createEventTeam(){if(!currentEvent)return;const button=document.getElementById("student-team-create");button.disabled=true;try{const paymentReference=document.getElementById("student-payment-reference").value.trim();if(currentEvent.isPaid&&!paymentReference)throw new Error("Enter the payment transaction/UTR reference before creating the team.");const data=await teamApi("/api/student/events/"+currentEvent.id+"/teams",{method:"POST",body:JSON.stringify({paymentReference})});showToast(data.message);await loadEventTeam(currentEvent.id);}catch(e){showToast(e.message);}finally{button.disabled=false;}}
async function loadEventTeam(eventId){
  const box=document.getElementById("student-team-content");
  try{
    const data=await teamApi("/api/student/events/"+eventId+"/team");
    if(!data.team){
      box.innerHTML="<p>You are not part of a team for this event yet. Create one to become captain.</p>";
      document.getElementById("student-team-create").hidden=false;
      return;
    }
    const isCaptain=Number(data.team.captainId)===Number(state.user?.id);
    const accepted=data.members.filter(m=>m.status==="accepted");
    const pending=data.members.filter(m=>m.status==="invited");
    const activePhases=(currentEvent?.phases||[]).filter(p=>String(p.status).toLowerCase()==="active");
    const phaseOptions=activePhases.map(p=>'<option value="'+Number(p.id)+'">'+escapeHtml(p.phaseName||"Phase")+'</option>').join("");
    const submissionsData=await teamApi("/api/student/events/"+eventId+"/team/submissions");
    const submissions=submissionsData.submissions||[];
    const phaseProgress=(currentEvent?.phases||[]).map(p=>{const latest=submissions.find(s=>Number(s.phaseId)===Number(p.id));const deadline=p.endDate?new Date(/^\d{4}-\d{2}-\d{2}$/.test(p.endDate)?p.endDate+"T23:59:59":p.endDate):null;const expired=deadline&&!Number.isNaN(deadline.getTime())&&Date.now()>deadline.getTime();const statusLabel=latest?"Submitted · v"+Number(latest.submissionNumber):expired?"Deadline passed":String(p.status||"upcoming").toLowerCase()==="active"?"Awaiting submission":String(p.status||"upcoming");const dates=[p.startDate?formatDate(p.startDate):"",p.endDate?formatDate(p.endDate):""].filter(Boolean).join(" → ");return '<div class="team-phase-progress"><div><strong>'+escapeHtml(p.phaseName||"Phase")+'</strong><small>'+escapeHtml(p.description||"")+(dates?" · "+escapeHtml(dates):"")+'</small></div><span>'+escapeHtml(statusLabel)+'</span></div>';}).join("");
    const history=submissions.length?submissions.map(s=>'<div class="team-submission-row"><div><strong>'+escapeHtml(s.phaseName)+' · Version '+Number(s.submissionNumber)+'</strong><small>Submitted by '+escapeHtml(s.submittedBy)+' · '+escapeHtml(s.submittedAt)+'</small>'+(s.notes?'<p>'+escapeHtml(s.notes)+'</p>':'')+(s.evaluationStatus==="evaluated"?'<p class="team-evaluation-feedback"><strong>Faculty evaluation:</strong> '+(s.score!==null&&s.score!==undefined?escapeHtml(String(s.score)+"/100")+" · ":'')+escapeHtml(s.evaluationRemarks||"Reviewed")+"</p>":'<p class="team-evaluation-feedback">Awaiting faculty evaluation.</p>')+'</div><a href="'+escapeHtml(s.fileUrl)+'" target="_blank" rel="noopener">View file ↗</a></div>').join(""):'<p class="team-submission-empty">No phase deliverables submitted yet.</p>';
    const uploadForm=isCaptain&&activePhases.length?'<form id="team-phase-submission-form" class="team-phase-form"><label>Active phase<select name="phaseId" required>'+phaseOptions+'</select></label><label>Deliverable (PDF, PPT, PPTX, DOC, DOCX or ZIP)<input name="submission" type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.zip" required></label><label>Notes (optional)<input name="notes" type="text" maxlength="500" placeholder="Add a note for the reviewers"></label><button class="primary-button" type="submit">Submit team deliverable</button><small id="team-phase-submission-message" aria-live="polite"></small></form>':(isCaptain?'<p class="team-submission-empty">No phase is currently accepting submissions. Check the phase schedule for upcoming deadlines.</p>':'<p class="team-submission-empty">Only the team captain can upload or resubmit deliverables. You can view the team submission history below.</p>');
    box.innerHTML='<div class="team-overview"><strong>Team #'+Number(data.team.id)+'</strong><span>'+accepted.length+'/'+Number(currentEvent?.teamSize||4)+' members accepted</span><span class="team-lock-state">'+(data.team.status==="forming"?"Membership open":"Membership locked")+'</span></div><ul class="team-member-list">'+data.members.map(m=>'<li><span>'+escapeHtml((m.firstName||"")+" "+(m.lastName||""))+'</span><small>'+(m.role==="captain"?"Captain":escapeHtml(m.status))+'</small></li>').join("")+'</ul>'+(pending.length?'<p>'+pending.length+' invitation(s) awaiting response.</p>':'')+(isCaptain&&data.team.status==="forming"?'<button type="button" id="student-team-add-member" class="secondary-button">＋ Invite members</button>':'')+'<section class="team-phase-work"><h4>Team phase deliverables</h4><p>Each resubmission is saved as a new version; earlier files remain available.</p><div class="team-phase-progress-list">'+(phaseProgress||'<p class="team-submission-empty">No phases have been published.</p>')+'</div>'+uploadForm+'<div class="team-submission-history"><h5>Submission history</h5>'+history+'</div></section>';
    document.getElementById("student-team-create").hidden=true;
    const add=document.getElementById("student-team-add-member");
    if(add)add.onclick=()=>{document.getElementById("student-team-search-area").hidden=false;document.getElementById("student-team-search").focus();};
    const form=document.getElementById("team-phase-submission-form");
    if(form)form.onsubmit=async ev=>{
      ev.preventDefault();
      const message=document.getElementById("team-phase-submission-message");
      const file=form.elements.submission.files[0];
      if(!file)return;
      const body=new FormData();
      body.append("submission",file);
      body.append("notes",form.elements.notes.value);
      message.textContent="Uploading team deliverable…";
      const submitButton=form.querySelector("button[type=submit]");
      submitButton.disabled=true;
      try{
        const phaseId=form.elements.phaseId.value;
        const result=await teamApi("/api/student/events/"+eventId+"/phases/"+phaseId+"/team-submissions",{method:"POST",body});
        showToast(result.message);
        await loadEventTeam(eventId);
      }catch(error){message.textContent=error.message;}
      finally{submitButton.disabled=false;}
    };
  }catch(e){box.textContent=e.message;}
}
let teamSearchTimer=null;
async function searchTeamStudents(){const input=document.getElementById("student-team-search"),box=document.getElementById("student-team-search-results"),q=input.value.trim();if(q.length<2){box.innerHTML="";return;}try{const data=await teamApi("/api/student/team-directory?q="+encodeURIComponent(q));box.innerHTML=data.students.length?data.students.map(s=>"<div style='display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #555'><span>"+escapeHtml(s.firstName+" "+s.lastName)+" · "+escapeHtml(s.studentId||s.email)+"</span><button type='button' data-student-id='"+Number(s.id)+"'>Invite</button></div>").join(""):"<p>No verified students found.</p>";box.querySelectorAll("[data-student-id]").forEach(btn=>btn.onclick=async()=>{try{const data=await teamApi("/api/student/teams/"+(await teamApi("/api/student/events/"+currentEvent.id+"/team")).team.id+"/invitations",{method:"POST",body:JSON.stringify({studentId:Number(btn.dataset.studentId)})});showToast(data.message);btn.disabled=true;btn.textContent="Invited";await loadEventTeam(currentEvent.id);}catch(e){showToast(e.message);}});}catch(e){box.textContent=e.message;}}
async function loadTeamInvitations(){const box=document.getElementById("team-invitations-list");if(!box)return;try{const data=await teamApi("/api/student/team-invitations");box.innerHTML=data.invitations.length?data.invitations.map(i=>"<div style='display:flex;justify-content:space-between;gap:12px;align-items:center;padding:12px 0;border-bottom:1px solid rgba(255,255,255,.12)'><div><strong>"+escapeHtml(i.eventTitle)+"</strong><p>Invited by "+escapeHtml(i.captainName)+" ("+escapeHtml(i.captainEmail)+")</p></div><div><button type='button' data-invite='"+i.invitationId+"' data-action='accept'>Accept</button> <button type='button' data-invite='"+i.invitationId+"' data-action='decline'>Decline</button></div></div>").join(""):"<p>No pending invitations.</p>";box.querySelectorAll("[data-invite]").forEach(btn=>btn.onclick=async()=>{try{let paymentReference="";if(btn.dataset.action==="accept"){const invitation=data.invitations.find(x=>String(x.invitationId)===String(btn.dataset.invite));const event=state.events.find(x=>String(x.id)===String(invitation?.eventId));if(event?.isPaid){paymentReference=window.prompt("Enter your payment transaction/UTR reference for this paid event:")||"";if(!paymentReference.trim())return;}}const data=await teamApi("/api/student/team-invitations/"+btn.dataset.invite+"/respond",{method:"POST",body:JSON.stringify({action:btn.dataset.action,paymentReference})});showToast(data.message);loadTeamInvitations();if(currentEvent)loadEventTeam(currentEvent.id);}catch(e){showToast(e.message);}});}catch(e){box.textContent=e.message;}}

function renderNotifications() {
  let panel = document.getElementById("notifications-panel");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "notifications-panel";
    panel.hidden = true;
    panel.style.cssText = "position:fixed;right:24px;top:78px;width:min(380px,calc(100vw - 32px));max-height:70vh;overflow:auto;background:#fff;border:1px solid #dfe9e6;border-radius:16px;box-shadow:0 18px 50px rgba(20,50,45,.16);z-index:1000;padding:16px;";
    document.body.appendChild(panel);
  }
  if (!state.notifications.length) {
    panel.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center"><strong>Notifications</strong><button data-close-notifications style="border:0;background:none;cursor:pointer">✕</button></div><div style="padding:28px 4px;color:#75837f;text-align:center">No notifications yet.</div>';
  } else {
    panel.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><strong>Notifications</strong><span><button data-close-notifications style="border:0;background:none;cursor:pointer">✕</button><button id="mark-all-notifications" style="border:0;background:none;color:#16796b;cursor:pointer">Mark all read</button></span></div>' + state.notifications.map(n => `<div data-notification-id="${escapeHtml(String(n.id))}" style="padding:12px 2px;border-bottom:1px solid #edf2f0;${n.readAt ? '' : 'background:#f4faf8;'}"><strong>${escapeHtml(n.title)}</strong><p style="margin:5px 0;color:#65746f;font-size:13px">${escapeHtml(n.message)}</p><small style="color:#899590">${escapeHtml(new Date(n.createdAt).toLocaleString('en-IN'))}</small></div>`).join('');
    panel.querySelectorAll('[data-notification-id]').forEach(item => item.addEventListener('click', async () => {
      const id = item.dataset.notificationId;
      await fetch('/api/student/notifications/read',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${localStorage.getItem('nxture_token')}`},body:JSON.stringify({id})});
      const n = state.notifications.find(x => String(x.id) === id); if (n) n.readAt = new Date().toISOString();
      renderStats(); renderNotifications();
    }));
    const mark = document.getElementById('mark-all-notifications');
    if (mark) mark.addEventListener('click', async () => {
      await fetch('/api/student/notifications/read',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${localStorage.getItem('nxture_token')}`},body:'{}'});
      state.notifications.forEach(n => n.readAt = new Date().toISOString());
      renderStats(); renderNotifications();
    });
  }
  panel.hidden = false;
  panel.querySelector("[data-close-notifications]")?.addEventListener("click",()=>{panel.hidden=true;});
}

document.getElementById("notification-button").addEventListener("click", renderNotifications);

document.getElementById("profile-action").addEventListener("click", () => {
  document.getElementById("profile").scrollIntoView({ behavior: "smooth" });
});

elements.search.addEventListener("input", renderEvents);
elements.filter.addEventListener("change", renderEvents);

const mobileMenu = document.getElementById("mobile-menu");
const sidebar = document.getElementById("sidebar");

mobileMenu.addEventListener("click", () => {
  sidebar.classList.toggle("open");
});

sidebar.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => {
    sidebar.classList.remove("open");
  });
});

state.user = getStoredUser();
renderUser(state.user);
renderStats();
renderEvents();
renderRegistrations();
loadDashboardData();
window.setInterval(loadDashboardData, 15000);


function initAiAssistant(){
 const open=document.getElementById('ai-assistant-open'),close=document.getElementById('ai-assistant-close'),panel=document.getElementById('ai-assistant-panel'),form=document.getElementById('ai-assistant-form'),input=document.getElementById('ai-assistant-input'),messages=document.getElementById('ai-assistant-messages');
 if(!open||!close||!panel||!form||!input||!messages)return;
 let contextEventId=null;const history=[];
 const addMessage=(text,type)=>{const div=document.createElement('div');div.className='ai-message '+(type==='user'?'ai-user':'ai-bot');div.textContent=text;messages.appendChild(div);messages.scrollTop=messages.scrollHeight;return div;};
 open.addEventListener('click',()=>{panel.hidden=false;input.focus();});close.addEventListener('click',()=>{panel.hidden=true;});
 form.addEventListener('submit',async e=>{
  e.preventDefault();const query=input.value.trim();if(!query)return;
  addMessage(query,'user');input.value='';input.disabled=true;form.querySelector('button').disabled=true;
  const thinking=addMessage('Thinking through your NXTURE data...','bot'),priorHistory=history.slice(-24);
  try{
   const response=await fetch('/api/student/ai-assistant',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.getItem('nxture_token')},body:JSON.stringify({query,contextEventId,history:priorHistory})});
   const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||'Unable to answer right now.');
   thinking.textContent=data.answer||'I could not find that information in NXTURE.';if(data.eventId)contextEventId=data.eventId;
   history.push({role:'user',content:query},{role:'assistant',content:data.answer||''});
  }catch(error){thinking.textContent=error.message||'Unable to answer right now.';history.push({role:'user',content:query},{role:'assistant',content:thinking.textContent});}
  finally{input.disabled=false;form.querySelector('button').disabled=false;input.focus();}
 });
}
document.addEventListener('DOMContentLoaded',initAiAssistant);


const studentFeedbackForm=document.getElementById("student-feedback-form");
if(studentFeedbackForm) studentFeedbackForm.addEventListener("submit",async event=>{event.preventDefault();const status=document.getElementById("feedback-status"),button=studentFeedbackForm.querySelector("button[type=submit]");button.disabled=true;status.textContent="Sending feedback…";try{const response=await fetch("/api/student/feedback",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${localStorage.getItem("nxture_token")}`},body:JSON.stringify({rating:Number(document.getElementById("feedback-rating").value),message:document.getElementById("feedback-message").value.trim()})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Unable to submit feedback.");status.textContent=data.message;studentFeedbackForm.reset();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}});
