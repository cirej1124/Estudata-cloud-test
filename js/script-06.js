
(function(){
 function getActiveStudents(){
  if(typeof getStudentsForCurrentClass==='function') return getStudentsForCurrentClass();
  const cls=typeof getCurrentClass==='function'?getCurrentClass():null;
  return (typeof appData!=='undefined'?appData.students:[]).filter(st=>!cls?.id||st.classId===cls.id);
 }
 function saveGuardianField(){
  const id=document.getElementById('profStudentName')?.dataset.studentId;
  const st=(typeof appData!=='undefined'?appData.students:[]).find(x=>String(x.id)===String(id));
  if(!st)return;
  st.parentGuardianName=document.getElementById('profGuardianName')?.value.trim()||'';
  st.parentGuardianPhone=document.getElementById('profGuardianPhone')?.value.trim()||'';
  if(typeof saveToStorage==='function')saveToStorage();
  const el=document.getElementById('profGuardianSaveStatus');if(el)el.textContent='Saved';
 }
 document.addEventListener('input',e=>{if(e.target?.id==='profGuardianName'||e.target?.id==='profGuardianPhone')saveGuardianField();});
 function selectedGroup(){return document.getElementById('parentNotifyAttendanceGroup')?.value||'Present';}
 function attendanceTemplate(group,date){
  const dateText=date?new Date(date+'T00:00:00').toLocaleDateString():new Date().toLocaleDateString();
  const templates={
   Present:'Good day, Parent/Guardian. This is to inform you that {student} was marked PRESENT in class on {date}. Thank you for your continued support.',
   Absent:'Good day, Parent/Guardian. Our attendance record shows that {student} was marked ABSENT from class on {date}. Kindly check on your child and contact the teacher if there is a reason or concern we should know about. Thank you.',
   Late:'Good day, Parent/Guardian. This is to inform you that {student} was marked LATE in class on {date}. Kindly remind your child about arriving on time. Thank you for your support.'
  };
  return (templates[group]||templates.Present).replaceAll('{date}',dateText);
 }
 function refreshGeneratedMessage(){
  const area=document.getElementById('parentNotifyMessage');if(!area)return;
  const date=document.getElementById('attendanceDate')?.value;
  const group=selectedGroup();
  const template=attendanceTemplate(group,date);
  area.value=template;
  area.dataset.generatedGroup=group;
 }
 function getSavedAttendanceTargets(){
  const date=document.getElementById('attendanceDate')?.value;
  const record=date&&appData.attendance?appData.attendance[date]:null;
  if(!date||!record||!record._period) return {date,record:null,students:[],error:'Save attendance for the selected date before preparing parent notifications.'};
  const group=selectedGroup();
  const students=getActiveStudents().filter(st=>{
   let status=null;
   if(typeof getRecordedAttendanceStatus==='function') status=getRecordedAttendanceStatus(date,st.id);
   else status=record[st.id]||null;
   return status===group;
  });
  return {date,record,students,error:null,group};
 }
 function updateAttendanceGroupCount(){
  const wrap=document.getElementById('parentNotifyAttendanceGroupWrap');
  const mode=document.getElementById('parentNotifyMode')?.value||'individual';
  wrap?.classList.toggle('hidden',mode!=='all');
  const count=document.getElementById('parentNotifyAttendanceCount');
  if(mode!=='all'||!count)return;
  const result=getSavedAttendanceTargets();
  if(result.error){count.textContent=result.error;return;}
  const withPhone=result.students.filter(st=>String(st.parentGuardianPhone||'').trim()).length;
  count.textContent=`${result.group}: ${result.students.length} student(s) · ${withPhone} guardian contact(s) available · ${result.students.length-withPhone} missing number(s)`;
 }
 window.openParentNotificationModal=function(){
  const modal=document.getElementById('parentNotificationModal');if(!modal)return;
  modal.classList.remove('hidden');
  const msg=document.getElementById('parentNotifyMessage');
  if(msg)refreshGeneratedMessage();
  renderParentNotifyRecipients();
 };
 window.closeParentNotificationModal=function(){document.getElementById('parentNotificationModal')?.classList.add('hidden');};
 window.renderParentNotifyRecipients=function(){
  const wrap=document.getElementById('parentNotifyRecipients');if(!wrap)return;
  const mode=document.getElementById('parentNotifyMode')?.value||'individual';
  updateAttendanceGroupCount();
  if(mode==='all'){
   if(!document.getElementById('parentNotifyMessage')?.value)refreshGeneratedMessage();
   wrap.innerHTML='<div class="p-3 rounded-lg bg-blue-50 border-2 border-blue-200 text-blue-950 text-sm font-semibold">One common message will be prepared separately for each guardian in the selected attendance group. Each message must be reviewed and sent by the teacher.</div>';return;
  }
  const students=getActiveStudents();
  wrap.innerHTML='<p class="text-sm font-extrabold text-slate-900">Select a student / guardian</p><div class="max-h-52 overflow-y-auto border-2 border-slate-300 rounded-lg divide-y">'+students.map(st=>{
   const label=document.createElement('span');
   return `<label class="flex items-center gap-3 p-3 text-sm text-slate-900"><input type="checkbox" class="parentNotifyStudent w-5 h-5" value="${String(st.id).replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"><span class="flex-1 font-semibold">${String(st.lastName||'')}, ${String(st.firstName||'')}</span><span class="text-xs ${st.parentGuardianPhone?'text-emerald-800':'text-rose-700'}">${st.parentGuardianPhone?'Number saved':'No number'}</span></label>`;
  }).join('')+'</div>';
 };
 document.getElementById('parentNotifyAttendanceGroup')?.addEventListener('change',()=>{refreshGeneratedMessage();updateAttendanceGroupCount();});
 document.getElementById('attendanceDate')?.addEventListener('change',refreshGeneratedMessage);
 function normalizePhone(raw){
  let n=String(raw||'').replace(/[^0-9+]/g,'');
  if(n.startsWith('+'))n=n.slice(1);
  if(n.startsWith('09')&&n.length===11)n='63'+n.slice(1);
  else if(n.startsWith('9')&&n.length===10)n='63'+n;
  return n;
 }
 window.prepareParentNotifications=function(){
  const mode=document.getElementById('parentNotifyMode')?.value||'individual';
  const channel=document.getElementById('parentNotifyChannel')?.value||'sms';
  const message=document.getElementById('parentNotifyMessage')?.value.trim();
  const out=document.getElementById('parentNotifyLaunchList');
  if(!message){alert('Please enter a message first.');return;}
  let targets=[];let skipped=0;let groupLabel='';
  if(mode==='all'){
   const result=getSavedAttendanceTargets();
   if(result.error){alert(result.error);return;}
   targets=result.students;groupLabel=result.group;skipped=targets.filter(st=>!String(st.parentGuardianPhone||'').trim()).length;
   targets=targets.filter(st=>String(st.parentGuardianPhone||'').trim());
  }else{
   const ids=[...document.querySelectorAll('.parentNotifyStudent:checked')].map(x=>x.value);
   const chosen=getActiveStudents().filter(st=>ids.includes(String(st.id)));
   skipped=chosen.filter(st=>!String(st.parentGuardianPhone||'').trim()).length;
   targets=chosen.filter(st=>String(st.parentGuardianPhone||'').trim());
  }
  if(!targets.length){alert(mode==='all'?'No guardians with saved contact numbers were found in this attendance group.':'Select at least one student with a saved guardian contact number.');return;}
  out.innerHTML='';
  const heading=document.createElement('div');heading.className='p-3 bg-slate-100 border-2 border-slate-300 rounded-lg text-slate-900';
  heading.innerHTML=`<p class="font-extrabold">${mode==='all'?'Common attendance message — '+groupLabel:'Individual parent messages'}</p><p class="text-sm mt-1">${targets.length} message(s) ready${skipped?` · ${skipped} student(s) skipped because no contact number is saved`:''}. Review each conversation and tap Send.</p>`;out.append(heading);
  targets.forEach(st=>{
   const phone=normalizePhone(st.parentGuardianPhone);
   if(!phone){skipped++;return;}
   const studentName=`${st.firstName||''} ${st.lastName||''}`.trim();
   const body=message.replaceAll('{student}',studentName).replaceAll('{date}',(document.getElementById('attendanceDate')?.value?new Date(document.getElementById('attendanceDate').value+'T00:00:00').toLocaleDateString():new Date().toLocaleDateString()));
   const url=channel==='whatsapp'?'https://wa.me/'+phone+'?text='+encodeURIComponent(body):'sms:'+phone+'?body='+encodeURIComponent(body);
   const card=document.createElement('div');card.className='p-3 border-2 border-slate-300 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3';
   const label=document.createElement('span');label.className='text-sm font-bold text-slate-900';label.textContent=`${st.lastName||''}, ${st.firstName||''} — ${st.parentGuardianName||'Guardian'} (${st.parentGuardianPhone})`;
   const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.className='shrink-0 text-center px-4 py-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold border-2 border-emerald-900';a.textContent=channel==='whatsapp'?'Open WhatsApp & Send':'Open SMS & Send';
   card.append(label,a);out.append(card);
  });
 };
})();
