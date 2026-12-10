
// --- Personal app color themes ---
function applyAppTheme(theme, persist=true){
  const allowed=['blue','ocean','emerald','purple','rose','amber','slate','indigo'];
  theme=allowed.includes(theme)?theme:'blue';
  document.body.classList.remove(...allowed.map(x=>'theme-'+x));
  document.body.classList.add('theme-'+theme);
  document.querySelectorAll('input[name="appColorTheme"]').forEach(r=>r.checked=(r.value===theme));
  if(persist) localStorage.setItem('classhub_app_theme',theme);
}
function previewAppTheme(theme){ applyAppTheme(theme,true); }
function initializeAppTheme(){ applyAppTheme(localStorage.getItem('classhub_app_theme')||'blue',false); }

// Student Portal is intentionally disabled while under maintenance.
let studentPortalMaintenanceOpen = false;
let studentPortalMaintenanceHistoryPushed = false;

function openStudentPortalMaintenance() {
    const overlay = document.getElementById('studentPortalMaintenanceOverlay');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    overlay.classList.add('flex');
    studentPortalMaintenanceOpen = true;
    if (!studentPortalMaintenanceHistoryPushed) {
        try { history.pushState({ studentPortalMaintenance: true }, '', location.href); } catch (e) {}
        studentPortalMaintenanceHistoryPushed = true;
    }
    setTimeout(() => overlay.querySelector('button[title="Close"]')?.focus(), 0);
}

function closeStudentPortalMaintenance(fromPopState = false) {
    const overlay = document.getElementById('studentPortalMaintenanceOverlay');
    if (!overlay) return;
    overlay.classList.add('hidden');
    overlay.classList.remove('flex');
    studentPortalMaintenanceOpen = false;
    if (studentPortalMaintenanceHistoryPushed) {
        studentPortalMaintenanceHistoryPushed = false;
        if (!fromPopState) {
            try { history.back(); } catch (e) {}
        }
    }
}

window.addEventListener('popstate', function() {
    if (studentPortalMaintenanceOpen) closeStudentPortalMaintenance(true);
});

document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && studentPortalMaintenanceOpen) closeStudentPortalMaintenance();
});

// --- E-Class Record Excel Import (robust version) ---
let importEClassWorkbook = null;
let importEClassLoading = false;
let importEClassDryRunRows = null; // cached per-learner add/merge/ignore plan for the loaded file

function ensureXLSXReady(callback){
  if(typeof XLSX !== 'undefined'){ callback(true); return; }
  const existing=document.getElementById('xlsxFallbackLoader');
  if(existing){ existing.addEventListener('load',()=>callback(typeof XLSX!=='undefined'),{once:true}); existing.addEventListener('error',()=>callback(false),{once:true}); return; }
  const s=document.createElement('script');
  s.id='xlsxFallbackLoader';
  s.src='https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  s.onload=()=>callback(typeof XLSX!=='undefined');
  s.onerror=()=>callback(false);
  document.head.appendChild(s);
}
function openImportEClassRecord(){
  const m=document.getElementById('importEClassModal'); if(!m)return;
  m.classList.remove('hidden'); m.classList.add('flex');
  importEClassWorkbook=null; importEClassLoading=false; importEClassDryRunRows=null;
  const box=document.getElementById('importEClassPreview'); if(box){box.classList.remove('hidden');box.innerHTML='<span class="text-slate-500">Choose an Excel E-Class Record. The file will be checked before import.</span>';}
  const planBox=document.getElementById('importEClassStudentPlan'); if(planBox){planBox.classList.add('hidden');planBox.innerHTML='';}
  const btn=document.getElementById('importEClassSubmitBtn'); if(btn)btn.disabled=true;
}
function closeImportEClassRecord(){
  const m=document.getElementById('importEClassModal'); if(!m)return;
  m.classList.add('hidden'); m.classList.remove('flex'); importEClassWorkbook=null; importEClassLoading=false; importEClassDryRunRows=null;
  const f=document.getElementById('importEClassFile'); if(f)f.value='';
  const planBox=document.getElementById('importEClassStudentPlan'); if(planBox){planBox.classList.add('hidden');planBox.innerHTML='';}
  const btn=document.getElementById('importEClassSubmitBtn'); if(btn)btn.disabled=true;
}
function importEClassNormalizeName(v){
  return String(v??'').replace(/\u00a0/g,' ').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').replace(/[,]+/g,',').trim().toLowerCase();
}
function importEClassNameVariants(v){
  const raw=importEClassNormalizeName(v).replace(/^\d+[.)\-:]?\s*/,'');
  const variants=new Set([raw]);
  if(raw.includes(',')){
    const parts=raw.split(',').map(x=>x.trim()).filter(Boolean);
    if(parts.length>=2) variants.add(importEClassNormalizeName(parts.slice(1).join(' ')+' '+parts[0]));
  } else {
    const parts=raw.split(' ').filter(Boolean);
    if(parts.length>=2) variants.add(importEClassNormalizeName(parts.slice(1).join(' ')+' '+parts[0]));
  }
  return [...variants].filter(Boolean);
}
// Loose match key: same person written differently ("Dela Cruz, Juan" / "Juan Dela Cruz Jr." /
// "DELA CRUZ, JUAN P.") should still merge into one learner instead of becoming a duplicate.
// Strips accents, punctuation, generation suffixes and word order so only the set of name
// words is compared.
function importEClassStripDiacritics(s){
  return String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
}
function importEClassLooseKey(v){
  const cleaned=importEClassStripDiacritics(String(v??''))
    .toLowerCase()
    .replace(/^\d+[.)\-:]?\s*/,'')
    .replace(/[.,]/g,' ')
    .replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g,' ')
    .replace(/[^a-z\s]/g,' ')
    .replace(/\s+/g,' ')
    .trim();
  const words=cleaned.split(' ').filter(w=>w.length>1); // drop bare initials so "Juan P. Dela Cruz" ~ "Juan Dela Cruz"
  return words.length>=2?words.sort().join(' '):'';
}
function importEClassPeriodFromSheet(name, cls){
  const n=String(name||'').toLowerCase();
  if(/first quarter|quarter\s*1|\bq1\b/.test(n))return 'Q1';
  if(/second quarter|quarter\s*2|\bq2\b/.test(n))return 'Q2';
  if(/third quarter|quarter\s*3|\bq3\b/.test(n))return 'Q3';
  if(/fourth quarter|quarter\s*4|\bq4\b/.test(n))return 'Q4';
  if(/first term|term\s*1|\bt1\b/.test(n))return 'T1';
  if(/second term|term\s*2|\bt2\b/.test(n))return 'T2';
  if(/third term|term\s*3|\bt3\b/.test(n))return 'T3';
  return getActivePeriod(cls);
}
function importEClassFindHeaderRows(rows){
  let nameRow=-1,catRow=-1,subRow=-1,hpsRow=-1;
  for(let r=0;r<Math.min(rows.length,60);r++){
    const vals=(rows[r]||[]).map(v=>String(v??'').trim().toLowerCase());
    if(vals.some(v=>/learners'?\s*names?|student\s*names?|name\s*of\s*learner|learner\s*name|student\s*name/.test(v))) nameRow=r;
    if(vals.some(v=>/written\s*works?|performance\s*tasks?|examinations?|written\s*work|performance\s*task/.test(v))) catRow=r;
    if(vals.some(v=>/highest\s*possible\s*score|\bhps\b/.test(v))) hpsRow=r;
  }
  if(catRow<0){
    for(let r=0;r<Math.min(rows.length,60);r++){
      const text=(rows[r]||[]).map(v=>String(v??'')).join(' ').toLowerCase();
      if(/written\s*works?|performance\s*tasks?|examinations?/.test(text)){catRow=r;break;}
    }
  }
  if(nameRow<0){
    for(let r=0;r<Math.min(rows.length,80);r++){
      const vals=(rows[r]||[]).map(v=>String(v??'').trim());
      if(vals.filter(v=>v && /[a-zA-Z]/.test(v)).length>=2 && vals.some(v=>/^(no\.?|#|lrn|name|learner|student)/i.test(v))){nameRow=r;break;}
    }
  }
  subRow=catRow>=0?catRow+1:-1;
  return {nameRow,catRow,subRow,hpsRow};
}
function importEClassFindNameColumn(rows,hdr){
  const candidates=[];
  for(let c=0;c<Math.min(40,Math.max(20,(rows[hdr.nameRow]||[]).length));c++){
    let score=0;
    for(let r=Math.max(0,hdr.nameRow-2);r<Math.min(rows.length,hdr.nameRow+5);r++){
      const v=String(rows[r]?.[c]??'').trim().toLowerCase();
      if(/learners'?\s*names?|student\s*name|learner\s*name|name\s*of\s*learner/.test(v))score+=20;
      if(/lrn/.test(v))score-=3;
    }
    for(let r=hdr.nameRow+1;r<Math.min(rows.length,hdr.nameRow+12);r++){
      const v=String(rows[r]?.[c]??'').trim();
      if(v && /[a-zA-Z]/.test(v) && v.length>2 && !/^(male|female|total|learners?|students?|boys|girls|sex|gender)$/i.test(v))score+=1;
    }
    candidates.push({c,score});
  }
  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.score>0?candidates[0].c:1;
}
function importEClassCategoryForValue(v){
  const x=String(v||'').toLowerCase().replace(/[\n\r]+/g,' ');
  if(/written\s*works?|written\s*work|\bww\b/.test(x))return 'Quiz';
  if(/performance\s*tasks?|performance\s*task|\bpt\b/.test(x))return 'Performance';
  if(/examinations?|examination|summative\s*(test|assessment)|term\s*(exam|examination)|quarter(?:ly)?\s*(exam|examination)|periodic\s*(test|exam)|\bex\b|\bexam\b/.test(x))return 'Exam';
  return null;
}
function importEClassIsNonAssessmentTitle(v){
  const x=String(v||'').trim().toLowerCase();
  return !x || /^(total|ps\s*%|weight\s*%|ws|initial\s*grade|quarter(?:ly)?\s*grade|term\s*grade|final\s*grade|transmuted|descriptor|remarks|average|status|male|female|sex|gender|no\.?|lrn|learner|student|learners'?\s*names?)$/i.test(x);
}
function importEClassAssessmentTitleScore(title){
  const x=String(title||'').replace(/[\n\r]+/g,' ').replace(/\s+/g,' ').trim();
  let m=x.match(/(?:out\s*of|over|\/|of)\s*(\d+(?:\.\d+)?)(?!\d)/i);
  if(m)return Number(m[1]);
  m=x.match(/\b(\d{1,3})\s*(?:pts?|points?)\b/i); if(m)return Number(m[1]);
  return 0;
}
function importEClassClassifyTitle(title, sheetName, inheritedCat){
  const t=String(title||'').replace(/[\n\r]+/g,' ').replace(/\s+/g,' ').trim();
  const x=t.toLowerCase(); const sh=String(sheetName||'').toLowerCase();
  if(importEClassIsNonAssessmentTitle(t)) return {category:null,confidence:0,reason:'Non-assessment column'};
  const explicit=importEClassCategoryForValue(t); if(explicit) return {category:explicit,confidence:98,reason:'Assessment title explicitly identifies the category'};
  if(inheritedCat) return {category:inheritedCat,confidence:95,reason:'Column is under the workbook category header'};
  const exam=/summative\s*(test|assessment)|periodic\s*(test|exam)|quarter(?:ly)?\s*(exam|examination)|term\s*(exam|examination)|final\s*(exam|examination|test)|midterm|mid-term|prelim(?:inary)?\s*exam|prelim(?:inary)?\s*test|midyear|mid-year|end\s*of\s*(term|quarter)|\bexam\b|\bexamination\b/.test(x);
  const performance=/performance\s*tasks?|performance\s*task|project|portfolio|product|output|presentation|presented|demonstration|demonstrate|role\s*play|roleplay|debate|speech|oral\s*presentation|oral\s*report|reporting|research\s*project|experiment|laboratory|lab\b|practical|simulation|performance\s*output|one[- ]act\s*play|dramatization|recitation|interview|oral\s*defense|multimedia|video\s*output|poster|brochure|infographic|model|prototype|exhibit|exhibition|composition|writing\s*portfolio/.test(x);
  const written=/written\s*work|written\s*output|worksheet|activity\s*sheet|seatwork|exercise|quiz|short\s*quiz|long\s*quiz|test|written\s*test|assessment|item\s*analysis|identification|matching|multiple\s*choice|true\s*or\s*false|essay|paragraph|reflection|journal|written\s*reflection|recall|vocabulary|grammar|spelling|dictation|reading\s*check|reading\s*comprehension|oral\s*work|oral\s*recitation|recitation/.test(x);
  if(exam) return {category:'Exam',confidence:95,reason:'Title contains summative/term/examination indicator'};
  if(performance) return {category:'Performance',confidence:90,reason:'Title describes a product, performance, oral presentation, practical task, or project'};
  if(written) return {category:'Quiz',confidence:88,reason:'Title describes a written/oral class work or quiz-type assessment'};
  if(/exam|test|quarter|period|summative/.test(sh)) return {category:'Exam',confidence:65,reason:'Worksheet name suggests a test/examination period'};
  return {category:null,confidence:0,reason:'No reliable category indicator found'};
}
function importEClassAnalyzeSheet(rows,sheetName){
  const hdr=importEClassFindHeaderRows(rows); const nameCol=hdr.nameRow>=0?importEClassFindNameColumn(rows,hdr):1;
  let catRow=hdr.catRow, subRow=hdr.subRow, hpsRow=hdr.hpsRow;
  const columns=[]; let currentCat=null;
  const maxCols=Math.min(120,Math.max(...rows.slice(0,Math.min(rows.length,80)).map(r=>(r||[]).length),30));
  const scanRows=[];
  for(let r=0;r<Math.min(rows.length,60);r++){
    const text=(rows[r]||[]).map(v=>String(v??'')).join(' ');
    if(/written\s*works?|performance\s*tasks?|examinations?|summative\s*(test|assessment)|term\s*(exam|examination)/i.test(text))scanRows.push(r);
  }
  if(catRow<0 && scanRows.length) catRow=scanRows[0];
  if(hpsRow<0){
    for(let r=0;r<Math.min(rows.length,60);r++){ if((rows[r]||[]).some(v=>/highest\s*possible\s*score|^\s*hps\s*$/i.test(String(v??'')))){hpsRow=r;break;} }
  }
  if(catRow>=0){
    subRow=hdr.subRow>=0?hdr.subRow:catRow+1;
    const catVals=rows[catRow]||[], subVals=rows[subRow]||[], hpsVals=hpsRow>=0?(rows[hpsRow]||[]):[];
    for(let c=0;c<maxCols;c++){
      const direct=importEClassCategoryForValue(catVals[c]); if(direct) currentCat=direct;
      let title=String(subVals[c]??'').trim();
      if(!title || importEClassCategoryForValue(title) || importEClassIsNonAssessmentTitle(title)){
        const same=String(catVals[c]??'').trim();
        if(same && !importEClassCategoryForValue(same) && !importEClassIsNonAssessmentTitle(same)) title=same;
      }
      if(c===nameCol) continue;
      const cls=importEClassClassifyTitle(title,sheetName,currentCat);
      let hps=Number(hpsVals[c]); if(!Number.isFinite(hps)||hps<=0)hps=importEClassAssessmentTitleScore(title);
      if(cls.category && cls.confidence>=80 && title && hps>0) columns.push({c,category:cls.category,title,maxScore:hps,confidence:cls.confidence,reason:cls.reason});
    }
  }
  // Generic workbook fallback: inspect header rows and nearby numeric columns even when no ECR category row exists.
  if(!columns.length && hdr.nameRow>=0){
    const candidateRows=[];
    for(let r=Math.max(0,hdr.nameRow-5);r<Math.min(rows.length,hdr.nameRow+3);r++) candidateRows.push(r);
    for(let c=0;c<maxCols;c++){
      if(c===nameCol)continue;
      let best=null;
      for(const r of candidateRows){ const title=String(rows[r]?.[c]??'').trim(); if(!title)continue; const cls=importEClassClassifyTitle(title,sheetName,null); if(cls.category && (!best||cls.confidence>best.confidence)) best={...cls,title}; }
      if(!best)continue;
      let hps=0;
      for(let r=Math.max(0,hdr.nameRow-3);r<Math.min(rows.length,hdr.nameRow+8);r++){ const v=Number(rows[r]?.[c]); if(Number.isFinite(v)&&v>0&&v<=1000){ if(/hps|highest|score|points|out of/i.test(String(rows[r]?.[Math.max(0,c-1)]??'')))hps=v; } }
      if(!hps)hps=importEClassAssessmentTitleScore(best.title);
      if(hps>0)columns.push({c,category:best.category,title:best.title,maxScore:hps,confidence:best.confidence,reason:best.reason});
    }
  }
  // Remove duplicate columns while preserving order.
  const seen=new Set(); const unique=columns.filter(x=>{const k=x.c+'|'+x.title+'|'+x.category;if(seen.has(k))return false;seen.add(k);return true;});
  return {nameRow:hdr.nameRow,nameCol,catRow,subRow,hpsRow,columns:unique};
}
function importEClassAnalyzeWorkbook(workbook){
  return (workbook?.SheetNames||[]).map(sheetName=>{ const ws=workbook.Sheets[sheetName]; const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:true}); return {sheetName,rows,analysis:importEClassAnalyzeSheet(rows,sheetName)}; });
}

function importEClassEsc(v){return String(v??'').replace(/[<>&"']/g,m=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[m]));}
function importEClassCategoryLabel(cat){return cat==='Quiz'?'Written / Oral Works':cat==='Performance'?'Product / Performance Tasks':cat==='Exam'?'Summative / Term Examination':'Unclassified';}

// Dry run: figure out, for every learner name found anywhere in the workbook, whether importing
// will MERGE it into an existing learner, ADD it as a new one, or IGNORE it — without changing
// any data. Mirrors the matching logic in importEClassRecordExcel() exactly, so what's previewed
// here is what will actually happen when the user clicks Import.
function importEClassDryRunAnalyze(cls){
  const roster=getStudentsForCurrentClass();
  const studentMap=new Map();
  const looseMap=new Map();
  roster.forEach(st=>{
    const names=[`${st.lastName||''}, ${st.firstName||''}`,`${st.firstName||''} ${st.lastName||''}`,st.name||''];
    names.flatMap(importEClassNameVariants).forEach(n=>studentMap.set(n,st));
    const loose=importEClassLooseKey(`${st.lastName||''} ${st.firstName||''} ${st.middleName||''}`)||importEClassLooseKey(st.name||'');
    if(loose && !looseMap.has(loose)) looseMap.set(loose,st);
  });
  const found=new Map(); // dedupe key -> {displayName, sheets:Set, student, matchType}
  (importEClassWorkbook.SheetNames||[]).forEach(sheetName=>{
    const ws=importEClassWorkbook.Sheets[sheetName];
    const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:true});
    const analysis=importEClassAnalyzeSheet(rows,sheetName);
    if(analysis.nameRow<0||!(analysis.columns||[]).length) return;
    const nameCol=analysis.nameCol;
    for(let r=analysis.nameRow+1;r<rows.length;r++){
      const rawName=rows[r]?.[nameCol]; const name=String(rawName??'').trim();
      if(!name||/^(male|female|boys|girls|other|total|learners|student\s*name)/i.test(name))continue;
      const variants=importEClassNameVariants(name); let st=null,matchType=null;
      for(const v of variants){if(studentMap.has(v)){st=studentMap.get(v);matchType='exact';break;}}
      if(!st){const loose=importEClassLooseKey(name); if(loose&&looseMap.has(loose)){st=looseMap.get(loose);matchType='loose';}}
      const key=importEClassLooseKey(name)||importEClassNormalizeName(name); if(!key)continue;
      if(!found.has(key)) found.set(key,{displayName:name,sheets:new Set(),student:null,matchType:null});
      const rec=found.get(key); rec.sheets.add(sheetName);
      if(st && !rec.student){rec.student=st; rec.matchType=matchType;}
    }
  });
  return [...found.values()];
}
function renderImportEClassStudentPlan(){
  const box=document.getElementById('importEClassStudentPlan'); if(!box)return;
  if(!importEClassWorkbook||!importEClassDryRunRows){box.classList.add('hidden');box.innerHTML='';return;}
  const addStudents=!!document.getElementById('importEClassAddStudents')?.checked;
  const merged=[],added=[],ignored=[];
  importEClassDryRunRows.forEach(r=>{ if(r.student)merged.push(r); else if(addStudents)added.push(r); else ignored.push(r); });
  const list=(items,limit=14)=>{
    if(!items.length) return '<div style="font-size:11px;color:#94a3b8">None</div>';
    const shown=items.slice(0,limit).map(r=>'<span style="padding:3px 8px;border-radius:999px;background:#fff;border:1px solid currentColor;font-size:11px;white-space:nowrap">'+importEClassEsc(r.displayName)+(r.matchType==='loose'?' <i class="fa-solid fa-code-compare" title="matched by name, formatted differently in the file" style="opacity:.6"></i>':'')+'</span>');
    let html='<div style="display:flex;flex-wrap:wrap;gap:5px">'+shown.join('')+'</div>';
    if(items.length>limit) html+='<div style="font-size:10.5px;color:#64748b;margin-top:5px">+ '+(items.length-limit)+' more</div>';
    return html;
  };
  let html='<div style="font-weight:800;font-size:13px;color:#0f172a;margin-bottom:9px"><i class="fa-solid fa-list-check"></i> Learner import plan — '+importEClassDryRunRows.length+' name'+(importEClassDryRunRows.length===1?'':'s')+' found</div>';
  html+='<div style="margin-bottom:11px;color:#166534"><b><i class="fa-solid fa-code-merge"></i> Merge into existing learner ('+merged.length+')</b><div style="margin-top:5px">'+list(merged)+'</div></div>';
  html+='<div style="margin-bottom:11px;color:#0369a1"><b><i class="fa-solid fa-user-plus"></i> Add as new learner ('+added.length+')</b><div style="margin-top:5px">'+list(added)+'</div></div>';
  html+='<div style="color:#b45309"><b><i class="fa-solid fa-circle-minus"></i> Ignore — not in this class ('+ignored.length+')</b><div style="margin-top:5px">'+list(ignored)+'</div>'+(ignored.length?'<div style="font-size:10.5px;color:#92400e;margin-top:5px">Tick “Add learners found in Excel…” above to import these instead of skipping them.</div>':'')+'</div>';
  box.innerHTML=html; box.classList.remove('hidden');
}
function previewImportEClassFile(input){
  const box=document.getElementById('importEClassPreview'), btn=document.getElementById('importEClassSubmitBtn');
  if(btn){btn.disabled=true;btn.style.opacity='.55';} importEClassWorkbook=null;
  if(!input.files||!input.files[0]){if(box)box.classList.add('hidden');return;}
  const file=input.files[0];
  if(box){box.classList.remove('hidden');box.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Reading <b>'+importEClassEsc(file.name)+'</b> and analyzing every worksheet, header, assessment title, category and HPS…';}
  importEClassLoading=true;
  ensureXLSXReady(ok=>{
    if(!ok){importEClassLoading=false;if(box)box.innerHTML='<b class="text-rose-600">Excel reader could not be loaded.</b><br>Connect to the internet once, reload the app, then try again.';return;}
    const reader=new FileReader();
    reader.onload=function(e){
      try{
        importEClassWorkbook=XLSX.read(new Uint8Array(e.target.result),{type:'array',cellDates:true,cellNF:true,cellStyles:true});
        if(!(importEClassWorkbook.SheetNames||[]).length)throw new Error('The workbook contains no worksheets.');
        const reports=importEClassAnalyzeWorkbook(importEClassWorkbook);
        let total=0,w=0,p=0,x=0,u=0,html='<div style="font-weight:800;font-size:14px;margin-bottom:8px;color:#0f172a">Excel assessment analysis</div>';
        html+='<div style="font-size:12px;color:#475569;margin-bottom:10px">The importer examines worksheet names, category headers, assessment titles, HPS/score information, and surrounding headers. Classification follows the three E-Class Record groups.</div>';
        reports.forEach(rep=>{
          const cols=rep.analysis.columns||[]; total+=cols.length; cols.forEach(c=>{if(c.category==='Quiz')w++;else if(c.category==='Performance')p++;else if(c.category==='Exam')x++;});
          html+='<div style="margin:10px 0;padding:10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff"><div style="font-weight:800;color:#0f172a">'+importEClassEsc(rep.sheetName)+'</div><div style="font-size:11px;color:#64748b;margin:3px 0 7px">'+rep.rows.length+' rows · '+(rep.analysis.nameRow>=0?'learner names detected':'learner-name column not confidently detected')+' · '+cols.length+' assessment columns classified</div>';
          if(cols.length){
            html+='<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr><th style="text-align:left;padding:5px;border-bottom:1px solid #e2e8f0">Assessment</th><th style="text-align:left;padding:5px;border-bottom:1px solid #e2e8f0">Category</th><th style="text-align:center;padding:5px;border-bottom:1px solid #e2e8f0">HPS</th><th style="text-align:center;padding:5px;border-bottom:1px solid #e2e8f0">Confidence</th></tr></thead><tbody>';
            cols.forEach(c=>{html+='<tr><td style="padding:5px;border-bottom:1px solid #f1f5f9">'+importEClassEsc(c.title)+'</td><td style="padding:5px;border-bottom:1px solid #f1f5f9"><b>'+importEClassCategoryLabel(c.category)+'</b><br><span style="color:#64748b">'+importEClassEsc(c.reason)+'</span></td><td style="text-align:center;padding:5px;border-bottom:1px solid #f1f5f9">'+importEClassEsc(c.maxScore)+'</td><td style="text-align:center;padding:5px;border-bottom:1px solid #f1f5f9">'+c.confidence+'%</td></tr>';});
            html+='</tbody></table></div>';
          }else{u++;html+='<div style="font-size:11px;color:#b45309;padding:6px;background:#fffbeb;border-radius:7px">No assessment column could be classified reliably on this sheet.</div>';}
          html+='</div>';
        });
        html+='<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px"><span style="padding:5px 8px;border-radius:999px;background:#e0f2fe;color:#075985;font-weight:700">Written / Oral: '+w+'</span><span style="padding:5px 8px;border-radius:999px;background:#dcfce7;color:#166534;font-weight:700">Product / Performance: '+p+'</span><span style="padding:5px 8px;border-radius:999px;background:#fef3c7;color:#92400e;font-weight:700">Summative / Term Exam: '+x+'</span><span style="padding:5px 8px;border-radius:999px;background:#f1f5f9;color:#475569;font-weight:700">Unclassified sheets: '+u+'</span></div>';
        html+='<div style="margin-top:9px;font-size:11px;color:#475569"><b>'+total+'</b> assessment column(s) are ready for import. Existing assessments with the same title/category/period are matched instead of duplicated.</div>';
        if(box)box.innerHTML=html;
        const cls=getCurrentClass();
        importEClassDryRunRows=cls?importEClassDryRunAnalyze(cls):[];
        renderImportEClassStudentPlan();
        if(btn){btn.disabled=false;btn.style.opacity='1';btn.style.display='inline-flex';btn.style.visibility='visible';}
      }catch(err){importEClassWorkbook=null;importEClassDryRunRows=null;const planBox=document.getElementById('importEClassStudentPlan');if(planBox){planBox.classList.add('hidden');planBox.innerHTML='';}if(box)box.innerHTML='<b class="text-rose-600">Could not read or analyze this Excel file.</b><br>'+importEClassEsc(err.message||err);}
      importEClassLoading=false;
    };
    reader.onerror=()=>{importEClassLoading=false;importEClassWorkbook=null;if(box)box.innerHTML='<b class="text-rose-600">The browser could not read this file.</b>';};
    reader.readAsArrayBuffer(file);
  });
}

function importEClassRecordExcel(){
  if(importEClassLoading){showToast('Please wait while the Excel file finishes loading.','fa-solid fa-spinner text-sky-400');return;}
  if(!importEClassWorkbook){showToast('Choose an Excel E-Class Record and wait for “Excel loaded successfully.”','fa-solid fa-triangle-exclamation text-amber-400');return;}
  if(typeof XLSX==='undefined'){showToast('Excel reader is unavailable.','fa-solid fa-triangle-exclamation text-rose-400');return;}
  const cls=getCurrentClass(); if(!cls){showToast('Select a class first.','fa-solid fa-triangle-exclamation text-amber-400');return;}
  const addStudents=!!document.getElementById('importEClassAddStudents')?.checked;
  const overwrite=!!document.getElementById('importEClassOverwrite')?.checked;
  let addedAssess=0, importedScores=0, addedStudents=0, skipped=0, sheetsUsed=0;
  const roster=getStudentsForCurrentClass();
  const studentMap=new Map();
  const looseMap=new Map(); // fuzzy fallback: same name written differently still merges into one learner
  roster.forEach(st=>{
    const names=[`${st.lastName||''}, ${st.firstName||''}`,`${st.firstName||''} ${st.lastName||''}`,st.name||''];
    names.flatMap(importEClassNameVariants).forEach(n=>studentMap.set(n,st));
    const loose=importEClassLooseKey(`${st.lastName||''} ${st.firstName||''} ${st.middleName||''}`)||importEClassLooseKey(st.name||'');
    if(loose && !looseMap.has(loose)) looseMap.set(loose,st);
  });
  let mergedByLooseMatch=0;
  const assessments=getAssessmentsForCurrentClass();
  (importEClassWorkbook.SheetNames||[]).forEach(sheetName=>{
    const ws=importEClassWorkbook.Sheets[sheetName];
    const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:true});
    const analysis=importEClassAnalyzeSheet(rows,sheetName);
    const hdr={nameRow:analysis.nameRow,catRow:analysis.catRow,subRow:analysis.subRow,hpsRow:analysis.hpsRow};
    if(hdr.nameRow<0) return;
    const nameCol=analysis.nameCol;
    const period=importEClassPeriodFromSheet(sheetName,cls);
    const columns=analysis.columns||[];
    if(!columns.length) return;
    sheetsUsed++;
    const assessmentByKey=new Map();
    columns.forEach(col=>{
      const key=`${col.category}|${importEClassNormalizeName(col.title)}|${period}`;
      let a=assessments.find(x=>x.period===period&&x.category===col.category&&importEClassNormalizeName(x.title)===importEClassNormalizeName(col.title));
      if(!a){
        a={id:'asm-import-'+Date.now()+'-'+Math.random().toString(36).slice(2,9),classId:cls.id,title:col.title,category:col.category,maxScore:col.maxScore,dateGiven:'',period};
        appData.assessments.push(a);assessments.push(a);addedAssess++;
      } else if(Number(a.maxScore||0)!==col.maxScore && col.maxScore>0) a.maxScore=col.maxScore;
      assessmentByKey.set(key,a);
    });
    for(let r=hdr.nameRow+1;r<rows.length;r++){
      const rawName=rows[r]?.[nameCol]; const name=String(rawName??'').trim();
      if(!name||/^(male|female|boys|girls|other|total|learners|student\s*name)/i.test(name))continue;
      const variants=importEClassNameVariants(name); let st=null;
      for(const v of variants){if(studentMap.has(v)){st=studentMap.get(v);break;}}
      if(!st){
        const loose=importEClassLooseKey(name);
        if(loose && looseMap.has(loose)){ st=looseMap.get(loose); mergedByLooseMatch++; }
      }
      if(!st){
        if(!addStudents){skipped++;continue;}
        let last='',first=name;
        if(name.includes(',')){const parts=name.split(',').map(x=>x.trim());last=parts.shift()||'';first=parts.join(' ');}else{const parts=name.split(/\s+/).filter(Boolean);last=parts.length>1?parts.pop():'';first=parts.join(' ');}
        st={id:'stu-import-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),classId:cls.id,lastName:last,firstName:first,middleName:'',studentNumber:'',gender:'',profilePic:'',enrollmentStatus:'Regular'};
        appData.students.push(st);[`${st.lastName}, ${st.firstName}`,`${st.firstName} ${st.lastName}`].flatMap(importEClassNameVariants).forEach(v=>studentMap.set(v,st));
        const newLoose=importEClassLooseKey(name); if(newLoose && !looseMap.has(newLoose)) looseMap.set(newLoose,st);
        addedStudents++;
      }
      columns.forEach(col=>{
        const raw=rows[r]?.[col.c];
        if(raw===''||raw===null||raw===undefined)return;
        const val=typeof raw==='number'?raw:Number(String(raw).replace(/,/g,''));
        if(!Number.isFinite(val))return;
        const a=assessmentByKey.get(`${col.category}|${importEClassNormalizeName(col.title)}|${period}`); if(!a)return;
        const key=`${st.id}_${a.id}`; const existing=appData.scores[key];
        if(overwrite||existing===undefined||existing===null||existing===''){
          appData.scores[key]=Math.max(0,Math.min(val,Number(a.maxScore)||val));importedScores++;
        }
      });
    }
  });
  saveToStorage(); renderActiveTab(); closeImportEClassRecord();
  showToast(`E-Class Record imported: ${importedScores} scores, ${addedAssess} assessments, ${addedStudents} learners${mergedByLooseMatch?`, ${mergedByLooseMatch} merged by name match`:''}${skipped?`, ${skipped} unmatched skipped`:''}.`);
}
