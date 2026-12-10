
        // --- Application State Management ---
        // DepEd-style transmutation ranges supplied for this gradebook.
        // The weighted grade is matched against Min WG / Max WG to produce the final grade.
        function createDefaultTransmutationTable() {
            return [
                { min: 99.5, max: 100, final: 100 },
                { min: 98.32, max: 99.49, final: 99 },
                { min: 97.14, max: 98.31, final: 98 },
                { min: 95.96, max: 97.13, final: 97 },
                { min: 94.78, max: 95.95, final: 96 },
                { min: 93.6, max: 94.77, final: 95 },
                { min: 92.42, max: 93.59, final: 94 },
                { min: 91.24, max: 92.41, final: 93 },
                { min: 90.06, max: 91.23, final: 92 },
                { min: 88.88, max: 90.05, final: 91 },
                { min: 87.7, max: 88.87, final: 90 },
                { min: 86.52, max: 87.69, final: 89 },
                { min: 85.34, max: 86.51, final: 88 },
                { min: 84.16, max: 85.33, final: 87 },
                { min: 82.98, max: 84.15, final: 86 },
                { min: 81.8, max: 82.97, final: 85 },
                { min: 80.62, max: 81.79, final: 84 },
                { min: 79.44, max: 80.61, final: 83 },
                { min: 78.26, max: 79.43, final: 82 },
                { min: 77.08, max: 78.25, final: 81 },
                { min: 75.9, max: 77.07, final: 80 },
                { min: 74.72, max: 75.89, final: 79 },
                { min: 73.54, max: 74.71, final: 78 },
                { min: 72.36, max: 73.53, final: 77 },
                { min: 71.18, max: 72.35, final: 76 },
                { min: 70, max: 71.17, final: 75 },
                { min: 68.33, max: 69.99, final: 74 },
                { min: 66.67, max: 68.32, final: 73 },
                { min: 65, max: 66.66, final: 72 },
                { min: 63.33, max: 64.99, final: 71 },
                { min: 61.67, max: 63.32, final: 70 },
                { min: 60, max: 61.66, final: 69 }
            ];
        }

        const DEFAULT_STATE = {
            classes: [
                {
                    id: 'cls-1',
                    name: 'My First Class',
                    subject: 'Subject',
                    gradeLevel: '',
                    term: '',
                    weights: { Quiz: 30, Performance: 50, Exam: 20 },
                    gradingSystem: 'Quarterly',
                    activePeriod: 'Q1',
                    periodAbsenceLimits: {},
                    periodDateRanges: {},
                    transmutationTable: createDefaultTransmutationTable(),
                    sf2Info: { schoolId: '', schoolName: '', section: '', schoolYear: '', adviserName: '', schoolHeadName: '' },
                    letterInfo: { teacherName: '', position: '', schoolName: '', contactNumber: '', cityMunicipality: '' }
                }
            ],
            currentClassId: 'cls-1',
            teacherProfile: {
                fullName: '',
                position: '',
                employeeId: '',
                schoolName: '',
                schoolId: '',
                district: '',
                division: '',
                region: '',
                contactNumber: '',
                email: '',
                cityMunicipality: '',
                schoolHeadName: ''
            },
            students: [],
            assessments: [],
            scores: {},
            scoreNotes: {},
            attendance: {},
            incidents: [],
            merits: [],
            remedialInterventions: [],
            asyncActivities: [],
            calendarEvents: [],
            classSuspensions: [],
            gradesheet: { subjects: [], students: [], grades: {} },
            exams: [],
            examResponses: [],
            groups: [],
            groupRecords: []
        };

        let appData = { ...DEFAULT_STATE };
        let activeTab = 'dashboard';
        let activeCategoryFilter = 'all';
        let gradebookViewMode = 'class'; // 'class' = full matrix, 'individual' = one student at a time
        let individualViewStudentId = null;
        let gradebookSelectedStudentId = null;
        let reportsSelectedPeriod = null; // null = use class's active period; 'OVERALL' = cumulative average of all periods
        let gradeChartInstance = null;

        // Cloud backends removed in v69. E-Studata operates locally with JSON backup/restore.

        // --- PWA: register service worker for offline app-shell support ---
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js').catch(() => {
                    console.log('Service worker registration failed - app still works online.');
                });
            });
        }

        // --- Initialization ---
        window.addEventListener('load', async () => {
            requestPersistentStorage();
            loadAppDisplaySettings();
            await loadFromStorage();
            if (appData.classes.length === 0) {
                appData = { ...DEFAULT_STATE };
            }
            const dateInput = document.getElementById('attendanceDate');
            if (dateInput) {
                dateInput.value = formatDateLocal(new Date());
            }
            const assessDateInput = document.getElementById('newAssessDate');
            if (assessDateInput) {
                assessDateInput.value = formatDateLocal(new Date());
            }

            renderClassSelect();
            updateHeaderUI();
            renderActiveTab();
        });

        // --- Local storage status ---
        function setSyncDotState(className, title) {
            ['syncStatusDot', 'navSyncStatusDot'].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.className = className; el.title = title; }
            });
        }

        // --- Durable local storage ---
        // localStorage is too small for ADM photos/MOVs stored as base64 and can silently
        // fail on tablets once the app grows. IndexedDB is the primary local store;
        // localStorage remains as a compatibility/migration fallback for older installs.
        const LOCAL_DB_NAME = 'EStudataGradebookDB';
        const LOCAL_DB_VERSION = 2;
        const LOCAL_DB_STORE = 'appData';
        const LOCAL_BACKUP_STORE = 'dailyBackups';
        const APP_BUILD_ID = 'v71-google-drive-simple-signin';
        const DAILY_BACKUP_LIMIT = 7;
        let storageRecoveryRequired = false;
        let gradeNoteSaveTimer = null;
        let localDbPromise = null;
        let saveQueue = Promise.resolve();

        function openLocalGradebookDB(){
            if(localDbPromise) return localDbPromise;
            localDbPromise = new Promise((resolve,reject)=>{
                if(!('indexedDB' in window)){ reject(new Error('IndexedDB unavailable')); return; }
                const req=indexedDB.open(LOCAL_DB_NAME,LOCAL_DB_VERSION);
                req.onupgradeneeded=()=>{
                    const db=req.result;
                    if(!db.objectStoreNames.contains(LOCAL_DB_STORE)) db.createObjectStore(LOCAL_DB_STORE);
                    if(!db.objectStoreNames.contains(LOCAL_BACKUP_STORE)) db.createObjectStore(LOCAL_BACKUP_STORE,{keyPath:'id'});
                };
                req.onsuccess=()=>resolve(req.result);
                req.onerror=()=>reject(req.error||new Error('Could not open local database'));
            });
            return localDbPromise;
        }

        async function durableLocalSave(payload){
            try{
                const db=await openLocalGradebookDB();
                await new Promise((resolve,reject)=>{
                    const tx=db.transaction(LOCAL_DB_STORE,'readwrite');
                    tx.objectStore(LOCAL_DB_STORE).put(payload,'current');
                    tx.oncomplete=resolve;
                    tx.onerror=()=>reject(tx.error||new Error('IndexedDB save failed'));
                    tx.onabort=()=>reject(tx.error||new Error('IndexedDB save aborted'));
                });
                // Keep a lightweight recovery marker. Do NOT put the full gradebook in localStorage.
                try{localStorage.setItem('classhub_data_v1_meta',JSON.stringify({savedAt:appData._savedAt||Date.now(),storage:'indexeddb',hasSavedData:true}));localStorage.setItem('estudata_has_saved_data','1');}catch(e){}
                return true;
            }catch(e){
                console.warn('IndexedDB local save failed; trying localStorage fallback.',e);
                try{localStorage.setItem('classhub_data_v1',payload);localStorage.setItem('estudata_has_saved_data','1');return true;}catch(e2){console.error('All local storage methods failed',e2);return false;}
            }
        }

        async function durableLocalLoad(){
            try{
                const db=await openLocalGradebookDB();
                const value=await new Promise((resolve,reject)=>{
                    const tx=db.transaction(LOCAL_DB_STORE,'readonly');
                    const req=tx.objectStore(LOCAL_DB_STORE).get('current');
                    req.onsuccess=()=>resolve(req.result||null);
                    req.onerror=()=>reject(req.error);
                });
                if(value) return JSON.parse(value);
            }catch(e){ console.warn('IndexedDB local load unavailable.',e); }
            try{
                const local=localStorage.getItem('classhub_data_v1');
                return local?JSON.parse(local):null;
            }catch(e){return null;}
        }

        async function requestPersistentStorage(){
            try{
                if(navigator.storage && navigator.storage.persist){
                    const already=await navigator.storage.persisted().catch(()=>false);
                    if(!already) await navigator.storage.persist().catch(()=>false);
                }
            }catch(e){}
        }

        function localBackupDateKey(date = new Date()) {
            return date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
        }

        async function saveLocalSnapshot(payload, reason='daily') {
            if (!payload || typeof payload !== 'string' || payload.length < 10) return false;
            const parsed = JSON.parse(payload);
            if (!parsed || !Array.isArray(parsed.classes)) return false;
            const db = await openLocalGradebookDB();
            const isDaily = reason === 'daily';
            const id = isDaily ? 'daily-' + localBackupDateKey() : 'preupdate-' + Date.now();
            if (isDaily) {
                const alreadyExists = await new Promise((resolve,reject)=>{
                    const tx=db.transaction(LOCAL_BACKUP_STORE,'readonly');
                    const req=tx.objectStore(LOCAL_BACKUP_STORE).get(id);
                    req.onsuccess=()=>resolve(!!req.result);
                    req.onerror=()=>reject(req.error);
                });
                if (alreadyExists) return true; // preserve the first daily recovery point; do not overwrite it all day
            }
            const record = { id, reason, createdAt: Date.now(), appBuild: APP_BUILD_ID, payload };
            await new Promise((resolve,reject)=>{
                const tx=db.transaction(LOCAL_BACKUP_STORE,'readwrite');
                tx.objectStore(LOCAL_BACKUP_STORE).put(record);
                tx.oncomplete=resolve;
                tx.onerror=()=>reject(tx.error||new Error('Backup write failed'));
                tx.onabort=()=>reject(tx.error||new Error('Backup write aborted'));
            });
            if (isDaily) await pruneDailyBackups();
            return true;
        }

        async function pruneDailyBackups() {
            const db = await openLocalGradebookDB();
            const records = await new Promise((resolve,reject)=>{
                const tx=db.transaction(LOCAL_BACKUP_STORE,'readonly');
                const req=tx.objectStore(LOCAL_BACKUP_STORE).getAll();
                req.onsuccess=()=>resolve(req.result||[]);
                req.onerror=()=>reject(req.error);
            });
            const daily = records.filter(x=>x.reason==='daily').sort((a,b)=>b.createdAt-a.createdAt);
            const remove = daily.slice(DAILY_BACKUP_LIMIT);
            if (!remove.length) return;
            await new Promise((resolve,reject)=>{
                const tx=db.transaction(LOCAL_BACKUP_STORE,'readwrite');
                remove.forEach(x=>tx.objectStore(LOCAL_BACKUP_STORE).delete(x.id));
                tx.oncomplete=resolve;
                tx.onerror=()=>reject(tx.error||new Error('Backup rotation failed'));
            });
        }

        async function listLocalSnapshots() {
            const db=await openLocalGradebookDB();
            return await new Promise((resolve,reject)=>{
                const tx=db.transaction(LOCAL_BACKUP_STORE,'readonly');
                const req=tx.objectStore(LOCAL_BACKUP_STORE).getAll();
                req.onsuccess=()=>resolve((req.result||[]).sort((a,b)=>b.createdAt-a.createdAt));
                req.onerror=()=>reject(req.error);
            });
        }

        async function restoreLatestLocalBackup() {
            try {
                const snapshots=await listLocalSnapshots();
                if(!snapshots.length){ alert('No local recovery snapshots were found. Use Import Backup File if you have a JSON backup.'); return false; }
                const chosen=snapshots[0];
                const when=new Date(chosen.createdAt).toLocaleString();
                if(!confirm('Restore the latest local snapshot from '+when+'? Your current data will first be saved as a recovery snapshot.')) return false;
                await saveLocalSnapshot(JSON.stringify(appData),'pre-restore');
                const restored=JSON.parse(chosen.payload);
                if(!restored || !Array.isArray(restored.classes)) throw new Error('The selected backup is invalid.');
                appData=restored;
                normalizeAppData();
                storageRecoveryRequired=false;
                try{localStorage.removeItem('estudata_recovery_required');}catch(e){}
                await saveToStorage();
                renderClassSelect(); updateHeaderUI(); renderActiveTab();
                const gate=document.getElementById('storageRecoveryGate'); if(gate) gate.remove();
                showToast('Local snapshot restored successfully.');
                return true;
            } catch(e) { console.error(e); alert('Could not restore the local snapshot: '+e.message); return false; }
        }

        function showStorageRecoveryGate() {
            if(document.getElementById('storageRecoveryGate')) return;
            const gate=document.createElement('div');
            gate.id='storageRecoveryGate';
            gate.className='fixed inset-0 z-[10000] bg-slate-950/80 flex items-center justify-center p-4';
            gate.innerHTML=`<div class="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4"><div class="flex items-center gap-3"><div class="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center"><i class="fa-solid fa-triangle-exclamation text-xl"></i></div><div><h2 class="text-lg font-bold text-slate-900">Gradebook recovery required</h2><p class="text-xs text-amber-700 font-semibold">Existing data was previously saved, but it is not currently accessible.</p></div></div><p class="text-sm text-slate-600">E-Studata has paused automatic saving to prevent an empty gradebook from replacing recoverable records. Restore a local snapshot or import a JSON backup. Do not uninstall the app or clear its data.</p><div class="flex flex-col sm:flex-row gap-2"><button id="recoverLocalSnapshotBtn" class="flex-1 px-4 py-3 rounded-xl bg-brand-600 text-white text-sm font-bold">Restore latest local snapshot</button><button id="recoverImportBackupBtn" class="flex-1 px-4 py-3 rounded-xl bg-slate-800 text-white text-sm font-bold">Import backup JSON</button></div><button id="recoverStartFreshBtn" class="w-full px-3 py-2 text-xs text-rose-700 underline">I understand — start a new empty gradebook</button></div>`;
            document.body.appendChild(gate);
            document.getElementById('recoverLocalSnapshotBtn').onclick=restoreLatestLocalBackup;
            document.getElementById('recoverImportBackupBtn').onclick=()=>{gate.remove(); const el=document.getElementById('importBackupFileInput'); if(el) el.click();};
            document.getElementById('recoverStartFreshBtn').onclick=()=>{if(confirm('Start a new empty gradebook? This does not recover your previous records. Continue only if you have checked your backups.')){storageRecoveryRequired=false;try{localStorage.removeItem('estudata_recovery_required');localStorage.removeItem('estudata_has_saved_data');}catch(e){} appData={...DEFAULT_STATE}; gate.remove(); renderClassSelect(); updateHeaderUI(); renderActiveTab();}};
        }

        async function saveToStorage() {
            if (storageRecoveryRequired) { console.warn('Save paused: gradebook recovery is required.'); return false; }
            // Serialize saves so rapid edits cannot finish out of order.
            const operation = async () => {
                appData._savedAt = Date.now();
                const payload = JSON.stringify(appData);
                try {
                    // The daily recovery point is a JSON snapshot stored in IndexedDB.
                    await saveLocalSnapshot(payload, 'daily');
                } catch (backupError) {
                    console.warn('Daily recovery snapshot could not be created:', backupError);
                }
                const savedLocally = await durableLocalSave(payload);
                setSyncDotState(
                    savedLocally ? 'fa-solid fa-hard-drive text-emerald-500' : 'fa-solid fa-triangle-exclamation text-rose-500',
                    savedLocally ? 'Saved on this device. Local recovery snapshots are enabled.' : 'Local storage failed - download a JSON backup immediately.'
                );
                if (savedLocally) { try { driveScheduleAutoBackup(false); } catch(e) {} }
                return savedLocally;
            };
            saveQueue = saveQueue.then(operation, operation);
            return saveQueue;
        }

        // IndexedDB is authoritative. Embedded data is used only for a portable copy
        // opened on a device that has never saved local records.
        async function loadFromStorage() {
            let localData = null;
            let embeddedData = null;
            try {
                const embeddedEl = document.getElementById('embeddedAppData');
                if (embeddedEl) {
                    const parsed = JSON.parse(embeddedEl.textContent);
                    if (parsed && parsed.__embedded__ !== false && Array.isArray(parsed.classes) && parsed.classes.length > 0) embeddedData = parsed;
                }
            } catch (e) { console.log('No usable embedded data found.'); }
            localData = await durableLocalLoad();
            if (!localData) console.log('No usable local data found.');

            if (!localData && !embeddedData) {
                let previouslySaved = false;
                try { previouslySaved = localStorage.getItem('estudata_has_saved_data') === '1' || !!localStorage.getItem('classhub_data_v1_meta'); } catch(e) {}
                if (previouslySaved) {
                    storageRecoveryRequired = true;
                    try { localStorage.setItem('estudata_recovery_required','1'); } catch(e) {}
                    showStorageRecoveryGate();
                    console.error('Previously saved gradebook data is missing or inaccessible. Automatic initialization is paused.');
                }
                return;
            }
            const localTime = localData?._savedAt || 0;
            const embeddedTime = embeddedData?._savedAt || 0;
            appData = (embeddedData && embeddedTime > localTime) ? embeddedData : (localData || embeddedData);

            try {
                const previousBuild = localStorage.getItem('estudata_app_build');
                if ((previousBuild && previousBuild !== APP_BUILD_ID) || (!previousBuild && localData)) await saveLocalSnapshot(JSON.stringify(appData), 'pre-update');
                localStorage.setItem('estudata_app_build', APP_BUILD_ID);
            } catch(backupError) { console.warn('Pre-update snapshot could not be created:', backupError); }
            normalizeAppData();
            await saveToStorage();
        }

        // --- Backup File Export / Import (recommended way to move data between devices) ---
        async function exportBackupFile() {
            appData._savedAt = Date.now();
            const saved = await saveToStorage();
            if (!saved) {
                alert('E-Studata could not confirm a local save. The backup download will still be attempted, but do not close the app until you verify the file.');
            }
            const json = JSON.stringify(appData, null, 2);
            const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const cls = getCurrentClass();
            const safeName = (cls?.name || 'Gradebook').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
            a.href = url;
            a.download = `Classroom-Gradebook-Backup-${safeName || 'data'}-${formatDateLocal(new Date())}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            showToast('JSON backup downloaded successfully. Keep it in a safe location.');
        }

        function handleImportBackupFile(event) {
            const file = event.target.files && event.target.files[0];
            event.target.value = ''; // allow re-selecting the same file later
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async () => {
                let parsed;
                try {
                    parsed = JSON.parse(reader.result);
                } catch (e) {
                    showToast('That file is not a valid backup (could not read it as JSON).', 'fa-solid fa-triangle-exclamation text-rose-400');
                    return;
                }
                if (!parsed || !Array.isArray(parsed.classes)) {
                    showToast('That file does not look like a Classroom Gradebook backup.', 'fa-solid fa-triangle-exclamation text-rose-400');
                    return;
                }
                if (!confirmDangerousDelete('Import this backup? Everything currently in this app on this device will be replaced with the backup\'s data.')) {
                    return;
                }

                // Preserve the current database before importing/replacing it.
                try {
                    const currentPayload = JSON.stringify(appData);
                    if (currentPayload && currentPayload.length > 10) {
                        await saveLocalSnapshot(currentPayload, 'pre-restore');
                    }
                } catch (backupError) {
                    alert('Could not create a recovery snapshot of the current data. Import was cancelled to protect your existing gradebook.');
                    console.error('Pre-import snapshot failed:', backupError);
                    return;
                }

                appData = parsed;
                normalizeAppData();
                if (appData.classes.length === 0) {
                    appData = { ...DEFAULT_STATE };
                }
                appData._savedAt = Date.now();
                const saved = await saveToStorage();
                if (!saved) {
                    alert('The imported data could not be saved locally. Do not close this app. Your previous data snapshot has been retained if snapshot creation succeeded.');
                    return;
                }

                renderClassSelect();
                updateHeaderUI();
                renderActiveTab();
                showToast('Backup imported and saved to this device.');
            };
            reader.onerror = () => {
                showToast('Could not read that file.', 'fa-solid fa-triangle-exclamation text-rose-400');
            };
            reader.readAsText(file);
        }

        // Bundles the current, live page (all app code as-is) together with a fresh snapshot of
        // appData into a single downloadable .html file, so the data travels with the file itself
        // instead of staying locked to this browser's local storage.
        function downloadPortableCopy() {
            appData._savedAt = Date.now();
            // Guards against a literal "</script" inside any text field (a note, a remark) from
            // prematurely closing the tag when the browser re-parses the downloaded file - "\/" is
            // still valid JSON (an escaped solidus), so this round-trips through JSON.parse correctly.
            const dataJson = JSON.stringify(appData).replace(/<\/script/gi, '<\\/script');

            // Snapshot a clean, canonical view (dashboard tab, no modals open) so the exported file
            // always opens the same way it would fresh, regardless of what was on screen when this
            // was clicked. Everything is restored right after the snapshot is taken.
            const previousActiveTab = activeTab;
            const openModals = Array.from(document.querySelectorAll('[id$="Modal"]'))
                .filter(m => !m.classList.contains('hidden'));
            openModals.forEach(m => m.classList.add('hidden'));
            switchTab('dashboard');

            // Write the real data directly into the embedded-data element BEFORE serializing, then
            // put the placeholder back right after. This must be a direct DOM mutation rather than a
            // find-and-replace over the serialized HTML string: this very function's own source code
            // contains the literal text "<script id="embeddedAppData"...>", so a text-based replace()
            // over the whole page (which includes this function's own code as plain text) matches that
            // occurrence first and silently deletes everything between it and the real tag instead.
            const embeddedEl = document.getElementById('embeddedAppData');
            const previousEmbeddedText = embeddedEl.textContent;
            embeddedEl.textContent = dataJson;

            const html = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;

            embeddedEl.textContent = previousEmbeddedText;
            switchTab(previousActiveTab);
            openModals.forEach(m => m.classList.remove('hidden'));

            const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const cls = getCurrentClass();
            const safeName = (cls?.name || 'Gradebook').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
            a.href = url;
            a.download = `Classroom-Gradebook-${safeName || 'Backup'}-${formatDateLocal(new Date())}.html`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            showToast('Portable copy downloaded — open that file on any device to continue with this data.');
        }

        // Fills in fields that may not exist on data saved by an older version of this app.
        function normalizeAppData() {
            const defaultTeacherProfile = {
                fullName: '', position: '', employeeId: '', schoolName: '', schoolId: '',
                district: '', division: '', region: '', contactNumber: '', email: '',
                cityMunicipality: '', schoolHeadName: ''
            };
            if (!appData.teacherProfile || typeof appData.teacherProfile !== 'object') {
                appData.teacherProfile = { ...defaultTeacherProfile };
            } else {
                appData.teacherProfile = { ...defaultTeacherProfile, ...appData.teacherProfile };
            }
            if (Array.isArray(appData.students)) appData.students.forEach(s => { if (!['Regular','Transferred Out','Dropped'].includes(s.enrollmentStatus)) s.enrollmentStatus = 'Regular'; });
            if (!appData.scoreNotes || typeof appData.scoreNotes !== 'object' || Array.isArray(appData.scoreNotes)) appData.scoreNotes = {};
            if (!Array.isArray(appData.remedialInterventions)) appData.remedialInterventions = [];
            if (!Array.isArray(appData.asyncActivities)) appData.asyncActivities = [];
            if (!Array.isArray(appData.incidents)) appData.incidents = [];
            if (!Array.isArray(appData.merits)) appData.merits = [];
            if (!Array.isArray(appData.calendarEvents)) appData.calendarEvents = [];
            if (!Array.isArray(appData.classSuspensions)) appData.classSuspensions = [];
            appData.classSuspensions.forEach(s => { if (!s.type) s.type = 'Suspension'; });
            if (!appData.gradesheet || typeof appData.gradesheet !== 'object') appData.gradesheet = { subjects: [], students: [], grades: {} };
            if (!Array.isArray(appData.gradesheet.subjects)) appData.gradesheet.subjects = [];
            if (!Array.isArray(appData.gradesheet.students)) appData.gradesheet.students = [];
            if (!appData.gradesheet.grades || typeof appData.gradesheet.grades !== 'object') appData.gradesheet.grades = {};
            if (!Array.isArray(appData.exams)) appData.exams = [];
            if (!Array.isArray(appData.examResponses)) appData.examResponses = [];
            if (!Array.isArray(appData.groups)) appData.groups = [];
            if (!Array.isArray(appData.groupRecords)) appData.groupRecords = [];
            appData.groups.forEach(g => { if (!Array.isArray(g.studentIds)) g.studentIds = []; if (!g.color) g.color = '#0284c7'; });
            (appData.classes || []).forEach(c => {
                if (!c.gradingSystem) c.gradingSystem = 'Quarterly';
                if (!c.activePeriod) c.activePeriod = 'Q1';
                if (!c.periodAbsenceLimits || typeof c.periodAbsenceLimits !== 'object') c.periodAbsenceLimits = {};
                if (!c.periodDateRanges || typeof c.periodDateRanges !== 'object') c.periodDateRanges = {};
                if (!Array.isArray(c.transmutationTable) || c.transmutationTable.length === 0) {
                    c.transmutationTable = createDefaultTransmutationTable();
                }
                if (!c.sf2Info || typeof c.sf2Info !== 'object') {
                    c.sf2Info = { schoolId: '', schoolName: '', section: '', schoolYear: '', adviserName: '', schoolHeadName: '' };
                }
                if (!c.letterInfo || typeof c.letterInfo !== 'object') {
                    c.letterInfo = { teacherName: '', position: '', schoolName: '', contactNumber: '', cityMunicipality: '' };
                }
                if (c.letterInfo.cityMunicipality === undefined) c.letterInfo.cityMunicipality = '';
                // Older versions stored school-day totals and derived a 20% failure limit.
                // Do not carry those derived limits forward: the teacher must set the limit explicitly.
                delete c.periodSchoolDays;
                delete c.totalSchoolDays;
            });
        }

        function showToast(msg, iconClass = 'fa-solid fa-circle-check text-emerald-400') {
            const toast = document.getElementById('toast');
            const toastMsg = document.getElementById('toastMsg');
            const toastIcon = document.getElementById('toastIcon');
            
            toastMsg.textContent = msg;
            toastIcon.className = iconClass;
            
            toast.classList.remove('translate-y-20', 'opacity-0');
            setTimeout(() => {
                toast.classList.add('translate-y-20', 'opacity-0');
            }, 3000);
        }

        // --- Shared Double-Confirmation for Destructive Actions ---
        // Every place that permanently deletes saved data, content, or a student routes through
        // this so there are always two distinct prompts before anything is actually removed.
        function confirmDangerousDelete(question) {
            if (!confirm(question)) return false;
            return confirm('Are you absolutely sure? This action cannot be undone and this data will not be recoverable once you proceed.');
        }

        // --- Class Navigation & Management ---
        function getCurrentClass() {
            return appData.classes.find(c => c.id === appData.currentClassId) || appData.classes[0];
        }

        // --- Grading Period Helpers (Quarterly / Trimester) ---
        const PERIOD_DEFS = {
            Quarterly: ['Q1', 'Q2', 'Q3', 'Q4'],
            Trimester: ['T1', 'T2', 'T3']
        };
        const PERIOD_LABELS = {
            Q1: 'Quarter 1', Q2: 'Quarter 2', Q3: 'Quarter 3', Q4: 'Quarter 4',
            T1: 'Trimester 1', T2: 'Trimester 2', T3: 'Trimester 3'
        };

        function getPeriodsForClass(cls) {
            return PERIOD_DEFS[cls.gradingSystem] || PERIOD_DEFS.Quarterly;
        }

        function getActivePeriod(cls) {
            const periods = getPeriodsForClass(cls);
            if (cls.activePeriod && periods.includes(cls.activePeriod)) return cls.activePeriod;
            return periods[0];
        }

        function setActivePeriod(periodCode) {
            if (activeTab === 'gradebook') {
                collectAndSaveGradebookScores(true);
            }
            const cls = getCurrentClass();
            cls.activePeriod = periodCode;
            saveToStorage();
            updateAttendanceDatePickerForActivePeriod();
            renderActiveTab();
        }

        function renderClassSelect() {
            const select = document.getElementById('classSelect');
            select.innerHTML = '';
            appData.classes.forEach(c => {
                const opt = document.createElement('option');
                opt.value = c.id;
                opt.textContent = `${c.name} (${c.subject})`;
                if (c.id === appData.currentClassId) opt.selected = true;
                select.appendChild(opt);
            });
        }

        function switchClass(classId) {
            if (activeTab === 'gradebook') {
                collectAndSaveGradebookScores(true);
            }
            appData.currentClassId = classId;
            saveToStorage();
            updateHeaderUI();
            renderActiveTab();
            showToast('Switched class context');
        }

        function getTeacherProfile() {
            const fallback = {
                fullName: '', position: '', employeeId: '', schoolName: '', schoolId: '',
                district: '', division: '', region: '', contactNumber: '', email: '',
                cityMunicipality: '', schoolHeadName: ''
            };
            const saved = { ...fallback, ...(appData.teacherProfile || {}) };

            // Also read the profile form when available. This makes report generation
            // resilient if the current page was opened from an older saved/portable copy
            // where the in-memory profile has not yet been synchronized.
            const form = {
                fullName: document.getElementById('profileFullName')?.value?.trim() || '',
                position: document.getElementById('profilePosition')?.value?.trim() || '',
                employeeId: document.getElementById('profileEmployeeId')?.value?.trim() || '',
                schoolName: document.getElementById('profileSchoolName')?.value?.trim() || '',
                schoolId: document.getElementById('profileSchoolId')?.value?.trim() || '',
                district: document.getElementById('profileDistrict')?.value?.trim() || '',
                division: document.getElementById('profileDivision')?.value?.trim() || '',
                region: document.getElementById('profileRegion')?.value?.trim() || '',
                contactNumber: document.getElementById('profileContactNumber')?.value?.trim() || '',
                email: document.getElementById('profileEmail')?.value?.trim() || '',
                cityMunicipality: document.getElementById('profileCityMunicipality')?.value?.trim() || '',
                schoolHeadName: document.getElementById('profileSchoolHeadName')?.value?.trim() || ''
            };
            Object.keys(fallback).forEach(k => { if (!saved[k] && form[k]) saved[k] = form[k]; });
            return saved;
        }

        function getEffectiveTeacherProfile(cls = getCurrentClass()) {
            const p = getTeacherProfile();
            return {
                ...p,
                fullName: p.fullName || cls?.sf2Info?.adviserName || cls?.letterInfo?.teacherName || '',
                schoolName: p.schoolName || cls?.sf2Info?.schoolName || cls?.letterInfo?.schoolName || '',
                schoolId: p.schoolId || cls?.sf2Info?.schoolId || '',
                schoolHeadName: p.schoolHeadName || cls?.sf2Info?.schoolHeadName || ''
            };
        }

        function populateTeacherProfileUI() {
            const p = getTeacherProfile();
            const fields = {
                profileFullName: p.fullName,
                profilePosition: p.position,
                profileEmployeeId: p.employeeId,
                profileSchoolName: p.schoolName,
                profileSchoolId: p.schoolId,
                profileDistrict: p.district,
                profileDivision: p.division,
                profileRegion: p.region,
                profileContactNumber: p.contactNumber,
                profileEmail: p.email,
                profileCityMunicipality: p.cityMunicipality,
                profileSchoolHeadName: p.schoolHeadName
            };
            Object.entries(fields).forEach(([id, value]) => {
                const el = document.getElementById(id);
                if (el) el.value = value || '';
            });
        }

        function saveTeacherProfile(e) {
            e.preventDefault();
            const ids = {
                fullName: 'profileFullName', position: 'profilePosition', employeeId: 'profileEmployeeId',
                schoolName: 'profileSchoolName', schoolId: 'profileSchoolId', district: 'profileDistrict',
                division: 'profileDivision', region: 'profileRegion', contactNumber: 'profileContactNumber',
                email: 'profileEmail', cityMunicipality: 'profileCityMunicipality',
                schoolHeadName: 'profileSchoolHeadName'
            };
            const profile = {};
            Object.entries(ids).forEach(([key, id]) => {
                profile[key] = document.getElementById(id)?.value.trim() || '';
            });
            appData.teacherProfile = profile;

            // Keep a copy on every class as a compatibility fallback for reports/data
            // created by earlier versions of the app.
            appData.classes.forEach(cls => {
                cls.sf2Info = { ...(cls.sf2Info || {}) };
                if (!cls.sf2Info.schoolId) cls.sf2Info.schoolId = profile.schoolId;
                if (!cls.sf2Info.schoolName) cls.sf2Info.schoolName = profile.schoolName;
                if (!cls.sf2Info.adviserName) cls.sf2Info.adviserName = profile.fullName;
                if (!cls.sf2Info.schoolHeadName) cls.sf2Info.schoolHeadName = profile.schoolHeadName;
                cls.letterInfo = { ...(cls.letterInfo || {}) };
                if (!cls.letterInfo.teacherName) cls.letterInfo.teacherName = profile.fullName;
                if (!cls.letterInfo.position) cls.letterInfo.position = profile.position;
                if (!cls.letterInfo.schoolName) cls.letterInfo.schoolName = profile.schoolName;
                if (!cls.letterInfo.contactNumber) cls.letterInfo.contactNumber = profile.contactNumber;
                if (!cls.letterInfo.cityMunicipality) cls.letterInfo.cityMunicipality = profile.cityMunicipality;
            });

            saveToStorage();
            const status = document.getElementById('teacherProfileStatus');
            if (status) {
                status.textContent = 'Profile saved and linked to report generation.';
                clearTimeout(window.__teacherProfileStatusTimer);
                window.__teacherProfileStatusTimer = setTimeout(() => { status.textContent = ''; }, 3000);
            }
            renderActiveTab();
            showToast('Teacher profile saved!');
        }

        function updateHeaderUI() {
            const currentClass = getCurrentClass();
            if (!currentClass) return;

            document.getElementById('currentClassName').textContent = currentClass.name;
            document.getElementById('currentClassSubject').textContent = currentClass.subject;
            document.getElementById('currentClassMeta').textContent = `${currentClass.gradeLevel || 'General'} • ${currentClass.term || 'Current Term'}`;
            document.getElementById('mobileHeaderClassName').textContent = currentClass.name;
            
            const currentStudents = getStudentsForCurrentClass();
            document.getElementById('navStudentCount').textContent = currentStudents.length;

            document.getElementById('setClassName').value = currentClass.name;
            document.getElementById('setClassSubject').value = currentClass.subject;
            document.getElementById('setClassGrade').value = currentClass.gradeLevel || '';
            document.getElementById('setClassTerm').value = currentClass.term || '';
            populateTeacherProfileUI();
            const savedTheme = localStorage.getItem('classhub_app_theme') || 'blue';
            applyAppTheme(savedTheme, false);
            document.getElementById('setWeightQuiz').value = currentClass.weights?.Quiz ?? 30;
            document.getElementById('setWeightPerf').value = currentClass.weights?.Performance ?? 50;
            document.getElementById('setWeightExam').value = currentClass.weights?.Exam ?? 20;
            document.getElementById('setGradingSystem').value = currentClass.gradingSystem || 'Quarterly';
            handleGradingSystemPreview();
            renderPeriodDateRangeInputs();
            renderPeriodAbsenceLimitInputs();
            renderCalendarTab();
        }


        function getPeriodDateRanges(cls) {
            if (!cls) return {};
            if (!cls.periodDateRanges || typeof cls.periodDateRanges !== 'object') cls.periodDateRanges = {};
            return cls.periodDateRanges;
        }

        function renderPeriodDateRangeInputs() {
            const currentClass = getCurrentClass();
            const system = document.getElementById('setGradingSystem')?.value || currentClass?.gradingSystem || 'Quarterly';
            const periods = PERIOD_DEFS[system] || PERIOD_DEFS.Quarterly;
            const ranges = getPeriodDateRanges(currentClass);
            const container = document.getElementById('periodDateScheduleInputs');
            const status = document.getElementById('periodDateScheduleStatus');
            if (!container || !currentClass) return;

            container.innerHTML = periods.map(p => {
                const r = ranges[p] || {};
                const start = r.start || '';
                const end = r.end || '';
                return `
                    <div class="term-schedule-card ${start && end ? 'is-complete' : ''}">
                        <div class="flex items-center justify-between mb-2">
                            <span class="text-xs font-bold text-slate-700">${PERIOD_LABELS[p]}</span>
                            <span class="text-[10px] ${start && end ? 'text-emerald-700' : 'text-slate-400'}">${start && end ? 'Date range set' : 'Not set'}</span>
                        </div>
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label class="block text-[10px] font-semibold text-slate-500 mb-1">Start date</label>
                                <input type="date" id="periodStart-${p}" value="${start}" onchange="previewPeriodDateRange('${p}')">
                            </div>
                            <div>
                                <label class="block text-[10px] font-semibold text-slate-500 mb-1">End date</label>
                                <input type="date" id="periodEnd-${p}" value="${end}" onchange="previewPeriodDateRange('${p}')">
                            </div>
                        </div>
                        <p id="periodDatePreview-${p}" class="text-[10px] text-slate-500 mt-2"></p>
                    </div>`;
            }).join('');
            periods.forEach(previewPeriodDateRange);
            updatePeriodDateScheduleStatus();
        }

        function previewPeriodDateRange(periodCode) {
            const startEl = document.getElementById(`periodStart-${periodCode}`);
            const endEl = document.getElementById(`periodEnd-${periodCode}`);
            const preview = document.getElementById(`periodDatePreview-${periodCode}`);
            if (!startEl || !endEl || !preview) return;
            const start = startEl.value, end = endEl.value;
            if (!start && !end) { preview.textContent = 'Attendance will use manually tagged period records.'; updatePeriodDateScheduleStatus(); return; }
            if (!start || !end) { preview.textContent = 'Enter both dates.'; updatePeriodDateScheduleStatus(); return; }
            if (start > end) { preview.textContent = '⚠ End date must be on or after the start date.'; updatePeriodDateScheduleStatus(); return; }
            preview.textContent = `Attendance range: ${start} to ${end}.`;
            updatePeriodDateScheduleStatus();
        }

        function updatePeriodDateScheduleStatus() {
            const cls = getCurrentClass();
            const system = document.getElementById('setGradingSystem')?.value || cls?.gradingSystem || 'Quarterly';
            const periods = PERIOD_DEFS[system] || PERIOD_DEFS.Quarterly;
            const status = document.getElementById('periodDateScheduleStatus');
            if (!status || !cls) return;
            let complete = 0, invalid = 0;
            periods.forEach(p => {
                const s = document.getElementById(`periodStart-${p}`)?.value || '';
                const e = document.getElementById(`periodEnd-${p}`)?.value || '';
                if (s && e && s <= e) complete++; else if (s || e) invalid++;
            });
            status.textContent = invalid ? `${complete} period range(s) ready; ${invalid} incomplete or invalid.` :
                `${complete} of ${periods.length} period range(s) set.`;
        }

        function getAttendancePeriodRange(period, cls) {
            const targetClass = cls || getCurrentClass();
            if (!targetClass || !period) return null;
            const ranges = getPeriodDateRanges(targetClass);
            const r = ranges[period];
            if (!r || !r.start || !r.end || r.start > r.end) return null;
            return r;
        }

        function isAttendanceDateInPeriod(dateStr, period, cls) {
            const range = getAttendancePeriodRange(period, cls);
            if (!range) return true; // backward compatible when dates have not been configured
            return dateStr >= range.start && dateStr <= range.end;
        }

        function renderPeriodAbsenceLimitInputs() {
            const currentClass = getCurrentClass();
            const system = document.getElementById('setGradingSystem').value;
            const periods = PERIOD_DEFS[system] || PERIOD_DEFS.Quarterly;
            const savedLimits = currentClass.periodAbsenceLimits || {};
            const container = document.getElementById('periodAbsenceLimitInputs');
            if (!container) return;

            container.innerHTML = periods.map(p => `
                <div class="flex items-center gap-2">
                    <label class="text-xs font-medium text-slate-600 w-28 flex-shrink-0">${PERIOD_LABELS[p]}</label>
                    <input type="number" min="0" step="1" id="absenceLimit-${p}" data-period="${p}"
                        oninput="handleAbsenceLimitPreview('${p}')"
                        value="${savedLimits[p] ?? ''}" placeholder="e.g. 5"
                        class="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand-500">
                    <span id="absenceLimitPreview-${p}" class="text-[10px] text-slate-400 w-40 flex-shrink-0"></span>
                </div>
            `).join('');

            periods.forEach(p => handleAbsenceLimitPreview(p));
        }

        function handleAbsenceLimitPreview(periodCode) {
            const input = document.getElementById(`absenceLimit-${periodCode}`);
            const preview = document.getElementById(`absenceLimitPreview-${periodCode}`);
            if (!input || !preview) return;
            const maxAbsences = parseInt(input.value, 10);
            if (Number.isNaN(maxAbsences) || maxAbsences < 0) {
                preview.textContent = 'Not set - no failure override';
            } else {
                preview.textContent = `${maxAbsences} absence${maxAbsences === 1 ? '' : 's'} allowed`;
            }
        }

        // Rebuilds the per-period absence-limit inputs when the grading system dropdown changes.
        // Note: switching systems does not delete previously saved day counts for periods that still exist.
        function handleGradingSystemChange() {
            handleGradingSystemPreview();
            renderPeriodDateRangeInputs();
            renderPeriodAbsenceLimitInputs();
        }

        function handleGradingSystemPreview() {
            const system = document.getElementById('setGradingSystem').value;
            const periods = PERIOD_DEFS[system] || PERIOD_DEFS.Quarterly;
            const preview = document.getElementById('gradingSystemPreview');
            if (preview) {
                preview.textContent = 'Periods: ' + periods.map(p => PERIOD_LABELS[p]).join(', ');
            }
        }

        function handleCreateClass(e) {
            e.preventDefault();
            const name = document.getElementById('newClassName').value.trim();
            const subject = document.getElementById('newClassSubject').value.trim();
            const gradeLevel = document.getElementById('newClassGrade').value.trim();
            const term = document.getElementById('newClassTerm').value.trim();

            const newId = 'cls-' + Date.now();
            const newClass = {
                id: newId,
                name,
                subject,
                gradeLevel,
                term,
                weights: { Quiz: 30, Performance: 50, Exam: 20 },
                gradingSystem: 'Quarterly',
                activePeriod: 'Q1',
                periodAbsenceLimits: {},
                periodDateRanges: {},
                transmutationTable: createDefaultTransmutationTable()
            };

            appData.classes.push(newClass);
            appData.currentClassId = newId;
            saveToStorage();

            closeModal('newClassModal');
            document.getElementById('newClassName').value = '';
            document.getElementById('newClassSubject').value = '';

            renderClassSelect();
            updateHeaderUI();
            renderActiveTab();
            showToast('New class created successfully!');
        }

        function saveClassSettings(e) {
            e.preventDefault();
            const currentClass = getCurrentClass();
            if (!currentClass) return;

            const wQuiz = parseInt(document.getElementById('setWeightQuiz').value) || 0;
            const wPerf = parseInt(document.getElementById('setWeightPerf').value) || 0;
            const wExam = parseInt(document.getElementById('setWeightExam').value) || 0;

            if (wQuiz + wPerf + wExam !== 100) {
                showToast('Weights total must equal 100%', 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }

            currentClass.name = document.getElementById('setClassName').value.trim();
            currentClass.subject = document.getElementById('setClassSubject').value.trim();
            currentClass.gradeLevel = document.getElementById('setClassGrade').value.trim();
            currentClass.term = document.getElementById('setClassTerm').value.trim();
            currentClass.weights = { Quiz: wQuiz, Performance: wPerf, Exam: wExam };
            const selectedTheme = document.querySelector('input[name="appColorTheme"]:checked')?.value || localStorage.getItem('classhub_app_theme') || 'blue';
            applyAppTheme(selectedTheme, true);

            const newGradingSystem = document.getElementById('setGradingSystem').value;
            const periodsForSystem = PERIOD_DEFS[newGradingSystem] || PERIOD_DEFS.Quarterly;
            const periodAbsenceLimits = { ...(currentClass.periodAbsenceLimits || {}) };
            periodsForSystem.forEach(p => {
                const input = document.getElementById(`absenceLimit-${p}`);
                if (input) periodAbsenceLimits[p] = input.value === '' ? null : Math.max(0, parseInt(input.value, 10) || 0);
            });
            currentClass.periodAbsenceLimits = periodAbsenceLimits;

            const periodDateRanges = { ...(currentClass.periodDateRanges || {}) };
            periodsForSystem.forEach(p => {
                const start = document.getElementById(`periodStart-${p}`)?.value || '';
                const end = document.getElementById(`periodEnd-${p}`)?.value || '';
                if (start && end && start <= end) periodDateRanges[p] = { start, end };
                else if (!start && !end) delete periodDateRanges[p];
            });
            currentClass.periodDateRanges = periodDateRanges;

            currentClass.gradingSystem = newGradingSystem;
            const validPeriods = getPeriodsForClass(currentClass);
            if (!validPeriods.includes(currentClass.activePeriod)) {
                currentClass.activePeriod = validPeriods[0];
            }

            const applyScope = document.getElementById('settingsApplyScope')?.value || 'this';
            if (applyScope === 'all') {
                const policy = {
                    weights: { ...currentClass.weights },
                    gradingSystem: currentClass.gradingSystem,
                    periodAbsenceLimits: { ...currentClass.periodAbsenceLimits },
                    periodDateRanges: JSON.parse(JSON.stringify(currentClass.periodDateRanges || {}))
                };
                appData.classes.forEach(cls => {
                    cls.weights = { ...policy.weights };
                    cls.gradingSystem = policy.gradingSystem;
                    cls.periodAbsenceLimits = { ...policy.periodAbsenceLimits };
                    cls.periodDateRanges = JSON.parse(JSON.stringify(policy.periodDateRanges || {}));
                    const clsPeriods = getPeriodsForClass(cls);
                    if (!clsPeriods.includes(cls.activePeriod)) cls.activePeriod = clsPeriods[0];
                });
            }

            saveToStorage();
            renderClassSelect();
            updateHeaderUI();
            renderActiveTab();
            showToast(applyScope === 'all' ? 'Settings applied to all classes!' : 'Class settings updated!');
        }

        function confirmDeleteClass() {
            if (appData.classes.length <= 1) {
                showToast('Cannot delete the only class', 'fa-solid fa-circle-xmark text-rose-400');
                return;
            }
            if (confirmDangerousDelete("Are you sure you want to delete this class? This permanently removes the class along with every one of its students, scores, assessments, and records.")) {
                const classId = appData.currentClassId;
                appData.classes = appData.classes.filter(c => c.id !== classId);
                appData.students = appData.students.filter(s => s.classId !== classId);
                appData.assessments = appData.assessments.filter(a => a.classId !== classId);
                appData.groups = (appData.groups || []).filter(g => g.classId !== classId);
                appData.groupRecords = (appData.groupRecords || []).filter(r => r.classId !== classId);
                
                appData.currentClassId = appData.classes[0].id;
                saveToStorage();
                renderClassSelect();
                updateHeaderUI();
                renderActiveTab();
                showToast('Class deleted');
            }
        }

        // --- Tab Switching Navigation ---
        function openMobileSidebar() {
            const sidebar = document.getElementById('primarySidebar');
            sidebar.classList.remove('-translate-x-full');
            // The whole-sidebar collapse is a desktop icon-rail feature; keep the mobile drawer full-width.
            if (window.innerWidth < 768) sidebar.classList.remove('sidebar-collapsed');
            document.getElementById('sidebarBackdrop').classList.remove('hidden');
        }
        function closeMobileSidebar() {
            document.getElementById('primarySidebar').classList.add('-translate-x-full');
            document.getElementById('sidebarBackdrop').classList.add('hidden');
        }

        function toggleSidebarCollapse(forceState) {
            const sidebar = document.getElementById('primarySidebar');
            const btn = document.getElementById('sidebarCollapseBtn');
            if (!sidebar) return;
            const shouldCollapse = typeof forceState === 'boolean'
                ? forceState
                : !sidebar.classList.contains('sidebar-collapsed');
            sidebar.classList.toggle('sidebar-collapsed', shouldCollapse);
            if (btn) {
                btn.title = shouldCollapse ? 'Expand sidebar' : 'Collapse sidebar';
                btn.setAttribute('aria-label', shouldCollapse ? 'Expand sidebar' : 'Collapse sidebar');
            }
            try { localStorage.setItem('eStudata_sidebar_collapsed', shouldCollapse ? '1' : '0'); } catch (e) {}
        }

        // Backward-compatible alias for older saved/custom calls.
        function toggleNavCollapse() { toggleSidebarCollapse(); }

        function restoreSidebarCollapseState() {
            try {
                if (localStorage.getItem('eStudata_sidebar_collapsed') === '1' && window.innerWidth >= 768) {
                    toggleSidebarCollapse(true);
                }
            } catch (e) {}
        }

        restoreSidebarCollapseState();

                // --- Remedial & Intervention ---
        const RI_PROGRESS_OPTIONS=['Not Yet Started','Started','Making Progress','Significant Progress','Target Skill Achieved','Needs Continued Support','Discontinued / Transferred'];
        const RI_EVIDENCE_OPTIONS=['Completed the assigned task independently','Completed the task with minimal prompting','Completed the task with guided support','Showed improved accuracy','Showed improved fluency / speed','Demonstrated better comprehension','Applied the target skill in a new task','Participated more actively','Needed fewer prompts than before','Still needs frequent prompting','Performance remained inconsistent','No observable improvement yet','Target skill was demonstrated successfully','Other — Teacher’s own observation'];
        const RI_NEXT_ACTION_OPTIONS=['Continue the same support','Provide additional guided practice','Provide independent practice','Increase task difficulty gradually','Provide one-on-one support','Provide small-group support','Use additional visual / audio / concrete materials','Reteach the prerequisite skill','Give another formative check / assessment','Monitor progress in the next session','Coordinate with parent / guardian','Refer for additional school-based support','Conclude support because the target skill was achieved','Discontinue / revise the support plan','Other — Teacher’s own recommendation'];
        const RI_ACTIVITY_OPTIONS={Remediation:['Reteaching of an unmastered lesson/skill','Guided practice with teacher','Reading fluency practice','Reading comprehension practice','Vocabulary / language review','Prerequisite-skill practice','Corrective exercise / worksheet','One-on-one reteaching','Small-group reteaching','Other remediation activity'],Intervention:['Individualized targeted learning plan','Small-group targeted support','Peer tutoring / peer-assisted learning','Structured repeated practice','Scaffolded task with monitoring','Parent / guardian coordination','Attendance or engagement support','Learning strategy / study-skills support','Progress monitoring conference','Other intervention']};
        let editingRIId=null;
        let editingRILogIndex=null;
        function riEsc(v){return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
        function riStudentName(id){const s=appData.students.find(x=>x.id===id);return s?`${s.lastName||''}, ${s.firstName||''}`.replace(/^, |, $/g,''):'Unknown learner';}
        function riEnsureLogs(r){if(!Array.isArray(r.progressLogs))r.progressLogs=[];return r.progressLogs;}
        function riRenderLogs(r){
            const box=document.getElementById('riProgressLogs'); if(!box)return;
            const logs=riEnsureLogs(r).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
            box.innerHTML=logs.length?logs.map((l,idx)=>`<div class="border border-slate-200 rounded-xl p-3 bg-white"><div class="flex items-start justify-between gap-2"><div><div class="font-semibold text-xs text-slate-800">${riEsc(l.date||'')}</div><div class="text-[11px] font-semibold text-emerald-700 mt-1">${riEsc(l.progress||'')}</div></div><div class="flex gap-2"><button type="button" onclick="editRILog('${riEsc(r.id)}',${r.progressLogs.indexOf(l)})" class="text-brand-600 text-xs"><i class="fa-solid fa-pen"></i></button><button type="button" onclick="deleteRILog('${riEsc(r.id)}',${r.progressLogs.indexOf(l)})" class="text-rose-600 text-xs"><i class="fa-solid fa-trash"></i></button></div></div>${l.improvement?`<div class="mt-2 text-[11px]"><b>Improvement / Evidence:</b> ${riEsc(l.improvement)}</div>`:''}${l.nextStep?`<div class="mt-1 text-[11px]"><b>Next Step:</b> ${riEsc(l.nextStep)}</div>`:''}</div>`).join(''):'<div class="text-[11px] text-slate-400 text-center py-4">No progress log entries yet. Add a dated entry each time the learner is monitored.</div>';
        }
        function riApplyRIChoice(selectId,textareaId,value){const ta=document.getElementById(textareaId);if(!ta)return;if(value&&value.startsWith('Other')){ta.focus();return;}if(!ta.value.trim())ta.value=value;}
        function riResetLogChoiceFields(){const a=document.getElementById('riLogImprovementChoice'),b=document.getElementById('riLogNextStepChoice');if(a)a.value=RI_EVIDENCE_OPTIONS[0];if(b)b.value=RI_NEXT_ACTION_OPTIONS[0];}
        function openRemedialModal(id=null){
            editingRIId=id;editingRILogIndex=null;
            const r=id?(appData.remedialInterventions||[]).find(x=>x.id===id):null;
            if(!document.getElementById('remedialModal')){
                const m=document.createElement('div');m.id='remedialModal';m.className='fixed inset-0 bg-slate-900/60 z-[60] flex items-center justify-center p-3';
                m.innerHTML=`<div class="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[94vh] overflow-y-auto"><div class="p-5 border-b flex items-center justify-between"><h3 id="riModalTitle" class="font-bold text-slate-800"></h3><button type="button" onclick="closeRemedialModal()" class="text-slate-400"><i class="fa-solid fa-xmark text-lg"></i></button></div><form onsubmit="saveRemedialRecord(event)" class="p-5 space-y-4"><div class="bg-slate-50 rounded-xl p-3 text-[11px] text-slate-600"><b>Definition:</b> <span id="riDefinition"></span></div><div class="grid md:grid-cols-2 gap-3"><div><label class="block text-xs font-semibold mb-1">Learner *</label><select id="riStudent" required class="w-full px-3 py-2 border rounded-lg text-sm"></select></div><div><label class="block text-xs font-semibold mb-1">Type *</label><select id="riType" onchange="riUpdateActivityChoices()" required class="w-full px-3 py-2 border rounded-lg text-sm"><option>Remediation</option><option>Intervention</option></select></div></div><div><label class="block text-xs font-semibold mb-1">Activity / Support Provided *</label><select id="riActivity" required class="w-full px-3 py-2 border rounded-lg text-sm"></select></div><div><label class="block text-xs font-semibold mb-1">Target Skill / Learning Need</label><input id="riTarget" class="w-full px-3 py-2 border rounded-lg text-sm" placeholder="e.g., identifying main idea, reading fluency"></div><div class="grid md:grid-cols-2 gap-3"><div><label class="block text-xs font-semibold mb-1">Beginning Date *</label><input id="riBegin" type="date" required class="w-full px-3 py-2 border rounded-lg text-sm"></div><div><label class="block text-xs font-semibold mb-1">End Date</label><input id="riEnd" type="date" class="w-full px-3 py-2 border rounded-lg text-sm"></div></div><div><label class="block text-xs font-semibold mb-1">Current Learner's Progress *</label><select id="riProgress" required class="w-full px-3 py-2 border rounded-lg text-sm">${RI_PROGRESS_OPTIONS.map(x=>`<option>${x}</option>`).join('')}</select></div><div><label class="block text-xs font-semibold mb-1">Overall Teacher's Report / Notes</label><textarea id="riNotes" rows="3" class="w-full px-3 py-2 border rounded-lg text-sm" placeholder="Overall evidence, remaining needs, and next step."></textarea></div><div class="border-t pt-4"><div class="flex items-center justify-between mb-2"><div><h4 class="text-sm font-bold text-slate-800"><i class="fa-solid fa-book-open text-emerald-600 mr-1"></i>Progress Log / Monitoring Record</h4><p class="text-[10px] text-slate-500">Add a dated progress entry whenever you monitor the learner. Each entry is preserved separately.</p></div></div><div id="riProgressLogs" class="space-y-2 mb-3"></div><div class="bg-emerald-50 border border-emerald-100 rounded-xl p-3"><div class="grid md:grid-cols-2 gap-3"><div><label class="block text-[11px] font-semibold mb-1">Log Date *</label><input id="riLogDate" type="date" class="w-full px-3 py-2 border rounded-lg text-sm"></div><div><label class="block text-[11px] font-semibold mb-1">Progress Status at This Date *</label><select id="riLogProgress" class="w-full px-3 py-2 border rounded-lg text-sm">${RI_PROGRESS_OPTIONS.map(x=>`<option>${x}</option>`).join('')}</select></div></div><div class="mt-3"><label class="block text-[11px] font-semibold mb-1">Observation / Evidence</label><select id="riLogImprovementChoice" onchange="riApplyRIChoice('riLogImprovementChoice','riLogImprovement',this.value)" class="w-full px-3 py-2 border rounded-lg text-sm">${RI_EVIDENCE_OPTIONS.map(x=>`<option>${x}</option>`).join('')}</select><textarea id="riLogImprovement" rows="2" class="w-full px-3 py-2 border rounded-lg text-sm mt-2" placeholder="Add your own observation, evidence, score, or specific details. Optional when a ready-made choice is enough."></textarea></div><div class="mt-3"><label class="block text-[11px] font-semibold mb-1">Planned Next Action / Recommendation</label><select id="riLogNextStepChoice" onchange="riApplyRIChoice('riLogNextStepChoice','riLogNextStep',this.value)" class="w-full px-3 py-2 border rounded-lg text-sm">${RI_NEXT_ACTION_OPTIONS.map(x=>`<option>${x}</option>`).join('')}</select><textarea id="riLogNextStep" rows="2" class="w-full px-3 py-2 border rounded-lg text-sm mt-2" placeholder="Add your own next action, support, or recommendation. Optional when a ready-made choice is enough."></textarea></div><button type="button" onclick="saveRILog()" class="mt-3 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"><i class="fa-solid fa-plus mr-1"></i><span id="riLogSaveLabel">Add Progress Log</span></button></div></div><div class="flex justify-end gap-2"><button type="button" onclick="closeRemedialModal()" class="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-100">Cancel</button><button class="px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white">Save Record</button></div></form></div>`;document.body.appendChild(m);
            }
            const students=getStudentsForCurrentClass();document.getElementById('riStudent').innerHTML=students.map(x=>`<option value="${riEsc(x.id)}">${riEsc(riStudentName(x.id))}</option>`).join('');
            document.getElementById('riStudent').value=r?.studentId||students[0]?.id||'';document.getElementById('riType').value=r?.type||'Remediation';document.getElementById('riBegin').value=r?.beginDate||formatDateLocal(new Date());document.getElementById('riEnd').value=r?.endDate||'';document.getElementById('riTarget').value=r?.targetSkill||'';document.getElementById('riProgress').value=r?.progress||RI_PROGRESS_OPTIONS[0];document.getElementById('riNotes').value=r?.notes||'';riUpdateActivityChoices(r?.activity||'');
            document.getElementById('riLogDate').value=formatDateLocal(new Date());document.getElementById('riLogProgress').value=r?.progress||RI_PROGRESS_OPTIONS[0];document.getElementById('riLogImprovement').value='';document.getElementById('riLogNextStep').value='';riResetLogChoiceFields();document.getElementById('riLogSaveLabel').textContent='Add Progress Log';riRenderLogs(r||{progressLogs:[]});
            document.getElementById('riModalTitle').textContent=r?'Edit Remedial / Intervention Record':'Add Remedial / Intervention Record';document.getElementById('remedialModal').classList.remove('hidden');
        }
        function riUpdateActivityChoices(selected=''){const type=document.getElementById('riType')?.value||'Remediation',sel=document.getElementById('riActivity');if(!sel)return;sel.innerHTML=(RI_ACTIVITY_OPTIONS[type]||[]).map(x=>`<option value="${riEsc(x)}">${riEsc(x)}</option>`).join('');if(selected)sel.value=selected;document.getElementById('riDefinition').textContent=type==='Remediation'?'Reteaching or reinforcing a skill that has not yet been mastered.':'Planned, targeted support for an identified learning need or persistent barrier.';}
        function closeRemedialModal(){document.getElementById('remedialModal')?.classList.add('hidden');editingRIId=null;editingRILogIndex=null;}
        function riGetEditingRecord(){return editingRIId?(appData.remedialInterventions||[]).find(x=>x.id===editingRIId):null;}
        function saveRILog(){
            const r=riGetEditingRecord(); if(!r){showToast('Save the intervention/remediation record first, then add progress logs.','fa-solid fa-circle-info text-slate-400');return;}
            riEnsureLogs(r);const date=document.getElementById('riLogDate').value,progress=document.getElementById('riLogProgress').value,improvement=document.getElementById('riLogImprovement').value.trim(),nextStep=document.getElementById('riLogNextStep').value.trim();
            if(!date){showToast('Please enter the progress log date.','fa-solid fa-triangle-exclamation text-amber-400');return;}
            const item={date,progress,improvement,nextStep,updatedAt:Date.now()};
            if(editingRILogIndex!==null){r.progressLogs[editingRILogIndex]=item;showToast('Progress log updated.');}else{r.progressLogs.push(item);showToast('Progress log added.');}
            r.progress=r.progressLogs.slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0]?.progress||r.progress;r.updatedAt=Date.now();saveToStorage();
            editingRILogIndex=null;document.getElementById('riLogDate').value=formatDateLocal(new Date());document.getElementById('riLogProgress').value=r.progress;document.getElementById('riLogImprovement').value='';document.getElementById('riLogNextStep').value='';riResetLogChoiceFields();document.getElementById('riLogSaveLabel').textContent='Add Progress Log';riRenderLogs(r);
        }
        function editRILog(recordId,index){const r=(appData.remedialInterventions||[]).find(x=>x.id===recordId);if(!r||!r.progressLogs?.[index])return;const l=r.progressLogs[index];editingRIId=recordId;editingRILogIndex=index;document.getElementById('riLogDate').value=l.date||'';document.getElementById('riLogProgress').value=l.progress||RI_PROGRESS_OPTIONS[0];document.getElementById('riLogImprovement').value=l.improvement||'';document.getElementById('riLogNextStep').value=l.nextStep||'';document.getElementById('riLogImprovementChoice').value=RI_EVIDENCE_OPTIONS[RI_EVIDENCE_OPTIONS.length-1];document.getElementById('riLogNextStepChoice').value=RI_NEXT_ACTION_OPTIONS[RI_NEXT_ACTION_OPTIONS.length-1];document.getElementById('riLogSaveLabel').textContent='Update Progress Log';}
        function deleteRILog(recordId,index){const r=(appData.remedialInterventions||[]).find(x=>x.id===recordId);if(!r||!r.progressLogs?.[index]||!confirm('Delete this progress log?'))return;r.progressLogs.splice(index,1);const latest=r.progressLogs.slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0];if(latest)r.progress=latest.progress;saveToStorage();editingRILogIndex=null;document.getElementById('riLogSaveLabel').textContent='Add Progress Log';riRenderLogs(r);renderRemedialTab();}
        function saveRemedialRecord(e){e.preventDefault();const obj={id:editingRIId||'ri-'+Date.now(),classId:appData.currentClassId,studentId:document.getElementById('riStudent').value,type:document.getElementById('riType').value,activity:document.getElementById('riActivity').value,targetSkill:document.getElementById('riTarget').value.trim(),beginDate:document.getElementById('riBegin').value,endDate:document.getElementById('riEnd').value,progress:document.getElementById('riProgress').value,notes:document.getElementById('riNotes').value.trim(),updatedAt:Date.now()};const old=(appData.remedialInterventions||[]).find(x=>x.id===obj.id);obj.progressLogs=old?.progressLogs||[];if(obj.endDate&&obj.endDate<obj.beginDate){showToast('End date cannot be earlier than beginning date.','fa-solid fa-triangle-exclamation text-amber-400');return;}const a=appData.remedialInterventions||[],i=a.findIndex(x=>x.id===obj.id);if(i>=0)a[i]=obj;else a.push(obj);appData.remedialInterventions=a;saveToStorage();closeRemedialModal();renderRemedialTab();showToast('Remedial / intervention record saved.');}
        function deleteRemedialRecord(id){if(!confirm('Delete this remedial/intervention record?'))return;appData.remedialInterventions=(appData.remedialInterventions||[]).filter(x=>x.id!==id);saveToStorage();renderRemedialTab();}
        function renderRemedialTab(){const fs=document.getElementById('riFilterStudent');if(!fs)return;const ft=document.getElementById('riFilterType'),fp=document.getElementById('riFilterProgress'),old=fs.value,students=getStudentsForCurrentClass();fs.innerHTML='<option value="all">All learners</option>'+students.map(x=>`<option value="${riEsc(x.id)}">${riEsc(riStudentName(x.id))}</option>`).join('');if([...fs.options].some(o=>o.value===old))fs.value=old;const all=(appData.remedialInterventions||[]).filter(r=>r.classId===appData.currentClassId),records=all.filter(r=>(fs.value==='all'||r.studentId===fs.value)&&(ft.value==='all'||r.type===ft.value)&&(fp.value==='all'||r.progress===fp.value)).sort((a,b)=>(b.beginDate||'').localeCompare(a.beginDate||''));document.getElementById('remedialSummaryCards').innerHTML=[['Records',records.length,'fa-clipboard-list'],['Remediation',records.filter(r=>r.type==='Remediation').length,'fa-rotate-left'],['Intervention',records.filter(r=>r.type==='Intervention').length,'fa-bullseye'],['Target Achieved',records.filter(r=>r.progress==='Target Skill Achieved').length,'fa-circle-check']].map(x=>`<div class="bg-white border border-slate-200 rounded-xl p-3"><div class="text-[10px] text-slate-500 font-semibold uppercase">${x[0]}</div><div class="text-xl font-bold text-slate-800 mt-1"><i class="fa-solid ${x[2]} text-emerald-500 mr-1"></i>${x[1]}</div></div>`).join('');document.getElementById('remedialRecordCount').textContent=`${records.length} shown • ${all.length} total for class`;document.getElementById('remedialTableBody').innerHTML=records.length?records.map(r=>`<tr class="border-t"><td class="p-3 font-semibold">${riEsc(riStudentName(r.studentId))}</td><td class="p-3"><span class="px-2 py-1 rounded-full ${r.type==='Remediation'?'bg-blue-100 text-blue-800':'bg-purple-100 text-purple-800'}">${riEsc(r.type)}</span></td><td class="p-3"><b>${riEsc(r.activity)}</b>${r.targetSkill?`<div class="text-[10px] text-slate-500 mt-1">Target: ${riEsc(r.targetSkill)}</div>`:''}</td><td class="p-3">${riEsc(r.beginDate||'—')}</td><td class="p-3">${riEsc(r.endDate||'Ongoing')}</td><td class="p-3"><b>${riEsc(r.progress)}</b>${r.progressLogs?.length?`<div class="text-[10px] text-emerald-700 mt-1"><i class="fa-solid fa-book-open mr-1"></i>${r.progressLogs.length} progress log${r.progressLogs.length===1?'':'s'}</div>`:''}${r.notes?`<div class="text-[10px] text-slate-500 mt-1 max-w-xs">${riEsc(r.notes)}</div>`:''}</td><td class="p-3"><button onclick="openRemedialModal('${riEsc(r.id)}')" class="text-brand-600 mr-2" title="Edit and add progress log"><i class="fa-solid fa-pen"></i></button><button onclick="deleteRemedialRecord('${riEsc(r.id)}')" class="text-rose-600"><i class="fa-solid fa-trash"></i></button></td></tr>`).join(''):'<tr><td colspan="7" class="p-8 text-center text-slate-400">No records match the selected filters.</td></tr>';}
        function printRemedialReport(){
            try {
                const fs=document.getElementById('riFilterStudent'),ft=document.getElementById('riFilterType'),fp=document.getElementById('riFilterProgress');
                const sf=fs?.value||'all',tf=ft?.value||'all',pf=fp?.value||'all';
                const classId=appData.currentClassId;
                const students=(appData.students||[]).filter(s=>s.classId===classId);
                const allowedStudentIds=new Set(students.map(s=>String(s.id)));
                const selectedStudents=sf==='all'?students:students.filter(s=>String(s.id)===String(sf));
                if(!selectedStudents.length){showToast('No learner is available in the selected class. Please select a class and try again.','fa-solid fa-triangle-exclamation text-amber-400');return;}
                const selectedIds=new Set(selectedStudents.map(s=>String(s.id)));
                const records=(appData.remedialInterventions||[])
                    .filter(r=>(String(r.classId)===String(classId) || (!r.classId && allowedStudentIds.has(String(r.studentId)))) && selectedIds.has(String(r.studentId)))
                    .filter(r=>(tf==='all'||r.type===tf)&&(pf==='all'||r.progress===pf))
                    .sort((a,b)=>String(a.beginDate||'').localeCompare(String(b.beginDate||'')));
                const cls=typeof getCurrentClass==='function'?getCurrentClass():null;
                const teacher=(typeof teacherProfile!=='undefined'&&teacherProfile)||{};
                const studentById=new Map(selectedStudents.map(s=>[String(s.id),s]));
                const grouped=selectedStudents.map(st=>({student:st,records:records.filter(r=>String(r.studentId)===String(st.id))})).filter(g=>g.records.length || sf!=='all');
                const cards=grouped.map(g=>{
                    const st=g.student;
                    const recordHtml=g.records.map(r=>`<section class="ri-record"><h2>${riEsc(r.type||'Remediation / Intervention')} — ${riEsc(r.activity||'Activity not specified')}</h2><p><b>Target Skill / Learning Need:</b> ${riEsc(r.targetSkill||'—')}<br><b>Beginning:</b> ${riEsc(r.beginDate||'—')} &nbsp; <b>End:</b> ${riEsc(r.endDate||'Ongoing')}<br><b>Current Progress:</b> ${riEsc(r.progress||'—')}</p><p><b>Teacher's Overall Report:</b><br>${riEsc(r.notes||'—')}</p><h3>Progress Log</h3><table><thead><tr><th>Date</th><th>Progress Status</th><th>Observation / Evidence</th><th>Planned Next Action / Recommendation</th></tr></thead><tbody>${riEnsureLogs(r).slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))).map(l=>`<tr><td>${riEsc(l.date||'')}</td><td>${riEsc(l.progress||'')}</td><td>${riEsc(l.improvement||'')}</td><td>${riEsc(l.nextStep||'')}</td></tr>`).join('')||'<tr><td colspan="4">No progress logs recorded.</td></tr>'}</tbody></table></section>`).join('');
                    return `<article class="ri-learner"><h2 class="ri-learner-title">Learner: ${riEsc(riStudentName(st.id))} <span class="ri-lrn">LRN: ${riEsc(st.studentNumber||'N/A')}</span></h2>${recordHtml||'<p class="empty">No remedial or intervention records match this learner and the selected filters.</p>'}</article>`;
                }).join('');
                const reportBody=`<div class="header"><h1>Remedial &amp; Intervention — Learner Progress Report</h1><div class="meta"><b>Learner:</b> ${sf==='all'?'All learners in class':riEsc(riStudentName(selectedStudents[0].id))}<br><b>Class:</b> ${riEsc(cls?.name||'')} &nbsp; <b>Subject:</b> ${riEsc(cls?.subject||'')}<br><b>Teacher:</b> ${riEsc(teacher.fullName||'')} &nbsp; <b>School:</b> ${riEsc(teacher.schoolName||'')}<br><b>Filters:</b> ${riEsc(tf==='all'?'All types':tf)} / ${riEsc(pf==='all'?'All progress statuses':pf)}<br><b>Generated:</b> ${new Date().toLocaleString()}</div></div>${cards||'<p class="empty">No remedial or intervention records match the selected learner and filters. Clear the Type or Progress filter and try again.</p>'}<p style="margin-top:35px">Teacher: ______________________________ &nbsp;&nbsp; Signature: ______________________________</p>`;
                let preview=document.getElementById('riReportPreview');
                if(!preview){preview=document.createElement('div');preview.id='riReportPreview';preview.style.cssText='position:fixed;inset:0;z-index:99999;background:#f1f5f9;overflow:auto;padding:12px;';document.body.appendChild(preview);}
                preview.innerHTML=`<div class="ri-preview-controls" style="position:sticky;top:0;z-index:2;display:flex;gap:8px;justify-content:flex-end;padding:8px;background:#e2e8f0;border:1px solid #cbd5e1;border-radius:8px;margin:0 auto 12px;max-width:900px"><span style="margin-right:auto;font-weight:700;font-size:13px;align-self:center">Report preview</span><button type="button" id="riPreviewPrint" style="padding:8px 14px;background:#047857;color:white;border-radius:6px;font-weight:700;font-size:12px">Print / Save PDF</button><button type="button" id="riPreviewClose" style="padding:8px 14px;background:white;border:1px solid #cbd5e1;border-radius:6px;font-weight:700;font-size:12px">Close</button></div><div class="ri-report-paper" style="max-width:900px;margin:0 auto;background:white;padding:28px;color:#111827;font-family:Arial,sans-serif">${reportBody}</div>`;
                let style=document.getElementById('riReportPrintStyles');
                if(!style){style=document.createElement('style');style.id='riReportPrintStyles';style.textContent='@media print{body> *:not(#riReportPreview){display:none!important}#riReportPreview{position:static!important;inset:auto!important;overflow:visible!important;background:white!important;padding:0!important}#riReportPreview .ri-preview-controls{display:none!important}.ri-report-paper{max-width:none!important;margin:0!important;padding:12mm!important;box-shadow:none!important}.ri-learner{page-break-before:always}.ri-learner:first-of-type{page-break-before:auto}.ri-record{page-break-inside:avoid}#riReportPreview h1{font-size:20px;margin-bottom:4px}#riReportPreview h2{font-size:14px;margin:20px 0 6px;border-bottom:2px solid #e2e8f0;padding-bottom:5px}#riReportPreview h3{font-size:12px;margin:12px 0 6px}#riReportPreview p{font-size:11px;line-height:1.5;color:#374151}#riReportPreview table{width:100%;border-collapse:collapse;margin-top:7px;font-size:10px}#riReportPreview th,#riReportPreview td{border:1px solid #cbd5e1;padding:7px;text-align:left;vertical-align:top}#riReportPreview th{background:#f1f5f9}.ri-lrn{font-size:11px;font-weight:normal;margin-left:10px}.header{border-bottom:1px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px}.meta{font-size:11px;color:#475569}.empty{padding:12px;border:1px solid #cbd5e1;background:#f8fafc}}';document.head.appendChild(style);}
                document.getElementById('riPreviewPrint').onclick=()=>{try{window.focus();window.print();}catch(e){showToast('The report is visible. Use your browser menu and choose Print.','fa-solid fa-print text-amber-400');}};
                document.getElementById('riPreviewClose').onclick=()=>preview.remove();
                preview.scrollTop=0;
            } catch(err) {
                console.error('Remedial report generation failed:',err);
                showToast('The report could not be generated. Please reopen Remedial & Intervention and try again.','fa-solid fa-triangle-exclamation text-amber-400');
            }
        }

        // --- Asynchronous / Alternative Delivery Mode (ADM) Activity Tracker ---
        const ASYNC_MODE_OPTIONS=['Online / Virtual Class','Online Distance Learning','Digital Module (Offline)','Printed / Modular','Take-Home Task','TV / Radio-Based Instruction','Other Alternative Mode'];
        const ASYNC_STATUS_OPTIONS=['Not Started','In Progress','Submitted','Late Submission','Incomplete','Not Submitted'];
        // Ready-made activity choices the teacher can pick from; "Other" reveals a free-text title instead.
        const ASYNC_ACTIVITY_OPTIONS=['Printed Module – Answer Sheet','Worksheet / Activity Sheet','Online Quiz / Assessment','Video Lesson with Reflection Journal','Reading Assignment with Summary','Take-Home Performance Task','Portfolio / Output Compilation','Recorded Video Presentation','Group Project Output (Submitted Online)','Self-Learning Kit (SLK) Completion','Other — Specify your own activity'];
        let editingAsyncId=null;

        // Guarantees every current learner has a progress/submission record for this activity.
        // classId === 'all' means the activity applies to every class, so every learner across
        // every class gets a record; otherwise only learners in that specific class do.
        function asyncEnsureRecords(activity){
            if(!activity)return;
            if(!Array.isArray(activity.records))activity.records=[];
            const students=activity.classId==='all'?appData.students:appData.students.filter(s=>s.classId===activity.classId);
            students.forEach(s=>{
                const existing=activity.records.find(r=>r.studentId===s.id);
                if(!existing) activity.records.push({studentId:s.id,status:ASYNC_STATUS_OPTIONS[0],submittedDate:'',notes:'',photos:[],savedAt:0});
                else { if(!Array.isArray(existing.photos)) existing.photos=[]; if(existing.savedAt===undefined) existing.savedAt=0; }
            });
        }

        function asyncClassLabel(activity){
            if(!activity)return'—';
            if(activity.classId==='all')return'All Classes';
            const c=(appData.classes||[]).find(x=>x.id===activity.classId);
            return c?c.name:'—';
        }

        function openAsyncModal(id=null){
            editingAsyncId=id;
            const a=id?(appData.asyncActivities||[]).find(x=>x.id===id):null;
            if(!document.getElementById('asyncActivityModal')){
                const m=document.createElement('div');m.id='asyncActivityModal';m.className='fixed inset-0 bg-slate-900/60 z-[60] flex items-center justify-center p-3';
                m.innerHTML=`<div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[94vh] overflow-y-auto"><div class="p-5 border-b flex items-center justify-between"><h3 id="asyncModalTitle" class="font-bold text-slate-800"></h3><button type="button" onclick="closeAsyncModal()" class="text-slate-400"><i class="fa-solid fa-xmark text-lg"></i></button></div><form onsubmit="saveAsyncActivity(event)" class="p-5 space-y-4"><div><label class="block text-xs font-semibold mb-1">Applies To *</label><select id="asyncScope" required class="w-full px-3 py-2 border rounded-lg text-sm"></select></div><div><label class="block text-xs font-semibold mb-1">Activity</label><select id="asyncTitleChoice" onchange="riApplyRIChoice('asyncTitleChoice','asyncTitle',this.value)" class="w-full px-3 py-2 border rounded-lg text-sm">${ASYNC_ACTIVITY_OPTIONS.map(x=>`<option>${x}</option>`).join('')}</select></div><div><label class="block text-xs font-semibold mb-1">Activity Title *</label><input id="asyncTitle" required class="w-full px-3 py-2 border rounded-lg text-sm mt-2" placeholder="e.g., Module 3 Worksheet, Take-Home Reading Task"></div><div><label class="block text-xs font-semibold mb-1">Description / Instructions</label><textarea id="asyncDescription" rows="3" class="w-full px-3 py-2 border rounded-lg text-sm" placeholder="What learners are asked to do"></textarea></div><div><label class="block text-xs font-semibold mb-1">Delivery Mode *</label><select id="asyncMode" required class="w-full px-3 py-2 border rounded-lg text-sm">${ASYNC_MODE_OPTIONS.map(x=>`<option>${x}</option>`).join('')}</select></div><div class="grid grid-cols-2 gap-3"><div><label class="block text-xs font-semibold mb-1">Date Assigned *</label><input id="asyncDateAssigned" type="date" required class="w-full px-3 py-2 border rounded-lg text-sm"></div><div><label class="block text-xs font-semibold mb-1">Due Date</label><input id="asyncDueDate" type="date" class="w-full px-3 py-2 border rounded-lg text-sm"></div></div><label class="flex items-start gap-2 p-3 rounded-xl border border-emerald-200 bg-emerald-50/60"><input id="asyncIncludeEClass" type="checkbox" class="mt-0.5 w-4 h-4"><span><span class="block text-xs font-semibold text-emerald-800">Include this ADM activity in E-Class Record</span><span class="block text-[10px] text-emerald-700 mt-0.5">Selected ADM logs will appear directly in the E-Class Record under the ADM Log section and in the Excel export.</span></span></label><div class="flex justify-end gap-2 pt-2"><button type="button" onclick="closeAsyncModal()" class="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-100">Cancel</button><button id="asyncActivitySaveBtn" class="px-5 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white">Save Activity</button></div></form></div>`;
                document.body.appendChild(m);
            }
            const scopeSel=document.getElementById('asyncScope');
            scopeSel.innerHTML='<option value="all">All My Classes</option>'+(appData.classes||[]).map(c=>`<option value="${riEsc(c.id)}">${riEsc(c.name)}</option>`).join('');
            scopeSel.value=a?a.classId:appData.currentClassId;
            document.getElementById('asyncTitleChoice').value=ASYNC_ACTIVITY_OPTIONS[ASYNC_ACTIVITY_OPTIONS.length-1];
            document.getElementById('asyncTitle').value=a?.title||'';
            document.getElementById('asyncDescription').value=a?.description||'';
            document.getElementById('asyncMode').value=a?.mode||ASYNC_MODE_OPTIONS[0];
            document.getElementById('asyncDateAssigned').value=a?.dateAssigned||formatDateLocal(new Date());
            document.getElementById('asyncDueDate').value=a?.dueDate||'';
            document.getElementById('asyncIncludeEClass').checked=!!a?.includeInEClass;
            document.getElementById('asyncModalTitle').textContent=a?'Edit ADM Activity':'Log New ADM Activity';const asyncSaveBtn=document.getElementById('asyncActivitySaveBtn');if(asyncSaveBtn)asyncSaveBtn.innerHTML=a?'Save Changes':'Save Activity';
            document.getElementById('asyncActivityModal').classList.remove('hidden');
        }
        function closeAsyncModal(){document.getElementById('asyncActivityModal')?.classList.add('hidden');editingAsyncId=null;}

        function saveAsyncActivity(e){
            e.preventDefault();
            const title=document.getElementById('asyncTitle').value.trim();
            if(!title){showToast('Enter or choose an activity title.','fa-solid fa-triangle-exclamation text-amber-400');return;}
            const obj={id:editingAsyncId||'async-'+Date.now(),classId:document.getElementById('asyncScope').value,title,description:document.getElementById('asyncDescription').value.trim(),mode:document.getElementById('asyncMode').value,dateAssigned:document.getElementById('asyncDateAssigned').value,dueDate:document.getElementById('asyncDueDate').value,includeInEClass:!!document.getElementById('asyncIncludeEClass')?.checked,updatedAt:Date.now()};
            const old=(appData.asyncActivities||[]).find(x=>x.id===obj.id);
            obj.records=(old&&old.classId===obj.classId)?old.records:[];
            const arr=appData.asyncActivities||[],i=arr.findIndex(x=>x.id===obj.id);
            if(i>=0)arr[i]=obj;else arr.push(obj);
            appData.asyncActivities=arr;
            asyncEnsureRecords(obj);
            saveToStorage();
            closeAsyncModal();
            renderAsyncTab();
            if (activeTab === 'gradebook') renderEClassADMLog();
            const fa=document.getElementById('asyncFilterActivity');if(fa){fa.value=obj.id;renderAsyncRecordsTable();}
            showToast(obj.classId==='all'?'Activity logged for all classes.':'Activity logged.');
        }

        function deleteAsyncActivity(id){
            if(!confirm('Delete this activity and all of its learner records?'))return;
            appData.asyncActivities=(appData.asyncActivities||[]).filter(x=>x.id!==id);
            saveToStorage();
            renderAsyncTab();
            if (activeTab === 'gradebook') renderEClassADMLog();
        }

        function editSelectedAsyncActivity(){const id=document.getElementById('asyncFilterActivity')?.value;if(!id||id==='all'){showToast('Select an ADM activity first.','fa-solid fa-circle-info text-slate-400');return;}openAsyncModal(id);}

        function asyncSelectActivity(id){const fa=document.getElementById('asyncFilterActivity');if(fa)fa.value=id;const b=document.getElementById('asyncEditActivityBtn');if(b)b.disabled=!id;renderAsyncRecordsTable();}

        function renderAsyncTab(){
            const fa=document.getElementById('asyncFilterActivity'),fs=document.getElementById('asyncFilterStatus'),fstudent=document.getElementById('asyncFilterStudent');if(!fa||!fs)return;
            const activities=(appData.asyncActivities||[]).filter(a=>a.classId===appData.currentClassId||a.classId==='all').sort((a,b)=>(b.dateAssigned||'').localeCompare(a.dateAssigned||''));
            if(fstudent){const oldStudent=fstudent.value;const students=getStudentsForCurrentClass().slice().sort((a,b)=>riStudentName(a.id).localeCompare(riStudentName(b.id)));fstudent.innerHTML='<option value="">Select a learner</option>'+students.map(st=>`<option value="${riEsc(st.id)}">${riEsc(riStudentName(st.id))}${st.studentNumber?` • ${riEsc(st.studentNumber)}`:''}</option>`).join('');if(students.some(st=>st.id===oldStudent))fstudent.value=oldStudent;}
            const oldActivity=fa.value;fa.innerHTML='<option value="">Select an ADM activity</option>'+activities.map(a=>`<option value="${riEsc(a.id)}">${riEsc(a.title)}${a.dueDate?` • Due ${riEsc(a.dueDate)}`:''}</option>`).join('');
            const editBtn=document.getElementById('asyncEditActivityBtn');if(editBtn)editBtn.disabled=!activities.length;
            if(activities.some(a=>a.id===oldActivity))fa.value=oldActivity;else if(activities.length)fa.value=activities[0].id;
            const oldStatus=fs.value||'all';fs.innerHTML='<option value="all">All statuses</option>'+ASYNC_STATUS_OPTIONS.map(x=>`<option value="${riEsc(x)}">${riEsc(x)}</option>`).join('');fs.value=ASYNC_STATUS_OPTIONS.includes(oldStatus)?oldStatus:'all';
            const activity=activities.find(a=>a.id===fa.value);
            if(!activity){document.getElementById('asyncSummaryCards').innerHTML='';document.getElementById('asyncRecordsForTitle').textContent='ADM Learner Profiles';document.getElementById('asyncRecordCount').textContent='';document.getElementById('asyncRecordsTableBody').innerHTML='<div class="p-10 text-center text-slate-400 text-sm">No ADM activity yet. Click <b>Log ADM Activity</b> to create one.</div>';return;}
            asyncEnsureRecords(activity);renderAsyncRecordsTable();
        }

        function asyncGenderKey(studentId){
            const st=appData.students.find(x=>x.id===studentId);
            return st?.gender==='Female'?'Female':(st?.gender==='Male'?'Male':'Other');
        }
        function asyncRecordSort(a,b){
            const order={Male:0,Female:1,Other:2};
            const ga=order[asyncGenderKey(a.studentId)]??2,gb=order[asyncGenderKey(b.studentId)]??2;
            if(ga!==gb)return ga-gb;
            return riStudentName(a.studentId).localeCompare(riStudentName(b.studentId));
        }
        function saveAsyncRecordLog(activityId,studentId){
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;
            asyncEnsureRecords(activity);const r=activity.records.find(x=>x.studentId===studentId);if(!r)return;
            r.savedAt=Date.now();activity.updatedAt=Date.now();saveToStorage();renderAsyncRecordsTable();if(activeTab==='gradebook')renderEClassADMLog();
            showToast('ADM log saved.','fa-solid fa-floppy-disk text-emerald-400');
        }
        function renderAsyncRecordsTable(){
            const fa=document.getElementById('asyncFilterActivity');if(!fa)return;
            const titleEl=document.getElementById('asyncRecordsForTitle'),body=document.getElementById('asyncRecordsTableBody'),countEl=document.getElementById('asyncRecordCount');
            if(!fa.value){titleEl.textContent='ADM Learner Profiles';countEl.textContent='';body.innerHTML='<div class="p-8 text-center text-slate-400 text-sm">Select an ADM activity above to view learner profiles.</div>';return;}
            const activity=(appData.asyncActivities||[]).find(x=>x.id===fa.value);if(!activity){body.innerHTML='';return;}
            asyncEnsureRecords(activity);titleEl.textContent='ADM Learner Profiles — '+activity.title;
            const fst=document.getElementById('asyncFilterStatus')?.value||'all';const currentClassIds=new Set(getStudentsForCurrentClass().map(s=>s.id));
            let records=activity.records.filter(r=>currentClassIds.has(r.studentId)).slice().sort(asyncRecordSort);records=records.filter(r=>fst==='all'||r.status===fst);
            countEl.textContent=`${records.length} shown • ${activity.records.filter(r=>currentClassIds.has(r.studentId)).length} total for this class`;
            const classRecords=activity.records.filter(r=>currentClassIds.has(r.studentId));const submitted=classRecords.filter(r=>r.status==='Submitted'||r.status==='Late Submission').length,pending=classRecords.filter(r=>r.status==='In Progress'||r.status==='Incomplete').length,notSubmitted=classRecords.filter(r=>r.status==='Not Submitted'||r.status==='Not Started').length;
            document.getElementById('asyncSummaryCards').innerHTML=[['Learners',classRecords.length,'fa-users'],['Submitted',submitted,'fa-circle-check'],['Pending',pending,'fa-hourglass-half'],['Not Submitted',notSubmitted,'fa-circle-exclamation']].map(x=>`<div class="bg-white border border-slate-200 rounded-xl p-3"><div class="text-[10px] text-slate-500 font-semibold uppercase">${x[0]}</div><div class="text-xl font-bold text-slate-800 mt-1"><i class="fa-solid ${x[2]} text-indigo-500 mr-1"></i>${x[1]}</div></div>`).join('');
            const groups=[];records.forEach(r=>{const key=asyncGenderKey(r.studentId),label=key==='Other'?'Other / Unspecified':key;let g=groups.find(x=>x.key===key);if(!g){g={key,label,rows:[]};groups.push(g);}g.rows.push(r);});
            const profileHtml=r=>{const st=appData.students.find(x=>x.id===r.studentId),name=riStudentName(r.studentId),initials=((st?.firstName||name||'?')[0]||'')+((st?.lastName||'')[0]||''),status=r.status||'Not Started',statusClass=status==='Submitted'?'bg-emerald-50 text-emerald-700 border-emerald-200':status==='Late Submission'?'bg-amber-50 text-amber-700 border-amber-200':status==='Not Submitted'?'bg-rose-50 text-rose-700 border-rose-200':status==='Incomplete'?'bg-orange-50 text-orange-700 border-orange-200':'bg-indigo-50 text-indigo-700 border-indigo-200',mediaCount=Array.isArray(r.photos)?r.photos.length:0;return `<button type="button" onclick="openAsyncStudentLogModal('${riEsc(activity.id)}','${riEsc(r.studentId)}')" class="w-full text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-brand-400 hover:shadow-md transition focus:outline-none focus:ring-2 focus:ring-brand-200"><div class="flex items-start gap-3"><div class="w-14 h-14 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-sm font-bold overflow-hidden border-2 border-slate-100 flex-shrink-0">${st?.photo?`<img src="${st.photo}" class="w-full h-full object-cover" alt="">`:riEsc(initials.toUpperCase())}</div><div class="min-w-0 flex-1"><div class="font-bold text-slate-800 truncate">${riEsc(st?`${st.lastName}, ${st.firstName}`:name)}</div><div class="text-[10px] text-slate-400 mt-0.5">LRN: ${riEsc(st?.studentNumber||'N/A')}</div><div class="text-[10px] text-slate-400">${riEsc(st?.gender||'Other / Unspecified')}</div></div><i class="fa-solid fa-chevron-right text-slate-300 mt-2"></i></div><div class="mt-4"><div class="text-[9px] uppercase text-slate-400 mb-1">ADM Work Status</div><span class="inline-block px-2.5 py-1 rounded-full text-[10px] font-semibold border ${statusClass}">${riEsc(status)}</span></div><div class="grid grid-cols-2 gap-2 mt-3"><div class="rounded-lg bg-slate-50 p-2"><div class="text-[9px] uppercase text-slate-400">Submitted</div><div class="text-[11px] font-bold text-slate-700">${riEsc(r.submittedDate||'Not recorded')}</div></div><div class="rounded-lg bg-slate-50 p-2"><div class="text-[9px] uppercase text-slate-400">Work Files</div><div class="text-sm font-bold text-slate-700"><i class="fa-solid fa-paperclip mr-1 text-slate-400"></i>${mediaCount}</div></div></div>${r.notes?`<div class="mt-3 text-[10px] text-slate-500 line-clamp-2"><i class="fa-solid fa-note-sticky mr-1 text-slate-400"></i>${riEsc(r.notes)}</div>`:''}<div class="mt-3 text-[10px] font-semibold text-brand-600"><i class="fa-solid fa-hand-pointer mr-1"></i> Click profile to check ADM work</div></button>`;};
            body.innerHTML=groups.map(g=>`<section class="mb-5 last:mb-0"><div class="flex items-center gap-2 mb-3"><h3 class="text-xs font-black uppercase tracking-wider text-slate-500">${riEsc(g.label)}</h3><span class="text-[10px] text-slate-400">${g.rows.length} learner${g.rows.length===1?'':'s'}</span></div><div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">${g.rows.map(profileHtml).join('')}</div></section>`).join('')||'<div class="p-8 text-center text-slate-400 text-sm">No learners match the selected status.</div>';
        }

        function openAsyncStudentLogModal(activityId,studentId){
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;asyncEnsureRecords(activity);
            const r=activity.records.find(x=>x.studentId===studentId);if(!r)return;
            const st=appData.students.find(x=>x.id===studentId),name=riStudentName(studentId);
            let m=document.getElementById('asyncStudentLogModal');
            if(!m){
                m=document.createElement('div');m.id='asyncStudentLogModal';m.className='fixed inset-0 bg-slate-950/80 z-[94] hidden items-center justify-center p-4';
                m.innerHTML=`<div class="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[94vh] overflow-y-auto"><div class="p-5 border-b flex items-center justify-between sticky top-0 bg-white z-10"><div><h3 id="asyncStudentLogTitle" class="font-bold text-slate-800"></h3><p id="asyncStudentLogSubtitle" class="text-[10px] text-slate-500 mt-1"></p></div><button type="button" onclick="closeAsyncStudentLogModal()" class="w-9 h-9 rounded-full hover:bg-slate-100 text-slate-400"><i class="fa-solid fa-xmark text-lg"></i></button></div><div id="asyncStudentLogBody" class="p-5"></div><div class="p-4 border-t bg-slate-50 flex justify-end gap-2 sticky bottom-0"><button type="button" onclick="closeAsyncStudentLogModal()" class="px-4 py-2 rounded-lg bg-white border border-slate-200 text-xs font-semibold">Close</button><button type="button" id="asyncStudentLogSaveBtn" class="px-5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"><i class="fa-solid fa-floppy-disk mr-1"></i>Save Log</button></div></div>`;
                document.body.appendChild(m);
            }
            document.getElementById('asyncStudentLogTitle').textContent=name;
            document.getElementById('asyncStudentLogSubtitle').textContent=`${activity.title} • ${activity.mode||'ADM'} • Assigned ${activity.dateAssigned||'—'}${activity.dueDate?' • Due '+activity.dueDate:''}`;
            document.getElementById('asyncStudentLogBody').innerHTML=buildAsyncStudentLogForm(activity,r,st);
            document.getElementById('asyncStudentLogSaveBtn').onclick=()=>saveAsyncStudentLogFromModal(activityId,studentId);
            m.classList.remove('hidden');m.classList.add('flex');
        }

        function buildAsyncStudentLogForm(activity,r,st){
            const status=r.status||'Not Started',items=(Array.isArray(r.photos)?r.photos:[]).map(asyncNormalizeMedia).filter(Boolean);
            return `<div class="space-y-5">
                <div class="flex items-center gap-3 p-4 rounded-2xl bg-indigo-50 border border-indigo-100">${st?avatarChipHtml(st,60):''}<div class="min-w-0"><div class="font-bold text-indigo-950">${riEsc(riStudentName(r.studentId))}</div><div class="text-[10px] text-indigo-700">${riEsc(st?.studentNumber||'Learner profile')}</div></div></div>
                <div><label for="asyncModalStatus" class="block text-xs font-bold text-slate-700 mb-2">Student's Work Status</label><select id="asyncModalStatus" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-semibold bg-white focus:ring-2 focus:ring-indigo-200 focus:border-indigo-500">${ASYNC_STATUS_OPTIONS.map(x=>`<option value="${riEsc(x)}" ${x===status?'selected':''}>${riEsc(x)}</option>`).join('')}</select></div>
                <div><label class="block text-xs font-bold text-slate-700 mb-2">Submitted Date</label><input id="asyncModalSubmittedDate" type="date" value="${riEsc(r.submittedDate||'')}" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"></div>
                <div><label class="block text-xs font-bold text-slate-700 mb-2">Teacher Notes</label><textarea id="asyncModalNotes" rows="4" class="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm" placeholder="Record observations, missing parts, feedback, or other notes...">${riEsc(r.notes||'')}</textarea></div>
                <div><div class="flex items-center justify-between mb-2"><label class="block text-xs font-bold text-slate-700">Student Work — Photos / MOVs</label><span class="text-[10px] text-slate-400">Up to 4 files</span></div><div id="asyncModalMediaGrid" class="grid grid-cols-2 sm:grid-cols-4 gap-2">${renderAsyncModalMediaItems(activity.id,r)}</div><div class="flex flex-wrap gap-2 mt-3"><button type="button" onclick="asyncTriggerPhotoInput('asyncCameraInput','${riEsc(activity.id)}','${riEsc(r.studentId)}')" class="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"><i class="fa-solid fa-camera mr-1"></i>Take Photo</button><button type="button" onclick="asyncTriggerPhotoInput('asyncUploadInput','${riEsc(activity.id)}','${riEsc(r.studentId)}')" class="px-3 py-2 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold"><i class="fa-solid fa-upload mr-1"></i>Add Photo / MOV</button></div></div>
            </div>`;
        }
        function renderAsyncModalMediaItems(activityId,r){
            const items=(Array.isArray(r.photos)?r.photos:[]).map(asyncNormalizeMedia).filter(Boolean);
            if(!items.length)return '<div class="col-span-full rounded-xl border border-dashed border-slate-300 p-6 text-center text-[10px] text-slate-400">No work attached yet.</div>';
            return items.map((item,i)=>`<div class="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 h-28">${item.type==='video'?`<video src="${item.data}" controls class="w-full h-full object-contain"></video>`:`<img src="${item.data}" class="w-full h-full object-contain" alt="Student work">`}<button type="button" onclick="removeAsyncPhoto('${riEsc(activityId)}','${riEsc(r.studentId)}',${i})" class="absolute top-1 right-1 w-7 h-7 rounded-full bg-rose-600 text-white shadow" title="Erase"><i class="fa-solid fa-trash text-[10px]"></i></button></div>`).join('');
        }
        function saveAsyncStudentLogFromModal(activityId,studentId){
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;asyncEnsureRecords(activity);const r=activity.records.find(x=>x.studentId===studentId);if(!r)return;
            r.status=document.getElementById('asyncModalStatus')?.value||r.status||'Not Started';
            r.submittedDate=document.getElementById('asyncModalSubmittedDate')?.value||'';
            r.notes=document.getElementById('asyncModalNotes')?.value||'';
            r.savedAt=Date.now();activity.updatedAt=Date.now();saveToStorage();closeAsyncStudentLogModal();renderAsyncTab();if(activeTab==='gradebook')renderEClassADMLog();showToast('ADM learner log saved.','fa-solid fa-floppy-disk text-emerald-400');
        }
        function closeAsyncStudentLogModal(){const m=document.getElementById('asyncStudentLogModal');if(m){m.classList.add('hidden');m.classList.remove('flex');}}

        function refreshAsyncStudentLogModalIfOpen(activityId,studentId){
            const m=document.getElementById('asyncStudentLogModal');
            if(!m||m.classList.contains('hidden'))return;
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;asyncEnsureRecords(activity);
            const r=activity.records.find(x=>x.studentId===studentId);if(!r)return;
            const st=appData.students.find(x=>x.id===studentId);
            const body=document.getElementById('asyncStudentLogBody');if(body)body.innerHTML=buildAsyncStudentLogForm(activity,r,st);
            const save=document.getElementById('asyncStudentLogSaveBtn');if(save)save.onclick=()=>saveAsyncStudentLogFromModal(activityId,studentId);
        }

        function asyncTriggerPhotoInput(inputId,activityId,studentId){
            const input=document.getElementById(inputId);
            if(!input){showToast('Media picker is unavailable. Please reopen ADM Work Check.','fa-solid fa-circle-xmark text-rose-400');return;}
            input.dataset.activityId=activityId;input.dataset.studentId=studentId;input.value='';
            try{input.click();}catch(err){console.error('ADM media picker error',err);showToast('Unable to open the camera/file picker on this device.','fa-solid fa-circle-xmark text-rose-400');}
        }

        function updateAsyncRecordField(activityId,studentId,field,value){
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;
            asyncEnsureRecords(activity);
            const r=activity.records.find(x=>x.studentId===studentId);if(!r)return;
            r[field]=value;activity.updatedAt=Date.now();
            saveToStorage();
            if(field==='status')renderAsyncTab();
        }

        function asyncNormalizeMedia(item){
            if(typeof item==='string') return {data:item,type:item.startsWith('data:video/')?'video':'image',name:''};
            return item&&item.data?{data:item.data,type:item.type||'image',name:item.name||''}:null;
        }
        function renderAsyncPhotoGallery(activityId,record){
            const items=(Array.isArray(record.photos)?record.photos:[]).map(asyncNormalizeMedia).filter(Boolean);
            if(!items.length)return '<span class="text-[10px] text-slate-400">None</span>';
            const first=items[0],thumb=first.type==='video'?'<div class="w-9 h-9 bg-slate-800 text-white rounded-md flex items-center justify-center"><i class="fa-solid fa-film"></i></div>':`<img src="${first.data}" class="w-9 h-9 object-cover rounded-md border border-slate-200" alt="Submitted work">`;
            return `<button type="button" onclick="openAsyncMediaManager('${riEsc(activityId)}','${riEsc(record.studentId)}')" class="inline-flex items-center gap-1 hover:ring-2 hover:ring-indigo-300 rounded-md" title="Manage photos/MOVs">${thumb}${items.length>1?`<span class="text-[9px] text-slate-500">+${items.length-1}</span>`:''}</button>`;
        }
        async function asyncReadMediaFile(file){
            if(file.type.startsWith('image/')) return {data:await resizeImageForStorage(file),type:'image',name:file.name||''};
            if(file.type.startsWith('video/')||/\.mov$/i.test(file.name||'')) return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=e=>resolve({data:e.target.result,type:'video',name:file.name||''});reader.onerror=reject;reader.readAsDataURL(file);});
            throw new Error('Unsupported file type');
        }
        async function handleAsyncPhotoInput(event){
            const input=event.target,activityId=input.dataset.activityId,studentId=input.dataset.studentId,files=Array.from(input.files||[]);
            if(!files.length||!activityId||!studentId){input.value='';return;}
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity){input.value='';return;}
            asyncEnsureRecords(activity);const r=activity.records.find(x=>x.studentId===studentId);if(!r){input.value='';return;}
            if(!Array.isArray(r.photos))r.photos=[];const available=Math.max(0,4-r.photos.length);
            if(!available){showToast('Only 4 photos/MOVs can be attached per learner for this activity.','fa-solid fa-triangle-exclamation text-amber-400');input.value='';return;}
            try{const items=await Promise.all(files.slice(0,available).map(asyncReadMediaFile));r.photos.push(...items);activity.updatedAt=Date.now();r.savedAt=Date.now();saveToStorage();renderAsyncRecordsTable();refreshAsyncStudentLogModalIfOpen(activityId,studentId);showToast('ADM photo/MOV attached.');}
            catch(err){console.error(err);showToast('Use an image or MOV/video file.','fa-solid fa-circle-xmark text-rose-400');}
            input.value='';
        }
        function removeAsyncPhoto(activityId,studentId,index){
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;asyncEnsureRecords(activity);const r=activity.records.find(x=>x.studentId===studentId);if(!r||!Array.isArray(r.photos))return;
            r.photos.splice(index,1);activity.updatedAt=Date.now();r.savedAt=Date.now();saveToStorage();renderAsyncRecordsTable();refreshAsyncStudentLogModalIfOpen(activityId,studentId);openAsyncMediaManager(activityId,studentId);
        }
        function replaceAsyncMedia(activityId,studentId,index){
            const input=document.getElementById('asyncMediaReplaceInput');if(!input)return;input.dataset.activityId=activityId;input.dataset.studentId=studentId;input.dataset.index=index;input.value='';input.click();
        }
        async function handleAsyncMediaReplace(event){
            const input=event.target,activityId=input.dataset.activityId,studentId=input.dataset.studentId,index=Number(input.dataset.index),file=input.files?.[0];if(!file)return;
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;asyncEnsureRecords(activity);const r=activity.records.find(x=>x.studentId===studentId);if(!r||!Array.isArray(r.photos)||!r.photos[index])return;
            try{r.photos[index]=await asyncReadMediaFile(file);activity.updatedAt=Date.now();r.savedAt=Date.now();saveToStorage();renderAsyncRecordsTable();refreshAsyncStudentLogModalIfOpen(activityId,studentId);openAsyncMediaManager(activityId,studentId);showToast('ADM photo/MOV replaced.');}catch(err){showToast('Could not replace that attachment. Use an image or MOV/video file.','fa-solid fa-circle-xmark text-rose-400');}
            input.value='';
        }
        function openAsyncMediaManager(activityId,studentId){
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;asyncEnsureRecords(activity);const r=activity.records.find(x=>x.studentId===studentId);if(!r)return;
            let m=document.getElementById('asyncMediaManagerModal');
            if(!m){m=document.createElement('div');m.id='asyncMediaManagerModal';m.className='fixed inset-0 bg-slate-950/80 z-[95] hidden flex items-center justify-center p-4';m.innerHTML=`<div class="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto"><div class="p-4 border-b flex items-center justify-between"><div><h3 id="asyncMediaManagerTitle" class="font-bold text-slate-800">ADM Photos / MOVs</h3><p class="text-[10px] text-slate-500">Replace or erase attachments saved with this learner's ADM log.</p></div><button onclick="document.getElementById('asyncMediaManagerModal').classList.add('hidden')" class="text-slate-400"><i class="fa-solid fa-xmark text-lg"></i></button></div><div id="asyncMediaManagerBody" class="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3"></div></div>`;document.body.appendChild(m);}
            document.getElementById('asyncMediaManagerTitle').textContent=`ADM Photos / MOVs — ${riStudentName(studentId)}`;
            const body=document.getElementById('asyncMediaManagerBody'),items=(Array.isArray(r.photos)?r.photos:[]).map(asyncNormalizeMedia).filter(Boolean);
            body.innerHTML=items.length?items.map((item,i)=>`<div class="border border-slate-200 rounded-xl p-2 bg-slate-50"><div class="h-32 rounded-lg overflow-hidden bg-slate-900 flex items-center justify-center">${item.type==='video'?`<video src="${item.data}" controls class="w-full h-full object-contain"></video>`:`<img src="${item.data}" class="w-full h-full object-contain" alt="ADM attachment">`}</div><p class="text-[9px] text-slate-500 truncate mt-1">${riEsc(item.name||`Attachment ${i+1}`)}</p><div class="flex gap-1 mt-2"><button onclick="replaceAsyncMedia('${riEsc(activityId)}','${riEsc(studentId)}',${i})" class="flex-1 px-2 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-semibold">Replace</button><button onclick="removeAsyncPhoto('${riEsc(activityId)}','${riEsc(studentId)}',${i})" class="px-2 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-[10px] font-semibold">Erase</button></div></div>`).join(''):'<div class="col-span-full text-center py-10 text-slate-400 text-sm">No photos or MOVs attached.</div>';
            m.classList.remove('hidden');m.classList.add('flex');
        }

        // --- APK/WebView-safe ADM report renderer ---
        // Android WebView wrappers often block window.open()/popup documents. Instead of relying
        // on a second browser window, render the generated report inside the app itself. The same
        // report can still be printed from browsers/WebViews that expose window.print().
        function showADMReportInApp(title, html) {
            let overlay = document.getElementById('admReportOverlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'admReportOverlay';
                overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;overflow:auto;display:flex;flex-direction:column;';
                document.body.appendChild(overlay);
            }
            overlay.innerHTML = `
                <style>
                    #admReportOverlay .adm-report-toolbar{position:sticky;top:0;z-index:2;display:flex;gap:8px;align-items:center;padding:10px 14px;background:#0f172a;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.18)}
                    #admReportOverlay .adm-report-toolbar button{border:0;border-radius:7px;padding:8px 13px;font-weight:600;cursor:pointer}
                    #admReportOverlay .adm-report-title{flex:1;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
                    #admReportOverlay .adm-report-paper{padding:28px;background:#fff;color:#111827;min-height:100%;}
                    #admReportOverlay .adm-report-paper table{width:100%;border-collapse:collapse}
                    @media print{
                        body > *:not(#admReportOverlay){display:none!important}
                        #admReportOverlay{position:static!important;display:block!important;overflow:visible!important;background:#fff!important}
                        #admReportOverlay .adm-report-toolbar{display:none!important}
                        #admReportOverlay .adm-report-paper{padding:0!important;min-height:0!important}
                    }
                </style>
                <div class="adm-report-toolbar">
                    <button type="button" onclick="closeADMReportInApp()" style="background:#475569;color:#fff">Close</button>
                    <div class="adm-report-title">${riEsc(title)}</div>
                    <button type="button" onclick="printADMReportInApp()" style="background:#2563eb;color:#fff">Print</button>
                </div>
                <div class="adm-report-paper">${html}</div>`;
            overlay.dataset.reportTitle = title || 'ADM Report';
            overlay.scrollTop = 0;
            return overlay;
        }

        function closeADMReportInApp(){
            const overlay=document.getElementById('admReportOverlay');
            if(overlay) overlay.remove();
        }

        function printADMReportInApp(){
            try {
                window.print();
            } catch(e) {
                showToast('The report is displayed on screen, but printing is not supported by this APK/WebView.');
            }
        }

        // Class summary report: every learner's status for one selected activity (the "day's accomplishment").
        function printAsyncClassReport(){
            const fa=document.getElementById('asyncFilterActivity'),activityId=fa?.value;
            if(!activityId||activityId==='all'){showToast('Select one activity first to print a class summary report.','fa-solid fa-triangle-exclamation text-amber-400');return;}
            const activity=(appData.asyncActivities||[]).find(x=>x.id===activityId);if(!activity)return;
            asyncEnsureRecords(activity);
            const cls=getCurrentClass(),teacherProfile=getEffectiveTeacherProfile(cls),classLabel=cls?cls.name:asyncClassLabel(activity);
            const currentClassIds=new Set(getStudentsForCurrentClass().map(s=>s.id));
            const records=activity.records.filter(r=>currentClassIds.has(r.studentId)).slice().sort(asyncRecordSort);
            const submitted=records.filter(r=>r.status==='Submitted'||r.status==='Late Submission').length;
            const groups=[];records.forEach(r=>{const key=asyncGenderKey(r.studentId),label=key==='Other'?'Other / Unspecified':key;let g=groups.find(x=>x.key===key);if(!g){g={key,label,rows:[]};groups.push(g);}g.rows.push(r);});
            const rows=groups.map(g=>`<tr><td colspan="5" style="background:#e2e8f0;font-weight:700;padding:6px">${riEsc(g.label)} (${g.rows.length})</td></tr>`+g.rows.map(r=>`<tr><td>${riEsc(riStudentName(r.studentId))}</td><td>${riEsc(r.status)}</td><td>${riEsc(r.submittedDate||'—')}</td><td>${riEsc(r.notes||'—')}</td><td>${(r.photos||[]).length}</td></tr>`).join('')).join('');
            const reportHtml=`<div class="header" style="border-bottom:1px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px"><h1 style="font-size:20px;margin-bottom:4px">Alternative Delivery Mode (ADM) — Class Summary Report</h1><div class="meta" style="font-size:11px;color:#475569"><b>Class:</b> ${riEsc(classLabel)} &nbsp; <b>Subject:</b> ${riEsc(cls?.subject||'')}<br><b>Teacher:</b> ${riEsc(teacherProfile.fullName)} &nbsp; <b>School:</b> ${riEsc(teacherProfile.schoolName)}<br><b>Activity:</b> ${riEsc(activity.title)} &nbsp; <b>Mode:</b> ${riEsc(activity.mode||'—')}<br><b>Assigned:</b> ${riEsc(activity.dateAssigned||'—')} &nbsp; <b>Due:</b> ${riEsc(activity.dueDate||'—')}<br><b>Submitted:</b> ${submitted}/${records.length} learners<br><b>Generated:</b> ${new Date().toLocaleString()}</div></div>${activity.description?`<p><b>Description:</b> ${riEsc(activity.description)}</p>`:''}<table><thead><tr><th>Learner</th><th>Status</th><th>Submitted</th><th>Notes</th><th>Photos/MOVs</th></tr></thead><tbody>${rows||'<tr><td colspan="5">No learners for this activity.</td></tr>'}</tbody></table><p style="margin-top:35px">Teacher: ______________________________ &nbsp;&nbsp; Signature: ______________________________</p>`;
            showADMReportInApp(`ADM Class Summary — ${activity.title}`,reportHtml);
        }

        // Individual report: one learner's status across every ADM activity logged for their class (including all-class activities).
        function printAsyncIndividualReport(){
            const fs=document.getElementById('asyncFilterStudent'),studentId=fs?.value;
            if(!studentId||studentId==='all'){showToast('Select one learner first to print an individual report.','fa-solid fa-user-check text-amber-400');return;}
            const cls=getCurrentClass(),teacherProfile=getEffectiveTeacherProfile(cls),student=appData.students.find(s=>s.id===studentId);
            const activities=(appData.asyncActivities||[]).filter(a=>a.classId===appData.currentClassId||a.classId==='all').sort((a,b)=>(a.dateAssigned||'').localeCompare(b.dateAssigned||''));
            const rows=activities.map(a=>{asyncEnsureRecords(a);const r=a.records.find(x=>x.studentId===studentId);if(!r)return'';return `<tr><td>${riEsc(a.title)}</td><td>${riEsc(a.mode||'—')}</td><td>${riEsc(a.dateAssigned||'—')}</td><td>${riEsc(r.status)}</td><td>${riEsc(r.submittedDate||'—')}</td><td>${riEsc(r.notes||'—')}</td></tr>`;}).filter(Boolean).join('');
            const reportHtml=`<div class="header" style="border-bottom:1px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px"><h1 style="font-size:20px;margin-bottom:4px">Alternative Delivery Mode (ADM) — Individual Learner Report</h1><div class="meta" style="font-size:11px;color:#475569"><b>Learner:</b> ${riEsc(student?riStudentName(student.id):'')} &nbsp; <b>LRN:</b> ${riEsc(student?.studentNumber||'N/A')}<br><b>Class:</b> ${riEsc(cls?.name||'')} &nbsp; <b>Subject:</b> ${riEsc(cls?.subject||'')}<br><b>Teacher:</b> ${riEsc(teacherProfile.fullName)} &nbsp; <b>School:</b> ${riEsc(teacherProfile.schoolName)}<br><b>Generated:</b> ${new Date().toLocaleString()}</div></div><table><thead><tr><th>Activity</th><th>Mode</th><th>Assigned</th><th>Status</th><th>Submitted</th><th>Notes</th></tr></thead><tbody>${rows||'<tr><td colspan="6">No ADM activities recorded for this learner.</td></tr>'}</tbody></table><p style="margin-top:35px">Teacher: ______________________________ &nbsp;&nbsp; Signature: ______________________________</p>`;
            showADMReportInApp(`ADM Individual Report — ${student?riStudentName(student.id):'Learner'}`,reportHtml);
        }

function switchSettingsSubtab(which){
            const user=which==='user';
            document.getElementById('settingsSubpanelUser')?.classList.toggle('hidden',!user);
            document.getElementById('settingsSubpanelClass')?.classList.toggle('hidden',user);
            document.getElementById('settingsSubtabUser')?.classList.toggle('bg-brand-600',user);
            document.getElementById('settingsSubtabUser')?.classList.toggle('text-white',user);
            document.getElementById('settingsSubtabClass')?.classList.toggle('bg-brand-600',!user);
            document.getElementById('settingsSubtabClass')?.classList.toggle('text-white',!user);
            if(user){document.getElementById('settingsSubtabUser')?.classList.remove('text-slate-600');document.getElementById('settingsSubtabClass')?.classList.add('text-slate-600');}
            else{document.getElementById('settingsSubtabClass')?.classList.remove('text-slate-600');document.getElementById('settingsSubtabUser')?.classList.add('text-slate-600');}
        }

let appNavigationStack = [];
let appNavigationReady = false;
function appGoBack(){
            if(appNavigationStack.length){ try{history.back();}catch(e){ const previous=appNavigationStack.pop(); if(previous)switchTab(previous,true); } }
            else if(activeTab!=='dashboard'){ switchTab('dashboard',true); }
        }
function switchTab(tabId, fromHistory=false) {
            closeAllModals();
            if(activeTab === 'gradebook' && tabId !== 'gradebook'){const changed=collectAndSaveGradebookScores(true);if(changed)showToast('Grade entries saved before leaving E-Class Record.');}
            if(!fromHistory && activeTab && activeTab!==tabId){appNavigationStack.push(activeTab); try{history.pushState({appTab:tabId},'',location.href);}catch(e){}}
            activeTab=tabId;
            document.querySelectorAll('.tab-content').forEach(el=>el.classList.add('hidden'));
            document.querySelectorAll('.nav-btn').forEach(el=>{el.classList.remove('bg-brand-600','text-white');el.classList.add('text-slate-400','hover:text-white','hover:bg-slate-800');});
            document.querySelectorAll('.quicknav-btn').forEach(el=>{el.classList.remove('bg-brand-600','text-white');el.classList.add('text-slate-500','hover:bg-slate-100');});
            document.getElementById(`tab-${tabId}`)?.classList.remove('hidden');
            const activeBtn=document.getElementById(`nav-${tabId}`); if(activeBtn){activeBtn.classList.remove('text-slate-400','hover:text-white','hover:bg-slate-800');activeBtn.classList.add('bg-brand-600','text-white');}
            const activeQuickBtn=document.getElementById(`quicknav-${tabId}`); if(activeQuickBtn){activeQuickBtn.classList.remove('text-slate-500','hover:bg-slate-100');activeQuickBtn.classList.add('bg-brand-600','text-white');}
            renderActiveTab(); if(window.innerWidth<768)closeMobileSidebar();
        }
window.addEventListener('popstate',function(){
            try{history.pushState({appTab:activeTab,exitGuard:true},'',location.href);}catch(e){}
            if(typeof window.requestAppExitPrompt==='function')window.requestAppExitPrompt();
        });

function renderActiveTab() {
            if (activeTab === 'dashboard') renderDashboard();
            else if (activeTab === 'students') renderStudentRoster();
            else if (activeTab === 'attendance') loadAttendanceForDate();
            else if (activeTab === 'gradebook') renderGradebook();
            else if (activeTab === 'groups') renderGroupsTab();
            else if (activeTab === 'randomizer') renderRandomizerTab();
            else if (activeTab === 'remedial') renderRemedialTab();
            else if (activeTab === 'async') renderAsyncTab();
            else if (activeTab === 'incidents') renderIncidentsTab();
            else if (activeTab === 'merits') renderMeritsTab();
            else if (activeTab === 'reports') renderReports();
            else if (activeTab === 'transmutation') renderTransmutationTable();
            else if (activeTab === 'gradesheet') renderGradesheetTab();
            else if (activeTab === 'examtool') renderExamToolTab();
            else if (activeTab === 'settings') { renderCalendarTab(); }
        }

        // --- Calculations Engine ---
        function getStudentsForCurrentClass() {
            return appData.students.filter(s => s.classId === appData.currentClassId && (s.enrollmentStatus || 'Regular') === 'Regular');
        }

        // Shared ordering used everywhere students are listed: grouped Male, then Female,
        // then Other/Unspecified, alphabetical by surname (then first name) within each group.
        const GENDER_GROUP_ORDER = ['Male', 'Female'];

        function sortStudentsBySurname(list) {
            return [...list].sort((a, b) => {
                const lastCompare = (a.lastName || '').localeCompare(b.lastName || '');
                if (lastCompare !== 0) return lastCompare;
                return (a.firstName || '').localeCompare(b.firstName || '');
            });
        }

        function groupStudentsByGender(list) {
            const groups = {};
            list.forEach(s => {
                const key = GENDER_GROUP_ORDER.includes(s.gender) ? s.gender : 'Other';
                if (!groups[key]) groups[key] = [];
                groups[key].push(s);
            });
            const orderedKeys = [...GENDER_GROUP_ORDER, 'Other'].filter(k => groups[k] && groups[k].length > 0);
            return orderedKeys.map(key => ({
                key,
                label: key === 'Other' ? 'Other / Unspecified' : key,
                students: sortStudentsBySurname(groups[key])
            }));
        }

        // Flat list in the same grouped + alphabetized order (Male A-Z, then Female A-Z, then Other A-Z).
        // Use this anywhere a single ordered array of students is needed (attendance, gradebook, analytics).
        function getOrderedStudentsForCurrentClass() {
            const groups = groupStudentsByGender(getStudentsForCurrentClass());
            return groups.flatMap(g => g.students);
        }

        function getAssessmentsForCurrentClass() {
            return appData.assessments.filter(a => a.classId === appData.currentClassId);
        }

        // "All Tasks" view (and any unfiltered assessment listing) always groups in this fixed order.
        const ASSESSMENT_CATEGORY_ORDER = ['Quiz', 'Performance', 'Exam'];
        function sortAssessmentsByCategory(list) {
            return [...list].sort((a, b) => ASSESSMENT_CATEGORY_ORDER.indexOf(a.category) - ASSESSMENT_CATEGORY_ORDER.indexOf(b.category));
        }

        function calculateStudentCategoryPercentage(studentId, category, period) {
            let assessments = getAssessmentsForCurrentClass().filter(a => a.category === category);
            if (period && period !== 'ALL') {
                assessments = assessments.filter(a => (a.period || getPeriodsForClass(getCurrentClass())[0]) === period);
            }
            if (assessments.length === 0) return 100;

            let earnedTotal = 0;
            let possibleTotal = 0;

            assessments.forEach(a => {
                const scoreKey = `${studentId}_${a.id}`;
                const val = appData.scores[scoreKey];
                // Missing or unsubmitted work remains visually blank/-- in the record, but contributes zero earned points.
                // Include its maximum score in the denominator so it affects the computed grade as zero.
                earnedTotal += (val !== undefined && val !== null && val !== '') ? (parseFloat(val) || 0) : 0;
                possibleTotal += parseFloat(a.maxScore) || 0;
            });

            if (possibleTotal === 0) return 100;
            return (earnedTotal / possibleTotal) * 100;
        }

        function calculateStudentFinalGrade(studentId, period) {
            const currentClass = getCurrentClass();
            const weights = currentClass.weights || { Quiz: 30, Performance: 50, Exam: 20 };
            const targetPeriod = period !== undefined ? period : getActivePeriod(currentClass);

            const quizPct = calculateStudentCategoryPercentage(studentId, 'Quiz', targetPeriod);
            const perfPct = calculateStudentCategoryPercentage(studentId, 'Performance', targetPeriod);
            const examPct = calculateStudentCategoryPercentage(studentId, 'Exam', targetPeriod);

            const weightedGrade = (quizPct * (weights.Quiz / 100)) + 
                               (perfPct * (weights.Performance / 100)) + 
                               (examPct * (weights.Exam / 100));
            const boundedWeightedGrade = Math.min(100, Math.max(0, weightedGrade));

            return {
                weightedGrade: boundedWeightedGrade,
                finalGrade: transmuteGrade(boundedWeightedGrade, currentClass),
                quizPct,
                perfPct,
                examPct
            };
        }

        function getTransmutationTable(cls = getCurrentClass()) {
            const table = Array.isArray(cls?.transmutationTable) ? cls.transmutationTable : [];
            const validRows = table
                .map(row => ({
                    min: Number(row.min),
                    max: Number(row.max),
                    final: Number(row.final)
                }))
                .filter(row => Number.isFinite(row.min) && Number.isFinite(row.max) && Number.isFinite(row.final) && row.min <= row.max);
            return validRows.length ? validRows.sort((a, b) => b.min - a.min) : createDefaultTransmutationTable();
        }

        function transmuteGrade(weightedGrade, cls = getCurrentClass()) {
            const value = Math.min(100, Math.max(0, Number(weightedGrade) || 0));
            const match = getTransmutationTable(cls).find(row => value >= row.min - 0.00001 && value <= row.max + 0.00001);
            return match ? Math.min(100, Math.max(0, match.final)) : Math.round(value);
        }

        function formatGrade(value) {
            const number = Number(value);
            return Number.isInteger(number) ? number.toFixed(0) : number.toFixed(1);
        }

        // Average of each period's final grade that actually has assessments - a cumulative/overall grade.
        function calculateStudentOverallGrade(studentId) {
            const cls = getCurrentClass();
            const periods = getPeriodsForClass(cls);
            const assessments = getAssessmentsForCurrentClass();
            const periodsWithData = periods.filter(p => assessments.some(a => (a.period || periods[0]) === p));
            if (periodsWithData.length === 0) return calculateStudentFinalGrade(studentId, 'ALL').finalGrade;
            const total = periodsWithData.reduce((sum, p) => sum + calculateStudentFinalGrade(studentId, p).finalGrade, 0);
            return total / periodsWithData.length;
        }

        // --- Recitation Randomizer ---
        let randomizerPickedIds = []; // session-only, resets on manual reset or class switch

        function renderRandomizerTab() {
            renderRandomizerHistory();
        }

        function resetRandomizerHistory() {
            randomizerPickedIds = [];
            renderRandomizerHistory();
            showToast('Turn order reset - everyone is eligible again.');
        }

        function pickRandomStudent() {
            const students = getStudentsForCurrentClass();
            if (students.length === 0) {
                showToast('Add students to this class first.');
                return;
            }

            const noRepeat = document.getElementById('randomizerNoRepeat').checked;
            let pool = students;

            if (noRepeat) {
                pool = students.filter(s => !randomizerPickedIds.includes(s.id));
                if (pool.length === 0) {
                    // Everyone has had a turn - reset automatically and start a new round
                    randomizerPickedIds = [];
                    pool = students;
                    showToast('Everyone has had a turn! Starting a new round.');
                }
            }

            const picked = pool[Math.floor(Math.random() * pool.length)];

            // Quick shuffle animation through a few random names before landing
            const nameEl = document.getElementById('randomizerName');
            const metaEl = document.getElementById('randomizerMeta');
            const placeholderEl = document.getElementById('randomizerPlaceholder');
            const avatarWrap = document.getElementById('randomizerAvatarWrap');

            placeholderEl.classList.add('hidden');
            nameEl.classList.remove('hidden');
            metaEl.classList.remove('hidden');
            avatarWrap.classList.remove('hidden');

            let shuffleCount = 0;
            const shuffleInterval = setInterval(() => {
                const randomFlash = students[Math.floor(Math.random() * students.length)];
                nameEl.textContent = `${randomFlash.firstName} ${randomFlash.lastName}`;
                shuffleCount++;
                if (shuffleCount >= 8) {
                    clearInterval(shuffleInterval);

                    nameEl.textContent = `${picked.firstName} ${picked.lastName}`;
                    metaEl.textContent = picked.studentNumber ? `LRN: ${picked.studentNumber}` : '';
                    renderAvatar('randomizerAvatarImg', 'randomizerAvatarInitials', picked);

                    if (!randomizerPickedIds.includes(picked.id)) {
                        randomizerPickedIds.push(picked.id);
                    }
                    renderRandomizerHistory();
                }
            }, 80);
        }

        function renderRandomizerHistory() {
            const students = getStudentsForCurrentClass();
            const listEl = document.getElementById('randomizerHistoryList');
            const progressEl = document.getElementById('randomizerProgress');

            progressEl.textContent = students.length > 0
                ? `${randomizerPickedIds.length} / ${students.length} students picked this round`
                : '';

            if (randomizerPickedIds.length === 0) {
                listEl.innerHTML = `<p class="text-xs text-slate-400 py-2 text-center">No one picked yet this session.</p>`;
                return;
            }

            listEl.innerHTML = [...randomizerPickedIds].reverse().map((id, i) => {
                const s = students.find(st => st.id === id);
                if (!s) return '';
                const orderNum = randomizerPickedIds.length - i;
                return `
                    <div class="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg border border-slate-100">
                        <span class="text-xs font-mono text-slate-400 w-5">#${orderNum}</span>
                        <span class="text-sm font-medium text-slate-700">${s.firstName} ${s.lastName}</span>
                    </div>
                `;
            }).join('');
        }

        // --- Holidays / Class Suspensions ---
        // A suspension either applies to one specific class (applyScope: 'this', classId set)
        // or to every class (applyScope: 'all').
        function getSuspensionForDate(dateStr, classId) {
            // A declared Holiday/Suspension is a non-instructional date.  Holidays can come
            // from the dedicated Holiday/Suspension calendar control or from a regular calendar
            // event whose type is Holiday.  Both sources therefore drive Attendance + SF2.
            const declared = appData.classSuspensions.find(s =>
                s.date === dateStr && (s.applyScope === 'all' || s.classId === classId)
            );
            if (declared) return declared;

            const calendarHoliday = appData.calendarEvents.find(e =>
                e.date === dateStr && e.type === 'Holiday'
            );
            if (calendarHoliday) {
                return {
                    id: calendarHoliday.id,
                    date: calendarHoliday.date,
                    type: 'Holiday',
                    label: calendarHoliday.title || 'Holiday',
                    applyScope: 'all',
                    classId: null,
                    source: 'calendarEvent'
                };
            }
            return null;
        }

        function isDateSuspendedForClass(dateStr, classId) {
            return !!getSuspensionForDate(dateStr, classId);
        }

        // Canonical attendance accessor: reports use the same effective status as the Attendance Tracker.
        // An explicit null is No Record and is excluded from the percentage denominator. For legacy
        // attendance sessions marked with _period, a missing learner entry means Present (the tracker default).
        function getRecordedAttendanceStatus(dateStr, studentId) {
            const record = appData.attendance && appData.attendance[dateStr];
            if (!record) return null;

            if (Object.prototype.hasOwnProperty.call(record, studentId)) {
                const status = record[studentId];
                if (status === null || status === undefined || status === '') return null;
                if (['Present', 'Late', 'Absent', 'Excused'].includes(status)) return status;
                return null;
            }

            // Attendance sessions carry _period. Missing entries in those sessions are shown as Present
            // by the tracker; make summaries and reports follow the same rule.
            if (record._period) return 'Present';
            return null;
        }

        function calculateStudentAttendanceStats(studentId, period) {
            let presentCount = 0;
            let totalDates = 0;
            const currentClassId = appData.currentClassId;
            const attendance = appData.attendance || {};

            Object.keys(attendance).forEach(date => {
                const record = attendance[date];
                if (!record) return;
                if (period && record._period && record._period !== period) return;
                if (period && !isAttendanceDateInPeriod(date, period, getCurrentClass())) return;
                if (isDateSuspendedForClass(date, currentClassId)) return;

                const status = getRecordedAttendanceStatus(date, studentId);
                if (!status) return; // No Record / no attendance session: do not include in denominator
                totalDates++;
                if (status === 'Present' || status === 'Excused') presentCount++;
                else if (status === 'Late') presentCount += 0.8;
            });

            if (totalDates === 0) return 100;
            return (presentCount / totalDates) * 100;
        }

        function getStudentAttendanceCounts(studentId, period) {
            const counts = { Present: 0, Late: 0, Absent: 0, Excused: 0 };
            const currentClassId = appData.currentClassId;
            const attendance = appData.attendance || {};
            Object.keys(attendance).forEach(date => {
                const record = attendance[date];
                if (!record) return;
                if (period && record._period && record._period !== period) return;
                if (period && !isAttendanceDateInPeriod(date, period, getCurrentClass())) return;
                if (isDateSuspendedForClass(date, currentClassId)) return;
                const status = getRecordedAttendanceStatus(date, studentId);
                if (status && Object.prototype.hasOwnProperty.call(counts, status)) counts[status]++;
            });
            return counts;
        }

        // --- Attendance-Based Failure Policy (teacher-defined limit, evaluated separately per grading period) ---
        // Returns null if the teacher hasn't set an absence limit for this specific period yet.
        // Defaults to the class's currently active grading period when no period is specified.
        function getStudentAbsencePercent(studentId, period) {
            const cls = getCurrentClass();
            const targetPeriod = period || getActivePeriod(cls);
            const attendance = appData.attendance || {};
            const totalDays = Object.keys(attendance).filter(date => {
                const record = attendance[date];
                if (!record || (record._period && record._period !== targetPeriod)) return false;
                if (!isAttendanceDateInPeriod(date, targetPeriod, cls)
                    || isDateSuspendedForClass(date, appData.currentClassId)) return false;
                return !!getRecordedAttendanceStatus(date, studentId);
            }).length;
            if (totalDays <= 0) return null;
            const counts = getStudentAttendanceCounts(studentId, targetPeriod);
            return (counts.Absent / totalDays) * 100;
        }

        function isStudentFailedByAbsences(studentId, period) {
            const cls = getCurrentClass();
            const targetPeriod = period || getActivePeriod(cls);
            const limit = parseInt((cls.periodAbsenceLimits || {})[targetPeriod], 10);
            if (Number.isNaN(limit) || limit < 0) return false;
            const counts = getStudentAttendanceCounts(studentId, targetPeriod);
            return counts.Absent >= limit;
        }

        // Checks whether a student crossed the teacher-defined limit in ANY grading period (used for "Overall" views).
        function isStudentFailedByAbsencesAnyPeriod(studentId) {
            const cls = getCurrentClass();
            return getPeriodsForClass(cls).some(p => isStudentFailedByAbsences(studentId, p));
        }

        function getFailedPeriodsForStudent(studentId) {
            const cls = getCurrentClass();
            return getPeriodsForClass(cls).filter(p => isStudentFailedByAbsences(studentId, p));
        }

        // Combines the academic grade pass/fail with the attendance override for a specific grading period.
        // Attendance failure always wins for that period, per school policy, regardless of academic average.
        function getStudentOverallStatus(studentId, finalGrade, period) {
            if (isStudentFailedByAbsences(studentId, period)) {
                return { passing: false, reason: 'attendance', label: 'Failed (Attendance)' };
            }
            const passing = finalGrade >= 75;
            return { passing, reason: 'grade', label: passing ? 'Passing' : 'At-Risk' };
        }

        // --- School Calendar Functions ---
        let calendarViewDate = new Date();
        const EVENT_TYPE_STYLES = {
            Holiday: 'bg-rose-100 text-rose-700 border-rose-200',
            Exam: 'bg-amber-100 text-amber-700 border-amber-200',
            Deadline: 'bg-purple-100 text-purple-700 border-purple-200',
            Meeting: 'bg-blue-50 text-blue-700 border-blue-200',
            Event: 'bg-emerald-100 text-emerald-700 border-emerald-200'
        };

        function changeCalendarMonth(delta) {
            calendarViewDate.setMonth(calendarViewDate.getMonth() + delta);
            renderCalendarTab();
        }

        function formatDateLocal(date) {
            const y = date.getFullYear();
            const m = String(date.getMonth() + 1).padStart(2, '0');
            const d = String(date.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }

        // --- Student-Specific Attendance Calendar Editor (backfilling / transfer students) ---
        let attEditStudentId = null;
        let attEditViewDate = new Date();
        const ATTENDANCE_STATUS_CYCLE = [null, 'Present', 'Late', 'Absent', 'Excused'];
        const ATTENDANCE_DAY_STYLES = {
            'Present': 'bg-emerald-200 border-emerald-300 text-emerald-800',
            'Late': 'bg-amber-200 border-amber-300 text-amber-800',
            'Absent': 'bg-rose-200 border-rose-300 text-rose-800',
            'Excused': 'bg-blue-100 border-blue-200 text-blue-800'
        };

        function openStudentAttendanceFromRoster(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;
            closeModal('studentProfileModal');
            closeModal('studentActionModal');
            switchTab('attendance');
            setTimeout(() => {
                loadAttendance();
                const row = document.querySelector(`[data-student-row="${studentId}"]`);
                if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.add('ring-2','ring-brand-400'); setTimeout(() => row.classList.remove('ring-2','ring-brand-400'), 2500); }
                showToast(`Attendance Tracker opened for ${student.lastName}, ${student.firstName}`);
            }, 80);
        }

        function openStudentAttendanceEditor(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;

            attEditStudentId = studentId;
            attEditViewDate = new Date();

            document.getElementById('attEditStudentName').textContent = `${student.lastName}, ${student.firstName}`;

            const cls = getCurrentClass();
            const periods = getPeriodsForClass(cls);
            const select = document.getElementById('attEditPeriod');
            select.innerHTML = periods.map(p => `<option value="${p}">${PERIOD_LABELS[p]}</option>`).join('');
            select.value = getActivePeriod(cls);

            renderStudentAttendanceCalendar();
            openModal('studentAttendanceEditModal');
        }

        function changeStudentAttendanceMonth(delta) {
            attEditViewDate.setMonth(attEditViewDate.getMonth() + delta);
            renderStudentAttendanceCalendar();
        }

        function cycleStudentAttendanceStatus(dateStr) {
            if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};
            const record = appData.attendance[dateStr];
            const current = record[attEditStudentId] || null;
            const currentIndex = ATTENDANCE_STATUS_CYCLE.indexOf(current);
            const next = ATTENDANCE_STATUS_CYCLE[(currentIndex + 1) % ATTENDANCE_STATUS_CYCLE.length];

            if (next === null) {
                // Keep an explicit null marker for this student/date. This is important because
                // older attendance records may contain _period, which otherwise makes a missing
                // student entry appear as an implicit Present.
                record[attEditStudentId] = null;
                delete record[attEditStudentId + '_note'];
            } else {
                record[attEditStudentId] = next;
                // Tag this date with whichever period the teacher selected for this backfill session -
                // does not overwrite the period tag if other students' records already exist for this date
                // under a different period; that's fine, since each date's tag reflects when it was recorded.
                record._period = document.getElementById('attEditPeriod').value;
            }

            // Persist immediately so an accidental close does not lose an attendance change.
            // The explicit Save Attendance button below also provides a clear teacher save action.
            saveToStorage();
            renderStudentAttendanceCalendar();
        }

        function saveStudentAttendanceEditor() {
            if (!attEditStudentId) return;
            saveToStorage();
            const student = appData.students.find(s => s.id === attEditStudentId);
            closeModal('studentAttendanceEditModal');
            showToast(`Attendance saved${student ? ` for ${student.lastName}, ${student.firstName}` : ''}.`);
        }

        function renderStudentAttendanceCalendar() {
            if (!attEditStudentId) return;
            const cls = getCurrentClass();
            const year = attEditViewDate.getFullYear();
            const month = attEditViewDate.getMonth();
            const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            document.getElementById('attEditMonthLabel').textContent = `${monthNames[month]} ${year}`;

            const firstDay = new Date(year, month, 1);
            const startWeekday = firstDay.getDay();
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const todayStr = formatDateLocal(new Date());

            const grid = document.getElementById('attEditCalendarGrid');
            grid.innerHTML = '';

            for (let i = 0; i < startWeekday; i++) {
                grid.innerHTML += `<div></div>`;
            }

            for (let day = 1; day <= daysInMonth; day++) {
                const cellDate = new Date(year, month, day);
                const dateStr = formatDateLocal(cellDate);
                const isToday = dateStr === todayStr;
                const record = appData.attendance[dateStr];
                const status = getRecordedAttendanceStatus(dateStr, attEditStudentId);
                const suspension = !status ? getSuspensionForDate(dateStr, cls?.id) : null;
                const styleClass = status
                    ? ATTENDANCE_DAY_STYLES[status]
                    : (suspension ? 'bg-slate-300 border-slate-400 text-slate-600' : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100');
                const tooltip = status ? status : (suspension ? `No Class \u2014 ${suspension.label || 'Suspended'}` : 'No record');

                grid.innerHTML += `
                    <button onclick="cycleStudentAttendanceStatus('${dateStr}')"
                        class="aspect-square rounded-lg border text-xs font-semibold flex items-center justify-center transition ${styleClass} ${isToday ? 'ring-2 ring-brand-400' : ''}"
                        title="${tooltip} - click to change">
                        ${day}
                    </button>
                `;
            }
        }

        function toggleEventTypeHint() {
            const isSuspension = document.getElementById('eventType').value === 'ClassSuspended';
            document.getElementById('eventTypeHint').classList.toggle('hidden', !isSuspension);
        }

        function openAddEventModal(dateStr) {
            document.getElementById('editingEventId').value = '';
            document.getElementById('eventModalTitle').textContent = 'Add Calendar Event';
            document.getElementById('eventTitle').value = '';
            document.getElementById('eventDate').value = dateStr || formatDateLocal(new Date());
            document.getElementById('eventType').value = 'Event';
            document.getElementById('eventNotes').value = '';
            document.getElementById('eventDeleteBtn').classList.add('hidden');
            toggleEventTypeHint();
            openModal('calendarEventModal');
        }

        function editCalendarEvent(eventId) {
            const evt = appData.calendarEvents.find(e => e.id === eventId);
            if (!evt) return;

            document.getElementById('editingEventId').value = evt.id;
            document.getElementById('eventModalTitle').textContent = 'Edit Calendar Event';
            document.getElementById('eventTitle').value = evt.title;
            document.getElementById('eventDate').value = evt.date;
            document.getElementById('eventType').value = evt.type || 'Event';
            document.getElementById('eventNotes').value = evt.notes || '';
            document.getElementById('eventDeleteBtn').classList.remove('hidden');
            toggleEventTypeHint();
            openModal('calendarEventModal');
        }

        function deleteCalendarEventFromModal() {
            const id = document.getElementById('editingEventId').value;
            if (!id) return;
            if (!confirmDangerousDelete('Delete this calendar event?')) return;
            appData.calendarEvents = appData.calendarEvents.filter(e => e.id !== id);
            saveToStorage();
            closeModal('calendarEventModal');
            renderCalendarTab();
            showToast('Event deleted.');
        }

        function handleSaveCalendarEvent(e) {
            e.preventDefault();
            const editingId = document.getElementById('editingEventId').value;
            const title = document.getElementById('eventTitle').value.trim();
            const date = document.getElementById('eventDate').value;
            const type = document.getElementById('eventType').value;
            const notes = document.getElementById('eventNotes').value.trim();

            // "Class Suspended" isn't a decorative tag like the other types - it's recorded as a real
            // suspension (same record a "Declare Holiday/Suspension" entry would create), so the date
            // actually gets excluded from attendance rather than just showing a colored label.
            if (type === 'ClassSuspended') {
                if (editingId) {
                    // Converting an existing plain event into a suspension - remove the old event so it
                    // doesn't sit alongside the new suspension as a duplicate for the same date.
                    appData.calendarEvents = appData.calendarEvents.filter(ev => ev.id !== editingId);
                }
                const existing = appData.classSuspensions.find(s => s.date === date && s.applyScope === 'all');
                if (existing) {
                    existing.type = 'Suspension';
                    existing.label = title || existing.label;
                } else {
                    appData.classSuspensions.push({
                        id: 'susp-' + Date.now(),
                        date,
                        type: 'Suspension',
                        label: title || 'Class Suspension',
                        applyScope: 'all',
                        classId: null
                    });
                }
                const cleared = clearAttendanceForSuspension(date, 'all', null);
                saveToStorage();
                closeModal('calendarEventModal');
                renderCalendarTab();
                if (activeTab === 'attendance') loadAttendanceForDate();
                showToast(cleared > 0 ? `Class suspension recorded. Cleared attendance for ${cleared} student(s) on this date.` : 'Class suspension recorded.');
                return;
            }

            if (editingId) {
                const evt = appData.calendarEvents.find(ev => ev.id === editingId);
                if (evt) {
                    const oldDate = evt.date;
                    evt.title = title;
                    evt.date = date;
                    evt.type = type;
                    evt.notes = notes;
                    if (type === 'Holiday') {
                        clearAttendanceForSuspension(date, 'all', null);
                        if (oldDate !== date && oldDate) {
                            // The old date is no longer a Holiday event; its attendance can be entered again normally.
                        }
                    }
                }
                showToast(type === 'Holiday' ? 'Holiday updated and attendance cleared for that date.' : 'Event updated.');
            } else {
                appData.calendarEvents.push({ id: 'evt-' + Date.now(), title, date, type, notes });
                if (type === 'Holiday') {
                    const cleared = clearAttendanceForSuspension(date, 'all', null);
                    showToast(cleared > 0 ? `Holiday added. Cleared attendance for ${cleared} student(s) on this date.` : 'Holiday added.');
                } else {
                    showToast('Event added.');
                }
            }

            saveToStorage();
            closeModal('calendarEventModal');
            renderCalendarTab();
        }

        function renderCalendarTab() {
            const year = calendarViewDate.getFullYear();
            const month = calendarViewDate.getMonth();
            const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            document.getElementById('calendarMonthLabel').textContent = `${monthNames[month]} ${year}`;

            const firstDay = new Date(year, month, 1);
            const startWeekday = firstDay.getDay();
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const todayStr = formatDateLocal(new Date());
            const currentClassId = appData.currentClassId;

            const grid = document.getElementById('calendarGrid');
            grid.innerHTML = '';

            for (let i = 0; i < startWeekday; i++) {
                grid.innerHTML += `<div class="min-h-[70px] sm:min-h-[90px] rounded-lg bg-slate-50/50"></div>`;
            }

            for (let day = 1; day <= daysInMonth; day++) {
                const cellDate = new Date(year, month, day);
                const dateStr = formatDateLocal(cellDate);
                const isToday = dateStr === todayStr;
                const dayEvents = appData.calendarEvents.filter(ev => ev.date === dateStr);
                const suspension = getSuspensionForDate(dateStr, currentClassId);

                const eventChips = dayEvents.slice(0, 2).map(ev => `
                    <button onclick="event.stopPropagation(); editCalendarEvent('${ev.id}')" class="block w-full text-left px-1 py-0.5 rounded text-[9px] sm:text-[10px] font-semibold truncate border ${EVENT_TYPE_STYLES[ev.type] || EVENT_TYPE_STYLES.Event}">
                        ${ev.title}
                    </button>
                `).join('');
                const moreLabel = dayEvents.length > 2 ? `<p class="text-[9px] text-slate-400 px-1">+${dayEvents.length - 2} more</p>` : '';

                let cellClasses = 'border-slate-100 hover:bg-slate-50';
                if (suspension) cellClasses = 'border-amber-300 bg-amber-50';
                if (isToday) cellClasses += ' ring-1 ring-brand-400';

                grid.innerHTML += `
                    <div class="min-h-[70px] sm:min-h-[90px] rounded-lg border ${cellClasses} p-1 transition space-y-0.5 overflow-hidden">
                        <div class="flex items-center justify-between gap-0.5">
                            <button onclick="openAddEventModal('${dateStr}')" title="Add calendar event" class="text-[10px] sm:text-xs font-bold ${isToday ? 'text-brand-600' : 'text-slate-500'} px-0.5 hover:underline">${day}</button>
                            <button onclick="event.stopPropagation(); openSuspensionModal('${dateStr}')" title="${suspension ? (suspension.label || 'Suspended') + ' — tap to edit or remove' : 'Mark as holiday / class suspension'}" class="w-4 h-4 flex-shrink-0 rounded-full border flex items-center justify-center ${suspension ? 'bg-amber-400 border-amber-500' : 'bg-white border-slate-300 hover:border-amber-400'}">
                                ${suspension ? '<i class="fa-solid fa-ban text-[6px] text-white"></i>' : ''}
                            </button>
                        </div>
                        ${eventChips}
                        ${moreLabel}
                    </div>
                `;
            }

            renderCalendarEventList();
        }

        const SUSPENSION_TYPE_STYLES = {
            Holiday: 'bg-rose-100 text-rose-700 border-rose-200',
            Suspension: 'bg-amber-100 text-amber-700 border-amber-200'
        };

        // Unified list: regular calendar events plus every declared holiday/suspension relevant to
        // the current class, merged into one date-sorted feed.
        function renderCalendarEventList() {
            const listEl = document.getElementById('calendarEventList');
            const currentClassId = appData.currentClassId;

            const eventItems = appData.calendarEvents.map(ev => ({
                kind: 'event',
                date: ev.date,
                id: ev.id,
                title: ev.title,
                badge: ev.type,
                badgeClass: EVENT_TYPE_STYLES[ev.type] || EVENT_TYPE_STYLES.Event,
                rowClass: 'bg-slate-50 hover:bg-slate-100 border-slate-100'
            }));

            const suspensionItems = appData.classSuspensions
                .filter(s => s.applyScope === 'all' || s.classId === currentClassId)
                .map(s => ({
                    kind: 'suspension',
                    date: s.date,
                    id: s.id,
                    title: s.label || (s.type === 'Holiday' ? 'Holiday' : 'Class Suspension'),
                    badge: s.type === 'Holiday' ? 'Holiday' : 'Suspension',
                    badgeClass: SUSPENSION_TYPE_STYLES[s.type] || SUSPENSION_TYPE_STYLES.Suspension,
                    scopeBadge: s.applyScope === 'all' ? 'All Classes' : 'This Class',
                    rowClass: 'bg-amber-50/60 hover:bg-amber-50 border-amber-100'
                }));

            const merged = [...eventItems, ...suspensionItems].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

            if (merged.length === 0) {
                listEl.innerHTML = `<p class="text-xs text-slate-400 py-2 text-center">No events, holidays, or suspensions added yet. Click any day on the calendar to add one.</p>`;
                return;
            }

            listEl.innerHTML = merged.map(item => {
                const clickHandler = item.kind === 'event' ? `editCalendarEvent('${item.id}')` : `openSuspensionModal('${item.date}')`;
                const scopePill = item.scopeBadge ? `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border flex-shrink-0 ${item.scopeBadge === 'All Classes' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-slate-100 text-slate-600 border-slate-200'}">${item.scopeBadge}</span>` : '';
                return `
                <div onclick="${clickHandler}" class="flex items-center justify-between px-3 py-2 rounded-lg border cursor-pointer transition gap-2 ${item.rowClass}">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <span class="text-xs font-mono text-slate-400 flex-shrink-0">${item.date}</span>
                        <span class="text-sm font-medium text-slate-700 truncate">${item.title}</span>
                    </div>
                    <div class="flex items-center gap-1.5 flex-shrink-0">
                        <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full border ${item.badgeClass}">${item.badge}</span>
                        ${scopePill}
                    </div>
                </div>
            `;
            }).join('');
        }

        function openSuspensionModal(dateStr) {
            const currentClassId = appData.currentClassId;
            const existing = appData.classSuspensions.find(s =>
                s.date === dateStr && (s.applyScope === 'all' || s.classId === currentClassId)
            );

            document.getElementById('suspensionDate').value = dateStr;

            if (existing) {
                document.getElementById('editingSuspensionId').value = existing.id;
                document.getElementById('suspensionModalTitle').textContent = 'Edit Holiday / Suspension';
                document.getElementById('suspensionType').value = existing.type || 'Suspension';
                document.getElementById('suspensionLabel').value = existing.label || '';
                document.getElementById('suspensionApplyScope').value = existing.applyScope;
                document.getElementById('suspensionDeleteBtn').classList.remove('hidden');
            } else {
                document.getElementById('editingSuspensionId').value = '';
                document.getElementById('suspensionModalTitle').textContent = 'Declare Holiday / Suspension';
                document.getElementById('suspensionType').value = 'Suspension';
                document.getElementById('suspensionLabel').value = '';
                document.getElementById('suspensionApplyScope').value = 'this';
                document.getElementById('suspensionDeleteBtn').classList.add('hidden');
            }

            openModal('suspensionModal');
        }

        // A declared holiday/suspension means no class happened, so any attendance already recorded
        // for that date (for the students it applies to) is stale and gets cleared out along with it.
        function clearAttendanceForSuspension(dateStr, applyScope, classId) {
            const record = appData.attendance[dateStr];
            if (!record) return 0;
            const targetIds = applyScope === 'all'
                ? appData.students.map(s => s.id)
                : appData.students.filter(s => s.classId === classId).map(s => s.id);
            let cleared = 0;
            targetIds.forEach(id => {
                if (record[id] !== undefined) cleared++;
                delete record[id];
                delete record[id + '_note'];
            });
            const remainingKeys = Object.keys(record).filter(k => k !== '_period');
            if (remainingKeys.length === 0) delete appData.attendance[dateStr];
            return cleared;
        }

        function handleSaveSuspension(e) {
            e.preventDefault();
            const editingId = document.getElementById('editingSuspensionId').value;
            const date = document.getElementById('suspensionDate').value;
            const type = document.getElementById('suspensionType').value;
            const label = document.getElementById('suspensionLabel').value.trim();
            const applyScope = document.getElementById('suspensionApplyScope').value;
            const currentClassId = appData.currentClassId;
            const effectiveClassId = applyScope === 'this' ? currentClassId : null;

            if (editingId) {
                const entry = appData.classSuspensions.find(s => s.id === editingId);
                if (entry) {
                    entry.date = date;
                    entry.type = type;
                    entry.label = label;
                    entry.applyScope = applyScope;
                    entry.classId = effectiveClassId;
                }
                const cleared = clearAttendanceForSuspension(date, applyScope, effectiveClassId);
                showToast(cleared > 0 ? `${type} updated. Cleared attendance for ${cleared} student(s) on this date.` : `${type} updated.`);
            } else {
                appData.classSuspensions.push({
                    id: 'susp-' + Date.now(),
                    date,
                    type,
                    label,
                    applyScope,
                    classId: effectiveClassId
                });
                const cleared = clearAttendanceForSuspension(date, applyScope, effectiveClassId);
                const scopeMsg = applyScope === 'all' ? `${type} declared for all classes.` : `${type} declared for this class.`;
                showToast(cleared > 0 ? `${scopeMsg} Cleared attendance for ${cleared} student(s) on this date.` : scopeMsg);
            }

            saveToStorage();
            closeModal('suspensionModal');
            renderCalendarTab();
            if (activeTab === 'attendance') loadAttendanceForDate();
        }

        function deleteSuspensionFromModal() {
            const id = document.getElementById('editingSuspensionId').value;
            if (!id) return;
            if (!confirmDangerousDelete('Remove this holiday/suspension? Attendance can be tracked normally on this date again.')) return;
            appData.classSuspensions = appData.classSuspensions.filter(s => s.id !== id);
            saveToStorage();
            closeModal('suspensionModal');
            renderCalendarTab();
            if (activeTab === 'attendance') loadAttendanceForDate();
            showToast('Suspension removed.');
        }


        function getIncidentsForCurrentClass() {
            const studentIds = getStudentsForCurrentClass().map(s => s.id);
            return appData.incidents.filter(inc => studentIds.includes(inc.studentId));
        }

        function getAttendanceRemarksForCurrentClass() {
            const students = getStudentsForCurrentClass();
            const remarks = [];
            students.forEach(s => {
                getAttendanceRemarksForStudent(s.id).forEach(r => remarks.push({ ...r, studentId: s.id }));
            });
            return remarks;
        }

        function getIncidentsForStudent(studentId) {
            return appData.incidents
                .filter(inc => inc.studentId === studentId)
                .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        }

        // Pulls in any remarks a teacher left on this student's attendance record, so they surface
        // alongside formal incident reports for full context - these stay sourced from Attendance
        // (edit/remove them there) rather than becoming separate, disconnected incident records.
        function getAttendanceRemarksForStudent(studentId) {
            const remarks = [];
            Object.keys(appData.attendance).forEach(dateStr => {
                const record = appData.attendance[dateStr];
                const note = record && record[studentId + '_note'];
                if (note) {
                    remarks.push({ date: dateStr, note, status: record[studentId] || null });
                }
            });
            return remarks.sort((a, b) => b.date.localeCompare(a.date));
        }

        let incidentPhotoDraft = [];
        let photoViewerItems = [];
        let photoViewerIndex = 0;

        function resizeImageForStorage(file, maxDim = 1200, quality = 0.78) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = event => {
                    const img = new Image();
                    img.onload = () => {
                        let width = img.width;
                        let height = img.height;
                        if (width > height && width > maxDim) {
                            height *= maxDim / width;
                            width = maxDim;
                        } else if (height > maxDim) {
                            width *= maxDim / height;
                            height = maxDim;
                        }
                        const canvas = document.createElement('canvas');
                        canvas.width = Math.round(width);
                        canvas.height = Math.round(height);
                        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                        resolve(canvas.toDataURL('image/jpeg', quality));
                    };
                    img.onerror = reject;
                    img.src = event.target.result;
                };
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
        }

        async function handleIncidentPhotoSelect(event) {
            const files = Array.from(event.target.files || []);
            if (!files.length) return;
            const available = Math.max(0, 4 - incidentPhotoDraft.length);
            if (!available) {
                showToast('Only 4 evidence photos can be attached.', 'fa-solid fa-triangle-exclamation text-amber-400');
                event.target.value = '';
                return;
            }
            try {
                const photos = await Promise.all(files.slice(0, available).map(file => resizeImageForStorage(file)));
                incidentPhotoDraft.push(...photos);
                renderIncidentPhotoPreviews();
            } catch (error) {
                showToast('One of the selected images could not be loaded.', 'fa-solid fa-circle-xmark text-rose-400');
            }
            event.target.value = '';
        }

        function renderIncidentPhotoPreviews() {
            const container = document.getElementById('incidentPhotoPreview');
            if (!container) return;
            container.innerHTML = incidentPhotoDraft.map((photo, index) => `
                <div class="relative aspect-square rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                    <button type="button" onclick="openDraftPhotoViewer(${index})" class="w-full h-full cursor-zoom-in">
                        <img src="${photo}" alt="Evidence photo ${index + 1}" class="w-full h-full object-cover">
                    </button>
                    <button type="button" onclick="removeIncidentPhoto(${index})" class="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/70 hover:bg-rose-600 text-white text-[10px] flex items-center justify-center" title="Remove photo">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            `).join('');
        }

        function removeIncidentPhoto(index) {
            incidentPhotoDraft.splice(index, 1);
            renderIncidentPhotoPreviews();
        }

        function renderIncidentPhotoGallery(incident) {
            const photos = Array.isArray(incident?.photos) ? incident.photos : [];
            if (!photos.length) return '<span class="text-[11px] text-slate-400">None</span>';
            return `
                <div class="flex items-center justify-center gap-1.5">
                    <button onclick="openIncidentPhotoViewer('${incident.id}', 0)" class="relative w-10 h-10 rounded-md overflow-hidden border border-slate-200 hover:ring-2 hover:ring-brand-300">
                        <img src="${photos[0]}" alt="Evidence photo" class="w-full h-full object-cover">
                        ${photos.length > 1 ? `<span class="absolute bottom-0 right-0 bg-slate-900/75 text-white text-[9px] px-1 rounded-tl">${photos.length}</span>` : ''}
                    </button>
                    <button onclick="openIncidentPhotoViewer('${incident.id}', 0)" class="text-[10px] text-brand-600 hover:text-brand-800 font-semibold">${photos.length === 1 ? 'View' : 'View all'}</button>
                </div>
            `;
        }

        function openIncidentPhotoViewer(incidentId, index = 0) {
            const incident = appData.incidents.find(item => item.id === incidentId);
            if (!incident || !Array.isArray(incident.photos) || !incident.photos.length) return;
            photoViewerItems = incident.photos;
            photoViewerIndex = index;
            showPhotoViewer(`${incident.category} • ${incident.date}`);
        }

        function openDraftPhotoViewer(index = 0) {
            if (!incidentPhotoDraft.length) return;
            photoViewerItems = incidentPhotoDraft;
            photoViewerIndex = index;
            showPhotoViewer('Incident evidence preview');
        }

        let activeStudentPhotoEditorId = null;

        function refreshStudentPhotoViewer(student) {
            const img = document.getElementById('studentPhotoViewerImage');
            const initials = document.getElementById('studentPhotoViewerInitials');
            const name = document.getElementById('studentPhotoViewerName');
            const hint = document.getElementById('studentPhotoViewerHint');
            if (!img || !initials || !name) return;

            name.textContent = `${student.lastName || ''}, ${student.firstName || ''}`.replace(/^,\s*/, '');
            initials.textContent = studentInitials(student);
            if (student.photo) {
                img.src = student.photo;
                img.classList.remove('hidden');
                initials.classList.add('hidden');
                if (hint) hint.textContent = 'Current photo. You can replace it anytime.';
            } else {
                img.removeAttribute('src');
                img.classList.add('hidden');
                initials.classList.remove('hidden');
                if (hint) hint.textContent = 'No photo saved yet. Take a picture or upload one.';
            }
        }

        function openStudentPhotoEditor(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;
            activeStudentPhotoEditorId = studentId;
            refreshStudentPhotoViewer(student);
            const camera = document.getElementById('studentPhotoViewerCameraInput');
            const upload = document.getElementById('studentPhotoViewerUploadInput');
            if (camera) camera.value = '';
            if (upload) upload.value = '';
            openModal('studentPhotoViewerModal');
        }

        async function handleStudentViewerPhotoSelect(event) {
            const file = event.target.files && event.target.files[0];
            if (!file || !activeStudentPhotoEditorId) return;
            try {
                const dataUrl = await resizeImageForStorage(file, 1000, 0.82);
                const student = appData.students.find(s => s.id === activeStudentPhotoEditorId);
                if (!student) return;
                student.photo = dataUrl;
                await saveToStorage();
                refreshStudentPhotoViewer(student);
                updateStudentPhotoInOpenProfile(student);
                renderActiveTab();
                showToast('Student photo updated successfully!', 'fa-solid fa-camera text-emerald-400');
            } catch (err) {
                console.error('Student photo update failed', err);
                showToast('Unable to update the student photo.', 'fa-solid fa-triangle-exclamation text-rose-400');
            } finally {
                event.target.value = '';
            }
        }

        async function removeStudentViewerPhoto() {
            if (!activeStudentPhotoEditorId) return;
            const student = appData.students.find(s => s.id === activeStudentPhotoEditorId);
            if (!student || !student.photo) {
                showToast('This student does not have a saved photo.', 'fa-solid fa-circle-info text-slate-300');
                return;
            }
            if (!confirmDangerousDelete(`Remove ${student.firstName || ''} ${student.lastName || ''}\'s photo?`)) return;
            student.photo = null;
            await saveToStorage();
            refreshStudentPhotoViewer(student);
            updateStudentPhotoInOpenProfile(student);
            renderActiveTab();
            showToast('Student photo removed.');
        }

        function updateStudentPhotoInOpenProfile(student) {
            const profile = document.getElementById('studentProfileModal');
            const profileName = document.getElementById('profStudentName');
            if (!profile || !profileName || profile.classList.contains('hidden')) return;
            if (profileName.dataset.studentId !== student.id) return;
            renderAvatar('profAvatarImg', 'profAvatarInitials', student);
        }

        function openStudentPhotoViewer(studentId) {
            const student = appData.students.find(item => item.id === studentId);
            if (!student?.photo) {
                showToast('This student does not have a photo yet.', 'fa-solid fa-circle-info text-slate-300');
                return;
            }
            photoViewerItems = [student.photo];
            photoViewerIndex = 0;
            showPhotoViewer(`${student.lastName}, ${student.firstName}`);
        }

        function showPhotoViewer(caption) {
            const image = document.getElementById('photoViewerImage');
            const captionEl = document.getElementById('photoViewerCaption');
            const prev = document.getElementById('photoViewerPrev');
            const next = document.getElementById('photoViewerNext');
            image.src = photoViewerItems[photoViewerIndex] || '';
            captionEl.textContent = `${caption} • Photo ${photoViewerIndex + 1} of ${photoViewerItems.length}`;
            [prev, next].forEach(button => {
                button.classList.toggle('hidden', photoViewerItems.length < 2);
                button.classList.toggle('flex', photoViewerItems.length >= 2);
            });
            openModal('photoViewerModal');
        }

        function stepPhotoViewer(delta) {
            if (!photoViewerItems.length) return;
            photoViewerIndex = (photoViewerIndex + delta + photoViewerItems.length) % photoViewerItems.length;
            document.getElementById('photoViewerImage').src = photoViewerItems[photoViewerIndex];
            const captionEl = document.getElementById('photoViewerCaption');
            const prefix = captionEl.textContent.split(' • Photo ')[0];
            captionEl.textContent = `${prefix} • Photo ${photoViewerIndex + 1} of ${photoViewerItems.length}`;
        }

        function populateIncidentStudentSelect(preselectId) {
            const select = document.getElementById('incidentStudentId');
            const students = sortStudentsBySurname(getStudentsForCurrentClass());
            select.innerHTML = students.map(s => `<option value="${s.id}">${s.lastName}, ${s.firstName}</option>`).join('');
            if (preselectId) select.value = preselectId;
        }

        function openAddIncidentModal(preselectStudentId) {
            document.getElementById('editingIncidentId').value = '';
            document.getElementById('incidentModalTitle').textContent = 'Log New Incident Report';
            document.getElementById('incidentModalSubmitBtn').textContent = 'Save Incident Report';
            populateIncidentStudentSelect(preselectStudentId);
            document.getElementById('incidentDate').value = formatDateLocal(new Date());
            document.getElementById('incidentCategory').value = 'Tardiness';
            document.getElementById('incidentDescription').value = '';
            document.getElementById('incidentAction').value = '';
            incidentPhotoDraft = [];
            renderIncidentPhotoPreviews();
            openModal('incidentModal');
        }

        function editIncident(incidentId) {
            const inc = appData.incidents.find(i => i.id === incidentId);
            if (!inc) return;

            document.getElementById('editingIncidentId').value = inc.id;
            document.getElementById('incidentModalTitle').textContent = 'Edit Incident Report';
            document.getElementById('incidentModalSubmitBtn').textContent = 'Save Changes';
            populateIncidentStudentSelect(inc.studentId);
            document.getElementById('incidentDate').value = inc.date || '';
            document.getElementById('incidentCategory').value = inc.category || 'Other';
            document.getElementById('incidentDescription').value = inc.description || '';
            document.getElementById('incidentAction').value = inc.actionTaken || '';
            incidentPhotoDraft = Array.isArray(inc.photos) ? [...inc.photos] : [];
            renderIncidentPhotoPreviews();
            openModal('incidentModal');
        }

        function handleSaveIncident(e) {
            e.preventDefault();
            const editingId = document.getElementById('editingIncidentId').value;
            const studentId = document.getElementById('incidentStudentId').value;
            const date = document.getElementById('incidentDate').value;
            const category = document.getElementById('incidentCategory').value;
            const description = document.getElementById('incidentDescription').value.trim();
            const actionTaken = document.getElementById('incidentAction').value.trim();
            const photos = [...incidentPhotoDraft];

            if (editingId) {
                const inc = appData.incidents.find(i => i.id === editingId);
                if (inc) {
                    inc.studentId = studentId;
                    inc.date = date;
                    inc.category = category;
                    inc.description = description;
                    inc.actionTaken = actionTaken;
                    inc.photos = photos;
                }
                showToast('Incident report updated.');
            } else {
                appData.incidents.push({
                    id: 'inc-' + Date.now(),
                    studentId,
                    date,
                    category,
                    description,
                    actionTaken,
                    photos
                });
                showToast('Incident report logged.');
            }

            saveToStorage();
            closeModal('incidentModal');
            renderActiveTab();
            if (!document.getElementById('studentProfileModal').classList.contains('hidden')) {
                viewStudentProfile(studentId);
            }
        }

        function deleteIncident(incidentId) {
            if (!confirmDangerousDelete('Delete this incident report?')) return;
            appData.incidents = appData.incidents.filter(i => i.id !== incidentId);
            saveToStorage();
            renderActiveTab();
            if (!document.getElementById('studentProfileModal').classList.contains('hidden')) {
                renderIncidentsInProfile(document.getElementById('profStudentName').dataset.studentId);
            }
        }

        function editAttendanceIncidentRemark(dateStr, studentId){
            const record=appData.attendance[dateStr] || {};
            const student=appData.students.find(s=>s.id===studentId); if(!student)return;
            document.getElementById('attendanceIncidentEditDate').textContent=dateStr;
            document.getElementById('attendanceIncidentEditStudent').textContent=`${student.lastName}, ${student.firstName}`;
            document.getElementById('attendanceIncidentEditStudentId').value=studentId;
            document.getElementById('attendanceIncidentEditDateValue').value=dateStr;
            document.getElementById('attendanceIncidentEditStatus').value=record[studentId] || 'Present';
            document.getElementById('attendanceIncidentEditNote').value=record[studentId+'_note'] || '';
            openModal('attendanceIncidentEditModal');
        }
function saveAttendanceIncidentEdit(e){
            e.preventDefault(); const date=document.getElementById('attendanceIncidentEditDateValue').value; const id=document.getElementById('attendanceIncidentEditStudentId').value;
            if(!appData.attendance[date])appData.attendance[date]={};
            appData.attendance[date][id]=document.getElementById('attendanceIncidentEditStatus').value;
            appData.attendance[date][id+'_note']=document.getElementById('attendanceIncidentEditNote').value.trim();
            saveToStorage(); closeModal('attendanceIncidentEditModal'); renderIncidentsTab();
            showToast('Attendance incident report updated.','fa-solid fa-floppy-disk text-emerald-400');
        }

function deleteAttendanceIncidentRemark(dateStr, studentId){
            const record = appData.attendance[dateStr];
            if (!record) return;
            const student = appData.students.find(s => s.id === studentId);
            const name = student ? `${student.lastName}, ${student.firstName}` : 'this student';
            if (!confirmDangerousDelete(`Erase the attendance incident report/remark for ${name} on ${dateStr}?`)) return;
            delete record[studentId + '_note'];
            // Keep the attendance status itself intact. If there is no status/period data left,
            // remove the now-empty date record rather than leaving a stale entry.
            const remaining = Object.keys(record).filter(k => k !== '_period' && k !== '_savedAt');
            if (remaining.length === 0 && !record._period) delete appData.attendance[dateStr];
            saveToStorage();
            renderIncidentsTab();
            if (!document.getElementById('studentProfileModal').classList.contains('hidden')) {
                renderIncidentsInProfile(studentId);
            }
            showToast('Attendance incident report erased.','fa-solid fa-trash text-rose-400');
        }

function renderIncidentsTab() {
            const reportStudentSelect=document.getElementById('incidentReportStudent');
            if(reportStudentSelect){
                const oldValue=reportStudentSelect.value;
                const currentStudents=(typeof getStudentsForCurrentClass==='function'?getStudentsForCurrentClass():[]).slice().sort((a,b)=>`${a.lastName||''} ${a.firstName||''}`.localeCompare(`${b.lastName||''} ${b.firstName||''}`));
                reportStudentSelect.innerHTML='<option value="">Select a learner</option>'+currentStudents.map(st=>`<option value="${riEsc(st.id)}">${riEsc(`${st.lastName||''}, ${st.firstName||''}`.replace(/^, |, $/g,''))}</option>`).join('');
                if(currentStudents.some(st=>String(st.id)===String(oldValue)))reportStudentSelect.value=oldValue;
            }
            const tbody = document.getElementById('incidentsTableBody');
            const emptyState = document.getElementById('incidentsEmptyState');
            const query = (document.getElementById('incidentSearchInput').value || '').toLowerCase();

            const incidents = getIncidentsForCurrentClass().map(inc => ({ kind: 'incident', date: inc.date, studentId: inc.studentId, data: inc }));
            const remarks = getAttendanceRemarksForCurrentClass().map(r => ({ kind: 'remark', date: r.date, studentId: r.studentId, data: r }));
            let rows = [...incidents, ...remarks].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            if (query) {
                rows = rows.filter(item => {
                    const student = appData.students.find(s => s.id === item.studentId);
                    if (!student) return false;
                    return `${student.firstName} ${student.lastName}`.toLowerCase().includes(query);
                });
            }

            tbody.innerHTML = '';

            if (rows.length === 0) {
                emptyState.classList.remove('hidden');
                return;
            }
            emptyState.classList.add('hidden');

            rows.forEach(item => {
                const student = appData.students.find(s => s.id === item.studentId);
                const studentLabel = student ? student.lastName + ', ' + student.firstName : 'Unknown Student';
                const tr = document.createElement('tr');
                tr.className = "hover:bg-slate-50";

                if (item.kind === 'remark') {
                    const r = item.data;
                    tr.innerHTML = `
                        <td class="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">${r.date || 'N/A'}</td>
                        <td class="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">${studentLabel}</td>
                        <td class="py-3 px-4">
                            <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap"><i class="fa-solid fa-calendar-check mr-1"></i>Attendance Remark${r.status ? ' \u2014 ' + r.status : ''}</span>
                        </td>
                        <td class="py-3 px-4 text-xs text-slate-600 max-w-xs truncate" title="${r.note}">${r.note}</td>
                        <td class="py-3 px-4 text-center text-slate-300 text-xs">\u2014</td>
                        <td class="py-3 px-4 text-right whitespace-nowrap"><button onclick="editAttendanceIncidentRemark('${r.date}','${r.studentId}')" class="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded" title="Edit attendance report"><i class="fa-solid fa-pen"></i></button><button onclick="deleteAttendanceIncidentRemark('${r.date}','${r.studentId}')" class="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded" title="Erase attendance report"><i class="fa-solid fa-trash"></i></button><span class="text-[10px] text-slate-400 ml-1">From Attendance</span></td>
                    `;
                    tbody.appendChild(tr);
                    return;
                }

                const inc = item.data;
                tr.innerHTML = `
                    <td class="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">${inc.date || 'N/A'}</td>
                    <td class="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">${studentLabel}</td>
                    <td class="py-3 px-4">
                        <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">${inc.category}</span>
                    </td>
                    <td class="py-3 px-4 text-xs text-slate-600 max-w-xs truncate" title="${inc.description}">${inc.description}</td>
                    <td class="py-3 px-4 text-center">${renderIncidentPhotoGallery(inc)}</td>
                    <td class="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        <button onclick="editIncident('${inc.id}')" class="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded" title="Edit"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="deleteIncident('${inc.id}')" class="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded" title="Delete"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }

        function generateIncidentReport(mode='class') {
            try {
                const students=(typeof getStudentsForCurrentClass==='function'?getStudentsForCurrentClass():[]).slice();
                const selectedId=document.getElementById('incidentReportStudent')?.value||'';
                if(mode==='individual'&&!selectedId){showToast('Select a learner for the individual incident report.','fa-solid fa-triangle-exclamation text-amber-400');document.getElementById('incidentReportStudent')?.focus();return;}
                const selectedStudents=mode==='individual'?students.filter(st=>String(st.id)===String(selectedId)):students;
                if(!selectedStudents.length){showToast('No learners found in the selected class.','fa-solid fa-triangle-exclamation text-amber-400');return;}
                const classInfo=typeof getCurrentClass==='function'?getCurrentClass():null;
                const teacher=typeof getTeacherProfile==='function'?getTeacherProfile():((appData&&appData.teacherProfile)||{});
                const esc=typeof riEsc==='function'?riEsc:(v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'));
                const sections=selectedStudents.map(st=>{
                    const formal=(appData.incidents||[]).filter(inc=>String(inc.studentId)===String(st.id)).map(inc=>({kind:'formal',date:inc.date||'',category:inc.category||'Incident',description:inc.description||'',action:inc.actionTaken||'',photos:Array.isArray(inc.photos)?inc.photos:[]}));
                    const remarks=typeof getAttendanceRemarksForStudent==='function'?getAttendanceRemarksForStudent(st.id).map(r=>({kind:'attendance',date:r.date||'',category:'Attendance Remark'+(r.status?' — '+r.status:''),description:r.note||'',action:'Recorded in Attendance Tracker',photos:[]})):[];
                    const items=[...formal,...remarks].sort((a,b)=>String(a.date).localeCompare(String(b.date)));
                    const rows=items.map((it,i)=>`<tr><td>${i+1}</td><td>${esc(it.date||'—')}</td><td>${esc(it.category)}</td><td>${esc(it.description||'—')}</td><td>${esc(it.action||'—')}</td><td>${it.photos.length?it.photos.map((src,j)=>`<div class="evidence"><img src="${esc(src)}" alt="Incident evidence ${j+1}"><span>Evidence ${j+1}</span></div>`).join(''):'—'}</td></tr>`).join('');
                    return `<section class="incident-learner"><h2>${mode==='individual'?'Individual Incident Report':'Learner Record'}: ${esc(`${st.lastName||''}, ${st.firstName||''}`.replace(/^, |, $/g,''))}</h2><p class="learner-meta"><b>LRN:</b> ${esc(st.studentNumber||st.lrn||'N/A')} &nbsp; <b>Records:</b> ${items.length}</p>${items.length?`<table><thead><tr><th>#</th><th>Date</th><th>Category / Type</th><th>Incident / Remark</th><th>Action Taken</th><th>Evidence</th></tr></thead><tbody>${rows}</tbody></table>`:'<p class="empty">No incident reports or attendance remarks are recorded for this learner.</p>'}</section>`;
                }).join('');
                const totalFormal=selectedStudents.reduce((n,st)=>n+(appData.incidents||[]).filter(i=>String(i.studentId)===String(st.id)).length,0);
                const totalRemarks=selectedStudents.reduce((n,st)=>n+(typeof getAttendanceRemarksForStudent==='function'?getAttendanceRemarksForStudent(st.id).length:0),0);
                let preview=document.getElementById('incidentReportPreview');
                if(!preview){preview=document.createElement('div');preview.id='incidentReportPreview';preview.style.cssText='position:fixed;inset:0;z-index:100000;background:#f1f5f9;overflow:auto;padding:12px;';document.body.appendChild(preview);}
                const title=mode==='individual'?'Student Incident Report':'Class Incident Summary Report';
                preview.innerHTML=`<div class="incident-preview-controls" style="position:sticky;top:0;z-index:2;display:flex;gap:8px;justify-content:flex-end;padding:8px;background:#e2e8f0;border:1px solid #cbd5e1;border-radius:8px;margin:0 auto 12px;max-width:1000px"><span style="margin-right:auto;font-weight:700;font-size:13px;align-self:center">${title} — Preview</span><button type="button" id="incidentReportPrintBtn" style="padding:8px 14px;background:#047857;color:white;border-radius:6px;font-weight:700;font-size:12px">Print / Save PDF</button><button type="button" id="incidentReportCloseBtn" style="padding:8px 14px;background:white;border:1px solid #cbd5e1;border-radius:6px;font-weight:700;font-size:12px">Close</button></div><div class="incident-report-paper" style="max-width:1000px;margin:0 auto;background:white;padding:28px;color:#111827;font-family:Arial,sans-serif"><header><h1>${esc(title)}</h1><p><b>School:</b> ${esc(teacher.schoolName||'')} &nbsp; <b>Teacher:</b> ${esc(teacher.fullName||'')}<br><b>Class:</b> ${esc(classInfo?.name||'')} &nbsp; <b>Subject:</b> ${esc(classInfo?.subject||'')}<br><b>Generated:</b> ${esc(new Date().toLocaleString())}</p><div class="summary"><b>Formal incident records:</b> ${totalFormal} &nbsp; | &nbsp; <b>Attendance remarks:</b> ${totalRemarks}</div></header>${sections}<p class="signatures">Prepared by: ______________________________ &nbsp;&nbsp; Signature: ______________________________</p></div>`;
                let style=document.getElementById('incidentReportPrintStyles');
                if(!style){style=document.createElement('style');style.id='incidentReportPrintStyles';style.textContent=`#incidentReportPreview h1{font-size:22px;margin:0 0 8px}#incidentReportPreview h2{font-size:15px;margin:22px 0 6px;padding-bottom:6px;border-bottom:1px solid #cbd5e1}#incidentReportPreview p{font-size:12px;line-height:1.5;margin:5px 0 12px}#incidentReportPreview .summary{background:#f8fafc;border:1px solid #cbd5e1;padding:9px;margin:10px 0}#incidentReportPreview table{width:100%;border-collapse:collapse;margin:8px 0 20px;font-size:10px}#incidentReportPreview th,#incidentReportPreview td{border:1px solid #cbd5e1;padding:6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}#incidentReportPreview th{background:#f1f5f9}#incidentReportPreview .empty{padding:12px;background:#f8fafc;border:1px solid #cbd5e1}#incidentReportPreview .evidence{display:inline-flex;flex-direction:column;align-items:center;margin:2px;max-width:90px}#incidentReportPreview .evidence img{max-width:80px;max-height:80px;object-fit:contain}#incidentReportPreview .evidence span{font-size:9px}#incidentReportPreview .signatures{margin-top:36px}@media print{body>*:not(#incidentReportPreview){display:none!important}#incidentReportPreview{position:static!important;inset:auto!important;overflow:visible!important;background:white!important;padding:0!important}#incidentReportPreview .incident-preview-controls{display:none!important}#incidentReportPreview .incident-report-paper{max-width:none!important;margin:0!important;padding:10mm!important}#incidentReportPreview .incident-learner{page-break-inside:avoid}#incidentReportPreview table{font-size:9px}#incidentReportPreview th,#incidentReportPreview td{padding:4px}}`;document.head.appendChild(style);}
                document.getElementById('incidentReportPrintBtn').onclick=()=>{try{window.focus();window.print();}catch(e){showToast('The report preview is open. Use your browser menu and choose Print.','fa-solid fa-print text-amber-400');}};
                document.getElementById('incidentReportCloseBtn').onclick=()=>preview.remove();
                preview.scrollTop=0;
            } catch(err) {
                console.error('Incident report generation failed:',err);
                showToast('Could not generate the incident report. Please try again.','fa-solid fa-triangle-exclamation text-amber-400');
            }
        }

        function renderIncidentsInProfile(studentId) {
            const container = document.getElementById('profIncidentsList');
            if (!container) return;
            const incidents = getIncidentsForStudent(studentId).map(inc => ({ kind: 'incident', date: inc.date, data: inc }));
            const remarks = getAttendanceRemarksForStudent(studentId).map(r => ({ kind: 'remark', date: r.date, data: r }));
            const combined = [...incidents, ...remarks].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            if (combined.length === 0) {
                container.innerHTML = `<p class="text-xs text-slate-400 text-center py-3">No incident reports on file.</p>`;
                return;
            }

            container.innerHTML = combined.map(item => {
                if (item.kind === 'remark') {
                    const r = item.data;
                    const statusBadge = r.status ? `<span class="text-[10px] font-semibold text-slate-500">${r.status}</span>` : '';
                    return `
                        <div class="p-3 bg-blue-50/50 border border-blue-100 rounded-lg">
                            <div class="flex items-center justify-between mb-1">
                                <span class="text-xs font-bold text-blue-700 flex items-center gap-1.5"><i class="fa-solid fa-calendar-check text-[10px]"></i> Attendance Remark ${statusBadge}</span>
                                <span class="text-[10px] text-slate-400">${r.date}</span>
                            </div>
                            <p class="text-xs text-slate-700">${r.note}</p>
                            <div class="flex justify-end gap-2 mt-1.5">
                                <button onclick="editAttendanceIncidentRemark('${r.date}','${studentId}')" class="text-[10px] text-blue-600 hover:text-blue-800 font-semibold">Edit</button>
                                <button onclick="deleteAttendanceIncidentRemark('${r.date}','${studentId}')" class="text-[10px] text-rose-500 hover:text-rose-700 font-semibold">Erase</button>
                            </div>
                        </div>
                    `;
                }
                const inc = item.data;
                return `
                    <div class="p-3 bg-rose-50/50 border border-rose-100 rounded-lg">
                        <div class="flex items-center justify-between mb-1">
                            <span class="text-xs font-bold text-rose-700">${inc.category}</span>
                            <span class="text-[10px] text-slate-400">${inc.date}</span>
                        </div>
                        <p class="text-xs text-slate-700">${inc.description}</p>
                        ${inc.actionTaken ? `<p class="text-[11px] text-slate-500 mt-1"><strong>Action:</strong> ${inc.actionTaken}</p>` : ''}
                        ${Array.isArray(inc.photos) && inc.photos.length ? `<div class="mt-2">${renderIncidentPhotoGallery(inc)}</div>` : ''}
                        <div class="flex justify-end gap-2 mt-1.5">
                            <button onclick="editIncident('${inc.id}')" class="text-[10px] text-slate-500 hover:text-slate-700 font-semibold">Edit</button>
                            <button onclick="deleteIncident('${inc.id}')" class="text-[10px] text-rose-500 hover:text-rose-700 font-semibold">Delete</button>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // --- Good Deeds / Rewards Functions ---
        function getMeritsForCurrentClass() {
            const studentIds = getStudentsForCurrentClass().map(s => s.id);
            return appData.merits.filter(m => studentIds.includes(m.studentId));
        }

        function getMeritsForStudent(studentId) {
            return appData.merits
                .filter(m => m.studentId === studentId)
                .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        }

        function populateMeritStudentSelect(preselectId) {
            const select = document.getElementById('meritStudentId');
            const students = sortStudentsBySurname(getStudentsForCurrentClass());
            select.innerHTML = students.map(s => `<option value="${s.id}">${s.lastName}, ${s.firstName}</option>`).join('');
            if (preselectId) select.value = preselectId;
        }

        function openAddMeritModal(preselectStudentId) {
            document.getElementById('editingMeritId').value = '';
            document.getElementById('meritModalTitle').textContent = 'Log a Good Deed';
            document.getElementById('meritModalSubmitBtn').textContent = 'Save Good Deed';
            populateMeritStudentSelect(preselectStudentId);
            document.getElementById('meritDate').value = formatDateLocal(new Date());
            document.getElementById('meritCategory').value = 'Helpfulness';
            document.getElementById('meritDescription').value = '';
            document.getElementById('meritReward').value = '';
            openModal('meritModal');
        }

        function editMerit(meritId) {
            const m = appData.merits.find(i => i.id === meritId);
            if (!m) return;

            document.getElementById('editingMeritId').value = m.id;
            document.getElementById('meritModalTitle').textContent = 'Edit Good Deed';
            document.getElementById('meritModalSubmitBtn').textContent = 'Save Changes';
            populateMeritStudentSelect(m.studentId);
            document.getElementById('meritDate').value = m.date || '';
            document.getElementById('meritCategory').value = m.category || 'Other';
            document.getElementById('meritDescription').value = m.description || '';
            document.getElementById('meritReward').value = m.reward || '';
            openModal('meritModal');
        }

        function handleSaveMerit(e) {
            e.preventDefault();
            const editingId = document.getElementById('editingMeritId').value;
            const studentId = document.getElementById('meritStudentId').value;
            const date = document.getElementById('meritDate').value;
            const category = document.getElementById('meritCategory').value;
            const description = document.getElementById('meritDescription').value.trim();
            const reward = document.getElementById('meritReward').value.trim();

            if (editingId) {
                const m = appData.merits.find(i => i.id === editingId);
                if (m) {
                    m.studentId = studentId;
                    m.date = date;
                    m.category = category;
                    m.description = description;
                    m.reward = reward;
                }
                showToast('Good deed updated.');
            } else {
                appData.merits.push({
                    id: 'merit-' + Date.now(),
                    studentId,
                    date,
                    category,
                    description,
                    reward
                });
                showToast('Good deed logged! 🎉');
            }

            saveToStorage();
            closeModal('meritModal');
            renderActiveTab();
            if (!document.getElementById('studentProfileModal').classList.contains('hidden')) {
                renderMeritsInProfile(studentId);
            }
        }

        // --- Class Groupings ---
        const GROUP_COLORS = ['#0284c7', '#7c3aed', '#db2777', '#059669', '#d97706', '#dc2626', '#4f46e5', '#0d9488', '#65a30d', '#c026d3'];
        function groupsEsc(v) { return String(v ?? '').replace(/[<>&"']/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[m])); }
        function getGroupsForCurrentClass() { return (appData.groups || []).filter(g => g.classId === appData.currentClassId); }
        function getGroupRecords(groupId) { return (appData.groupRecords || []).filter(r => r.groupId === groupId).sort((a, b) => (b.date || '').localeCompare(a.date || '')); }
        function groupMemberStudents(group) {
            const ids = group.studentIds || [];
            return sortStudentsBySurname(getStudentsForCurrentClass().filter(s => ids.includes(s.id)));
        }
        function studentInitials(s) { return (((s.firstName || '?')[0] || '') + ((s.lastName || '?')[0] || '')).toUpperCase() || '--'; }
        function avatarChipHtml(s, size) {
            size = size || 24;
            const label = groupsEsc(`${s.lastName || ''}, ${s.firstName || ''}`);
            const common = `type="button" onclick="openStudentPhotoEditor('${s.id}')" title="View or change ${label} photo" style="width:${size}px;height:${size}px;padding:0;border:0"`;
            if (s.photo) return `<button ${common} class="rounded-full object-cover flex-shrink-0 cursor-zoom-in hover:ring-2 hover:ring-brand-300 transition"><img src="${s.photo}" class="w-full h-full rounded-full object-cover" alt=""></button>`;
            return `<button ${common} class="rounded-full bg-brand-100 text-brand-700 font-bold flex items-center justify-center flex-shrink-0 cursor-zoom-in hover:ring-2 hover:ring-brand-300 transition" style="width:${size}px;height:${size}px;padding:0;border:0;font-size:${Math.round(size * 0.4)}px">${studentInitials(s)}</button>`;
        }

        function renderGroupsTab() {
            const grid = document.getElementById('groupsGrid');
            const empty = document.getElementById('groupsEmptyState');
            const unassignedBar = document.getElementById('groupsUnassignedBar');
            const unassignedList = document.getElementById('groupsUnassignedList');
            const unassignedCount = document.getElementById('groupsUnassignedCount');
            if (!grid) return;

            const groups = getGroupsForCurrentClass();
            const roster = getOrderedStudentsForCurrentClass();
            const groupedIds = new Set(groups.flatMap(g => g.studentIds || []));
            const unassigned = roster.filter(s => !groupedIds.has(s.id));

            if (unassignedBar) {
                if (unassigned.length) {
                    unassignedBar.classList.remove('hidden');
                    unassignedCount.textContent = unassigned.length;
                    unassignedList.innerHTML = unassigned.map(s => `
                        <span class="inline-flex items-center gap-1.5 bg-white border border-amber-200 rounded-full pl-1 pr-2.5 py-1 text-xs font-medium text-slate-700">
                            ${avatarChipHtml(s, 20)}${groupsEsc(s.firstName)} ${groupsEsc(s.lastName)}
                        </span>`).join('');
                } else {
                    unassignedBar.classList.add('hidden');
                }
            }

            if (!groups.length) {
                grid.innerHTML = '';
                if (empty) empty.classList.remove('hidden');
                return;
            }
            if (empty) empty.classList.add('hidden');

            grid.innerHTML = groups.map(g => {
                const members = groupMemberStudents(g);
                const records = getGroupRecords(g.id);
                const scored = records.filter(r => r.maxScore > 0 && r.score !== '' && r.score !== null && r.score !== undefined);
                const avgPct = scored.length ? (scored.reduce((sum, r) => sum + (Number(r.score) / Number(r.maxScore)) * 100, 0) / scored.length) : null;
                return `
                <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col" style="border-top:3px solid ${g.color}">
                    <div class="p-4 flex items-start justify-between gap-2">
                        <div class="min-w-0">
                            <h4 class="font-bold text-slate-800 truncate">${groupsEsc(g.name)}</h4>
                            <p class="text-xs text-slate-500">${members.length} member${members.length === 1 ? '' : 's'}${avgPct !== null ? ` · Avg ${avgPct.toFixed(1)}%` : ''}</p>
                        </div>
                        <div class="flex items-center gap-1 flex-shrink-0">
                            <button onclick="openGroupModal('${g.id}')" title="Edit group" class="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500"><i class="fa-solid fa-pen text-xs"></i></button>
                            <button onclick="deleteGroupConfirm('${g.id}')" title="Delete group" class="w-8 h-8 rounded-lg hover:bg-rose-50 text-rose-500"><i class="fa-solid fa-trash text-xs"></i></button>
                        </div>
                    </div>
                    <div class="px-4 pb-3 flex flex-wrap gap-1.5">
                        ${members.length ? members.map(s => `
                            <span class="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-full pl-1 pr-1.5 py-1 text-xs font-medium text-slate-700">
                                ${avatarChipHtml(s, 20)}${groupsEsc(s.firstName)} ${groupsEsc(s.lastName)}
                                <button onclick="removeStudentFromGroup('${g.id}','${s.id}')" title="Remove from group" class="text-slate-400 hover:text-rose-500 ml-0.5"><i class="fa-solid fa-xmark"></i></button>
                            </span>`).join('') : '<span class="text-xs text-slate-400 italic">No members yet — click the pencil to add some.</span>'}
                    </div>
                    <div class="border-t border-slate-100 px-4 py-3 flex-1 flex flex-col min-h-0">
                        <div class="flex items-center justify-between mb-2">
                            <p class="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Group Work & Presentations</p>
                            <button onclick="openGroupRecordModal('${g.id}')" class="text-xs font-semibold text-brand-600 hover:text-brand-700"><i class="fa-solid fa-plus"></i> Log</button>
                        </div>
                        ${records.length ? `<div class="space-y-1.5 max-h-48 overflow-y-auto">${records.map(r => `
                            <div class="flex items-start justify-between gap-2 bg-slate-50 rounded-lg px-3 py-2">
                                <div class="min-w-0">
                                    <p class="text-xs font-semibold text-slate-700 truncate">${groupsEsc(r.title)}</p>
                                    <p class="text-[11px] text-slate-400">${groupsEsc(r.date)} · ${groupsEsc(r.type || 'Activity')}${(r.score !== '' && r.score !== null && r.score !== undefined) ? ` · ${groupsEsc(r.score)}${r.maxScore ? '/' + groupsEsc(r.maxScore) : ''}` : ''}</p>
                                    ${r.notes ? `<p class="text-[11px] text-slate-500 mt-0.5 truncate" title="${groupsEsc(r.notes)}">${groupsEsc(r.notes)}</p>` : ''}
                                </div>
                                <div class="flex items-center gap-1 flex-shrink-0">
                                    <button onclick="openGroupRecordModal('${g.id}','${r.id}')" title="Edit" class="w-6 h-6 rounded hover:bg-slate-200 text-slate-500"><i class="fa-solid fa-pen text-[10px]"></i></button>
                                    <button onclick="deleteGroupRecordConfirm('${r.id}')" title="Delete" class="w-6 h-6 rounded hover:bg-rose-100 text-rose-500"><i class="fa-solid fa-trash text-[10px]"></i></button>
                                </div>
                            </div>`).join('')}</div>` : '<p class="text-xs text-slate-400 italic">No presentations or work logged yet.</p>'}
                    </div>
                </div>`;
            }).join('');
        }

        function openGroupModal(groupId) {
            document.getElementById('editingGroupId').value = groupId || '';
            document.getElementById('groupModalTitle').textContent = groupId ? 'Edit Group' : 'New Group';
            document.getElementById('groupModalSubmitBtn').textContent = groupId ? 'Save Changes' : 'Create Group';
            const group = groupId ? (appData.groups || []).find(g => g.id === groupId) : null;
            const existingCount = getGroupsForCurrentClass().length;
            document.getElementById('groupNameInput').value = group ? group.name : `Group ${existingCount + 1}`;
            const chosenColor = group ? group.color : GROUP_COLORS[existingCount % GROUP_COLORS.length];

            const picker = document.getElementById('groupColorPicker');
            picker.innerHTML = GROUP_COLORS.map(c => `
                <button type="button" onclick="selectGroupColor('${c}')" data-color="${c}" class="group-color-swatch w-7 h-7 rounded-full border-2" style="background:${c};border-color:${c === chosenColor ? '#0f172a' : 'transparent'}"></button>`).join('');
            picker.dataset.selected = chosenColor;

            const memberIds = new Set(group ? (group.studentIds || []) : []);
            const checklist = document.getElementById('groupMembersChecklist');
            const roster = getOrderedStudentsForCurrentClass();
            const otherGroups = getGroupsForCurrentClass().filter(g => g.id !== groupId);
            checklist.innerHTML = roster.length ? roster.map(s => {
                const inOther = otherGroups.find(g => (g.studentIds || []).includes(s.id));
                return `
                <label class="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 cursor-pointer">
                    <input type="checkbox" value="${s.id}" ${memberIds.has(s.id) ? 'checked' : ''} class="group-member-checkbox w-4 h-4 rounded border-slate-300">
                    ${avatarChipHtml(s, 22)}
                    <span class="text-sm text-slate-700 flex-1 truncate">${groupsEsc(s.firstName)} ${groupsEsc(s.lastName)}</span>
                    ${inOther ? `<span class="text-[10px] text-slate-400">in "${groupsEsc(inOther.name)}"</span>` : ''}
                </label>`;
            }).join('') : '<p class="text-xs text-slate-400 italic px-3 py-3">No learners in this class yet.</p>';

            openModal('groupModal');
        }
        function selectGroupColor(color) {
            const picker = document.getElementById('groupColorPicker');
            picker.dataset.selected = color;
            picker.querySelectorAll('.group-color-swatch').forEach(btn => {
                btn.style.borderColor = (btn.dataset.color === color) ? '#0f172a' : 'transparent';
            });
        }
        function handleSaveGroup(event) {
            event.preventDefault();
            const groupId = document.getElementById('editingGroupId').value;
            const name = document.getElementById('groupNameInput').value.trim();
            if (!name) return;
            const color = document.getElementById('groupColorPicker').dataset.selected || GROUP_COLORS[0];
            const memberIds = [...document.querySelectorAll('.group-member-checkbox:checked')].map(cb => cb.value);

            // A student can only belong to one group at a time within this class — pulling them
            // into this group removes them from whichever other group they were in.
            (appData.groups || []).forEach(g => {
                if (g.classId === appData.currentClassId && g.id !== groupId) {
                    g.studentIds = (g.studentIds || []).filter(id => !memberIds.includes(id));
                }
            });

            if (groupId) {
                const g = appData.groups.find(x => x.id === groupId);
                if (g) { g.name = name; g.color = color; g.studentIds = memberIds; }
            } else {
                appData.groups.push({ id: 'grp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), classId: appData.currentClassId, name, color, studentIds: memberIds });
            }
            saveToStorage();
            closeModal('groupModal');
            renderActiveTab();
            showToast(groupId ? 'Group updated!' : 'Group created!');
        }
        function removeStudentFromGroup(groupId, studentId) {
            const g = (appData.groups || []).find(x => x.id === groupId);
            if (!g) return;
            g.studentIds = (g.studentIds || []).filter(id => id !== studentId);
            saveToStorage();
            renderActiveTab();
        }
        function deleteGroupConfirm(groupId) {
            if (!confirmDangerousDelete('Delete this group? Its logged presentations/work will be deleted too. Members are not removed from the class.')) return;
            appData.groups = (appData.groups || []).filter(g => g.id !== groupId);
            appData.groupRecords = (appData.groupRecords || []).filter(r => r.groupId !== groupId);
            saveToStorage();
            renderActiveTab();
            showToast('Group deleted');
        }

        function openGroupRecordModal(groupId, recordId) {
            document.getElementById('groupRecordGroupId').value = groupId;
            document.getElementById('editingGroupRecordId').value = recordId || '';
            document.getElementById('groupRecordModalTitle').textContent = recordId ? 'Edit Group Work' : 'Log Group Work';
            document.getElementById('groupRecordModalSubmitBtn').textContent = recordId ? 'Save Changes' : 'Save Record';
            const rec = recordId ? (appData.groupRecords || []).find(r => r.id === recordId) : null;
            document.getElementById('groupRecordTitle').value = rec ? rec.title : '';
            document.getElementById('groupRecordDate').value = rec ? rec.date : formatDateLocal(new Date());
            document.getElementById('groupRecordType').value = rec ? (rec.type || 'Presentation') : 'Presentation';
            document.getElementById('groupRecordScore').value = rec && rec.score !== undefined && rec.score !== null ? rec.score : '';
            document.getElementById('groupRecordMaxScore').value = rec && rec.maxScore !== undefined && rec.maxScore !== null ? rec.maxScore : '';
            document.getElementById('groupRecordNotes').value = rec ? (rec.notes || '') : '';
            const scope = document.getElementById('groupRecordApplyScope');
            if (scope) { scope.value = 'one'; scope.disabled = !!rec; }
            const ecr = document.getElementById('groupRecordIncludeEClass');
            if (ecr) { ecr.checked = !!(rec && rec.eclassAssessmentId); ecr.disabled = false; }
            const scopeHelp = document.getElementById('groupRecordScopeHelp');
            if (scopeHelp) scopeHelp.textContent = rec ? 'Scope cannot be changed when editing an existing log. Create a new log to apply it to other groups or sections.' : 'Choose where this activity log should be copied before saving.';
            openModal('groupRecordModal');
        }

        function groupRecordEnsureEClassAssessment(cls, data) {
            if (!cls || !(Number(data.maxScore) > 0)) return null;
            const assessmentTitle = 'Group Work: ' + data.title;
            let assessment = (appData.assessments || []).find(a => a.classId === cls.id && a.category === 'Performance' && a.title === assessmentTitle && (a.dateGiven || '') === (data.date || ''));
            if (!assessment) {
                assessment = { id: 'asm-gw-' + Date.now() + '-' + Math.random().toString(36).slice(2,8), classId: cls.id, title: assessmentTitle, category: 'Performance', maxScore: Number(data.maxScore), dateGiven: data.date || '', period: getActivePeriod(cls) };
                appData.assessments.push(assessment);
            } else {
                assessment.maxScore = Number(data.maxScore);
                assessment.dateGiven = data.date || '';
                if (!assessment.period) assessment.period = getActivePeriod(cls);
            }
            return assessment;
        }

        function groupRecordApplyEClassScores(cls, groupIds, data) {
            const assessment = groupRecordEnsureEClassAssessment(cls, data);
            if (!assessment) return null;
            const studentIds = new Set();
            (appData.groups || []).filter(g => g.classId === cls.id && groupIds.includes(g.id)).forEach(g => (g.studentIds || []).forEach(id => studentIds.add(id)));
            if (data.score !== '' && data.score !== null && data.score !== undefined) {
                const score = Math.max(0, Math.min(Number(data.score) || 0, Number(data.maxScore)));
                studentIds.forEach(id => { appData.scores[`${id}_${assessment.id}`] = score; });
            }
            return assessment.id;
        }

        function handleSaveGroupRecord(event) {
            event.preventDefault();
            const groupId = document.getElementById('groupRecordGroupId').value;
            const recordId = document.getElementById('editingGroupRecordId').value;
            const title = document.getElementById('groupRecordTitle').value.trim();
            if (!title || !groupId) return;
            const scoreInput = document.getElementById('groupRecordScore').value;
            const maxInput = document.getElementById('groupRecordMaxScore').value;
            const data = {
                title,
                date: document.getElementById('groupRecordDate').value,
                type: document.getElementById('groupRecordType').value,
                score: scoreInput === '' ? '' : Number(scoreInput),
                maxScore: maxInput === '' ? '' : Number(maxInput),
                notes: document.getElementById('groupRecordNotes').value.trim()
            };
            if (data.score !== '' && data.maxScore !== '' && data.score > data.maxScore) {
                showToast('Score cannot be greater than the maximum score.', 'fa-solid fa-triangle-exclamation text-amber-400'); return;
            }
            const includeEClass = !!document.getElementById('groupRecordIncludeEClass')?.checked;
            if (includeEClass && !(Number(data.maxScore) > 0)) {
                showToast('Enter a valid Max Score before including this work in the E-Class Record.', 'fa-solid fa-triangle-exclamation text-amber-400'); return;
            }
            const scope = recordId ? 'one' : (document.getElementById('groupRecordApplyScope')?.value || 'one');
            const sourceGroup = (appData.groups || []).find(g => g.id === groupId);
            if (!sourceGroup) { showToast('The selected group could not be found.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            let targetGroups = [sourceGroup];
            if (!recordId && scope === 'class') targetGroups = (appData.groups || []).filter(g => g.classId === sourceGroup.classId);
            if (!recordId && scope === 'all') targetGroups = (appData.groups || []).filter(g => (appData.classes || []).some(c => c.id === g.classId));
            if (recordId) {
                const r = (appData.groupRecords || []).find(x => x.id === recordId);
                if (r) {
                    Object.assign(r, data);
                    if (includeEClass) r.eclassAssessmentId = groupRecordApplyEClassScores(getCurrentClass(), [r.groupId], data);
                }
            } else {
                const now = Date.now();
                targetGroups.forEach((g, idx) => {
                    const cls = (appData.classes || []).find(c => c.id === g.classId);
                    if (!cls) return;
                    const newRecord = { id: 'grec-' + now + '-' + idx + '-' + Math.random().toString(36).slice(2, 6), classId: g.classId, groupId: g.id, ...data, appliedScope: scope };
                    if (includeEClass) newRecord.eclassAssessmentId = groupRecordApplyEClassScores(cls, [g.id], data);
                    appData.groupRecords.push(newRecord);
                });
            }
            saveToStorage();
            closeModal('groupRecordModal');
            renderActiveTab();
            const scopeLabel = scope === 'all' ? 'all groups across all sections' : scope === 'class' ? 'all groups in this section' : 'this group';
            showToast(recordId ? 'Group record updated!' : `Group work saved to ${scopeLabel}${includeEClass ? ' and added to the E-Class Record' : ''}!`);
        }
        function deleteGroupRecordConfirm(recordId) {
            if (!confirmDangerousDelete('Delete this group work record?')) return;
            appData.groupRecords = (appData.groupRecords || []).filter(r => r.id !== recordId);
            saveToStorage();
            renderActiveTab();
            showToast('Record deleted');
        }

        function openGroupShuffleModal() {
            const count = Math.max(2, Math.min(30, getGroupsForCurrentClass().length || 4));
            document.getElementById('groupShuffleCount').value = count;
            openModal('groupShuffleModal');
        }
        function runGroupShuffle() {
            const n = Math.max(2, Math.min(30, parseInt(document.getElementById('groupShuffleCount').value, 10) || 4));
            const roster = getOrderedStudentsForCurrentClass();
            if (!roster.length) { showToast('No learners in this class yet.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }

            // Fisher-Yates shuffle, then deal students into n buckets round-robin for an even split.
            const shuffled = [...roster];
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            const buckets = Array.from({ length: n }, () => []);
            shuffled.forEach((s, i) => buckets[i % n].push(s.id));

            const existing = getGroupsForCurrentClass();
            appData.groups = (appData.groups || []).filter(g => g.classId !== appData.currentClassId);
            for (let i = 0; i < n; i++) {
                const reuse = existing[i];
                appData.groups.push({
                    id: reuse ? reuse.id : 'grp-' + Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 6),
                    classId: appData.currentClassId,
                    name: reuse ? reuse.name : `Group ${i + 1}`,
                    color: reuse ? reuse.color : GROUP_COLORS[i % GROUP_COLORS.length],
                    studentIds: buckets[i]
                });
            }
            saveToStorage();
            closeModal('groupShuffleModal');
            renderActiveTab();
            showToast(`Shuffled ${roster.length} learners into ${n} groups!`);
        }

        function deleteMerit(meritId) {
            if (!confirmDangerousDelete('Delete this good deed record?')) return;
            appData.merits = appData.merits.filter(i => i.id !== meritId);
            saveToStorage();
            renderActiveTab();
            const nameEl = document.getElementById('profStudentName');
            if (!document.getElementById('studentProfileModal').classList.contains('hidden') && nameEl.dataset.studentId) {
                renderMeritsInProfile(nameEl.dataset.studentId);
            }
        }

        function renderMeritsTab() {
            const tbody = document.getElementById('meritsTableBody');
            const emptyState = document.getElementById('meritsEmptyState');
            const query = (document.getElementById('meritSearchInput').value || '').toLowerCase();

            let merits = getMeritsForCurrentClass().sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            // Stats (based on the full unfiltered class list, not the search filter)
            document.getElementById('meritStatTotal').textContent = merits.length;
            const tally = {};
            merits.forEach(m => { tally[m.studentId] = (tally[m.studentId] || 0) + 1; });
            const topId = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
            const topStudent = topId ? appData.students.find(s => s.id === topId) : null;
            document.getElementById('meritStatTop').textContent = topStudent
                ? `${topStudent.firstName} ${topStudent.lastName} (${tally[topId]} recognitions)`
                : 'No recognitions logged yet';

            if (query) {
                merits = merits.filter(m => {
                    const student = appData.students.find(s => s.id === m.studentId);
                    if (!student) return false;
                    return `${student.firstName} ${student.lastName}`.toLowerCase().includes(query);
                });
            }

            tbody.innerHTML = '';

            if (merits.length === 0) {
                emptyState.classList.remove('hidden');
                return;
            }
            emptyState.classList.add('hidden');

            merits.forEach(m => {
                const student = appData.students.find(s => s.id === m.studentId);
                const tr = document.createElement('tr');
                tr.className = "hover:bg-slate-50";
                tr.innerHTML = `
                    <td class="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">${m.date || 'N/A'}</td>
                    <td class="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">${student ? student.lastName + ', ' + student.firstName : 'Unknown Student'}</td>
                    <td class="py-3 px-4">
                        <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">${m.category}</span>
                    </td>
                    <td class="py-3 px-4 text-xs text-slate-600 max-w-xs truncate" title="${m.description}">${m.description}</td>
                    <td class="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        <button onclick="editMerit('${m.id}')" class="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded" title="Edit"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="deleteMerit('${m.id}')" class="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded" title="Delete"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }

        function renderMeritsInProfile(studentId) {
            const container = document.getElementById('profMeritsList');
            if (!container) return;
            const merits = getMeritsForStudent(studentId);

            if (merits.length === 0) {
                container.innerHTML = `<p class="text-xs text-slate-400 text-center py-3">No good deeds logged yet.</p>`;
                return;
            }

            container.innerHTML = merits.map(m => `
                <div class="p-3 bg-emerald-50/50 border border-emerald-100 rounded-lg">
                    <div class="flex items-center justify-between mb-1">
                        <span class="text-xs font-bold text-emerald-700"><i class="fa-solid fa-award"></i> ${m.category}</span>
                        <span class="text-[10px] text-slate-400">${m.date}</span>
                    </div>
                    <p class="text-xs text-slate-700">${m.description}</p>
                    ${m.reward ? `<p class="text-[11px] text-slate-500 mt-1"><strong>Recognition:</strong> ${m.reward}</p>` : ''}
                    <div class="flex justify-end gap-2 mt-1.5">
                        <button onclick="editMerit('${m.id}')" class="text-[10px] text-slate-500 hover:text-slate-700 font-semibold">Edit</button>
                        <button onclick="deleteMerit('${m.id}')" class="text-[10px] text-rose-500 hover:text-rose-700 font-semibold">Delete</button>
                    </div>
                </div>
            `).join('');
        }


        // --- Mini Attendance Calendar (inside the printable Generate Report) ---
        let summaryCalStudentId = null;
        let summaryCalViewDate = new Date();
        let summaryCalEditing = false;
        let summaryCalDraft = {};

        function setSummaryCalendarEditUI(editing) {
            summaryCalEditing = !!editing;
            const editBtn = document.getElementById('summaryCalEditBtn');
            const saveBtn = document.getElementById('summaryCalSaveBtn');
            const cancelBtn = document.getElementById('summaryCalCancelBtn');
            const hint = document.getElementById('summaryCalEditHint');
            if (editBtn) editBtn.classList.toggle('hidden', summaryCalEditing);
            if (saveBtn) saveBtn.classList.toggle('hidden', !summaryCalEditing);
            if (cancelBtn) cancelBtn.classList.toggle('hidden', !summaryCalEditing);
            if (hint) hint.classList.toggle('hidden', !summaryCalEditing);
        }

        function toggleSummaryCalendarEdit() {
            if (!summaryCalStudentId) return;
            summaryCalDraft = {};
            setSummaryCalendarEditUI(true);
            renderSummaryMiniCalendar();
            showToast('Attendance edit mode enabled.');
        }

        function cancelSummaryCalendarEdits() {
            summaryCalDraft = {};
            setSummaryCalendarEditUI(false);
            renderSummaryMiniCalendar();
            showToast('Attendance changes cancelled.');
        }

        function getSummaryCalendarDraftStatus(dateStr) {
            if (Object.prototype.hasOwnProperty.call(summaryCalDraft, dateStr)) return summaryCalDraft[dateStr];
            const record = appData.attendance[dateStr];
            return getRecordedAttendanceStatus(dateStr, summaryCalStudentId);
        }

        function cycleSummaryCalendarDay(dateStr) {
            if (!summaryCalEditing || !summaryCalStudentId) return;
            const cls = getCurrentClass();
            if (isDateSuspendedForClass(dateStr, cls?.id)) {
                showToast('This date is a class suspension/holiday and cannot be edited.', 'fa-solid fa-circle-info text-slate-400');
                return;
            }
            const current = getSummaryCalendarDraftStatus(dateStr);
            const currentIndex = ATTENDANCE_STATUS_CYCLE.indexOf(current);
            const next = ATTENDANCE_STATUS_CYCLE[(currentIndex + 1) % ATTENDANCE_STATUS_CYCLE.length];
            summaryCalDraft[dateStr] = next;
            renderSummaryMiniCalendar();
        }

        function getPeriodForAttendanceDate(dateStr, cls) {
            const existing = appData.attendance[dateStr];
            if (existing && existing._period && (PERIOD_LABELS[existing._period] || PERIOD_DEFS[cls?.gradingSystem || 'Quarterly']?.includes(existing._period))) return existing._period;
            const periods = getPeriodsForClass(cls);
            return periods.find(p => isAttendanceDateInPeriod(dateStr, p, cls)) || getActivePeriod(cls);
        }

        function saveSummaryCalendarEdits() {
            if (!summaryCalStudentId || !summaryCalEditing) return;
            const cls = getCurrentClass();
            const studentId = summaryCalStudentId;
            let changed = 0;

            Object.keys(summaryCalDraft).forEach(dateStr => {
                const next = summaryCalDraft[dateStr];
                if (isDateSuspendedForClass(dateStr, cls?.id)) return;
                const oldRecord = appData.attendance[dateStr];
                const old = oldRecord ? (oldRecord[studentId] || null) : null;
                if (old === next) return;

                if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};
                const record = appData.attendance[dateStr];
                if (next === null) {
                    delete record[studentId];
                    delete record[studentId + '_note'];
                } else {
                    record[studentId] = next;
                    record._period = getPeriodForAttendanceDate(dateStr, cls);
                }

                const remainingKeys = Object.keys(record).filter(k => k !== '_period');
                if (remainingKeys.length === 0) delete appData.attendance[dateStr];
                changed++;
            });

            saveToStorage();

            // The summary editor writes directly to appData.attendance, the same canonical
            // store used by Attendance Tracker. Refresh the tracker immediately when it is visible
            // so both screens stay synchronized without requiring an app reload.
            if (typeof activeTab !== 'undefined' && activeTab === 'attendance') {
                loadAttendanceForDate();
            }

            const keepMonth = new Date(summaryCalViewDate.getTime());
            summaryCalDraft = {};
            setSummaryCalendarEditUI(false);

            // Refresh the report calculations (rate, counts, absence notice, and status) while
            // preserving the month the teacher was editing.
            generateStudentSummary(studentId);
            summaryCalViewDate = keepMonth;
            renderSummaryMiniCalendar();
            showToast(changed ? `Attendance saved for ${changed} date(s).` : 'No attendance changes to save.');
        }

        function changeSummaryCalendarMonth(delta) {
            summaryCalViewDate.setMonth(summaryCalViewDate.getMonth() + delta);
            renderSummaryMiniCalendar();
        }

        function renderSummaryMiniCalendar() {
            if (!summaryCalStudentId) return;
            const cls = getCurrentClass();
            const year = summaryCalViewDate.getFullYear();
            const month = summaryCalViewDate.getMonth();
            const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            const label = `${monthNames[month]} ${year}`;
            document.getElementById('summaryCalMonthLabel').textContent = label;
            document.getElementById('summaryCalMonthLabelPrint').textContent = label;

            const firstDay = new Date(year, month, 1);
            const startWeekday = firstDay.getDay();
            const daysInMonth = new Date(year, month + 1, 0).getDate();

            const grid = document.getElementById('summaryCalGrid');
            grid.innerHTML = '';

            for (let i = 0; i < startWeekday; i++) {
                grid.innerHTML += `<div></div>`;
            }

            for (let day = 1; day <= daysInMonth; day++) {
                const cellDate = new Date(year, month, day);
                const dateStr = formatDateLocal(cellDate);
                const record = appData.attendance[dateStr];
                const status = summaryCalEditing ? getSummaryCalendarDraftStatus(dateStr) : getRecordedAttendanceStatus(dateStr, summaryCalStudentId);
                const suspension = !status ? getSuspensionForDate(dateStr, cls?.id) : null;
                const styleClass = status
                    ? ATTENDANCE_DAY_STYLES[status]
                    : (suspension ? 'bg-slate-300 border-slate-400 text-slate-600' : 'bg-slate-50 border-slate-200 text-slate-400');
                const tooltip = status ? status : (suspension ? `No Class \u2014 ${suspension.label || 'Suspended'}` : 'No record');
                const editableClass = summaryCalEditing && !suspension ? 'cursor-pointer hover:ring-2 hover:ring-brand-300' : '';
                const action = summaryCalEditing && !suspension ? `onclick="cycleSummaryCalendarDay('${dateStr}')"` : '';

                grid.innerHTML += `
                    <button type="button" ${action} class="aspect-square rounded border text-[10px] font-semibold flex items-center justify-center ${styleClass} ${editableClass}" title="${summaryCalEditing && !suspension ? 'Tap to change: ' + tooltip : tooltip}">
                        ${day}
                    </button>
                `;
            }
        }

        function renderSummaryMonthlyAttendance(studentId, year = new Date().getFullYear()) {
            const tbody = document.getElementById('summaryMonthlyAttendanceTable');
            if (!tbody) return;
            const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            const rows = names.map((name, month) => {
                const counts = {Present:0,Late:0,Absent:0,Excused:0};
                const daysInMonth = new Date(year, month + 1, 0).getDate();
                let recorded = 0;
                for (let day=1; day<=daysInMonth; day++) {
                    const dateStr = formatDateLocal(new Date(year, month, day));
                    const rec = (appData.attendance || {})[dateStr];
                    if (!rec || isDateSuspendedForClass(dateStr, getCurrentClass()?.id)) continue;
                    const status = getRecordedAttendanceStatus(dateStr, studentId);
                    // Count only actual attendance statuses. Explicit No Record and dates without
                    // a saved attendance session are excluded; implicit Present follows _period sessions.
                    if (['Present','Late','Absent','Excused'].includes(status)) {
                        counts[status]++;
                        recorded++;
                    }
                }
                const rate = recorded ? (((counts.Present + counts.Late + counts.Excused) / recorded) * 100).toFixed(0) + '%' : '—';
                return `<tr><td class="p-1.5 font-semibold text-slate-700">${name}</td><td class="p-1.5 text-center text-emerald-700">${counts.Present}</td><td class="p-1.5 text-center text-amber-600">${counts.Late}</td><td class="p-1.5 text-center text-rose-600">${counts.Absent}</td><td class="p-1.5 text-center text-slate-600">${counts.Excused}</td><td class="p-1.5 text-center font-semibold">${rate}</td></tr>`;
            });
            tbody.innerHTML = rows.join('');
        }

        function generateStudentSummary(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;

            const cls = getCurrentClass();
            const periods = getPeriodsForClass(cls);

            document.getElementById('summaryClassLine').textContent = `${cls.name} • ${cls.subject || ''} • ${cls.term || 'N/A'}`;
            document.getElementById('summaryDateLine').textContent = `Generated: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}`;

            document.getElementById('summaryStudentName').textContent = `${student.lastName}, ${student.firstName}`;
            document.getElementById('summaryStudentMeta').textContent = `LRN: ${student.studentNumber || 'N/A'} • Gender: ${student.gender || 'N/A'}`;
            renderAvatar('summaryAvatarImg', 'summaryAvatarInitials', student);

            const activePeriod = getActivePeriod(cls);
            const activeGrade = calculateStudentFinalGrade(studentId, activePeriod);
            const overallStatus = getStudentOverallStatus(studentId, activeGrade.finalGrade, activePeriod);
            const badge = document.getElementById('summaryStatusBadge');
            if (overallStatus.passing) {
                badge.className = "inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800";
                badge.textContent = `Passing (${PERIOD_LABELS[activePeriod]})`;
            } else {
                badge.className = "inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800";
                badge.textContent = overallStatus.reason === 'attendance'
                    ? `Failed - Excessive Absences (${PERIOD_LABELS[activePeriod]})`
                    : `At-Risk (${PERIOD_LABELS[activePeriod]})`;
            }

            // Attendance-based failure notice, shown prominently on the printed report when it applies
            const absenceNotice = document.getElementById('summaryAbsenceNotice');
            const absencePct = getStudentAbsencePercent(studentId, activePeriod);
            const countsForNotice = getStudentAttendanceCounts(studentId, activePeriod);
            const maxAbsences = parseInt((cls.periodAbsenceLimits || {})[activePeriod], 10);
            const activeDepEdNotice = absencePct !== null && absencePct >= 20;
            if (overallStatus.reason === 'attendance' || activeDepEdNotice) {
                absenceNotice.classList.remove('hidden');
                absenceNotice.innerHTML = overallStatus.reason === 'attendance'
                    ? `
                        <strong>⚠ ATTENDANCE FAILURE NOTICE:</strong> This student has ${countsForNotice.Absent} absence(s) in
                        ${PERIOD_LABELS[activePeriod]}, reaching the teacher-defined maximum of ${maxAbsences} absence(s).
                        Per the class policy, this student is recorded as <strong>FAILED</strong> for this subject
                        regardless of academic grade.
                    `
                    : `
                        <strong>ℹ DepEd GUIDELINE NOTICE:</strong> This student has ${countsForNotice.Absent} absence(s) in
                        ${PERIOD_LABELS[activePeriod]} (${absencePct.toFixed(1)}% of recorded attendance days), meeting
                        or exceeding the 20% guideline notice. This is informational only and does not determine failure.
                    `;
            } else {
                absenceNotice.classList.add('hidden');
            }

            // Grades table - one row per grading period that has assessments, plus the active period even if empty
            const assessments = getAssessmentsForCurrentClass();
            const periodsToShow = periods.filter(p => assessments.some(a => (a.period || periods[0]) === p) || p === activePeriod);
            const gradesTbody = document.getElementById('summaryGradesTable');
            gradesTbody.innerHTML = periodsToShow.map(p => {
                const g = calculateStudentFinalGrade(studentId, p);
                return `
                    <tr>
                        <td class="py-2 px-2.5 border-r font-semibold text-slate-700">${PERIOD_LABELS[p]}</td>
                        <td class="py-2 px-2.5 border-r text-center">${g.quizPct.toFixed(1)}%</td>
                        <td class="py-2 px-2.5 border-r text-center">${g.perfPct.toFixed(1)}%</td>
                        <td class="py-2 px-2.5 border-r text-center">${g.examPct.toFixed(1)}%</td>
                        <td class="py-2 px-2.5 text-center font-bold ${g.finalGrade >= 75 ? 'text-slate-800' : 'text-rose-600'}">${g.finalGrade.toFixed(1)}%</td>
                    </tr>
                `;
            }).join('');

            const overall = calculateStudentOverallGrade(studentId);
            document.getElementById('summaryOverallGrade').textContent = overallStatus.reason === 'attendance'
                ? `Overall Average (all periods): ${overall.toFixed(1)}% — Final Standing: FAILED (Excessive Absences)`
                : `Overall Average (all periods): ${overall.toFixed(1)}%`;

            // Attendance - scoped to the same grading period as the status above, for consistency
            const attPct = calculateStudentAttendanceStats(studentId, activePeriod);
            const counts = getStudentAttendanceCounts(studentId, activePeriod);
            document.getElementById('summaryAttRate').textContent = `${attPct.toFixed(0)}%`;
            document.getElementById('summaryAttPresent').textContent = counts.Present;
            document.getElementById('summaryAttLate').textContent = counts.Late;
            document.getElementById('summaryAttAbsent').textContent = counts.Absent;
            document.getElementById('summaryAttExcused').textContent = counts.Excused;

            // Per-period absence recap - shows the teacher-defined limit and the separate 20% DepEd notice
            const recapEl = document.getElementById('summaryPeriodAbsenceRecap');
            const recapRows = periods.map(p => {
                const pct = getStudentAbsencePercent(studentId, p);
                const pCounts = getStudentAttendanceCounts(studentId, p);
                const failed = isStudentFailedByAbsences(studentId, p);
                const limit = parseInt((cls.periodAbsenceLimits || {})[p], 10);
                const pctLabel = `${pCounts.Absent} absent${pct === null ? '' : ` (${pct.toFixed(1)}%${pct >= 20 ? ' — 20% notice' : ''})`}`;
                const limitLabel = Number.isNaN(limit) ? 'Limit not set' : `${limit} allowed`;
                return `
                    <tr>
                        <td class="py-1.5 px-2.5 border-r font-semibold text-slate-700">${PERIOD_LABELS[p]}</td>
                        <td class="py-1.5 px-2.5 border-r text-center">${pctLabel}</td>
                        <td class="py-1.5 px-2.5 border-r text-center">${limitLabel}</td>
                        <td class="py-1.5 px-2.5 text-center font-bold ${failed ? 'text-rose-600' : 'text-emerald-700'}">${Number.isNaN(limit) ? '—' : (failed ? 'FAILED' : 'OK')}</td>
                    </tr>
                `;
            }).join('');
            recapEl.innerHTML = `
                <p class="text-[11px] font-semibold text-slate-500 mb-1.5">Attendance Policy — Teacher Limit with 20% DepEd Notice</p>
                <table class="w-full text-left text-[11px] border border-slate-200">
                    <thead class="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 uppercase">
                        <tr><th class="py-1.5 px-2.5 border-r">Period</th><th class="py-1.5 px-2.5 border-r text-center">Absences / 20% notice</th><th class="py-1.5 px-2.5 border-r text-center">Teacher limit</th><th class="py-1.5 px-2.5 text-center">Result</th></tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">${recapRows}</tbody>
                </table>
            `;

            // Attendance is edited only in the main Attendance Tracker. The student summary shows a monthly record.
            renderSummaryMonthlyAttendance(studentId, new Date().getFullYear());

            // Good Deeds / Recognitions
            const merits = getMeritsForStudent(studentId);
            const meritsEl = document.getElementById('summaryMeritsList');
            if (merits.length === 0) {
                meritsEl.innerHTML = `<p class="text-xs text-slate-400 py-2">No good deeds logged for this student yet.</p>`;
            } else {
                meritsEl.innerHTML = merits.map(m => `
                    <div class="border border-emerald-200 bg-emerald-50/40 rounded-lg p-2.5 text-xs">
                        <div class="flex items-center justify-between mb-0.5">
                            <span class="font-bold text-emerald-700">${m.category}</span>
                            <span class="text-slate-400">${m.date}</span>
                        </div>
                        <p class="text-slate-700">${m.description}</p>
                        ${m.reward ? `<p class="text-slate-500 mt-0.5"><strong>Recognition Given:</strong> ${m.reward}</p>` : ''}
                    </div>
                `).join('');
            }

            // Incidents (plus any attendance remarks, merged in the same chronological list)
            const incidents = getIncidentsForStudent(studentId).map(inc => ({ kind: 'incident', date: inc.date, data: inc }));
            const remarkItems = getAttendanceRemarksForStudent(studentId).map(r => ({ kind: 'remark', date: r.date, data: r }));
            const combinedIncidents = [...incidents, ...remarkItems].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
            const incidentsEl = document.getElementById('summaryIncidentsList');
            if (combinedIncidents.length === 0) {
                incidentsEl.innerHTML = `<p class="text-xs text-slate-400 py-2">No incident reports on file for this student.</p>`;
            } else {
                incidentsEl.innerHTML = combinedIncidents.map(item => {
                    if (item.kind === 'remark') {
                        const r = item.data;
                        return `
                            <div class="border border-blue-200 bg-blue-50/40 rounded-lg p-2.5 text-xs">
                                <div class="flex items-center justify-between mb-0.5">
                                    <span class="font-bold text-blue-700">Attendance Remark${r.status ? ' \u2014 ' + r.status : ''}</span>
                                    <span class="text-slate-400">${r.date}</span>
                                </div>
                                <p class="text-slate-700">${r.note}</p>
                            </div>
                        `;
                    }
                    const inc = item.data;
                    return `
                        <div class="border border-slate-200 rounded-lg p-2.5 text-xs">
                            <div class="flex items-center justify-between mb-0.5">
                                <span class="font-bold text-rose-700">${inc.category}</span>
                                <span class="text-slate-400">${inc.date}</span>
                            </div>
                            <p class="text-slate-700">${inc.description}</p>
                            ${inc.actionTaken ? `<p class="text-slate-500 mt-0.5"><strong>Action Taken:</strong> ${inc.actionTaken}</p>` : ''}
                            ${Array.isArray(inc.photos) && inc.photos.length ? `<div class="flex flex-wrap gap-2 mt-2">${inc.photos.map((photo, index) => `<button type="button" onclick="openIncidentPhotoViewer('${inc.id}', ${index})" class="w-16 h-16 rounded-lg overflow-hidden border border-slate-200"><img src="${photo}" alt="Evidence photo ${index + 1}" class="w-full h-full object-cover"></button>`).join('')}</div>` : ''}
                        </div>
                    `;
                }).join('');
            }

            openModal('studentSummaryModal');
        }


        function openArchivedStudentsModal(){
            renderArchivedStudents();
            openModal('archivedStudentsModal');
        }
        function closeArchivedStudentsModal(){ closeModal('archivedStudentsModal'); }
        function renderArchivedStudents(){
            const el=document.getElementById('archivedStudentsList'); if(!el)return;
            const archived=appData.students.filter(s=>s.classId===appData.currentClassId && (s.enrollmentStatus==='Transferred Out'||s.enrollmentStatus==='Dropped')).sort((a,b)=>(a.lastName||'').localeCompare(b.lastName||''));
            if(!archived.length){el.innerHTML='<div class="p-8 text-center text-slate-400 text-sm"><i class="fa-solid fa-box-open text-3xl mb-2 opacity-50"></i><p>No archived students in this class.</p></div>';return;}
            el.innerHTML=archived.map(s=>{const initials=((s.firstName||'?')[0]||'')+((s.lastName||'?')[0]||'');const statusClass=s.enrollmentStatus==='Dropped'?'bg-rose-50 text-rose-700 border-rose-200':'bg-amber-50 text-amber-700 border-amber-200';return `<div class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-white"><div class="w-11 h-11 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center font-bold overflow-hidden flex-shrink-0">${s.photo?`<img src="${s.photo}" class="w-full h-full object-cover" alt="">`:initials.toUpperCase()}</div><div class="min-w-0 flex-1"><div class="font-semibold text-sm text-slate-800 truncate">${riEsc(s.lastName||'')}, ${riEsc(s.firstName||'')}</div><div class="text-[10px] text-slate-400">LRN: ${riEsc(s.studentNumber||'N/A')}</div><span class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusClass}">${riEsc(s.enrollmentStatus)}</span></div><button type="button" onclick="restoreArchivedStudent('${riEsc(s.id)}')" class="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"><i class="fa-solid fa-rotate-left mr-1"></i>Restore</button></div>`;}).join('');
        }
        function restoreArchivedStudent(studentId){
            const s=appData.students.find(x=>x.id===studentId); if(!s)return;
            s.enrollmentStatus='Regular'; s.restoredAt=Date.now(); saveToStorage(); renderArchivedStudents(); renderActiveTab(); showToast(`${s.lastName}, ${s.firstName} restored to the active masterlist.`);
        }

        // --- Student Management Functions ---
        function renderStudentRoster() {
            const container=document.getElementById('studentRosterCards'),emptyState=document.getElementById('studentTableEmpty'),query=(document.getElementById('studentSearchInput')?.value||'').toLowerCase();
            if(!container||!emptyState)return;
            const students=getStudentsForCurrentClass().filter(s=>(s.firstName||'').toLowerCase().includes(query)||(s.lastName||'').toLowerCase().includes(query)||(s.studentNumber&&String(s.studentNumber).toLowerCase().includes(query)));
            container.innerHTML='';
            if(!students.length){emptyState.classList.remove('hidden');return;}
            emptyState.classList.add('hidden');
            groupStudentsByGender(students).forEach(group=>{
                const section=document.createElement('div');
                section.innerHTML=`<div class="flex items-center gap-2 mb-3"><h3 class="text-xs font-black uppercase tracking-wider text-slate-500">${group.label}</h3><span class="text-[10px] text-slate-400">${group.students.length} learner${group.students.length===1?'':'s'}</span></div><div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3"></div>`;
                const grid=section.querySelector('div.grid');
                group.students.forEach(st=>{
                    const grades=calculateStudentFinalGrade(st.id),period=getActivePeriod(getCurrentClass()),attPct=calculateStudentAttendanceStats(st.id,period),overall=getStudentOverallStatus(st.id,grades.finalGrade,period);
                    const card=document.createElement('button'); card.type='button'; card.className='w-full text-left bg-white border border-slate-200 rounded-2xl p-4 hover:border-brand-400 hover:shadow-md transition focus:outline-none focus:ring-2 focus:ring-brand-200'; card.onclick=()=>openStudentActionModal(st.id);
                    const initials=((st.firstName||'?')[0]||'')+((st.lastName||'?')[0]||'');
                    card.innerHTML=`<div class="flex items-start gap-3"><div class="w-14 h-14 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-sm font-bold overflow-hidden border-2 border-slate-100 flex-shrink-0">${st.photo?`<img src="${st.photo}" class="w-full h-full object-cover" alt="">`:initials.toUpperCase()}</div><div class="min-w-0 flex-1"><div class="font-bold text-slate-800 truncate">${st.lastName}, ${st.firstName}</div><div class="text-[10px] text-slate-400 mt-0.5">LRN: ${st.studentNumber||'N/A'}</div><div class="text-[10px] text-slate-400">${st.gender||'Other / Unspecified'}</div></div><i class="fa-solid fa-chevron-right text-slate-300 mt-2"></i></div><div class="grid grid-cols-2 gap-2 mt-4"><div class="rounded-lg bg-slate-50 p-2"><div class="text-[9px] uppercase text-slate-400">Attendance</div><div class="text-sm font-bold text-slate-700">${attPct.toFixed(0)}%</div></div><div class="rounded-lg bg-slate-50 p-2"><div class="text-[9px] uppercase text-slate-400">Grade</div><div class="text-sm font-bold text-slate-700">${grades.finalGrade.toFixed(1)}%</div></div></div><div class="mt-3"><span class="inline-block px-2.5 py-1 rounded-full text-[10px] font-semibold ${overall.passing?'bg-emerald-50 text-emerald-700 border border-emerald-200':'bg-rose-50 text-rose-700 border border-rose-200'}">${overall.label}</span></div><div class="mt-3 text-[10px] font-semibold text-brand-600"><i class="fa-solid fa-hand-pointer mr-1"></i> Click profile for actions</div>`;
                    grid.appendChild(card);
                });
                container.appendChild(section);
            });
        }

        function openStudentActionModal(studentId){
            const s=appData.students.find(x=>x.id===studentId); if(!s)return;
            document.getElementById('studentActionName').textContent=`${s.lastName}, ${s.firstName}`;
            document.getElementById('studentActionMeta').textContent=`LRN: ${s.studentNumber||'N/A'} • ${s.gender||'Other / Unspecified'}`;
            document.getElementById('studentActionAvatar').innerHTML=s.photo?`<img src="${s.photo}" class="w-full h-full object-cover" alt="">`:(((s.firstName||'?')[0]||'')+((s.lastName||'?')[0]||'')).toUpperCase();
            document.getElementById('studentActionModal').dataset.studentId=studentId;
            openModal('studentActionModal');
        }
        function studentAction(action){
            const id=document.getElementById('studentActionModal')?.dataset.studentId; if(!id)return;
            closeModal('studentActionModal');
            if(action==='profile') viewStudentProfile(id);
            else if(action==='edit') editStudent(id);
            else if(action==='attendance') openStudentAttendanceEditor(id);
            else if(action==='incident') openAddIncidentModal(id);
            else if(action==='merit') openAddMeritModal(id);
            else if(action==='report') generateStudentSummary(id);
            else if(action==='letter') openLetterModal(id);
            else if(action==='delete') deleteStudent(id);
        }

        // --- Student Photo Handling (resized client-side to keep storage small) ---
        function handleStudentPhotoSelect(event) {
            const file = event.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = function(e) {
                const img = new Image();
                img.onload = function() {
                    const MAX_DIM = 700;
                    let w = img.width, h = img.height;
                    if (w > h && w > MAX_DIM) { h = h * (MAX_DIM / w); w = MAX_DIM; }
                    else if (h > MAX_DIM) { w = w * (MAX_DIM / h); h = MAX_DIM; }

                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                    const resizedDataUrl = canvas.toDataURL('image/jpeg', 0.8);

                    document.getElementById('newStudentPhoto').value = resizedDataUrl;
                    document.getElementById('studentPhotoPreview').src = resizedDataUrl;
                    document.getElementById('studentPhotoPreview').classList.remove('hidden');
                    document.getElementById('studentPhotoInitials').classList.add('hidden');
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        }

        function resetStudentPhotoFields() {
            document.getElementById('newStudentPhoto').value = '';
            document.getElementById('studentPhotoInput').value = '';
            document.getElementById('studentCameraInput').value = '';
            document.getElementById('studentPhotoPreview').classList.add('hidden');
            document.getElementById('studentPhotoInitials').classList.remove('hidden');
        }

        function clearStudentPhoto() {
            const hasPhoto = !!document.getElementById('newStudentPhoto').value;
            if (hasPhoto && !confirmDangerousDelete('Remove this student\'s photo?')) return;
            resetStudentPhotoFields();
        }

        function setStudentPhotoModalPreview(student) {
            const initials = ((student.firstName || '?')[0] || '') + ((student.lastName || '?')[0] || '');
            document.getElementById('studentPhotoInitials').textContent = initials.toUpperCase() || '--';
            if (student.photo) {
                document.getElementById('newStudentPhoto').value = student.photo;
                document.getElementById('studentPhotoPreview').src = student.photo;
                document.getElementById('studentPhotoPreview').classList.remove('hidden');
                document.getElementById('studentPhotoInitials').classList.add('hidden');
            } else {
                // Silently reset - this runs every time the modal opens for a student with no photo,
                // so it must never trigger the "remove photo?" confirmation (that's reserved for an
                // explicit click on the Remove Photo link, handled by clearStudentPhoto() above).
                resetStudentPhotoFields();
            }
        }

        function openAddStudentModal() {
            document.getElementById('editingStudentId').value = '';
            document.getElementById('newStudentNumber').value = '';
            document.getElementById('newStudentFirst').value = '';
            document.getElementById('newStudentLast').value = '';
            document.getElementById('newStudentGender').value = 'Male';
            document.getElementById('newStudentStatus').value = 'Regular';
            setStudentPhotoModalPreview({});
            document.getElementById('studentModalTitle').textContent = 'Enroll New Student';
            document.getElementById('studentModalSubmitBtn').textContent = 'Enroll Student';
            openModal('newStudentModal');
        }

        function editStudent(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;

            document.getElementById('editingStudentId').value = student.id;
            document.getElementById('newStudentNumber').value = student.studentNumber || '';
            document.getElementById('newStudentFirst').value = student.firstName || '';
            document.getElementById('newStudentLast').value = student.lastName || '';
            document.getElementById('newStudentGender').value = student.gender || 'Male';
            document.getElementById('newStudentStatus').value = student.enrollmentStatus || 'Regular';
            setStudentPhotoModalPreview(student);
            document.getElementById('studentModalTitle').textContent = 'Edit Student';
            document.getElementById('studentModalSubmitBtn').textContent = 'Save Changes';
            openModal('newStudentModal');
        }

        function handleCreateStudent(e) {
            e.preventDefault();
            const editingId = document.getElementById('editingStudentId').value;
            const studentNumber = document.getElementById('newStudentNumber').value.trim();
            const firstName = document.getElementById('newStudentFirst').value.trim();
            const lastName = document.getElementById('newStudentLast').value.trim();
            const gender = document.getElementById('newStudentGender').value;
            const enrollmentStatus = document.getElementById('newStudentStatus').value || 'Regular';
            const photo = document.getElementById('newStudentPhoto').value || null;

            if (editingId) {
                const student = appData.students.find(s => s.id === editingId);
                if (student) {
                    student.studentNumber = studentNumber;
                    student.firstName = firstName;
                    student.lastName = lastName;
                    student.gender = gender;
                    student.enrollmentStatus = enrollmentStatus;
                    student.photo = photo;
                }
                saveToStorage();
                closeModal('newStudentModal');
                updateHeaderUI();
                renderActiveTab();
                showToast('Student updated successfully!');
                return;
            }

            const newStudent = {
                id: 'std-' + Date.now(),
                classId: appData.currentClassId,
                studentNumber,
                firstName,
                lastName,
                gender,
                enrollmentStatus: 'Regular',
                photo
            };

            appData.students.push(newStudent);
            saveToStorage();

            closeModal('newStudentModal');
            document.getElementById('newStudentNumber').value = '';
            document.getElementById('newStudentFirst').value = '';
            document.getElementById('newStudentLast').value = '';
            resetStudentPhotoFields();

            updateHeaderUI();
            renderActiveTab();
            showToast('Student added successfully!');
        }

        function parseBatchStudentLine(rawLine) {
            let line = String(rawLine || '').trim().replace(/\s+/g, ' ');
            let lrn = '';

            // Accept numbers placed before the name, after the name, or separated by
            // common punctuation. This intentionally accepts short numbers too, since
            // the batch importer is also used with locally assigned student IDs.
            let m = line.match(/^\s*(\d+(?:[-]\d+)*)\s*(?:[.)\-:#]\s*)?(.+)$/);
            if (m && /[A-Za-z]/.test(m[2])) {
                lrn = m[1];
                line = m[2].trim();
            } else {
                m = line.match(/^(.+?)\s*(?:[\-:#,;()]+\s*)?(\d+(?:[-]\d+)*)\s*$/);
                if (m && /[A-Za-z]/.test(m[1])) {
                    lrn = m[2];
                    line = m[1].trim().replace(/[\-:#,;]+\s*$/, '').trim();
                } else {
                    // Fallback: remove the first standalone numeric token found anywhere.
                    // This handles formats such as "Dela Cruz, 123456789012, Juan".
                    const embedded = line.match(/(?:^|[\s,;:#()\-])(\d{1,20}(?:-\d{1,20})*)(?=$|[\s,;:#()\-])/);
                    if (embedded) {
                        lrn = embedded[1];
                        line = line.replace(embedded[0], ' ').replace(/\s+/g, ' ').trim();
                    }
                }
            }

            // Remove a leading list marker if present after LRN extraction.
            line = line.replace(/^\s*\d+[.)]\s+/, '').trim();

            let first = '', last = '';
            if (line.includes(',')) {
                const parts = line.split(',').map(v => v.trim()).filter(Boolean);
                last = parts.shift() || '';
                first = parts.join(' ');
            } else {
                const parts = line.split(/\s+/).filter(Boolean);
                first = parts[0] || '';
                last = parts.slice(1).join(' ') || 'Student';
            }

            return { first, last, lrn };
        }

        function handleBatchImportStudents() {
            const text = document.getElementById('batchStudentsText').value;

            // Split on blank lines into batches: the first batch (before the first blank line)
            // is enrolled as Male, everything entered after that blank line as Female.
            const batches = [[]];
            text.split(/\r?\n/).forEach(line => {
                if (line.trim() === '') {
                    if (batches[batches.length - 1].length > 0) batches.push([]);
                } else {
                    batches[batches.length - 1].push(line.trim());
                }
            });
            const maleLines = batches[0] || [];
            const femaleLines = batches.slice(1).flat();
            const entries = [
                ...maleLines.map(line => ({ line, gender: 'Male' })),
                ...femaleLines.map(line => ({ line, gender: 'Female' }))
            ];

            if (entries.length === 0) {
                showToast('Please enter student names', 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }

            let count = 0;
            let withLrn = 0;
            entries.forEach(({ line, gender }, index) => {
                const parsed = parseBatchStudentLine(line);
                if (!parsed.first) return;

                appData.students.push({
                    id: 'std-' + Date.now() + '-' + index,
                    classId: appData.currentClassId,
                    studentNumber: parsed.lrn || '',
                    firstName: parsed.first,
                    lastName: parsed.last,
                    gender,
                    enrollmentStatus: 'Regular'
                });
                if (parsed.lrn) withLrn++;
                count++;
            });

            saveToStorage();
            closeModal('batchStudentModal');
            document.getElementById('batchStudentsText').value = '';

            updateHeaderUI();
            renderActiveTab();
            showToast(`Batch imported ${count} students${withLrn ? ` (${withLrn} LRN${withLrn === 1 ? '' : 's'} captured)` : ''}!`);
        }

        function deleteStudent(studentId) {
            if (confirmDangerousDelete("Remove this student from the class? This permanently deletes their profile, scores, attendance history, incident reports, and merits.")) {
                appData.students = appData.students.filter(s => s.id !== studentId);
                (appData.groups || []).forEach(g => { g.studentIds = (g.studentIds || []).filter(id => id !== studentId); });
                saveToStorage();
                updateHeaderUI();
                renderActiveTab();
                showToast('Student removed');
            }
        }

        function renderAvatar(imgElId, initialsElId, student) {
            const imgEl = document.getElementById(imgElId);
            const initialsEl = document.getElementById(initialsElId);
            if (student.photo) {
                imgEl.src = student.photo;
                imgEl.classList.remove('hidden');
                initialsEl.classList.add('hidden');
            } else {
                imgEl.classList.add('hidden');
                initialsEl.classList.remove('hidden');
                const initials = ((student.firstName || '?')[0] || '') + ((student.lastName || '?')[0] || '');
                initialsEl.textContent = initials.toUpperCase() || '--';
            }
        }

        function viewStudentProfile(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;

            document.getElementById('profStudentName').textContent = `${student.lastName}, ${student.firstName}`;
            document.getElementById('profStudentName').dataset.studentId = studentId;
            document.getElementById('profStudentNumber').textContent = `LRN: ${student.studentNumber || 'N/A'}`;
            document.getElementById('profStudentMeta').textContent = `Gender: ${student.gender || 'N/A'}`;
            const guardianNameEl=document.getElementById('profGuardianName');
            const guardianPhoneEl=document.getElementById('profGuardianPhone');
            if(guardianNameEl) guardianNameEl.value=student.parentGuardianName || student.guardianName || '';
            if(guardianPhoneEl) guardianPhoneEl.value=student.parentGuardianPhone || student.guardianContact || '';
            const guardianStatus=document.getElementById('profGuardianSaveStatus'); if(guardianStatus) guardianStatus.textContent='Saved automatically';
            renderAvatar('profAvatarImg', 'profAvatarInitials', student);
            renderIncidentsInProfile(studentId);
            renderMeritsInProfile(studentId);

            const cls = getCurrentClass();
            const activePeriod = getActivePeriod(cls);
            const grades = calculateStudentFinalGrade(studentId, activePeriod);
            const attPct = calculateStudentAttendanceStats(studentId, activePeriod);

            document.getElementById('profFinalGrade').textContent = `${grades.finalGrade.toFixed(1)}%`;
            document.getElementById('profAttendanceRate').textContent = `${attPct.toFixed(0)}%`;
            document.getElementById('profPeriodNote').textContent = `Showing: ${PERIOD_LABELS[activePeriod]}`;

            const badge = document.getElementById('profStatusBadge');
            const status = getStudentOverallStatus(studentId, grades.finalGrade, activePeriod);
            if (status.passing) {
                badge.className = "inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800";
                badge.textContent = "Passing";
            } else {
                badge.className = "inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800";
                badge.textContent = status.label;
            }

            const absenceWarning = document.getElementById('profAbsenceWarning');
            const absencePct = getStudentAbsencePercent(studentId, activePeriod);
            if (absenceWarning) {
                const counts = getStudentAttendanceCounts(studentId, activePeriod);
                const limit = parseInt((cls.periodAbsenceLimits || {})[activePeriod], 10);
                const reachedLimit = status.reason === 'attendance';
                const depEdNotice = absencePct !== null && absencePct >= 20;
                if (reachedLimit || depEdNotice) {
                    absenceWarning.classList.remove('hidden');
                    const percentText = absencePct === null ? '' : ` (${absencePct.toFixed(1)}% of recorded attendance days)`;
                    absenceWarning.textContent = reachedLimit
                        ? `⚠ This student has ${counts.Absent} absence(s) in ${PERIOD_LABELS[activePeriod]}${percentText}, reaching the teacher-defined maximum of ${limit}. They are marked as failed for ${PERIOD_LABELS[activePeriod]} regardless of academic grade.`
                        : `ℹ DepEd reminder: this student has ${counts.Absent} absence(s) in ${PERIOD_LABELS[activePeriod]}${percentText}, meeting or exceeding the 20% guideline notice. This notice does not determine the student's failure status.`;
                } else {
                    absenceWarning.classList.add('hidden');
                }
            }

            const tbody = document.getElementById('profBreakdownTable');
            tbody.innerHTML = '';

            const assessments = getAssessmentsForCurrentClass().filter(a => (a.period || activePeriod) === activePeriod);
            assessments.forEach(a => {
                const val = appData.scores[`${studentId}_${a.id}`];
                const earned = val !== undefined && val !== '' ? parseFloat(val) : '-';
                const pct = earned !== '-' ? ((earned / a.maxScore) * 100).toFixed(1) + '%' : 'N/A';

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="py-2.5 px-3 text-slate-500">${PERIOD_LABELS[a.period] || PERIOD_LABELS[activePeriod]}</td>
                    <td class="py-2.5 px-3 font-semibold text-slate-600">${a.category}</td>
                    <td class="py-2.5 px-3 font-medium text-slate-800">${a.title}</td>
                    <td class="py-2.5 px-3 text-center">${earned} / ${a.maxScore}</td>
                    <td class="py-2.5 px-3 text-center font-semibold text-brand-600">${pct}</td>
                `;
                tbody.appendChild(tr);
            });

            if (assessments.length === 0) {
                tbody.innerHTML = `<tr><td colspan="5" class="py-4 px-3 text-center text-slate-400">No assessments recorded for this period yet.</td></tr>`;
            }

            openModal('studentProfileModal');
        }

        // --- Attendance Tracker Functions ---
        function loadAttendanceForDate() {
            const dateStr = document.getElementById('attendanceDate').value;
            const activePeriod = getActivePeriod(getCurrentClass());
            const activeRange = getAttendancePeriodRange(activePeriod, getCurrentClass());
            const outsidePeriod = activeRange && (dateStr < activeRange.start || dateStr > activeRange.end);
            const students = getStudentsForCurrentClass();
            const tbody = document.getElementById('attendanceTableBody');
            tbody.innerHTML = '';

            const banner = document.getElementById('attSuspensionBanner');
            const calendarInfoBanner = document.getElementById('attCalendarInfoBanner');
            const calendarInfoText = document.getElementById('attCalendarInfoText');
            const tableWrapper = document.getElementById('attTableWrapper');
            const actionButtons = document.getElementById('attActionButtons');
            const suspension = getSuspensionForDate(dateStr, appData.currentClassId);
            const dayEvents = appData.calendarEvents.filter(ev => ev.date === dateStr && ev.type !== 'Holiday');

            if (calendarInfoBanner) {
                if (dayEvents.length) {
                    calendarInfoText.textContent = dayEvents.map(ev => `${ev.type || 'Event'}: ${ev.title}`).join(' • ');
                    calendarInfoBanner.classList.remove('hidden');
                } else {
                    calendarInfoBanner.classList.add('hidden');
                }
            }

            if (suspension) {
                banner.classList.remove('hidden');
                document.getElementById('attSuspensionReason').textContent =
                    `${suspension.label || 'Holiday / Class Suspension'} — this date will not count toward attendance or absence totals.`;
                tableWrapper.classList.add('hidden');
                actionButtons.classList.add('opacity-40', 'pointer-events-none');
                return;
            } else {
                banner.classList.add('hidden');
                tableWrapper.classList.remove('hidden');
                actionButtons.classList.remove('opacity-40', 'pointer-events-none');
            }

            const dateRecord = appData.attendance[dateStr] || {};
            const groups = groupStudentsByGender(students);

            const periodBanner = document.getElementById('attPeriodRangeBanner');
            if (periodBanner) {
                periodBanner.classList.toggle('hidden', !outsidePeriod);
                if (outsidePeriod) {
                    periodBanner.textContent = `${PERIOD_LABELS[activePeriod]} is set from ${activeRange.start} to ${activeRange.end}. This date is outside the selected period and will not be included in its attendance report.`;
                }
            }

            groups.forEach(group => {
                const groupRow = document.createElement('tr');
                groupRow.innerHTML = `
                    <td colspan="4" class="py-2 px-4 bg-slate-100 text-xs font-bold text-slate-600 uppercase tracking-wider border-y border-slate-200">
                        ${group.label} <span class="font-normal text-slate-400">(${group.students.length})</span>
                    </td>
                `;
                tbody.appendChild(groupRow);

                group.students.forEach(s => {
                const currentStatus = getRecordedAttendanceStatus(dateStr, s.id) || 'Present';
                const attPct = calculateStudentAttendanceStats(s.id);

                const tr = document.createElement('tr');
                tr.className = "hover:bg-slate-50 border-b border-slate-100";
                tr.dataset.studentRow = s.id;
                tr.innerHTML = `
                    <td class="py-3 px-4 font-semibold text-slate-800">
                        <div class="flex items-center gap-3">
                            <button type="button" onclick="openStudentPhotoEditor('${s.id}')" title="View or change ${s.lastName}, ${s.firstName} photo" class="w-12 h-12 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-xs font-bold overflow-hidden flex-shrink-0 border-2 border-slate-100 hover:ring-2 hover:ring-brand-300 transition cursor-zoom-in">
                                ${s.photo ? `<img src="${s.photo}" class="w-full h-full object-cover" alt="">` : `${((s.firstName||'?')[0]||'')}${((s.lastName||'?')[0]||'')}`.toUpperCase()}
                            </button>
                            <span class="gb-student-name">${s.lastName}, ${s.firstName}</span>
                        </div>
                    </td>
                    <td class="py-3 px-4 text-center">
                        <div class="inline-flex rounded-lg bg-slate-100 p-0.5" data-student="${s.id}">
                            <button type="button" onclick="setIndividualAttendance('${s.id}', 'Present')" class="att-btn-${s.id} px-2.5 py-1 text-xs font-semibold rounded-md ${currentStatus === 'Present' ? 'bg-emerald-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">Present</button>
                            <button type="button" onclick="setIndividualAttendance('${s.id}', 'Late')" class="att-btn-${s.id} px-2.5 py-1 text-xs font-semibold rounded-md ${currentStatus === 'Late' ? 'bg-amber-500 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">Late</button>
                            <button type="button" onclick="setIndividualAttendance('${s.id}', 'Absent')" class="att-btn-${s.id} px-2.5 py-1 text-xs font-semibold rounded-md ${currentStatus === 'Absent' ? 'bg-rose-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">Absent</button>
                            <button type="button" onclick="setIndividualAttendance('${s.id}', 'Excused')" class="att-btn-${s.id} px-2.5 py-1 text-xs font-semibold rounded-md ${currentStatus === 'Excused' ? 'bg-blue-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">Excused</button>
                        </div>
                    </td>
                    <td class="py-3 px-4">
                        <input type="text" placeholder="Add remark..." value="${dateRecord[s.id + '_note'] || ''}" id="att-note-${s.id}" onchange="saveAttendanceNote('${s.id}', this.value)" class="w-full text-xs px-2.5 py-1 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:border-brand-500">
                    </td>
                    <td class="py-3 px-4 text-center font-bold text-slate-700">${attPct.toFixed(0)}%</td>
                `;
                tbody.appendChild(tr);
                });
            });
        }

        function updateAttendanceDatePickerForActivePeriod() {
            const input = document.getElementById('attendanceDate');
            const cls = getCurrentClass();
            if (!input || !cls) return;
            const range = getAttendancePeriodRange(getActivePeriod(cls), cls);
            if (range) {
                input.min = range.start;
                input.max = range.end;
            } else {
                input.removeAttribute('min');
                input.removeAttribute('max');
            }
        }

        function setAttendanceToday() {
            const input = document.getElementById('attendanceDate');
            const cls = getCurrentClass();
            const range = getAttendancePeriodRange(getActivePeriod(cls), cls);
            const today = formatDateLocal(new Date());
            input.value = range ? (today < range.start ? range.start : today > range.end ? range.end : today) : today;
            updateAttendanceDatePickerForActivePeriod();
            loadAttendanceForDate();
        }

        function setIndividualAttendance(studentId, status) {
            const dateStr = document.getElementById('attendanceDate').value;
            const activePeriod = getActivePeriod(getCurrentClass());
            if (!isAttendanceDateInPeriod(dateStr, activePeriod, getCurrentClass())) {
                showToast(`${PERIOD_LABELS[activePeriod]} date range does not include ${dateStr}.`, 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }
            if (isDateSuspendedForClass(dateStr, appData.currentClassId)) return;
            if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};
            appData.attendance[dateStr][studentId] = status;
            appData.attendance[dateStr]._period = getActivePeriod(getCurrentClass());
            saveToStorage();
            loadAttendanceForDate();
            if (summaryCalStudentId === studentId && !document.getElementById('studentSummaryModal')?.classList.contains('hidden')) {
                const keepMonth = new Date(summaryCalViewDate.getTime());
                generateStudentSummary(studentId);
                summaryCalViewDate = keepMonth;
                renderSummaryMiniCalendar();
            }
        }

        function markAllAttendance(status) {
            const dateStr = document.getElementById('attendanceDate').value;
            const activePeriod = getActivePeriod(getCurrentClass());
            if (!isAttendanceDateInPeriod(dateStr, activePeriod, getCurrentClass())) {
                showToast(`${PERIOD_LABELS[activePeriod]} date range does not include ${dateStr}.`, 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }
            if (isDateSuspendedForClass(dateStr, appData.currentClassId)) return;
            if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};
            
            const students = getStudentsForCurrentClass();
            students.forEach(s => {
                appData.attendance[dateStr][s.id] = status;
            });
            appData.attendance[dateStr]._period = getActivePeriod(getCurrentClass());
            saveToStorage();
            loadAttendanceForDate();
            if (summaryCalStudentId && !document.getElementById('studentSummaryModal')?.classList.contains('hidden')) {
                const keepMonth = new Date(summaryCalViewDate.getTime());
                generateStudentSummary(summaryCalStudentId);
                summaryCalViewDate = keepMonth;
                renderSummaryMiniCalendar();
            }
            showToast(`Marked all students as ${status}`);
        }

        function saveAttendanceNote(studentId, value) {
            const dateStr = document.getElementById('attendanceDate').value;
            if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};
            appData.attendance[dateStr][studentId + '_note'] = value.trim();
            saveToStorage();
        }

        function saveAttendanceRecord() {
            const dateStr = document.getElementById('attendanceDate').value;
            const activePeriod = getActivePeriod(getCurrentClass());
            if (!isAttendanceDateInPeriod(dateStr, activePeriod, getCurrentClass())) {
                showToast(`${PERIOD_LABELS[activePeriod]} date range does not include ${dateStr}.`, 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }
            if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};

            const students = getStudentsForCurrentClass();
            students.forEach(s => {
                const noteInput = document.getElementById(`att-note-${s.id}`);
                if (noteInput) {
                    appData.attendance[dateStr][s.id + '_note'] = noteInput.value.trim();
                }

                // The Attendance Tracker treats an unselected learner as Present.
                // Persist that default when the teacher saves the day's attendance so
                // the record is explicit and can be reproduced consistently in reports.
                const currentStatus = appData.attendance[dateStr][s.id];
                if (!['Present', 'Late', 'Absent', 'Excused'].includes(currentStatus)) {
                    appData.attendance[dateStr][s.id] = 'Present';
                }
            });
            appData.attendance[dateStr]._period = getActivePeriod(getCurrentClass());

            saveToStorage();
            showToast('Attendance saved successfully!');
        }

        // --- Gradebook & Assessment Functions ---
        function filterGradebookCategory(cat) {
            collectAndSaveGradebookScores(true);
            activeCategoryFilter = cat;
            document.querySelectorAll('.gb-cat-btn').forEach(btn => {
                btn.className = 'gb-cat-btn px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-600 hover:text-slate-900';
            });
            const activeBtn = document.getElementById(`gb-cat-${cat}`);
            if (activeBtn) activeBtn.className = 'gb-cat-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-slate-800 shadow-sm';

            renderGradebook();
        }

        function renderGradebookPeriodSwitcher() {
            const cls = getCurrentClass();
            const periods = getPeriodsForClass(cls);
            const active = getActivePeriod(cls);
            const container = document.getElementById('gradebookPeriodSwitcher');
            if (!container) return;

            let html = periods.map(p => `
                <button onclick="setActivePeriod('${p}')" class="px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition ${p === active ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
                    ${PERIOD_LABELS[p]}
                </button>
            `).join('');

            container.innerHTML = html;
        }

        function renderTransmutationTable() {
            const tbody = document.getElementById('transmutationTableBody');
            const emptyState = document.getElementById('transmutationTableEmpty');
            if (!tbody) return;
            const cls = getCurrentClass();
            if (!cls) return;
            if (!Array.isArray(cls.transmutationTable) || cls.transmutationTable.length === 0) {
                cls.transmutationTable = createDefaultTransmutationTable();
            }
            const rows = cls.transmutationTable;

            if (rows.length === 0) {
                tbody.innerHTML = '';
                emptyState.classList.remove('hidden');
                return;
            }
            emptyState.classList.add('hidden');

            tbody.innerHTML = rows.map((row, index) => `
                <tr class="hover:bg-slate-50 transition border-b border-slate-100">
                    <td class="py-3 px-4 font-mono text-xs text-slate-600">${row.min}</td>
                    <td class="py-3 px-4 font-mono text-xs text-slate-600">${row.max}</td>
                    <td class="py-3 px-4 text-center font-bold text-brand-700">${row.final}</td>
                    <td class="py-3 px-4 text-right whitespace-nowrap">
                        <div class="inline-flex items-center gap-2">
                            <button onclick="editTransmutationRowAt(${index})" class="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg" title="Edit Row">
                                <i class="fa-solid fa-pen"></i>
                            </button>
                            <button onclick="deleteTransmutationRowAt(${index})" class="w-9 h-9 inline-flex items-center justify-center text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg" title="Remove Row">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `).join('');
        }

        function openAddTransmutationRowModal() {
            document.getElementById('editingTransmutationRowIndex').value = '';
            document.getElementById('transRowMin').value = '';
            document.getElementById('transRowMax').value = '';
            document.getElementById('transRowFinal').value = '';
            document.getElementById('transmutationRowModalTitle').textContent = 'Add Transmutation Row';
            document.getElementById('transmutationRowModalSubmitBtn').textContent = 'Add Row';
            openModal('transmutationRowModal');
        }

        function editTransmutationRowAt(index) {
            const cls = getCurrentClass();
            const row = cls?.transmutationTable?.[index];
            if (!row) return;
            document.getElementById('editingTransmutationRowIndex').value = index;
            document.getElementById('transRowMin').value = row.min;
            document.getElementById('transRowMax').value = row.max;
            document.getElementById('transRowFinal').value = row.final;
            document.getElementById('transmutationRowModalTitle').textContent = 'Edit Transmutation Row';
            document.getElementById('transmutationRowModalSubmitBtn').textContent = 'Save Changes';
            openModal('transmutationRowModal');
        }

        function saveTransmutationRowModal(e) {
            e.preventDefault();
            const cls = getCurrentClass();
            if (!cls) return;
            if (!Array.isArray(cls.transmutationTable)) cls.transmutationTable = [];

            const editingIndex = document.getElementById('editingTransmutationRowIndex').value;
            const min = Number(document.getElementById('transRowMin').value);
            const max = Number(document.getElementById('transRowMax').value);
            const final = Number(document.getElementById('transRowFinal').value);

            const valid = Number.isFinite(min) && Number.isFinite(max) && Number.isFinite(final) &&
                min >= 0 && max <= 100 && min <= max && final >= 0 && final <= 100;
            if (!valid) {
                showToast('Check the Min, Max, and Final Grade values before saving.', 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }

            const newRow = { min, max, final };
            if (editingIndex !== '') {
                cls.transmutationTable[Number(editingIndex)] = newRow;
            } else {
                cls.transmutationTable.push(newRow);
            }
            cls.transmutationTable.sort((a, b) => b.min - a.min);

            saveToStorage();
            closeModal('transmutationRowModal');
            renderTransmutationTable();
            showToast(editingIndex !== '' ? 'Transmutation row updated!' : 'Transmutation row added!');
        }

        function deleteTransmutationRowAt(index) {
            const cls = getCurrentClass();
            const row = cls?.transmutationTable?.[index];
            if (!row) return;
            if (!confirmDangerousDelete(`Delete the row for weighted grades ${row.min}\u2013${row.max} (final grade ${row.final})?`)) return;
            cls.transmutationTable.splice(index, 1);
            saveToStorage();
            renderTransmutationTable();
            showToast('Transmutation row removed.');
        }

        function resetTransmutationTable() {
            if (!confirmDangerousDelete('Reset to the default transmutation table? Any custom rows you added or changed will be lost.')) return;
            const cls = getCurrentClass();
            if (!cls) return;
            cls.transmutationTable = createDefaultTransmutationTable();
            saveToStorage();
            renderTransmutationTable();
            showToast('Transmutation table reset to default.');
        }

        function setGradebookViewMode(mode) {
            collectAndSaveGradebookScores(true);
            gradebookViewMode = mode;
            document.querySelectorAll('.gb-view-btn').forEach(btn => {
                btn.className = 'gb-view-btn px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-600 hover:text-slate-900 flex items-center gap-1.5';
            });
            const activeBtn = document.getElementById(`gb-view-${mode}`);
            if (activeBtn) activeBtn.className = 'gb-view-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-slate-800 shadow-sm flex items-center gap-1.5';

            document.getElementById('gbClassViewContainer').classList.toggle('hidden', mode !== 'class');
            document.getElementById('gbIndividualViewContainer').classList.toggle('hidden', mode !== 'individual');
            document.getElementById('gbIndividualStudentSwitcher').classList.toggle('hidden', mode !== 'individual');

            renderGradebook();
        }

        function gbIndividualSelectStudent(studentId) {
            collectAndSaveGradebookScores(true);
            individualViewStudentId = studentId;
            gradebookSelectedStudentId = String(studentId);
            renderGradebook();
        }

        function gbIndividualStepStudent(direction) {
            collectAndSaveGradebookScores(true);
            const students = getOrderedStudentsForCurrentClass();
            if (students.length === 0) return;
            const currentIndex = students.findIndex(s => s.id === individualViewStudentId);
            let nextIndex = (currentIndex === -1 ? 0 : currentIndex + direction);
            if (nextIndex < 0) nextIndex = students.length - 1;
            if (nextIndex >= students.length) nextIndex = 0;
            individualViewStudentId = students[nextIndex].id;
            renderGradebook();
        }

        // Spreadsheet-style arrow-key/Enter navigation between grade cells - works for both the Class
        // View matrix (moves within the same assessment column or same student row) and the Individual
        // View table (a single score column, so up/down just moves to the next assessment row).
        function handleGradeInputKeydown(e) {
            const key = e.key;
            if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(key)) return;
            const cell = e.target.closest('td');
            const row = e.target.closest('tr');
            if (!cell || !row) return;
            e.preventDefault();
            const cellIndex = Array.prototype.indexOf.call(row.children, cell);

            function focusInputInRow(targetRow) {
                if (!targetRow) return false;
                const targetCell = targetRow.children[cellIndex];
                if (!targetCell) return false;
                const input = targetCell.querySelector('.grade-input');
                if (input) { input.focus(); input.select(); return true; }
                return false;
            }

            if (key === 'ArrowDown' || key === 'Enter') {
                let next = row.nextElementSibling;
                while (next && !focusInputInRow(next)) next = next.nextElementSibling;
            } else if (key === 'ArrowUp') {
                let prev = row.previousElementSibling;
                while (prev && !focusInputInRow(prev)) prev = prev.previousElementSibling;
            } else if (key === 'ArrowRight') {
                const inputs = Array.from(row.querySelectorAll('.grade-input'));
                const idx = inputs.indexOf(e.target);
                if (idx > -1 && idx < inputs.length - 1) { inputs[idx + 1].focus(); inputs[idx + 1].select(); }
            } else if (key === 'ArrowLeft') {
                const inputs = Array.from(row.querySelectorAll('.grade-input'));
                const idx = inputs.indexOf(e.target);
                if (idx > 0) { inputs[idx - 1].focus(); inputs[idx - 1].select(); }
            }
        }


        function selectGradebookStudentRow(studentId) {
            gradebookSelectedStudentId = String(studentId);
            updateGradebookStudentHighlight();
        }

        function selectGradebookStudent(input) {
            if (!input || !input.dataset || !input.dataset.student) return;
            selectGradebookStudentRow(input.dataset.student);
        }

        function markGradebookStudentData(input) {
            selectGradebookStudent(input);
            const row = input && input.closest ? input.closest('tr[data-student-row]') : null;
            if (!row) return;
            const hasCurrentEntry = Array.from(row.querySelectorAll('.grade-input'))
                .some(field => String(field.value || '').trim() !== '');
            if (hasCurrentEntry || studentHasAnyGradeData(input.dataset.student)) {
                row.classList.add('gb-student-row-has-data');
            } else {
                row.classList.remove('gb-student-row-has-data');
            }
        }

        function updateGradebookStudentHighlight() {
            document.querySelectorAll('#gradebookTableBody tr[data-student-row]').forEach(row => {
                row.classList.toggle('gb-student-row-selected',
                    String(row.dataset.studentRow) === String(gradebookSelectedStudentId));
            });
        }

        function studentHasAnyGradeData(studentId) {
            return getAssessmentsForCurrentClass().some(a => {
                const value = appData.scores[`${studentId}_${a.id}`];
                return value !== undefined && value !== null && value !== '';
            });
        }

        function renderGradebook() {
            renderGradebookPeriodSwitcher();
            if (gradebookViewMode === 'individual') {
                renderIndividualGradebookView();
            } else {
                renderClassGradebookView();
            }
            renderEClassADMLog();
        }

        // Live reflection of ADM activities explicitly included in the E-Class Record.
        // These are kept separate from numeric assessments so ADM statuses never change grades.
        function renderEClassADMLog() {
            const body = document.getElementById('eclassAdmLogBody');
            const countEl = document.getElementById('eclassAdmLogCount');
            if (!body) return;

            const classId = appData.currentClassId;
            const activities = (appData.asyncActivities || [])
                .filter(a => a.includeInEClass === true && (a.classId === classId || a.classId === 'all'))
                .sort((a,b) => (a.dateAssigned || '').localeCompare(b.dateAssigned || '') || (a.title || '').localeCompare(b.title || ''));

            if (countEl) countEl.textContent = `${activities.length} included activit${activities.length === 1 ? 'y' : 'ies'}`;
            if (!activities.length) {
                body.innerHTML = '<div class="p-6 text-center text-sm text-slate-400">No ADM activities are currently marked for inclusion in the E-Class Record.</div>';
                return;
            }

            const groups = groupStudentsByGender(getStudentsForCurrentClass());
            const statusBadge = status => {
                const value = status || 'Not Started';
                const badge = value === 'Submitted' ? 'bg-emerald-100 text-emerald-700' : value === 'Late Submission' ? 'bg-amber-100 text-amber-700' : value === 'Not Submitted' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600';
                return `<span class="inline-flex px-2 py-0.5 rounded-full ${badge} text-[10px] font-semibold whitespace-nowrap">${riEsc(value)}</span>`;
            };

            let html = '<table class="w-full text-xs border-collapse min-w-[900px]"><thead><tr class="bg-slate-50 border-b border-slate-200"><th class="text-left p-3 sticky left-0 bg-slate-50 z-10">Learner</th>';
            activities.forEach(a => {
                html += `<th class="text-center p-3 border-l border-slate-200 min-w-[150px]"><div class="font-bold text-slate-700">${riEsc(a.title)}</div><div class="text-[10px] text-slate-400 font-normal mt-0.5">${riEsc(a.dateAssigned || '—')}${a.dueDate ? ` · Due ${riEsc(a.dueDate)}` : ''}</div></th>`;
            });
            html += '</tr></thead><tbody>';

            groups.forEach(group => {
                html += `<tr><td colspan="${activities.length + 1}" class="p-2.5 bg-slate-100 text-[11px] font-bold text-slate-600 uppercase tracking-wider border-y border-slate-200">${riEsc(group.label)} <span class="font-normal text-slate-400">(${group.students.length})</span></td></tr>`;
                group.students.forEach(student => {
                    html += `<tr class="border-b border-slate-100 hover:bg-slate-50/70"><td class="p-3 font-semibold text-slate-800 sticky left-0 bg-white z-10">${riEsc(student.lastName + ', ' + student.firstName)}</td>`;
                    activities.forEach(a => {
                        asyncEnsureRecords(a);
                        const record = a.records.find(r => r.studentId === student.id);
                        html += `<td class="p-3 text-center border-l border-slate-100">${statusBadge(record?.status)}${record?.submittedDate ? `<div class="text-[10px] text-slate-400 mt-1">${riEsc(record.submittedDate)}</div>` : ''}</td>`;
                    });
                    html += '</tr>';
                });
            });

            html += '</tbody></table>';
            body.innerHTML = html;
        }

        function renderIndividualGradebookView() {
            const cls = getCurrentClass();
            const activePeriod = getActivePeriod(cls);
            const students = getOrderedStudentsForCurrentClass();
            let assessments = getAssessmentsForCurrentClass().filter(a => (a.period || activePeriod) === activePeriod);
            if (activeCategoryFilter !== 'all') {
                assessments = assessments.filter(a => a.category === activeCategoryFilter);
            }
            assessments = sortAssessmentsByCategory(assessments);

            const select = document.getElementById('gbIndividualStudentSelect');
            if (students.length === 0) {
                select.innerHTML = '<option>No students in this class yet</option>';
                document.getElementById('gbIndividualSummary').innerHTML = '<p class="text-sm text-slate-400">Add students to this class first.</p>';
                document.getElementById('gbIndividualScoresList').innerHTML = '';
                return;
            }

            if (!individualViewStudentId || !students.some(s => s.id === individualViewStudentId)) {
                individualViewStudentId = students[0].id;
            }
            select.innerHTML = students.map(s => `<option value="${s.id}" ${s.id === individualViewStudentId ? 'selected' : ''}>${s.lastName}, ${s.firstName}</option>`).join('');

            const student = students.find(s => s.id === individualViewStudentId);
            const grades = calculateStudentFinalGrade(student.id);

            document.getElementById('gbIndividualSummary').classList.add('gb-student-selected-summary');
            gradebookSelectedStudentId = String(student.id);
            document.getElementById('gbIndividualSummary').innerHTML = `
                <div class="w-14 h-14 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-base font-bold overflow-hidden flex-shrink-0">
                    ${student.photo ? `<img src="${student.photo}" class="w-full h-full object-cover" alt="">` : `${((student.firstName||'?')[0]||'')}${((student.lastName||'?')[0]||'')}`.toUpperCase()}
                </div>
                <div class="flex-1 min-w-0">
                    <p class="font-bold text-slate-800 truncate">${student.lastName}, ${student.firstName}</p>
                    <p class="text-xs text-slate-500">${student.studentNumber || ''}</p>
                </div>
                <div class="text-right flex-shrink-0">
                    <p class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Weighted Grade</p>
                    <p class="text-xl font-bold ${grades.weightedGrade >= 75 ? 'text-slate-800' : 'text-rose-600'}">${grades.weightedGrade.toFixed(1)}%</p>
                </div>
            `;

            const listEl = document.getElementById('gbIndividualScoresList');
            if (assessments.length === 0) {
                listEl.innerHTML = '<tr><td colspan="6" class="text-sm text-slate-400 text-center py-6">No assessments in this filter yet.</td></tr>';
                return;
            }

            const catLabels = { Quiz: 'Written Works', Performance: 'Performance Tasks', Exam: 'Examinations' };
            listEl.innerHTML = assessments.map((a, idx) => {
                const scoreKey = `${student.id}_${a.id}`;
                const scoreVal = appData.scores[scoreKey] !== undefined && appData.scores[scoreKey] !== null && appData.scores[scoreKey] !== '' ? appData.scores[scoreKey] : '';
                const noteVal = appData.scoreNotes?.[scoreKey] || '';
                const safeNote = String(noteVal).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
                return `
                    <tr class="border-t border-slate-100 hover:bg-slate-50/60 transition">
                        <td class="py-2 px-3 text-xs text-slate-400">${idx + 1}</td>
                        <td class="py-2 px-3 text-sm font-semibold text-slate-800">${a.title}</td>
                        <td class="py-2 px-3 text-xs"><span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${catLabels[a.category] || a.category}</span></td>
                        <td class="py-2 px-3 text-center text-xs text-slate-500">${a.maxScore}</td>
                        <td class="py-2 px-3 text-center">
                            <input type="number" step="0.1" min="0" max="${a.maxScore}"
                                value="${scoreVal}"
                                data-student="${student.id}"
                                data-assess="${a.id}"
                                placeholder="--"
                                onfocus="selectGradebookStudent(this)"
                                onclick="selectGradebookStudent(this)"
                                oninput="markGradebookStudentData(this)"
                                onkeydown="handleGradeInputKeydown(event)"
                                class="grade-input w-20 px-2 py-1.5 text-center font-mono text-sm rounded-lg border border-slate-300 focus:outline-none focus:border-brand-500 transition">
                        </td>
                        <td class="py-2 px-3 min-w-[240px]">
                            <textarea rows="2" data-student="${student.id}" data-assess="${a.id}" class="grade-note-input w-full min-w-[220px] px-2 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-brand-500 resize-y" placeholder="Add a note about this score or grade..." oninput="queueGradeNoteSave(this)">${safeNote}</textarea>
                        </td>
                    </tr>
                `;
            }).join('');
        }

        function gradeNoteKey(studentId, assessmentId) { return `${studentId}_${assessmentId}`; }
        function queueGradeNoteSave(input) {
            clearTimeout(gradeNoteSaveTimer);
            gradeNoteSaveTimer = setTimeout(() => {
                const key = gradeNoteKey(input.dataset.student, input.dataset.assess);
                const value = String(input.value || '').trim();
                if (value) appData.scoreNotes[key] = value;
                else delete appData.scoreNotes[key];
                saveToStorage();
            }, 450);
        }

        function renderClassGradebookView() {
            const cls = getCurrentClass();
            const activePeriod = getActivePeriod(cls);
            const students = getOrderedStudentsForCurrentClass();
            let assessments = getAssessmentsForCurrentClass().filter(a => (a.period || activePeriod) === activePeriod);

            if (activeCategoryFilter !== 'all') {
                assessments = assessments.filter(a => a.category === activeCategoryFilter);
            }
            assessments = sortAssessmentsByCategory(assessments);

            const headerRow = document.getElementById('gradebookHeaderRow');
            const tbody = document.getElementById('gradebookTableBody');

            headerRow.innerHTML = `<th class="py-3 px-4 bg-slate-100 sticky left-0 z-20 w-56 shadow-r">Student Name</th>`;

            assessments.forEach(a => {
                const th = document.createElement('th');
                th.className = "py-3 px-3 text-center min-w-[120px] font-semibold text-slate-700 bg-slate-100 border-l border-slate-200";
                th.innerHTML = `
                    <div class="flex items-center justify-between gap-1 mb-0.5">
                        <span class="text-xs font-bold text-slate-900 truncate" title="${a.title}">${a.title}</span>
                        <span class="flex items-center gap-1.5 flex-shrink-0">
                            <button onclick="editAssessment('${a.id}')" class="text-slate-400 hover:text-brand-600 text-[10px]"><i class="fa-solid fa-pen"></i></button>
                            <button onclick="deleteAssessment('${a.id}')" class="text-slate-400 hover:text-rose-600 text-[10px]"><i class="fa-solid fa-trash"></i></button>
                        </span>
                    </div>
                    <div class="text-[10px] text-slate-500 font-normal">
                        <span class="px-1.5 py-0.5 rounded bg-slate-200">${a.category}</span>
                        <span class="ml-1">Max: ${a.maxScore}</span>
                    </div>
                `;
                headerRow.appendChild(th);
            });

            headerRow.innerHTML += `<th class="py-3 px-4 text-center bg-slate-200 font-bold w-28 border-l border-slate-300">Weighted Grade</th>`;

            tbody.innerHTML = '';

            const groups = groupStudentsByGender(students);
            const totalCols = assessments.length + 2;

            groups.forEach(group => {
                const groupRow = document.createElement('tr');
                groupRow.innerHTML = `
                    <td colspan="${totalCols}" class="py-2 px-4 bg-slate-100 text-xs font-bold text-slate-600 uppercase tracking-wider border-y border-slate-200 sticky left-0 z-10">
                        ${group.label} <span class="font-normal text-slate-400">(${group.students.length})</span>
                    </td>
                `;
                tbody.appendChild(groupRow);

                group.students.forEach(s => {
                const grades = calculateStudentFinalGrade(s.id);
                const tr = document.createElement('tr');
                const hasGradeData = studentHasAnyGradeData(s.id);
                const isSelectedStudent = String(gradebookSelectedStudentId) === String(s.id);
                tr.dataset.studentRow = String(s.id);
                tr.className = "gb-student-row hover:bg-slate-50/80 transition border-b border-slate-100"
                    + (hasGradeData ? " gb-student-row-has-data" : "")
                    + (isSelectedStudent ? " gb-student-row-selected" : "");
                tr.addEventListener('click', () => selectGradebookStudentRow(s.id));

                let rowHtml = `
                    <td class="py-2.5 px-4 font-semibold text-slate-800 bg-white sticky left-0 z-10 border-r border-slate-200 shadow-sm">
                        <div class="flex items-center gap-2.5">
                            <div class="w-7 h-7 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center text-[9px] font-bold overflow-hidden flex-shrink-0">
                                ${s.photo ? `<img src="${s.photo}" class="w-full h-full object-cover" alt="">` : `${((s.firstName||'?')[0]||'')}${((s.lastName||'?')[0]||'')}`.toUpperCase()}
                            </div>
                            <span>${s.lastName}, ${s.firstName}</span>
                        </div>
                    </td>
                `;

                assessments.forEach(a => {
                    const scoreKey = `${s.id}_${a.id}`;
                    const scoreVal = appData.scores[scoreKey] !== undefined && appData.scores[scoreKey] !== null && appData.scores[scoreKey] !== '' ? appData.scores[scoreKey] : '';

                    rowHtml += `
                        <td class="py-2 px-2 text-center border-r border-slate-100">
                            <input type="number" step="0.1" min="0" max="${a.maxScore}" 
                                value="${scoreVal}" 
                                data-student="${s.id}" 
                                data-assess="${a.id}"
                                placeholder="--"
                                onfocus="selectGradebookStudent(this)"
                                onclick="selectGradebookStudent(this)"
                                oninput="markGradebookStudentData(this)"
                                onkeydown="handleGradeInputKeydown(event)"
                                class="grade-input w-20 px-2 py-1 text-center font-mono text-xs rounded border border-slate-200 focus:outline-none focus:border-brand-500 transition">
                        </td>
                    `;
                });

                rowHtml += `
                    <td class="py-2.5 px-4 text-center font-bold ${grades.weightedGrade >= 75 ? 'text-slate-800 bg-slate-50' : 'text-rose-600 bg-rose-50/50'}">
                        ${grades.weightedGrade.toFixed(1)}%
                    </td>
                `;

                tr.innerHTML = rowHtml;
                tbody.appendChild(tr);
                });
            });
        }

        function populateAssessPeriodSelect(selectedValue) {
            const cls = getCurrentClass();
            const periods = getPeriodsForClass(cls);
            const select = document.getElementById('newAssessPeriod');
            select.innerHTML = periods.map(p => `<option value="${p}">${PERIOD_LABELS[p]}</option>`).join('');
            select.value = selectedValue && periods.includes(selectedValue) ? selectedValue : getActivePeriod(cls);
        }

        function openAddAssessmentModal() {
            document.getElementById('editingAssessmentId').value = '';
            document.getElementById('newAssessTitle').value = '';
            document.getElementById('newAssessCategory').value = 'Quiz';
            document.getElementById('newAssessMaxScore').value = 20;
            document.getElementById('newAssessDate').value = '';
            populateAssessPeriodSelect();
            document.getElementById('assessmentModalTitle').textContent = 'Add New Assessment / Test';
            document.getElementById('assessmentModalSubmitBtn').textContent = 'Save Assessment';
            document.getElementById('newAssessApplyScope').value = 'this';
            document.getElementById('assessApplyScopeWrap').classList.remove('hidden');
            openModal('newAssessmentModal');
        }

        function editAssessment(assessId) {
            const assessment = appData.assessments.find(a => a.id === assessId);
            if (!assessment) return;

            document.getElementById('editingAssessmentId').value = assessment.id;
            document.getElementById('newAssessTitle').value = assessment.title || '';
            document.getElementById('newAssessCategory').value = assessment.category || 'Quiz';
            document.getElementById('newAssessMaxScore').value = assessment.maxScore || 20;
            document.getElementById('newAssessDate').value = assessment.dateGiven || '';
            populateAssessPeriodSelect(assessment.period);
            document.getElementById('assessmentModalTitle').textContent = 'Edit Assessment';
            document.getElementById('assessmentModalSubmitBtn').textContent = 'Save Changes';
            // Applying to "all classes" retroactively on an edit is ambiguous (which assessment in each
            // class would it even match?), so that option is only offered when creating a new assessment.
            document.getElementById('assessApplyScopeWrap').classList.add('hidden');
            openModal('newAssessmentModal');
        }

        function handleCreateAssessment(e) {
            e.preventDefault();
            const editingId = document.getElementById('editingAssessmentId').value;
            const title = document.getElementById('newAssessTitle').value.trim();
            const category = document.getElementById('newAssessCategory').value;
            const maxScore = parseFloat(document.getElementById('newAssessMaxScore').value) || 100;
            const dateGiven = document.getElementById('newAssessDate').value;
            const period = document.getElementById('newAssessPeriod').value;

            if (editingId) {
                const assessment = appData.assessments.find(a => a.id === editingId);
                if (assessment) {
                    assessment.title = title;
                    assessment.category = category;
                    assessment.maxScore = maxScore;
                    assessment.dateGiven = dateGiven;
                    assessment.period = period;
                }
                saveToStorage();
                closeModal('newAssessmentModal');
                renderActiveTab();
                showToast('Assessment updated!');
                return;
            }

            const applyScope = document.getElementById('newAssessApplyScope').value;
            const targetClasses = applyScope === 'all' ? appData.classes : [getCurrentClass()];

            targetClasses.forEach((cls, idx) => {
                // Each class keeps its own grading period - if the chosen period code doesn't exist
                // for a class (e.g. it uses Trimester while this one uses Quarterly), fall back to
                // that class's own active period instead of writing an invalid period onto it.
                const classPeriods = getPeriodsForClass(cls);
                const resolvedPeriod = classPeriods.includes(period) ? period : getActivePeriod(cls);

                appData.assessments.push({
                    id: 'asm-' + Date.now() + '-' + idx,
                    classId: cls.id,
                    title,
                    category,
                    maxScore,
                    dateGiven,
                    period: resolvedPeriod
                });
            });

            saveToStorage();

            closeModal('newAssessmentModal');
            document.getElementById('newAssessTitle').value = '';

            renderActiveTab();
            showToast(applyScope === 'all'
                ? `Assessment created in all ${targetClasses.length} classes!`
                : 'Assessment created!');
        }

        // Only reads inputs from whichever gradebook view is actually visible right now - the other
        // view's inputs still exist in the DOM (just hidden) with stale values from its last render,
        // and reading both indiscriminately let a hidden stale input silently overwrite a fresh one.
        function getVisibleGradeInputs() {
            const container = gradebookViewMode === 'individual'
                ? document.getElementById('gbIndividualViewContainer')
                : document.getElementById('gbClassViewContainer');
            return container ? container.querySelectorAll('.grade-input') : document.querySelectorAll('.grade-input');
        }

        // Reads whatever grade inputs are currently on screen into appData.scores. Used both by the
        // manual "Save Scores" button (silent=false: re-renders and shows a toast) and by every
        // navigation action that leaves the gradebook - switching students, switching between Class
        // View/Individual View, or switching to another tab entirely (silent=true: no re-render/toast,
        // since the caller is about to re-render or navigate away anyway). Returns whether anything
        // actually changed, so callers can decide whether a "saved" notice is worth showing.
        function collectAndSaveGradebookScores(silent) {
            if (gradeNoteSaveTimer) { clearTimeout(gradeNoteSaveTimer); gradeNoteSaveTimer = null; }
            const noteInputs = document.querySelectorAll('#gbIndividualViewContainer .grade-note-input');
            noteInputs.forEach(input => {
                const key = gradeNoteKey(input.dataset.student, input.dataset.assess);
                const value = String(input.value || '').trim();
                if (value) appData.scoreNotes[key] = value; else delete appData.scoreNotes[key];
            });
            const inputs = getVisibleGradeInputs();
            let changed = false;
            inputs.forEach(inp => {
                const studentId = inp.getAttribute('data-student');
                const assessId = inp.getAttribute('data-assess');
                const key = `${studentId}_${assessId}`;
                const val = inp.value;
                const newVal = val !== '' ? parseFloat(val) : undefined;
                const oldVal = appData.scores[key];
                if (newVal !== oldVal && !(newVal === undefined && oldVal === undefined)) {
                    changed = true;
                    if (newVal !== undefined) appData.scores[key] = newVal;
                    else delete appData.scores[key];
                }
            });

            if (changed) saveToStorage();
            if (!silent) {
                renderActiveTab();
                showToast('Scores saved!');
            }
            return changed;
        }

        function saveAllGradebookScores() {
            collectAndSaveGradebookScores(false);
        }

        function deleteAssessment(assessId) {
            if (confirmDangerousDelete("Delete this assessment? This permanently removes it along with every student's saved score for it.")) {
                appData.assessments = appData.assessments.filter(a => a.id !== assessId);
                Object.keys(appData.scores).forEach(key => {
                    if (key.endsWith(`_${assessId}`)) delete appData.scores[key];
                });

                saveToStorage();
                renderActiveTab();
                showToast('Assessment removed');
            }
        }

        // --- Dashboard Analytics ---
        function renderDashboard() {
            const students = getStudentsForCurrentClass();
            const assessments = getAssessmentsForCurrentClass();
            const currentClass = getCurrentClass();
            document.getElementById('dashActivePeriodLabel').textContent = PERIOD_LABELS[getActivePeriod(currentClass)];

            document.getElementById('dashTotalStudents').textContent = students.length;
            document.getElementById('dashAssessmentCount').textContent = assessments.length;

            const weights = currentClass.weights || { Quiz: 30, Performance: 50, Exam: 20 };
            document.getElementById('dashWeightQuiz').textContent = weights.Quiz + '%';
            document.getElementById('dashWeightPerf').textContent = weights.Performance + '%';
            document.getElementById('dashWeightExam').textContent = weights.Exam + '%';

            document.getElementById('barWeightQuiz').style.width = weights.Quiz + '%';
            document.getElementById('barWeightPerf').style.width = weights.Performance + '%';
            document.getElementById('barWeightExam').style.width = weights.Exam + '%';

            let totalGradeSum = 0;
            let passingCount = 0;
            let studentGrades = [];

            students.forEach(s => {
                const g = calculateStudentFinalGrade(s.id);
                totalGradeSum += g.finalGrade;
                const status = getStudentOverallStatus(s.id, g.finalGrade);
                if (status.passing) passingCount++;
                studentGrades.push({
                    student: s,
                    grade: g.finalGrade,
                    att: calculateStudentAttendanceStats(s.id),
                    failedByAbsence: status.reason === 'attendance'
                });
            });

            const avgGrade = students.length > 0 ? (totalGradeSum / students.length) : 0;
            document.getElementById('dashClassAverage').textContent = avgGrade.toFixed(1) + '%';
            document.getElementById('dashPassingCount').textContent = `${passingCount} of ${students.length} passing`;

            let totalAttSum = 0;
            students.forEach(s => {
                totalAttSum += calculateStudentAttendanceStats(s.id);
            });
            const avgAtt = students.length > 0 ? (totalAttSum / students.length) : 0;
            document.getElementById('dashAttendanceRate').textContent = avgAtt.toFixed(0) + '%';

            const topList = document.getElementById('topStudentsList');
            topList.innerHTML = '';
            const sortedTop = [...studentGrades].sort((a, b) => b.grade - a.grade).slice(0, 4);

            if (sortedTop.length === 0) {
                topList.innerHTML = `<p class="text-xs text-slate-400 py-2">No student records yet.</p>`;
            } else {
                sortedTop.forEach((item, idx) => {
                    const div = document.createElement('div');
                    div.className = "flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100";
                    div.innerHTML = `
                        <div class="flex items-center space-x-3">
                            <span class="w-6 h-6 rounded-full ${idx === 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600'} text-xs font-bold flex items-center justify-center">${idx + 1}</span>
                            <div>
                                <p class="text-xs font-bold text-slate-800">${item.student.lastName}, ${item.student.firstName}</p>
                                <p class="text-[10px] text-slate-400">LRN: ${item.student.studentNumber || 'N/A'}</p>
                            </div>
                        </div>
                        <span class="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">${item.grade.toFixed(1)}%</span>
                    `;
                    topList.appendChild(div);
                });
            }

            const riskList = document.getElementById('atRiskStudentsList');
            riskList.innerHTML = '';
            const atRisk = studentGrades.filter(item => item.grade < 75 || item.att < 80 || item.failedByAbsence);

            if (atRisk.length === 0) {
                riskList.innerHTML = `<p class="text-xs text-emerald-600 bg-emerald-50 p-3 rounded-xl border border-emerald-200"><i class="fa-solid fa-check-circle mr-1"></i> Excellent! No students currently at risk.</p>`;
            } else {
                atRisk.forEach(item => {
                    const div = document.createElement('div');
                    div.className = "flex items-center justify-between p-2.5 rounded-xl bg-rose-50/50 border border-rose-100";
                    div.innerHTML = `
                        <div>
                            <p class="text-xs font-bold text-slate-800">${item.student.lastName}, ${item.student.firstName}</p>
                            <p class="text-[10px] text-rose-600">
                                ${item.failedByAbsence ? '<strong>FAILED - Excessive Absences</strong> • ' : ''}Grade: ${item.grade.toFixed(1)}% • Attendance: ${item.att.toFixed(0)}%
                            </p>
                        </div>
                        <button onclick="viewStudentProfile('${item.student.id}')" class="text-xs bg-rose-100 text-rose-700 hover:bg-rose-200 px-2.5 py-1 rounded font-semibold transition">Review</button>
                    `;
                    riskList.appendChild(div);
                });
            }

            renderChart(studentGrades);
        }

        function renderChart(studentGrades) {
            if (typeof Chart === 'undefined') {
                console.warn('Chart.js unavailable - skipping chart render.');
                return;
            }
            const ctx = document.getElementById('gradeChart').getContext('2d');
            if (gradeChartInstance) {
                gradeChartInstance.destroy();
            }

            let excellent = 0, good = 0, satisfactory = 0, failing = 0;
            studentGrades.forEach(sg => {
                if (sg.grade >= 90) excellent++;
                else if (sg.grade >= 80) good++;
                else if (sg.grade >= 75) satisfactory++;
                else failing++;
            });

            gradeChartInstance = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: ['90-100% (Excellent)', '80-89% (Good)', '75-79% (Satisfactory)', '<75% (At-Risk)'],
                    datasets: [{
                        label: 'Number of Students',
                        data: [excellent, good, satisfactory, failing],
                        backgroundColor: [
                            'rgba(16, 185, 129, 0.85)',
                            'rgba(59, 130, 246, 0.85)',
                            'rgba(245, 158, 11, 0.85)',
                            'rgba(244, 63, 94, 0.85)'
                        ],
                        borderRadius: 8
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
                }
            });
        }

        // --- Reports & Standard CSV Export ---
        function setReportsPeriod(period) {
            reportsSelectedPeriod = period;
            renderReports();
        }

        function renderReports() {
            const currentClass = getCurrentClass();
            const students = getOrderedStudentsForCurrentClass();
            const weights = currentClass.weights || { Quiz: 30, Performance: 50, Exam: 20 };
            const periods = getPeriodsForClass(currentClass);
            const effectivePeriod = reportsSelectedPeriod || getActivePeriod(currentClass);

            const teacherProfile = getTeacherProfile();
            document.getElementById('reportHeaderSchool').textContent = teacherProfile.schoolName || 'Class Master Grade Report';
            document.getElementById('reportHeaderClassTitle').textContent = `${currentClass.name}`;
            document.getElementById('reportHeaderTeacher').textContent = `Teacher: ${teacherProfile.fullName || currentClass.sf2Info?.adviserName || '—'}`;
            document.getElementById('reportHeaderSubject').textContent = `Subject: ${currentClass.subject}`;
            document.getElementById('reportHeaderTerm').textContent = `Term: ${currentClass.term || 'N/A'}`;
            document.getElementById('reportHeaderDate').textContent = `Generated: ${new Date().toLocaleDateString()}`;

            document.getElementById('repWQuiz').textContent = weights.Quiz;
            document.getElementById('repWPerf').textContent = weights.Performance;
            document.getElementById('repWExam').textContent = weights.Exam;

            // Period switcher pills, including a cumulative "Overall" option
            const switcher = document.getElementById('reportPeriodSwitcher');
            const pillClass = (active) => `px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition ${active ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`;
            let switcherHtml = periods.map(p => `
                <button onclick="setReportsPeriod('${p}')" class="${pillClass(effectivePeriod === p)}">${PERIOD_LABELS[p]}</button>
            `).join('');
            switcherHtml += `<button onclick="setReportsPeriod('OVERALL')" class="${pillClass(effectivePeriod === 'OVERALL')}">Overall (Avg)</button>`;
            switcher.innerHTML = switcherHtml;

            document.getElementById('reportPeriodLabel').textContent = effectivePeriod === 'OVERALL'
                ? 'Showing: Overall average across all grading periods'
                : `Showing: ${PERIOD_LABELS[effectivePeriod]}`;

            const tbody = document.getElementById('reportsTableBody');
            tbody.innerHTML = '';

            const groups = groupStudentsByGender(students);
            let rowNum = 0;

            groups.forEach(group => {
                const groupRow = document.createElement('tr');
                groupRow.innerHTML = `
                    <td colspan="7" class="py-2 px-3 bg-slate-100 text-xs font-bold text-slate-600 uppercase tracking-wider border-y border-slate-200">
                        ${group.label} <span class="font-normal text-slate-400">(${group.students.length})</span>
                    </td>
                `;
                tbody.appendChild(groupRow);

                group.students.forEach(s => {
                rowNum++;
                const idx = rowNum - 1;
                const g = effectivePeriod === 'OVERALL'
                    ? { finalGrade: calculateStudentOverallGrade(s.id), quizPct: null, perfPct: null, examPct: null }
                    : calculateStudentFinalGrade(s.id, effectivePeriod);
                const status = effectivePeriod === 'OVERALL'
                    ? (isStudentFailedByAbsencesAnyPeriod(s.id)
                        ? { passing: false, reason: 'attendance', label: 'Failed (Attendance)' }
                        : { passing: g.finalGrade >= 75, reason: 'grade', label: g.finalGrade >= 75 ? 'Passing' : 'At-Risk' })
                    : getStudentOverallStatus(s.id, g.finalGrade, effectivePeriod);
                const isPassing = status.passing;
                const failedByAbsence = status.reason === 'attendance';

                const tr = document.createElement('tr');
                tr.className = "hover:bg-slate-50";
                tr.innerHTML = `
                    <td class="py-2.5 px-3 border-r font-mono text-slate-400">${idx + 1}</td>
                    <td class="py-2.5 px-3 border-r font-bold text-slate-800">${s.lastName}, ${s.firstName}</td>
                    <td class="py-2.5 px-3 border-r text-center font-mono">${g.quizPct !== null ? g.quizPct.toFixed(1) + '%' : '—'}</td>
                    <td class="py-2.5 px-3 border-r text-center font-mono">${g.perfPct !== null ? g.perfPct.toFixed(1) + '%' : '—'}</td>
                    <td class="py-2.5 px-3 border-r text-center font-mono">${g.examPct !== null ? g.examPct.toFixed(1) + '%' : '—'}</td>
                    <td class="py-2.5 px-3 border-r text-center font-bold text-slate-900">${g.finalGrade.toFixed(1)}%</td>
                    <td class="py-2.5 px-3 text-center font-semibold ${isPassing ? 'text-emerald-700' : 'text-rose-700'}">
                        ${failedByAbsence ? 'FAILED (ABSENCES)' : (isPassing ? 'PASSED' : 'FAILED')}
                    </td>
                `;
                tbody.appendChild(tr);
                });
            });
        }

        function exportGradebookCSV() {
            const currentClass = getCurrentClass();
            const students = getStudentsForCurrentClass();
            
            let csv = `LRN,Last Name,First Name,Written Works Avg %,Performance Avg %,Examinations Avg %,Final Grade %,Status\n`;

            students.forEach(s => {
                const g = calculateStudentFinalGrade(s.id);
                const status = g.finalGrade >= 75 ? 'PASSED' : 'FAILED';
                csv += `"${s.studentNumber || ''}","${s.lastName}","${s.firstName}",${g.quizPct.toFixed(1)},${g.perfPct.toFixed(1)},${g.examPct.toFixed(1)},${g.finalGrade.toFixed(1)},"${status}"\n`;
            });

            downloadCSVFile(`${currentClass.name.replace(/\s+/g, '_')}_Grades.csv`, csv);
            showToast('CSV export downloaded!');
        }

        // --- E-Class Record Excel Export (DepEd-style: Written Works / Performance Tasks / Examinations) ---
        function exportEClassRecordExcel() {
            if (typeof XLSX === 'undefined') {
                showToast('The Excel export library could not load — check your internet connection and try again.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }
            const cls = getCurrentClass();
            if (!cls) return;
            const students = getStudentsForCurrentClass();
            if (students.length === 0) {
                showToast('Add students to this class before exporting.', 'fa-solid fa-triangle-exclamation text-amber-400');
                return;
            }

            const periods = getPeriodsForClass(cls);
            const weights = cls.weights || { Quiz: 30, Performance: 50, Exam: 20 };
            const transTable = getTransmutationTable(cls).slice().sort((a, b) => a.min - b.min);
            const genderGroups = groupStudentsByGender(students);
            const colLetter = (idx0) => XLSX.utils.encode_col(idx0); // 0-based index -> "A","B",...

            // --- DepEd E-Class Record style palette & helpers ---
            const THIN = { style: 'thin', color: { rgb: '000000' } };
            const BOX = { top: THIN, bottom: THIN, left: THIN, right: THIN };
            const STYLE = {
                title: { font: { bold: true, sz: 18 }, alignment: { horizontal: 'center', vertical: 'center' } },
                fieldLabel: { font: { bold: true, sz: 10 }, alignment: { horizontal: 'right', vertical: 'center' } },
                fieldBox: { border: BOX, alignment: { horizontal: 'center', vertical: 'center' } },
                navyBar: { fill: { patternType: 'solid', fgColor: { rgb: '1F3864' } } },
                termLabel: { font: { bold: true, sz: 15 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } },
                catHeader: { font: { bold: true, sz: 10 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: BOX, fill: { patternType: 'solid', fgColor: { rgb: 'D9D9D9' } } },
                subHeader: { font: { bold: true, sz: 9 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: BOX, fill: { patternType: 'solid', fgColor: { rgb: 'DCE6F1' } } },
                hpsLabel: { font: { italic: true, bold: true, sz: 9 }, border: BOX, alignment: { vertical: 'center' } },
                hpsValue: { font: { sz: 9 }, alignment: { horizontal: 'center', vertical: 'center' }, border: BOX, fill: { patternType: 'solid', fgColor: { rgb: 'F2F2F2' } } },
                groupHeader: { font: { bold: true, sz: 10 }, fill: { patternType: 'solid', fgColor: { rgb: 'BFBFBF' } }, border: BOX },
                noCell: { border: BOX, alignment: { horizontal: 'center' } },
                nameCell: { border: BOX, font: { sz: 10 } },
                dataCell: { border: BOX, alignment: { horizontal: 'center' }, font: { sz: 10 } },
                finalCell: { font: { bold: true, sz: 10 }, border: BOX, alignment: { horizontal: 'center' }, fill: { patternType: 'solid', fgColor: { rgb: 'FFF2CC' } } }
            };
            const setStyle = (ws, r, c, style) => {
                const addr = XLSX.utils.encode_cell({ r, c });
                if (!ws[addr]) ws[addr] = { t: 'z' };
                ws[addr].s = style;
            };
            const styleRange = (ws, r1, c1, r2, c2, style) => {
                for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) setStyle(ws, r, c, style);
            };

            const wb = XLSX.utils.book_new();

            // Shared transmutation lookup sheet, referenced by every period sheet's Term Grade formula.
            const transAOA = [['Weighted Grade (Min)', 'Transmuted Final Grade']];
            transTable.forEach(row => transAOA.push([row.min, row.final]));
            const transWS = XLSX.utils.aoa_to_sheet(transAOA);
            transWS['!cols'] = [{ wch: 22 }, { wch: 22 }];
            XLSX.utils.book_append_sheet(wb, transWS, 'Transmutation Ref');
            const transLastRow = transAOA.length; // 1-based row count including header
            const transRangeRef = `'Transmutation Ref'!$A$2:$B$${transLastRow}`;

            const CATS = [
                { key: 'Quiz', label: 'WRITTEN WORKS (WW)' },
                { key: 'Performance', label: 'PERFORMANCE TASKS (PT)' },
                { key: 'Exam', label: 'EXAMINATIONS (EX)' }
            ];
            const ORDINAL_LABELS = {
                Q1: 'FIRST QUARTER', Q2: 'SECOND QUARTER', Q3: 'THIRD QUARTER', Q4: 'FOURTH QUARTER',
                T1: 'FIRST TERM', T2: 'SECOND TERM', T3: 'THIRD TERM'
            };

            periods.forEach(period => {
                const periodAssessments = getAssessmentsForCurrentClass().filter(a => (a.period || periods[0]) === period);
                const catAssessments = {};
                CATS.forEach(c => { catAssessments[c.key] = periodAssessments.filter(a => a.category === c.key); });

                // Work out each category block's column span: [assessment cols...][Total][PS %][Weight %][WS]
                let col = 2; // 0-based; col 0 = No., col 1 = Name
                const catInfo = CATS.map(c => {
                    const n = catAssessments[c.key].length;
                    const startCol = col;
                    const totalCol = startCol + n;
                    const psCol = totalCol + 1;
                    const wCol = psCol + 1;
                    const wsCol = wCol + 1;
                    col = wsCol + 1;
                    return { ...c, n, startCol, totalCol, psCol, wCol, wsCol, weight: weights[c.key] ?? 0 };
                });
                const initialGradeCol = col;
                const termGradeCol = col + 1;
                const descriptorCol = col + 2;
                const lastCol = Math.max(descriptorCol + 1, 17); // exclusive width; keep room for the header block

                // --- Row layout: DepEd-style header block, then the grade table below it ---
                const R = { TITLE: 0, REGION: 2, SCHOOLNAME: 3, NAVY: 5, TERM: 7, SECTION: 8, CATGROUP: 10, SUBHEADER: 11, HPS: 12, STUDENT_START: 13 };

                const blankRow = () => new Array(lastCol).fill('');
                const aoa = [];
                for (let r = 0; r < R.STUDENT_START; r++) aoa.push(blankRow());

                const ordinalLabel = ORDINAL_LABELS[period] || PERIOD_LABELS[period].toUpperCase();
                const teacherProfile = getTeacherProfile();
                aoa[R.TITLE][0] = `CLASS RECORD - ${ordinalLabel}`;
                aoa[R.REGION][0] = 'REGION'; aoa[R.REGION][2] = teacherProfile.region || ''; aoa[R.REGION][6] = 'DIVISION'; aoa[R.REGION][8] = teacherProfile.division || ''; aoa[R.REGION][12] = 'SCHOOL ID'; aoa[R.REGION][14] = teacherProfile.schoolId || '';
                aoa[R.SCHOOLNAME][0] = 'SCHOOL NAME'; aoa[R.SCHOOLNAME][2] = teacherProfile.schoolName || ''; aoa[R.SCHOOLNAME][12] = 'SCHOOL YEAR'; aoa[R.SCHOOLNAME][14] = cls.term || '';
                aoa[R.TERM][0] = ordinalLabel;
                aoa[R.TERM][2] = 'GRADE LEVEL'; aoa[R.TERM][4] = cls.gradeLevel || '';
                aoa[R.TERM][6] = 'TEACHER'; aoa[R.TERM][8] = teacherProfile.fullName || cls.sf2Info?.adviserName || '';
                aoa[R.TERM][12] = 'SUBJECT'; aoa[R.TERM][14] = cls.subject || '';
                aoa[R.SECTION][2] = 'SECTION'; aoa[R.SECTION][4] = cls.name || '';

                aoa[R.CATGROUP][0] = 'No.';
                aoa[R.CATGROUP][1] = "LEARNERS' NAMES";
                catInfo.forEach(c => { aoa[R.CATGROUP][c.startCol] = c.label; });
                aoa[R.CATGROUP][initialGradeCol] = 'Initial Grade';
                aoa[R.CATGROUP][termGradeCol] = 'Term Grade';
                aoa[R.CATGROUP][descriptorCol] = 'Descriptor';

                catInfo.forEach(c => {
                    catAssessments[c.key].forEach((a, i) => { aoa[R.SUBHEADER][c.startCol + i] = a.title; });
                    aoa[R.SUBHEADER][c.totalCol] = 'Total';
                    aoa[R.SUBHEADER][c.psCol] = 'PS %';
                    aoa[R.SUBHEADER][c.wCol] = 'Weight %';
                    aoa[R.SUBHEADER][c.wsCol] = 'WS';
                });

                aoa[R.HPS][1] = 'HIGHEST POSSIBLE SCORE';
                catInfo.forEach(c => {
                    catAssessments[c.key].forEach((a, i) => { aoa[R.HPS][c.startCol + i] = Number(a.maxScore) || 0; });
                    aoa[R.HPS][c.psCol] = 100;
                    aoa[R.HPS][c.wCol] = c.weight;
                });

                // Student rows, grouped by gender (matches the app's own roster/attendance grouping).
                const groupHeaderRows = [];
                const studentRowInfo = []; // { row0: 0-based row index, studentId }
                genderGroups.forEach(group => {
                    groupHeaderRows.push(aoa.length);
                    const gRow = blankRow();
                    gRow[0] = `${group.label.toUpperCase()} (${group.students.length})`;
                    aoa.push(gRow);
                    group.students.forEach((s, idx) => {
                        const row = blankRow();
                        row[0] = idx + 1;
                        row[1] = `${s.lastName}, ${s.firstName}`;
                        catInfo.forEach(c => {
                            catAssessments[c.key].forEach((a, i) => {
                                const v = appData.scores[`${s.id}_${a.id}`];
                                row[c.startCol + i] = (v !== undefined && v !== null && v !== '') ? (parseFloat(v) || 0) : '--'; // Missing work is visibly marked --; app calculations count it as zero.
                            });
                        });
                        studentRowInfo.push({ row0: aoa.length, studentId: s.id });
                        aoa.push(row);
                    });
                });
                const lastStudentRow0 = aoa.length - 1;

                const ws = XLSX.utils.aoa_to_sheet(aoa);

                // Merges: title row, header info fields, navy bar, term/grade-level block, category group headers, gender section rows.
                const merges = [
                    { s: { r: R.TITLE, c: 0 }, e: { r: R.TITLE, c: lastCol - 1 } },
                    { s: { r: R.REGION, c: 0 }, e: { r: R.REGION, c: 1 } }, { s: { r: R.REGION, c: 2 }, e: { r: R.REGION, c: 5 } },
                    { s: { r: R.REGION, c: 6 }, e: { r: R.REGION, c: 7 } }, { s: { r: R.REGION, c: 8 }, e: { r: R.REGION, c: 11 } },
                    { s: { r: R.REGION, c: 12 }, e: { r: R.REGION, c: 13 } }, { s: { r: R.REGION, c: 14 }, e: { r: R.REGION, c: lastCol - 1 } },
                    { s: { r: R.SCHOOLNAME, c: 0 }, e: { r: R.SCHOOLNAME, c: 1 } }, { s: { r: R.SCHOOLNAME, c: 2 }, e: { r: R.SCHOOLNAME, c: 11 } },
                    { s: { r: R.SCHOOLNAME, c: 12 }, e: { r: R.SCHOOLNAME, c: 13 } }, { s: { r: R.SCHOOLNAME, c: 14 }, e: { r: R.SCHOOLNAME, c: lastCol - 1 } },
                    { s: { r: R.NAVY, c: 0 }, e: { r: R.NAVY, c: lastCol - 1 } },
                    { s: { r: R.TERM, c: 0 }, e: { r: R.SECTION, c: 1 } },
                    { s: { r: R.TERM, c: 2 }, e: { r: R.TERM, c: 3 } }, { s: { r: R.TERM, c: 4 }, e: { r: R.TERM, c: 5 } },
                    { s: { r: R.TERM, c: 6 }, e: { r: R.TERM, c: 7 } }, { s: { r: R.TERM, c: 8 }, e: { r: R.TERM, c: 11 } },
                    { s: { r: R.TERM, c: 12 }, e: { r: R.TERM, c: 13 } }, { s: { r: R.TERM, c: 14 }, e: { r: R.TERM, c: lastCol - 1 } },
                    { s: { r: R.SECTION, c: 2 }, e: { r: R.SECTION, c: 3 } }, { s: { r: R.SECTION, c: 4 }, e: { r: R.SECTION, c: 5 } },
                    { s: { r: R.CATGROUP, c: 0 }, e: { r: R.SUBHEADER, c: 0 } },
                    { s: { r: R.CATGROUP, c: 1 }, e: { r: R.SUBHEADER, c: 1 } },
                    { s: { r: R.CATGROUP, c: initialGradeCol }, e: { r: R.SUBHEADER, c: initialGradeCol } },
                    { s: { r: R.CATGROUP, c: termGradeCol }, e: { r: R.SUBHEADER, c: termGradeCol } },
                    { s: { r: R.CATGROUP, c: descriptorCol }, e: { r: R.SUBHEADER, c: descriptorCol } }
                ];
                catInfo.forEach(c => {
                    if (c.wsCol > c.startCol) merges.push({ s: { r: R.CATGROUP, c: c.startCol }, e: { r: R.CATGROUP, c: c.wsCol } });
                });
                groupHeaderRows.forEach(r0 => merges.push({ s: { r: r0, c: 0 }, e: { r: r0, c: lastCol - 1 } }));
                ws['!merges'] = merges;

                // --- Styling: mirrors the merges above so borders/fills render correctly across each merged block ---
                setStyle(ws, R.TITLE, 0, STYLE.title);
                merges.slice(1, 13).forEach(m => {
                    const isLabel = (m.s.c === 0 || m.s.c === 6 || m.s.c === 12) && (m.s.r === R.REGION || m.s.r === R.SCHOOLNAME);
                    styleRange(ws, m.s.r, m.s.c, m.e.r, m.e.c, isLabel ? STYLE.fieldLabel : STYLE.fieldBox);
                });
                styleRange(ws, R.NAVY, 0, R.NAVY, lastCol - 1, STYLE.navyBar);
                styleRange(ws, R.TERM, 0, R.SECTION, 1, STYLE.termLabel);
                [[R.TERM, 2], [R.TERM, 6], [R.TERM, 12], [R.SECTION, 2]].forEach(([r, c]) => styleRange(ws, r, c, r, c + 1, STYLE.fieldLabel));
                [[R.TERM, 4], [R.TERM, 8], [R.TERM, 14], [R.SECTION, 4]].forEach(([r, c]) => {
                    const endC = c === 8 ? 11 : (c === 14 ? lastCol - 1 : c + 1);
                    styleRange(ws, r, c, r, endC, STYLE.fieldBox);
                });
                styleRange(ws, R.CATGROUP, 0, R.SUBHEADER, lastCol - 1, STYLE.catHeader);
                styleRange(ws, R.SUBHEADER, 2, R.SUBHEADER, lastCol - 1, STYLE.subHeader);
                styleRange(ws, R.CATGROUP, initialGradeCol, R.SUBHEADER, descriptorCol, STYLE.catHeader);
                styleRange(ws, R.HPS, 0, R.HPS, 1, STYLE.hpsLabel);
                styleRange(ws, R.HPS, 2, R.HPS, lastCol - 1, STYLE.hpsValue);
                groupHeaderRows.forEach(r0 => styleRange(ws, r0, 0, r0, lastCol - 1, STYLE.groupHeader));
                studentRowInfo.forEach(({ row0 }) => {
                    setStyle(ws, row0, 0, STYLE.noCell);
                    setStyle(ws, row0, 1, STYLE.nameCell);
                    styleRange(ws, row0, 2, row0, initialGradeCol - 1, STYLE.dataCell);
                    styleRange(ws, row0, initialGradeCol, row0, descriptorCol, STYLE.finalCell);
                });

                // Formulas: Total / PS% / WS per category, then Initial Grade / Term Grade / Descriptor.
                const hpsRow1 = R.HPS + 1; // 1-based row number for cell addresses
                catInfo.forEach(c => {
                    const totalAddr = `${colLetter(c.totalCol)}${hpsRow1}`;
                    if (c.n > 0) {
                        ws[totalAddr] = { t: 'n', f: `SUM(${colLetter(c.startCol)}${hpsRow1}:${colLetter(c.startCol + c.n - 1)}${hpsRow1})`, s: STYLE.hpsValue };
                    } else {
                        ws[totalAddr] = { t: 'n', v: 0, s: STYLE.hpsValue };
                    }
                });

                studentRowInfo.forEach(({ row0 }) => {
                    const row1 = row0 + 1; // 1-based
                    const wsAddrs = [];
                    catInfo.forEach(c => {
                        const totalAddr = `${colLetter(c.totalCol)}${row1}`;
                        const psAddr = `${colLetter(c.psCol)}${row1}`;
                        const wAddr = `${colLetter(c.wCol)}${row1}`;
                        const wsAddr = `${colLetter(c.wsCol)}${row1}`;
                        const hpsTotalAddr = `${colLetter(c.totalCol)}$${hpsRow1}`;
                        const hpsWeightAddr = `${colLetter(c.wCol)}$${hpsRow1}`;

                        if (c.n > 0) {
                            const firstAddr = `${colLetter(c.startCol)}${row1}`;
                            const lastAddr = `${colLetter(c.startCol + c.n - 1)}${row1}`;
                            ws[totalAddr] = { t: 'n', f: `SUM(${firstAddr}:${lastAddr})`, s: STYLE.dataCell };
                            ws[psAddr] = { t: 'n', f: `IF(${hpsTotalAddr}=0,100,ROUND(${totalAddr}/${hpsTotalAddr}*100,2))`, s: STYLE.dataCell };
                        } else {
                            ws[totalAddr] = { t: 'n', v: 0, s: STYLE.dataCell };
                            ws[psAddr] = { t: 'n', v: 100, s: STYLE.dataCell };
                        }
                        ws[wAddr] = { t: 'n', f: `${hpsWeightAddr}`, s: STYLE.dataCell };
                        ws[wsAddr] = { t: 'n', f: `ROUND(${psAddr}*${wAddr}/100,2)`, s: STYLE.dataCell };
                        wsAddrs.push(wsAddr);
                    });

                    const igAddr = `${colLetter(initialGradeCol)}${row1}`;
                    const tgAddr = `${colLetter(termGradeCol)}${row1}`;
                    const descAddr = `${colLetter(descriptorCol)}${row1}`;
                    ws[igAddr] = { t: 'n', f: `ROUND(${wsAddrs.join('+')},2)`, s: STYLE.finalCell };
                    ws[tgAddr] = { t: 'n', f: `IFERROR(ROUND(VLOOKUP(${igAddr},${transRangeRef},2,TRUE),0),ROUND(${igAddr},0))`, s: STYLE.finalCell };
                    ws[descAddr] = { t: 'str', f: `IF(${tgAddr}>=75,"PASSED","FAILED")`, s: STYLE.finalCell };
                });

                // Column widths: No. | Name | assessment/category columns | final columns.
                const cols = [{ wch: 5 }, { wch: 24 }];
                for (let i = 2; i < lastCol; i++) cols.push({ wch: 10 });
                ws['!cols'] = cols;
                ws['!rows'] = [];
                ws['!rows'][R.TITLE] = { hpx: 26 }; // merged cells don't auto-fit row height in Excel, so the sz-18 title needs an explicit height or it can render clipped
                ws['!rows'][R.NAVY] = { hpx: 10 };

                const sheetName = ordinalLabel.replace(/[:\\/?*\[\]]/g, '').slice(0, 31);

                // Print setup: landscape + fit-to-width so the sheet previews/prints as one
                // cohesive page instead of splitting into several unlabeled column bands (the
                // student name column otherwise only appears on the very first page).
                ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, scale: 100 };
                ws['!margins'] = { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 };
                // Repeat the No./Name columns on every printed page.
                if (!wb.Workbook) wb.Workbook = {};
                if (!wb.Workbook.Names) wb.Workbook.Names = [];
                wb.Workbook.Names.push({ Sheet: wb.SheetNames.length, Name: '_xlnm.Print_Titles', Ref: `'${sheetName.replace(/'/g, "''")}'!$A:$B` });
                // Freeze the No./Name columns and the header block for on-screen scrolling.
                ws['!freeze'] = { xSplit: 2, ySplit: R.STUDENT_START, topLeftCell: `C${R.STUDENT_START + 1}`, activePane: 'bottomRight', state: 'frozen' };

                XLSX.utils.book_append_sheet(wb, ws, sheetName);
            });

            const safeName = (cls.name || 'Class').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
            const eClassADMActivities=(appData.asyncActivities||[]).filter(a=>a.includeInEClass && (a.classId===appData.currentClassId || a.classId==='all'));
            if(eClassADMActivities.length){
                const admAOA=[['ADM LOGS — INCLUDED ACTIVITIES'],['Class','Activity','Assigned','Due','Mode','Learner','Gender','Status','Submitted Date','Notes']];
                const classStudents=getStudentsForCurrentClass(),classIds=new Set(classStudents.map(x=>x.id)),genderOrder={Male:0,Female:1,Other:2},admRows=[];
                eClassADMActivities.forEach(a=>{asyncEnsureRecords(a);a.records.filter(r=>classIds.has(r.studentId)).forEach(r=>{const st=appData.students.find(x=>x.id===r.studentId),gender=st?.gender==='Female'?'Female':(st?.gender==='Male'?'Male':'Other / Unspecified');admRows.push([cls.name,a.title,a.dateAssigned||'',a.dueDate||'',a.mode||'',riStudentName(r.studentId),gender,r.status||'',r.submittedDate||'',r.notes||'']);});});
                admRows.sort((a,b)=>(genderOrder[a[6]==='Other / Unspecified'?'Other':a[6]]??2)-(genderOrder[b[6]==='Other / Unspecified'?'Other':b[6]]??2)||String(a[5]).localeCompare(String(b[5])));
                let lastGender=null;admRows.forEach(row=>{const g=row[6];if(g!==lastGender){admAOA.push([g,'','','','','','','','','']);lastGender=g;}admAOA.push(row);});
                const admWS=XLSX.utils.aoa_to_sheet(admAOA);admWS['!cols']=[{wch:24},{wch:34},{wch:14},{wch:14},{wch:24},{wch:30},{wch:20},{wch:18},{wch:16},{wch:42}];
                for(let r=0;r<admAOA.length;r++)for(let c=0;c<10;c++){const cell=XLSX.utils.encode_cell({r,c});if(!admWS[cell])admWS[cell]={t:'z'};admWS[cell].s={border:BOX,alignment:{vertical:'top',wrapText:true}};if(r===0||r===1){admWS[cell].s.font={bold:true};}}
                XLSX.utils.book_append_sheet(wb,admWS,'ADM Log');
            }
            XLSX.writeFile(wb, `E-Class-Record-${safeName || 'Export'}.xlsx`);
            showToast('E-Class Record Excel file downloaded!');
        }

        // --- Excel Export / Import (Students, Assessments, Scores, Attendance) ---
        function downloadCSVFile(filename, content) {
            const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            window.URL.revokeObjectURL(url);
        }

        function exportToExcel() {
            const cls = getCurrentClass();
            if (!cls) { showToast('Select a class first.'); return; }

            const students = getStudentsForCurrentClass();
            const assessments = getAssessmentsForCurrentClass();

            const studentsAOA = [["Student_Record_ID", "Class_ID", "LRN", "First_Name", "Last_Name", "Gender", "Attendance_Rate", "Final_Grade"]];
            students.forEach(s => {
                const g = calculateStudentFinalGrade(s.id);
                const att = calculateStudentAttendanceStats(s.id);
                studentsAOA.push([s.id, s.classId, s.studentNumber || '', s.firstName, s.lastName, s.gender || '', Number(att.toFixed(1)), Number(g.finalGrade.toFixed(1))]);
            });

            const assessmentsAOA = [["Assessment_ID", "Class_ID", "Title", "Category", "Max_Score", "Date_Given"]];
            assessments.forEach(a => {
                assessmentsAOA.push([a.id, a.classId, a.title, a.category, a.maxScore, a.dateGiven || '']);
            });

            const scoresAOA = [["Student_Record_ID", "Assessment_ID", "Score_Earned", "Max_Score", "Percentage"]];
            students.forEach(s => {
                assessments.forEach(a => {
                    const key = `${s.id}_${a.id}`;
                    if (appData.scores[key] !== undefined && appData.scores[key] !== '') {
                        const scoreVal = parseFloat(appData.scores[key]) || 0;
                        const pct = Number(((scoreVal / a.maxScore) * 100).toFixed(1));
                        scoresAOA.push([s.id, a.id, scoreVal, a.maxScore, pct]);
                    }
                });
            });

            const attendanceAOA = [["Date", "Student_Record_ID", "Status", "Remark"]];
            Object.keys(appData.attendance).forEach(dateStr => {
                const rec = appData.attendance[dateStr];
                students.forEach(s => {
                    if (rec[s.id]) {
                        attendanceAOA.push([dateStr, s.id, rec[s.id], rec[s.id + '_note'] || '']);
                    }
                });
            });

            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(studentsAOA), 'Students');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(assessmentsAOA), 'Assessments');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(scoresAOA), 'Scores');
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(attendanceAOA), 'Attendance');

            const safeName = (cls.name || 'Class').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
            XLSX.writeFile(wb, `ClassData-${safeName || 'Export'}.xlsx`);
            showToast('Class data exported to Excel!');
        }

        function handleImportExcelFile(event) {
            const file = event.target.files[0];
            if (!file) return;
            const cls = getCurrentClass();
            if (!cls) { showToast('Select a class first.'); event.target.value = ''; return; }

            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
                    let studentsNew = 0, studentsUpdated = 0, assessmentsNew = 0, assessmentsUpdated = 0, scoresSet = 0, attendanceSet = 0;
                    let rowCounter = 0;

                    if (wb.SheetNames.includes('Students')) {
                        XLSX.utils.sheet_to_json(wb.Sheets['Students'], { defval: '' }).forEach(r => {
                            const id = String(r.Student_Record_ID || r.Student_ID || '').trim();
                            const existing = id ? appData.students.find(s => s.id === id) : null;
                            if (existing) {
                                existing.studentNumber = String(r.LRN ?? r.Student_Number ?? existing.studentNumber ?? '');
                                existing.firstName = String(r.First_Name ?? existing.firstName ?? '');
                                existing.lastName = String(r.Last_Name ?? existing.lastName ?? '');
                                existing.gender = String(r.Gender ?? existing.gender ?? '');
                                studentsUpdated++;
                            } else if (String(r.First_Name || r.Last_Name || '').trim()) {
                                appData.students.push({
                                    id: id || ('std-' + Date.now() + '-' + (rowCounter++)),
                                    classId: cls.id,
                                    studentNumber: String(r.LRN || r.Student_Number || ''),
                                    firstName: String(r.First_Name || ''),
                                    lastName: String(r.Last_Name || ''),
                                    gender: String(r.Gender || ''),
                                    enrollmentStatus: ['Regular','Transferred Out','Dropped'].includes(String(r.Status || '').trim()) ? String(r.Status).trim() : 'Regular'
                                });
                                studentsNew++;
                            }
                        });
                    }

                    if (wb.SheetNames.includes('Assessments')) {
                        XLSX.utils.sheet_to_json(wb.Sheets['Assessments'], { defval: '' }).forEach(r => {
                            const id = String(r.Assessment_ID || '').trim();
                            const existing = id ? appData.assessments.find(a => a.id === id) : null;
                            if (existing) {
                                existing.title = String(r.Title ?? existing.title ?? '');
                                existing.category = String(r.Category ?? existing.category ?? '');
                                existing.maxScore = Number(r.Max_Score ?? existing.maxScore ?? 100);
                                existing.dateGiven = String(r.Date_Given ?? existing.dateGiven ?? '');
                                assessmentsUpdated++;
                            } else if (String(r.Title || '').trim()) {
                                appData.assessments.push({
                                    id: id || ('asm-' + Date.now() + '-' + (rowCounter++)),
                                    classId: cls.id,
                                    title: String(r.Title || ''),
                                    category: String(r.Category || 'Quiz'),
                                    maxScore: Number(r.Max_Score || 100),
                                    dateGiven: String(r.Date_Given || '')
                                });
                                assessmentsNew++;
                            }
                        });
                    }

                    if (wb.SheetNames.includes('Scores')) {
                        XLSX.utils.sheet_to_json(wb.Sheets['Scores'], { defval: '' }).forEach(r => {
                            const sId = String(r.Student_Record_ID || r.Student_ID || '').trim();
                            const aId = String(r.Assessment_ID || '').trim();
                            const val = r.Score_Earned;
                            if (!sId || !aId || val === '' || val === undefined || val === null) return;
                            appData.scores[`${sId}_${aId}`] = Number(val);
                            scoresSet++;
                        });
                    }

                    if (wb.SheetNames.includes('Attendance')) {
                        XLSX.utils.sheet_to_json(wb.Sheets['Attendance'], { defval: '' }).forEach(r => {
                            const dateStr = String(r.Date || '').trim();
                            const sId = String(r.Student_Record_ID || r.Student_ID || '').trim();
                            const status = String(r.Status || '').trim();
                            if (!dateStr || !sId || !status) return;
                            if (!appData.attendance[dateStr]) appData.attendance[dateStr] = {};
                            appData.attendance[dateStr][sId] = status;
                            const remark = String(r.Remark || '').trim();
                            if (remark) appData.attendance[dateStr][sId + '_note'] = remark;
                            attendanceSet++;
                        });
                    }

                    saveToStorage();
                    updateHeaderUI();
                    renderActiveTab();
                    closeModal('excelDataModal');
                    showToast(`Imported: ${studentsNew} new / ${studentsUpdated} updated students, ${assessmentsNew} new / ${assessmentsUpdated} updated assessments, ${scoresSet} scores, ${attendanceSet} attendance records.`);
                } catch (err) {
                    console.error(err);
                    showToast('Could not read that file. Make sure it\'s an .xlsx workbook with the expected sheet names.');
                } finally {
                    event.target.value = '';
                }
            };
            reader.readAsArrayBuffer(file);
        }

        // --- Generic Modal Helpers ---
        // --- Gradesheet: consolidate final grades from multiple subject teachers' backup files ---
        // Each imported "subject" is a snapshot of one class from someone else's exported backup
        // file. We never touch their file or our own class data - we only read a final grade per
        // student out of it and store that in appData.gradesheet, matched to a shared student list.
        let gsImportedFile = null;   // the other teacher's parsed backup JSON, held only during import flow
        let gsPendingPlan = null;    // { subjectMeta, newStudents, cleanUpdates, identityConflicts, gradeConflicts }

        // Subject columns are always displayed/exported in this fixed order, regardless of import
        // order. A subject label that doesn't match any of these (custom/elective) sorts after them,
        // in the order it was imported.
        const GS_SUBJECT_ORDER = ['Filipino', 'English', 'Mathematics', 'Science', 'Araling Panlipunan', 'Technology and Home Economics', 'Edukasyon sa Pagpapakatao', 'MAPEH'];

        function gsOrderedSubjects() {
            const list = appData.gradesheet.subjects;
            return [...list].sort((a, b) => {
                const rankA = GS_SUBJECT_ORDER.findIndex(name => name.toLowerCase() === (a.label || '').trim().toLowerCase());
                const rankB = GS_SUBJECT_ORDER.findIndex(name => name.toLowerCase() === (b.label || '').trim().toLowerCase());
                const effA = rankA === -1 ? GS_SUBJECT_ORDER.length + list.indexOf(a) : rankA;
                const effB = rankB === -1 ? GS_SUBJECT_ORDER.length + list.indexOf(b) : rankB;
                return effA - effB;
            });
        }

        function gsNormalizeName(person) {
            return `${person.firstName || ''} ${person.lastName || ''}`.trim().toLowerCase().replace(/\s+/g, ' ');
        }

        function gsGradeKey(studentId, subjectId) {
            return `${studentId}::${subjectId}`;
        }

        function gsCategoryPct(data, cls, studentId, category, period) {
            let assessments = (data.assessments || []).filter(a => a.classId === cls.id && a.category === category);
            if (period && period !== 'ALL') {
                assessments = assessments.filter(a => (a.period || getPeriodsForClass(cls)[0]) === period);
            }
            if (assessments.length === 0) return 100;
            let earnedTotal = 0, possibleTotal = 0;
            assessments.forEach(a => {
                const val = (data.scores || {})[`${studentId}_${a.id}`];
                if (val !== undefined && val !== null && val !== '') {
                    earnedTotal += parseFloat(val) || 0;
                    possibleTotal += parseFloat(a.maxScore) || 0;
                }
            });
            if (possibleTotal === 0) return 100;
            return (earnedTotal / possibleTotal) * 100;
        }

        // Pure - reads only from the passed-in `data`/`cls`, never from the live appData. Reuses
        // getPeriodsForClass/transmuteGrade/getTransmutationTable, which are already parameterized.
        function gsFinalGradeForStudent(data, cls, studentId, period) {
            const weights = cls.weights || { Quiz: 30, Performance: 50, Exam: 20 };
            const quizPct = gsCategoryPct(data, cls, studentId, 'Quiz', period);
            const perfPct = gsCategoryPct(data, cls, studentId, 'Performance', period);
            const examPct = gsCategoryPct(data, cls, studentId, 'Exam', period);
            const weighted = (quizPct * (weights.Quiz / 100)) + (perfPct * (weights.Performance / 100)) + (examPct * (weights.Exam / 100));
            const bounded = Math.min(100, Math.max(0, weighted));
            return transmuteGrade(bounded, cls);
        }

        function gsOverallGradeForStudent(data, cls, studentId) {
            const periods = getPeriodsForClass(cls);
            const assessments = (data.assessments || []).filter(a => a.classId === cls.id);
            const periodsWithData = periods.filter(p => assessments.some(a => (a.period || periods[0]) === p));
            if (periodsWithData.length === 0) return gsFinalGradeForStudent(data, cls, studentId, 'ALL');
            const total = periodsWithData.reduce((sum, p) => sum + gsFinalGradeForStudent(data, cls, studentId, p), 0);
            return total / periodsWithData.length;
        }

        function gsOpenImportModal() {
            gsImportedFile = null;
            document.getElementById('gsFileInput').value = '';
            document.getElementById('gsFileStepTwo').classList.add('hidden');
            openModal('gsImportModal');
        }
        function gsCloseImportModal() { closeModal('gsImportModal'); }

        function gsHandleFileSelect(event) {
            const file = event.target.files && event.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                let parsed;
                try { parsed = JSON.parse(reader.result); }
                catch (e) {
                    showToast('That file is not valid JSON.', 'fa-solid fa-triangle-exclamation text-rose-400');
                    return;
                }
                if (!parsed || !Array.isArray(parsed.classes) || parsed.classes.length === 0) {
                    showToast('That does not look like a Classroom Gradebook backup file.', 'fa-solid fa-triangle-exclamation text-rose-400');
                    return;
                }
                gsImportedFile = parsed;
                const classSelect = document.getElementById('gsClassSelect');
                classSelect.innerHTML = parsed.classes.map(c =>
                    `<option value="${c.id}">${(c.name || 'Class')}${c.subject ? ' — ' + c.subject : ''}</option>`
                ).join('');
                document.getElementById('gsFileStepTwo').classList.remove('hidden');
                gsOnClassChange();
            };
            reader.onerror = () => showToast('Could not read that file.', 'fa-solid fa-triangle-exclamation text-rose-400');
            reader.readAsText(file);
        }

        function gsOnClassChange() {
            if (!gsImportedFile) return;
            const classId = document.getElementById('gsClassSelect').value;
            const cls = gsImportedFile.classes.find(c => c.id === classId);
            if (!cls) return;
            const periodSelect = document.getElementById('gsPeriodSelect');
            const periods = getPeriodsForClass(cls);
            periodSelect.innerHTML = periods.map(p => `<option value="${p}">${PERIOD_LABELS[p] || p}</option>`).join('')
                + `<option value="OVERALL">Overall / Cumulative Average</option>`;
            const labelInput = document.getElementById('gsColumnLabelInput');
            if (!labelInput.dataset.userEdited) {
                labelInput.value = cls.subject || cls.name || 'Subject';
            }
            labelInput.oninput = () => { labelInput.dataset.userEdited = 'true'; };
        }

        function gsAnalyzeImport() {
            const classId = document.getElementById('gsClassSelect').value;
            const period = document.getElementById('gsPeriodSelect').value;
            const label = document.getElementById('gsColumnLabelInput').value.trim() || 'Subject';
            const cls = gsImportedFile.classes.find(c => c.id === classId);
            if (!cls) return;

            const importedStudents = (gsImportedFile.students || []).filter(s => s.classId === classId);
            if (importedStudents.length === 0) {
                showToast('That class has no students in the imported file.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }

            const subjectId = `gs-subj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const existingStudents = appData.gradesheet.students;

            const plan = {
                subjectMeta: { id: subjectId, label, classNameOriginal: cls.name, period, periodLabel: period === 'OVERALL' ? 'Overall / Cumulative' : (PERIOD_LABELS[period] || period), importedAt: Date.now() },
                newStudents: [], cleanUpdates: [], identityConflicts: [], gradeConflicts: []
            };

            importedStudents.forEach(is => {
                const grade = period === 'OVERALL' ? gsOverallGradeForStudent(gsImportedFile, cls, is.id) : gsFinalGradeForStudent(gsImportedFile, cls, is.id, period);
                const iName = gsNormalizeName(is);
                const iNumber = (is.studentNumber || '').trim().toLowerCase();
                const byNumber = iNumber ? existingStudents.find(e => (e.studentNumber || '').trim().toLowerCase() === iNumber) : null;
                const byName = existingStudents.find(e => gsNormalizeName(e) === iName);

                let match = null, confident = false;
                if (byNumber && byName && byNumber.id === byName.id) { match = byNumber; confident = true; }
                else if (byNumber && !byName) { match = byNumber; }
                else if (byName && !byNumber) { match = byName; }
                else if (byNumber && byName) { match = byNumber; } // both matched, but to different rows - trust the ID

                if (!match) {
                    plan.newStudents.push({ importedStudent: is, grade });
                } else if (!confident) {
                    plan.identityConflicts.push({ existing: match, importedStudent: is, grade, resolution: 'merge' });
                } else {
                    const oldGrade = appData.gradesheet.grades[gsGradeKey(match.id, subjectId)];
                    if (oldGrade !== undefined && Number(oldGrade).toFixed(1) !== Number(grade).toFixed(1)) {
                        plan.gradeConflicts.push({ existing: match, importedStudent: is, grade, oldGrade, resolution: 'new' });
                    } else {
                        plan.cleanUpdates.push({ existing: match, importedStudent: is, grade });
                    }
                }
            });

            gsPendingPlan = plan;
            gsCloseImportModal();
            gsRenderReviewModal();
            openModal('gsReviewModal');
        }

        function gsRenderReviewModal() {
            const p = gsPendingPlan;
            document.getElementById('gsReviewSummary').innerHTML = `
                <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5"><p class="text-lg font-bold text-emerald-700">${p.newStudents.length}</p><p class="text-[10px] font-semibold text-emerald-600 uppercase">New Students</p></div>
                <div class="bg-brand-50 border border-brand-100 rounded-lg p-2.5"><p class="text-lg font-bold text-brand-700">${p.cleanUpdates.length}</p><p class="text-[10px] font-semibold text-brand-600 uppercase">Grades Filled In</p></div>
                <div class="bg-amber-50 border border-amber-200 rounded-lg p-2.5"><p class="text-lg font-bold text-amber-700">${p.identityConflicts.length}</p><p class="text-[10px] font-semibold text-amber-600 uppercase">Possible Duplicates</p></div>
                <div class="bg-rose-50 border border-rose-200 rounded-lg p-2.5"><p class="text-lg font-bold text-rose-700">${p.gradeConflicts.length}</p><p class="text-[10px] font-semibold text-rose-600 uppercase">Grade Conflicts</p></div>
            `;

            const idSection = document.getElementById('gsIdentitySection');
            if (p.identityConflicts.length > 0) {
                idSection.classList.remove('hidden');
                document.getElementById('gsIdentityList').innerHTML = p.identityConflicts.map((c, i) => `
                    <div class="border border-amber-200 bg-amber-50/50 rounded-lg p-3">
                        <p class="text-xs text-slate-700"><span class="font-semibold">${c.existing.firstName} ${c.existing.lastName}</span> (LRN: ${c.existing.studentNumber || '—'}) already on the gradesheet vs. imported <span class="font-semibold">${c.importedStudent.firstName} ${c.importedStudent.lastName}</span> (LRN: ${c.importedStudent.studentNumber || '—'})</p>
                        <div class="flex gap-4 mt-2 text-xs">
                            <label class="flex items-center gap-1.5"><input type="radio" name="gsIdentity${i}" ${c.resolution === 'merge' ? 'checked' : ''} onchange="gsSetIdentityResolution(${i}, 'merge')"> Same student — merge</label>
                            <label class="flex items-center gap-1.5"><input type="radio" name="gsIdentity${i}" ${c.resolution === 'separate' ? 'checked' : ''} onchange="gsSetIdentityResolution(${i}, 'separate')"> Different student — add separately</label>
                        </div>
                    </div>
                `).join('');
            } else { idSection.classList.add('hidden'); }

            const gradeSection = document.getElementById('gsGradeConflictSection');
            if (p.gradeConflicts.length > 0) {
                gradeSection.classList.remove('hidden');
                document.getElementById('gsGradeConflictList').innerHTML = p.gradeConflicts.map((c, i) => `
                    <div class="border border-rose-200 bg-rose-50/50 rounded-lg p-3">
                        <p class="text-xs text-slate-700"><span class="font-semibold">${c.existing.firstName} ${c.existing.lastName}</span>: existing grade ${formatGrade(c.oldGrade)} vs. imported grade ${formatGrade(c.grade)}</p>
                        <div class="flex gap-4 mt-2 text-xs">
                            <label class="flex items-center gap-1.5"><input type="radio" name="gsGrade${i}" ${c.resolution === 'new' ? 'checked' : ''} onchange="gsSetGradeResolution(${i}, 'new')"> Use imported grade</label>
                            <label class="flex items-center gap-1.5"><input type="radio" name="gsGrade${i}" ${c.resolution === 'old' ? 'checked' : ''} onchange="gsSetGradeResolution(${i}, 'old')"> Keep existing grade</label>
                        </div>
                    </div>
                `).join('');
            } else { gradeSection.classList.add('hidden'); }
        }

        function gsSetIdentityResolution(i, val) { gsPendingPlan.identityConflicts[i].resolution = val; }
        function gsSetGradeResolution(i, val) { gsPendingPlan.gradeConflicts[i].resolution = val; }
        function gsBulkIdentity(val) { gsPendingPlan.identityConflicts.forEach(c => c.resolution = val); gsRenderReviewModal(); }
        function gsBulkGrade(val) { gsPendingPlan.gradeConflicts.forEach(c => c.resolution = val); gsRenderReviewModal(); }

        function gsCloseReviewModal() { gsPendingPlan = null; closeModal('gsReviewModal'); }

        function gsConfirmMerge() {
            const p = gsPendingPlan;
            if (!p) return;
            const subjectId = p.subjectMeta.id;

            appData.gradesheet.subjects.push(p.subjectMeta);

            p.cleanUpdates.forEach(c => {
                appData.gradesheet.grades[gsGradeKey(c.existing.id, subjectId)] = c.grade;
            });

            p.newStudents.forEach(c => {
                const newId = `gs-std-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                appData.gradesheet.students.push({ id: newId, studentNumber: c.importedStudent.studentNumber || '', firstName: c.importedStudent.firstName || '', lastName: c.importedStudent.lastName || '' });
                appData.gradesheet.grades[gsGradeKey(newId, subjectId)] = c.grade;
            });

            p.identityConflicts.forEach(c => {
                if (c.resolution === 'merge') {
                    if (!c.existing.studentNumber && c.importedStudent.studentNumber) c.existing.studentNumber = c.importedStudent.studentNumber;
                    appData.gradesheet.grades[gsGradeKey(c.existing.id, subjectId)] = c.grade;
                } else {
                    const newId = `gs-std-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                    appData.gradesheet.students.push({ id: newId, studentNumber: c.importedStudent.studentNumber || '', firstName: c.importedStudent.firstName || '', lastName: c.importedStudent.lastName || '' });
                    appData.gradesheet.grades[gsGradeKey(newId, subjectId)] = c.grade;
                }
            });

            p.gradeConflicts.forEach(c => {
                if (c.resolution === 'new') {
                    appData.gradesheet.grades[gsGradeKey(c.existing.id, subjectId)] = c.grade;
                }
            });

            gsPendingPlan = null;
            gsImportedFile = null;
            closeModal('gsReviewModal');
            saveToStorage();
            renderGradesheetTab();
            showToast('Gradesheet updated!');
        }

        function gsRemoveSubject(subjectId) {
            if (!confirmDangerousDelete('Remove this subject column? Its grades on the gradesheet will be deleted (the original files are unaffected).')) return;
            appData.gradesheet.subjects = appData.gradesheet.subjects.filter(s => s.id !== subjectId);
            Object.keys(appData.gradesheet.grades).forEach(key => {
                if (key.endsWith(`::${subjectId}`)) delete appData.gradesheet.grades[key];
            });
            saveToStorage();
            renderGradesheetTab();
        }

        function gsRemoveStudentRow(studentId) {
            if (!confirmDangerousDelete('Remove this student from the gradesheet? Their grades in every subject column here will be deleted.')) return;
            appData.gradesheet.students = appData.gradesheet.students.filter(s => s.id !== studentId);
            Object.keys(appData.gradesheet.grades).forEach(key => {
                if (key.startsWith(`${studentId}::`)) delete appData.gradesheet.grades[key];
            });
            saveToStorage();
            renderGradesheetTab();
        }

        function renderGradesheetTab() {
            const gs = appData.gradesheet;
            const headRow = document.getElementById('gsTableHeadRow');
            const body = document.getElementById('gsTableBody');
            const empty = document.getElementById('gsTableEmpty');

            if (gs.subjects.length === 0) {
                empty.classList.remove('hidden');
                headRow.innerHTML = '<th class="py-3.5 px-4 sticky left-0 bg-slate-50">Student</th>';
                body.innerHTML = '';
                return;
            }
            empty.classList.add('hidden');
            const orderedSubjects = gsOrderedSubjects();

            headRow.innerHTML = '<th class="py-3.5 px-4 sticky left-0 bg-slate-50">Student</th>' +
                orderedSubjects.map(s => `
                    <th class="py-3.5 px-4 text-center">
                        <div class="flex items-center justify-center gap-1.5">
                            <span>${s.label}<br><span class="text-[9px] font-medium normal-case text-slate-400">${s.periodLabel}</span></span>
                            <button onclick="gsRemoveSubject('${s.id}')" class="text-slate-300 hover:text-rose-500" title="Remove this subject"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    </th>
                `).join('') +
                '<th class="py-3.5 px-4 text-center">Average</th><th class="py-3.5 px-4"></th>';

            const sortedStudents = sortStudentsBySurname(gs.students);
            body.innerHTML = sortedStudents.map(s => {
                const grades = orderedSubjects.map(subj => appData.gradesheet.grades[gsGradeKey(s.id, subj.id)]);
                const present = grades.filter(g => g !== undefined && g !== null);
                const avg = present.length > 0 ? present.reduce((a, b) => a + Number(b), 0) / present.length : null;
                return `
                    <tr>
                        <td class="py-2.5 px-4 sticky left-0 bg-white font-medium text-slate-800">${s.lastName}, ${s.firstName}<br><span class="text-[10px] font-normal text-slate-400">${s.studentNumber || 'No ID'}</span></td>
                        ${grades.map(g => `<td class="py-2.5 px-4 text-center text-slate-600">${g !== undefined && g !== null ? formatGrade(g) : '<span class="text-slate-300">—</span>'}</td>`).join('')}
                        <td class="py-2.5 px-4 text-center font-bold text-brand-700">${avg !== null ? formatGrade(avg) : '—'}</td>
                        <td class="py-2.5 px-4 text-right"><button onclick="gsRemoveStudentRow('${s.id}')" class="text-slate-300 hover:text-rose-500" title="Remove student"><i class="fa-solid fa-trash text-xs"></i></button></td>
                    </tr>
                `;
            }).join('');
        }

        function gsExportExcel() {
            const gs = appData.gradesheet;
            if (gs.subjects.length === 0) { showToast('Nothing to export yet - import at least one subject first.'); return; }
            const orderedSubjects = gsOrderedSubjects();
            const aoa = [['Student Number', 'Last Name', 'First Name', ...orderedSubjects.map(s => s.label), 'Average']];
            sortStudentsBySurname(gs.students).forEach(s => {
                const grades = orderedSubjects.map(subj => appData.gradesheet.grades[gsGradeKey(s.id, subj.id)]);
                const present = grades.filter(g => g !== undefined && g !== null);
                const avg = present.length > 0 ? present.reduce((a, b) => a + Number(b), 0) / present.length : '';
                aoa.push([s.studentNumber || '', s.lastName, s.firstName, ...grades.map(g => g !== undefined && g !== null ? Number(Number(g).toFixed(1)) : ''), avg !== '' ? Number(avg.toFixed(1)) : '']);
            });
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Gradesheet');
            XLSX.writeFile(wb, `Consolidated-Gradesheet-${formatDateLocal(new Date())}.xlsx`);
            showToast('Gradesheet exported to Excel!');
        }

        // --- SF2 Monthly Report (DepEd School Form 2 - Daily Attendance Report of Learners) ---
        // Built entirely from this class's own saved attendance records for the chosen month.
        function sf2OpenModal() {
            const cls = getCurrentClass();
            const info = cls.sf2Info || {};
            const profile = getTeacherProfile();
            const dateInputVal = document.getElementById('attendanceDate').value;
            const refDate = dateInputVal ? new Date(dateInputVal + 'T00:00:00') : new Date();
            document.getElementById('sf2Month').value = String(refDate.getMonth());
            document.getElementById('sf2Year').value = refDate.getFullYear();
            document.getElementById('sf2SchoolId').value = info.schoolId || profile.schoolId || '';
            document.getElementById('sf2SchoolName').value = info.schoolName || profile.schoolName || '';
            document.getElementById('sf2Section').value = info.section || cls.name || '';
            document.getElementById('sf2SchoolYear').value = info.schoolYear || cls.term || '';
            document.getElementById('sf2AdviserName').value = info.adviserName || profile.fullName || '';
            document.getElementById('sf2HeadName').value = info.schoolHeadName || profile.schoolHeadName || '';
            openModal('sf2ReportModal');
            sf2SuggestSchoolDays();
        }

        function sf2MonthKey(month, year) { return `${year}-${String(month + 1).padStart(2, '0')}`; }

        function sf2SuggestedSchoolDays(month, year) {
            const cls = getCurrentClass();
            if (!cls) return 0;
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            let count = 0;
            for (let day = 1; day <= daysInMonth; day++) {
                const d = new Date(year, month, day);
                if (d.getDay() === 0 || d.getDay() === 6) continue;
                if (isDateSuspendedForClass(formatDateLocal(d), cls.id)) continue;
                count++;
            }
            return count;
        }

        function sf2RenderSchoolDaysTable() {
            const body = document.getElementById('sf2SchoolDaysTable');
            if (!body) return;
            const cls = getCurrentClass();
            if (!cls) return;
            const year = parseInt(document.getElementById('sf2Year').value, 10);
            const selected = parseInt(document.getElementById('sf2Month').value, 10);
            if (Number.isNaN(year) || Number.isNaN(selected)) return;
            cls.sf2SchoolDaysByMonth = cls.sf2SchoolDaysByMonth || {};
            const names = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            body.innerHTML = names.map((name, m) => {
                const key = sf2MonthKey(m, year);
                const suggested = sf2SuggestedSchoolDays(m, year);
                const saved = cls.sf2SchoolDaysByMonth[key];
                const value = saved !== undefined && saved !== null && saved !== '' ? saved : suggested;
                return `<tr class="${m === selected ? 'bg-brand-50' : ''}">
                    <td class="p-2 font-semibold text-slate-700">${name}</td>
                    <td class="p-1.5"><input type="number" min="1" id="sf2Days_${m}" value="${value}" class="w-full text-xs text-center border border-slate-300 rounded-md p-1.5 ${m === selected ? 'ring-1 ring-brand-400' : ''}"></td>
                    <td class="p-2 text-center text-slate-400">${suggested}</td>
                </tr>`;
            }).join('');
            sf2SyncSelectedSchoolDays();
        }

        function sf2SaveSchoolDays() {
            const cls = getCurrentClass();
            const year = parseInt(document.getElementById('sf2Year').value, 10);
            if (!cls || Number.isNaN(year)) return;
            cls.sf2SchoolDaysByMonth = cls.sf2SchoolDaysByMonth || {};
            for (let m = 0; m < 12; m++) {
                const input = document.getElementById(`sf2Days_${m}`);
                if (!input) continue;
                const n = parseInt(input.value, 10);
                if (!Number.isNaN(n) && n > 0) cls.sf2SchoolDaysByMonth[sf2MonthKey(m, year)] = n;
            }
            saveToStorage();
            sf2SyncSelectedSchoolDays();
            showToast('Monthly school days saved!');
        }

        function sf2SyncSelectedSchoolDays() {
            const cls = getCurrentClass();
            const month = parseInt(document.getElementById('sf2Month').value, 10);
            const year = parseInt(document.getElementById('sf2Year').value, 10);
            const hidden = document.getElementById('sf2SchoolDays');
            if (!cls || !hidden || Number.isNaN(month) || Number.isNaN(year)) return;
            cls.sf2SchoolDaysByMonth = cls.sf2SchoolDaysByMonth || {};
            const input = document.getElementById(`sf2Days_${month}`);
            const saved = cls.sf2SchoolDaysByMonth[sf2MonthKey(month, year)];
            hidden.value = input ? input.value : (saved || sf2SuggestedSchoolDays(month, year));
        }

        function sf2SuggestSchoolDays() { sf2RenderSchoolDaysTable(); }

        function sf2DayLetter(date) { return ['S', 'M', 'T', 'W', 'TH', 'F', 'S'][date.getDay()]; }

        function sf2RemarksForStudent(studentId, month, year) {
            const notes = [];
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            for (let day = 1; day <= daysInMonth; day++) {
                const d = new Date(year, month, day);
                const dateStr = formatDateLocal(d);
                const rec = appData.attendance[dateStr];
                const note = rec && rec[studentId + '_note'];
                if (note && !notes.includes(note)) notes.push(note);
            }
            return notes.join('; ');
        }

        function generateSF2Report() {
            const cls = getCurrentClass();
            const month = parseInt(document.getElementById('sf2Month').value, 10);
            const year = parseInt(document.getElementById('sf2Year').value, 10);
            if (Number.isNaN(year)) { showToast('Enter a valid year.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            sf2SyncSelectedSchoolDays();
            const schoolDaysCount = parseInt(document.getElementById('sf2SchoolDays').value, 10);
            if (Number.isNaN(schoolDaysCount) || schoolDaysCount <= 0) { showToast('Enter the number of school days for the month.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }

            // Save the school info back onto the class so it's remembered next time.
            cls.sf2Info = {
                schoolId: document.getElementById('sf2SchoolId').value.trim(),
                schoolName: document.getElementById('sf2SchoolName').value.trim(),
                section: document.getElementById('sf2Section').value.trim(),
                schoolYear: document.getElementById('sf2SchoolYear').value.trim(),
                adviserName: document.getElementById('sf2AdviserName').value.trim(),
                schoolHeadName: document.getElementById('sf2HeadName').value.trim()
            };
            saveToStorage();

            const students = getStudentsForCurrentClass();

            // Every weekday of the chosen month becomes a column - including suspensions/holidays,
            // which get merged and labeled instead of skipped, so the report shows the full month.
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const dateInfos = [];
            for (let day = 1; day <= daysInMonth; day++) {
                const d = new Date(year, month, day);
                const dow = d.getDay();
                if (dow === 0 || dow === 6) continue; // weekends aren't school days
                const dateStr = formatDateLocal(d);
                const suspension = getSuspensionForDate(dateStr, cls.id);
                dateInfos.push({ dateStr, date: d, isHoliday: !!suspension, label: suspension ? `${suspension.type === 'Holiday' ? 'Holiday' : 'Suspension'}: ${suspension.label || 'No Classes'}` : '' });
            }

            if (dateInfos.length === 0) {
                closeModal('sf2ReportModal');
                showToast('That month has no weekdays to report.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }

            const groups = groupStudentsByGender(students);
            const monthName = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month];

            // Late and Excused both count as Present here - only an explicit Absent gets marked.
            function markFor(studentId, dateStr) {
                const rec = appData.attendance[dateStr];
                const status = rec ? rec[studentId] : undefined;
                return status === 'Absent' ? 'X' : '';
            }

            // --- Styled worksheet build (uses xlsx-js-style, the SheetJS-API-compatible fork
            // loaded above, so fonts/borders/fills/merges actually get written to the file, to
            // mirror the look of the official DepEd SF2 template) ---
            const FONT = 'Arial';
            const thin = { style: 'thin', color: { rgb: '444444' } };
            const medium = { style: 'medium', color: { rgb: '000000' } };
            const boxThin = { top: thin, bottom: thin, left: thin, right: thin };
            const boxMedium = { top: medium, bottom: medium, left: medium, right: medium };
            const holidayFill = { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } };

            const ws = {};
            const merges = [];
            function cellRef(r, c) { return XLSX.utils.encode_cell({ r, c }); }
            function setCell(r, c, value, style) {
                const addr = cellRef(r, c);
                const isNum = typeof value === 'number';
                ws[addr] = { t: isNum ? 'n' : 's', v: (value === undefined || value === null) ? '' : value, s: style };
            }
            function merge(r1, c1, r2, c2) { merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } }); }

            const numDateCols = dateInfos.length;
            const colAbsent = 1 + numDateCols;
            const colPresent = colAbsent + 1;
            const colRemarks = colPresent + 1;
            const totalCols = colRemarks + 1;

            let r = 0;
            setCell(r, 0, 'School Form 2 (SF2) Daily Attendance Report of Learners', { font: { name: FONT, sz: 13, bold: true }, alignment: { horizontal: 'center', vertical: 'center' } });
            merge(r, 0, r, totalCols - 1);
            r++;
            setCell(r, 0, '(This replaced Form 1, Form 2 & STS Form 4 - Absenteeism and Dropout Profile)', { font: { name: FONT, sz: 8, italic: true }, alignment: { horizontal: 'center' } });
            merge(r, 0, r, totalCols - 1);
            r += 2;

            const labelStyle = { font: { name: FONT, sz: 9, bold: true }, alignment: { horizontal: 'right', vertical: 'center' } };
            const valueStyle = { font: { name: FONT, sz: 9 }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxThin };

            setCell(r, 0, 'School ID', labelStyle);
            setCell(r, 1, cls.sf2Info.schoolId, valueStyle); merge(r, 1, r, 2);
            setCell(r, 3, 'School Year', labelStyle);
            setCell(r, 4, cls.sf2Info.schoolYear, valueStyle); merge(r, 4, r, 5);
            setCell(r, 6, 'Report for the Month of', labelStyle);
            setCell(r, 7, monthName + ' ' + year, valueStyle); merge(r, 7, r, Math.min(9, totalCols - 1));
            r++;

            setCell(r, 0, 'Name of School', labelStyle);
            setCell(r, 1, cls.sf2Info.schoolName, valueStyle); merge(r, 1, r, 2);
            setCell(r, 3, 'Grade Level', labelStyle);
            setCell(r, 4, cls.gradeLevel || '', valueStyle); merge(r, 4, r, 5);
            setCell(r, 6, 'Section', labelStyle);
            setCell(r, 7, cls.sf2Info.section, valueStyle); merge(r, 7, r, Math.min(9, totalCols - 1));
            r += 2;

            // Grid header (2 rows: date number / weekday letter, with Name / Total / Remarks spanning both).
            // Date columns keep their header even when the day is a holiday, so the column is still
            // identifiable - only the body of the column gets merged/blocked out further down.
            const gridHeaderRow1 = r, gridHeaderRow2 = r + 1;
            const gridHeaderStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: boxMedium };
            setCell(gridHeaderRow1, 0, "LEARNER'S NAME\n(Last Name, First Name, Middle Name)", gridHeaderStyle);
            merge(gridHeaderRow1, 0, gridHeaderRow2, 0);
            dateInfos.forEach((info, i) => {
                const headStyle = info.isHoliday ? { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: boxMedium, fill: holidayFill } : gridHeaderStyle;
                const headStyle2 = info.isHoliday ? { font: { name: FONT, sz: 7, bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxThin, fill: holidayFill } : { font: { name: FONT, sz: 7, bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxThin };
                setCell(gridHeaderRow1, 1 + i, info.date.getDate(), headStyle);
                setCell(gridHeaderRow2, 1 + i, sf2DayLetter(info.date), headStyle2);
            });
            setCell(gridHeaderRow1, colAbsent, 'Total for the Month', gridHeaderStyle);
            merge(gridHeaderRow1, colAbsent, gridHeaderRow1, colPresent);
            setCell(gridHeaderRow2, colAbsent, 'ABSENT', gridHeaderStyle);
            setCell(gridHeaderRow2, colPresent, 'PRESENT', gridHeaderStyle);
            setCell(gridHeaderRow1, colRemarks, "REMARK/S (If DROPPED OUT, state reason. If TRANSFERRED IN/OUT, write the name of School.)", gridHeaderStyle);
            merge(gridHeaderRow1, colRemarks, gridHeaderRow2, colRemarks);
            r += 2;

            const nameCellStyle = { font: { name: FONT, sz: 8 }, alignment: { horizontal: 'left', vertical: 'center', indent: 1 }, border: boxThin };
            const markCellStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxThin };
            const holidayBodyStyle = { border: boxThin, fill: holidayFill };
            const holidayLabelStyle = { font: { name: FONT, sz: 8, bold: true, italic: true }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true, textRotation: 90 }, border: boxThin, fill: holidayFill };
            const totalCellStyle = { font: { name: FONT, sz: 8 }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxThin };
            const remarksCellStyle = { font: { name: FONT, sz: 7 }, alignment: { horizontal: 'left', vertical: 'center', wrapText: true }, border: boxThin };
            const groupLabelStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'left', vertical: 'center' }, border: boxThin };
            const totalRowStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxMedium };
            const totalRowHolidayStyle = { border: boxMedium, fill: holidayFill };
            const totalRowLabelStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'left', vertical: 'center' }, border: boxMedium };

            const groupRowInfo = []; // { label, firstStudentRow, lastStudentRow, totalRow, totalAbsent, totalPresent }
            const combinedPerDayAbsent = dateInfos.map(() => 0);

            groups.forEach(group => {
                setCell(r, 0, `${group.label} (${group.students.length})`, groupLabelStyle);
                for (let c = 1; c < totalCols; c++) setCell(r, c, '', { border: boxThin });
                merge(r, 0, r, totalCols - 1);
                r++;

                const firstStudentRow = r;
                const groupPerDayAbsent = dateInfos.map(() => 0);
                let groupTotalAbsent = 0;
                group.students.forEach((s, idx) => {
                    setCell(r, 0, `${idx + 1}. ${s.lastName}, ${s.firstName}`, nameCellStyle);
                    let absentCount = 0;
                    dateInfos.forEach((info, di) => {
                        if (info.isHoliday) {
                            setCell(r, 1 + di, '', holidayBodyStyle);
                        } else {
                            const mark = markFor(s.id, info.dateStr);
                            setCell(r, 1 + di, mark, markCellStyle);
                            if (mark === 'X') { absentCount++; groupPerDayAbsent[di]++; combinedPerDayAbsent[di]++; }
                        }
                    });
                    setCell(r, colAbsent, absentCount, totalCellStyle);
                    setCell(r, colPresent, schoolDaysCount - absentCount, totalCellStyle);
                    setCell(r, colRemarks, sf2RemarksForStudent(s.id, month, year), remarksCellStyle);
                    groupTotalAbsent += absentCount;
                    r++;
                });
                const lastStudentRow = r - 1;
                const groupTotalPresent = (schoolDaysCount * group.students.length) - groupTotalAbsent;

                const totalRow = r;
                setCell(r, 0, `${group.label} | TOTAL Per Day`, totalRowLabelStyle);
                dateInfos.forEach((info, di) => {
                    if (info.isHoliday) setCell(r, 1 + di, '', totalRowHolidayStyle);
                    else setCell(r, 1 + di, groupPerDayAbsent[di], totalRowStyle);
                });
                setCell(r, colAbsent, groupTotalAbsent, totalRowStyle);
                setCell(r, colPresent, groupTotalPresent, totalRowStyle);
                setCell(r, colRemarks, '', totalRowStyle);

                groupRowInfo.push({ label: group.label, firstStudentRow, lastStudentRow, totalRow, totalAbsent: groupTotalAbsent, totalPresent: groupTotalPresent, count: group.students.length });
                r++;

                // Merge & label holiday columns for this group's block only (student rows + its total
                // row) - a single merge can't span the group-label banner row above since that row is
                // already merged horizontally across the whole width.
                dateInfos.forEach((info, di) => {
                    if (!info.isHoliday) return;
                    const col = 1 + di;
                    merge(firstStudentRow, col, totalRow, col);
                    setCell(firstStudentRow, col, info.label || 'No Classes', holidayLabelStyle);
                });
            });

            const combinedTotalRow = r;
            const combinedLabelStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'left', vertical: 'center' }, border: { top: medium, bottom: { style: 'double' }, left: medium, right: medium } };
            const combinedStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: { top: medium, bottom: { style: 'double' }, left: medium, right: medium } };
            const combinedHolidayStyle = { border: { top: medium, bottom: { style: 'double' }, left: medium, right: medium }, fill: holidayFill };
            setCell(combinedTotalRow, 0, 'Combined TOTAL PER DAY', combinedLabelStyle);
            dateInfos.forEach((info, di) => {
                const col = 1 + di;
                if (info.isHoliday) setCell(combinedTotalRow, col, '', combinedHolidayStyle);
                else setCell(combinedTotalRow, col, combinedPerDayAbsent[di], combinedStyle);
            });
            const grandTotalAbsent = groupRowInfo.reduce((sum, g) => sum + g.totalAbsent, 0);
            const grandTotalPresent = groupRowInfo.reduce((sum, g) => sum + g.totalPresent, 0);
            setCell(combinedTotalRow, colAbsent, grandTotalAbsent, combinedStyle);
            setCell(combinedTotalRow, colPresent, grandTotalPresent, combinedStyle);
            setCell(combinedTotalRow, colRemarks, '', combinedStyle);
            r = combinedTotalRow + 2;

            // --- Footer: three columns side by side, matching the official form - Guidelines | Codes
            // & Reasons/Causes | Summary + Certification - falling back to a stacked layout when the
            // month is short enough that there isn't room for three columns.
            function maxConsecutiveAbsences(studentId) {
                let max = 0, cur = 0;
                dateInfos.forEach(info => {
                    if (info.isHoliday) return; // suspensions don't break or count toward a streak
                    if (markFor(studentId, info.dateStr) === 'X') { cur++; max = Math.max(max, cur); } else { cur = 0; }
                });
                return max;
            }
            const maleInfo = groupRowInfo.find(g => g.label === 'Male');
            const femaleInfo = groupRowInfo.find(g => g.label === 'Female');
            const male5 = maleInfo ? groups.find(g => g.label === 'Male').students.filter(s => maxConsecutiveAbsences(s.id) >= 5).length : 0;
            const female5 = femaleInfo ? groups.find(g => g.label === 'Female').students.filter(s => maxConsecutiveAbsences(s.id) >= 5).length : 0;

            const calendarEntries = dateInfos.map(info => {
                const events = appData.calendarEvents.filter(ev => ev.date === info.dateStr && ev.type !== 'Holiday');
                if (info.isHoliday) return `${info.dateStr}: ${info.label || 'No Classes'}`;
                return events.length ? `${info.dateStr}: ${events.map(ev => `${ev.type || 'Event'} - ${ev.title}`).join('; ')}` : '';
            }).filter(Boolean);
            const calendarText = calendarEntries.length ? "\n\nSCHOOL CALENDAR DATA REFLECTED IN THIS REPORT:\n" + calendarEntries.join('\n') : '';
            const guideText = "GUIDELINES:\n1. The attendance shall be accomplished daily. Refer to the codes for checking learners' attendance.\n2. Dates shall be written in the preceding columns beside the Learner's Name.\n3. To compute the following:\n   a. Percentage of Enrolment = (Registered Learner as of End of the Month / Enrolment as of 1st Friday) x 100\n   b. Average Daily Attendance = Total Daily Attendance / Number of School Days in reporting month\n   c. Percentage of Attendance for the month = (Average Daily Attendance / Registered Learner as of End of the month) x 100\n4. Every end of the month, the class adviser shall submit this form to the office of the principal for recording of the summary table into School Form 4. Once signed by the principal, this form should be returned to the adviser.\n5. The adviser shall extend necessary intervention, including but not limited to home visitation, to learners with 5 consecutive days of absence or those with potential of dropping out.\n6. Attendance performance of learners is expected to reflect in Form 137 and Form 138 every grading period.\n* Beginning of School Year cut-off report is every 1st Friday of School Calendar Days.";

            const codesText = "1. CODES FOR CHECKING ATTENDANCE\nblank = Present\n(x) = Absent\nTardy (half shaded) = Upper box for Late Comer, Lower box for Cutting Classes\nNote: In this generated report, Late and Excused Absence entries are both counted as Present; a shaded/labeled column marks a Holiday or Class Suspension and is not counted as a school day.";

            const reasonsText = "2. REASONS/CAUSES OF DROP-OUTS\n\na. Domestic-Related Factors\n   a.1 Had to take care of siblings\n   a.2 Early marriage/pregnancy\n   a.3 Parents' attitude toward schooling\n   a.4 Family problems\n\nb. Individual-Related Factors\n   b.1 Illness\n   b.2 Overage\n   b.3 Death\n   b.4 Drug Abuse\n   b.5 Poor academic performance\n   b.6 Lack of interest/Distractions\n   b.7 Hunger/Malnutrition\n\nc. School-Related Factors\n   c.1 Teacher Factor\n   c.2 Physical condition of classroom\n   c.3 Peer influence\n\nd. Geographic/Environmental\n   d.1 Distance between home and school\n   d.2 Armed conflict (incl. Tribal wars & clanfeuds)\n   d.3 Calamities/Disasters\n\ne. Financial-Related\n   e.1 Child labor, work\n\nf. Others";

            const footerStartRow = r;
            const useThreeCol = totalCols >= 20;
            const useTwoCol = !useThreeCol && totalCols >= 12;

            const blockStyle = { font: { name: FONT, sz: 7.5 }, alignment: { horizontal: 'left', vertical: 'top', wrapText: true }, border: boxThin };
            const blockRows = 34;

            let col1End, col2Start, col2End, col3Start;
            if (useThreeCol) {
                col1End = Math.max(2, Math.floor(totalCols * 0.30) - 1);
                col2End = Math.max(col1End + 2, Math.floor(totalCols * 0.62) - 1);
                col2Start = col1End + 1;
                col3Start = col2End + 1;
            } else if (useTwoCol) {
                col1End = Math.max(3, Math.floor(totalCols * 0.5) - 1);
                col2Start = col1End + 1;
                col2End = col1End; // codes/reasons folded into guidelines column when only 2 columns fit
                col3Start = col2Start;
            } else {
                col1End = totalCols - 1;
                col2Start = 0; col2End = totalCols - 1;
                col3Start = 0;
            }

            let nextRow = footerStartRow;
            if (useThreeCol) {
                setCell(footerStartRow, 0, guideText, blockStyle);
                merge(footerStartRow, 0, footerStartRow + blockRows - 1, col1End);
                setCell(footerStartRow, col2Start, codesText + '\n\n' + reasonsText, blockStyle);
                merge(footerStartRow, col2Start, footerStartRow + blockRows - 1, col2End);
                nextRow = footerStartRow; // summary starts alongside, in col3
            } else if (useTwoCol) {
                setCell(footerStartRow, 0, guideText + '\n\n' + codesText + '\n\n' + reasonsText, blockStyle);
                merge(footerStartRow, 0, footerStartRow + blockRows - 1, col1End);
                nextRow = footerStartRow;
            } else {
                setCell(footerStartRow, 0, guideText + '\n\n' + codesText + '\n\n' + reasonsText, blockStyle);
                merge(footerStartRow, 0, footerStartRow + blockRows - 1, col1End);
                nextRow = footerStartRow + blockRows + 1;
            }

            // --- Summary + Certification (third column when there's room, otherwise stacked below) ---
            const sc = useThreeCol ? col3Start : (useTwoCol ? col2Start : 0);
            const summaryRightEnd = totalCols - 1;
            const sumLabelStyle = { font: { name: FONT, sz: 7.5, bold: true }, alignment: { horizontal: 'left', vertical: 'center', wrapText: true }, border: boxThin };
            const sumValStyle = { font: { name: FONT, sz: 7.5 }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxThin };
            const sumHeaderStyle = { font: { name: FONT, sz: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: boxMedium };

            let sr = nextRow;
            const maleCol = summaryRightEnd - 2, femaleCol = summaryRightEnd - 1, totalCol = summaryRightEnd;
            const labelEnd = Math.max(sc, maleCol - 1);

            setCell(sr, sc, `Month: ${monthName} ${year}`, sumLabelStyle);
            merge(sr, sc, sr, Math.floor((sc + summaryRightEnd) / 2));
            setCell(sr, Math.floor((sc + summaryRightEnd) / 2) + 1, `No. of Days of Classes: ${schoolDaysCount}`, sumLabelStyle);
            merge(sr, Math.floor((sc + summaryRightEnd) / 2) + 1, sr, summaryRightEnd);
            sr++;

            setCell(sr, sc, 'Summary for the Month', sumHeaderStyle);
            merge(sr, sc, sr, summaryRightEnd); sr++;

            setCell(sr, sc, '', sumLabelStyle);
            if (labelEnd > sc) merge(sr, sc, sr, labelEnd);
            setCell(sr, maleCol, 'Male', sumHeaderStyle);
            setCell(sr, femaleCol, 'Female', sumHeaderStyle);
            setCell(sr, totalCol, 'Total', sumHeaderStyle); sr++;

            const maleCount = maleInfo ? maleInfo.count : 0;
            const femaleCount = femaleInfo ? femaleInfo.count : 0;

            function summaryRow(label, mVal, fVal, tVal) {
                setCell(sr, sc, label, sumLabelStyle);
                if (labelEnd > sc) merge(sr, sc, sr, labelEnd);
                setCell(sr, maleCol, mVal, sumValStyle);
                setCell(sr, femaleCol, fVal, sumValStyle);
                setCell(sr, totalCol, tVal, sumValStyle);
                sr++;
            }
            // "Enrolment as of 1st Friday" and "Registered Learner as of end of month" both use the
            // current roster - this app doesn't keep a historical snapshot of enrollment on a specific
            // date, so the current count is the closest available figure for both.
            summaryRow(`Enrolment as of (1st Friday of ${monthName})*`, maleCount, femaleCount, students.length);
            summaryRow('Late Enrollment during the month (beyond cut-off)', '', '', '');
            summaryRow('Registered Learner as of end of the month*', maleCount, femaleCount, students.length);
            summaryRow('Percentage of Enrolment as of end of the month', maleCount > 0 ? '100%' : '', femaleCount > 0 ? '100%' : '', '100%');

            const maleADA = (maleInfo && schoolDaysCount > 0) ? (maleInfo.totalPresent / schoolDaysCount) : 0;
            const femaleADA = (femaleInfo && schoolDaysCount > 0) ? (femaleInfo.totalPresent / schoolDaysCount) : 0;
            const totalADA = schoolDaysCount > 0 ? (grandTotalPresent / schoolDaysCount) : 0;
            summaryRow('Average Daily Attendance', maleInfo ? maleADA.toFixed(1) : '', femaleInfo ? femaleADA.toFixed(1) : '', totalADA.toFixed(1));

            const malePct = maleCount > 0 ? (maleADA / maleCount * 100) : 0;
            const femalePct = femaleCount > 0 ? (femaleADA / femaleCount * 100) : 0;
            const totalPct = students.length > 0 ? (totalADA / students.length * 100) : 0;
            summaryRow('Percentage of Attendance for the Month', maleInfo ? malePct.toFixed(1) + '%' : '', femaleInfo ? femalePct.toFixed(1) + '%' : '', totalPct.toFixed(1) + '%');

            summaryRow('Number of Students with 5 Consecutive Days of Absences', male5, female5, male5 + female5);
            summaryRow('Drop Out', '', '', '');
            summaryRow('Transferred Out', '', '', '');
            summaryRow('Transferred In', '', '', '');
            sr++;

            setCell(sr, sc, '* Based on current class roster - this app does not keep a dated enrollment snapshot.', { font: { name: FONT, sz: 7, italic: true }, alignment: { horizontal: 'left', wrapText: true } });
            merge(sr, sc, sr, summaryRightEnd);
            sr += 2;

            setCell(sr, sc, 'I certify that this is a true and correct report.', { font: { name: FONT, sz: 9, italic: true } });
            merge(sr, sc, sr, summaryRightEnd);
            sr += 3;

            const sigNameStyle = { font: { name: FONT, sz: 10, bold: true }, alignment: { horizontal: 'center' }, border: { bottom: medium } };
            const sigLabelStyle = { font: { name: FONT, sz: 8 }, alignment: { horizontal: 'center' } };
            setCell(sr, sc, cls.sf2Info.adviserName || '', sigNameStyle);
            merge(sr, sc, sr, summaryRightEnd); sr++;
            setCell(sr, sc, '(Signature of Teacher over Printed Name)', sigLabelStyle);
            merge(sr, sc, sr, summaryRightEnd); sr += 3;

            setCell(sr, sc, 'Attested by:', { font: { name: FONT, sz: 9 } });
            merge(sr, sc, sr, summaryRightEnd); sr++;
            setCell(sr, sc, cls.sf2Info.schoolHeadName || '', sigNameStyle);
            merge(sr, sc, sr, summaryRightEnd); sr++;
            setCell(sr, sc, '(Signature of School Head over Printed Name)', sigLabelStyle);
            merge(sr, sc, sr, summaryRightEnd);

            r = useTwoCol ? Math.max(footerStartRow + blockRows, sr) + 1 : (useThreeCol ? Math.max(footerStartRow + blockRows, sr) + 1 : sr + 1);
            setCell(r, 0, 'School Form 2: Page ___ of ___', { font: { name: FONT, sz: 8, italic: true } });
            merge(r, 0, r, totalCols - 1);

            const range = { s: { r: 0, c: 0 }, e: { r: r, c: totalCols - 1 } };
            ws['!ref'] = XLSX.utils.encode_range(range);
            ws['!merges'] = merges;
            ws['!cols'] = [{ wch: 30 }, ...Array(numDateCols).fill({ wch: 4 }), { wch: 7 }, { wch: 7 }, { wch: 22 }];
            ws['!rows'] = [{ hpt: 26 }];
            ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, scale: 100 };
            ws['!margins'] = { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 };

            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'SF2');
            XLSX.writeFile(wb, `SF2-${(cls.name || 'Class').replace(/[^a-z0-9]+/gi, '-')}-${monthName}-${year}.xlsx`);

            closeModal('sf2ReportModal');
            showToast('SF2 report generated!');
        }

        // --- Parent/Guardian Letter Generator (absence notice + incident report, exported to Word) ---
        const FILIPINO_MONTHS = ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre'];
        function formatDateFilipino(date) {
            return `${FILIPINO_MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
        }
        function formatTimeFilipino(timeStr) {
            if (!timeStr) return '';
            const [h, m] = timeStr.split(':').map(Number);
            const displayHour = ((h + 11) % 12) + 1;
            const suffix = h < 12 ? 'ng umaga' : (h < 18 ? 'ng hapon' : 'ng gabi');
            return `${displayHour}:${String(m).padStart(2, '0')} ${suffix}`;
        }

        function openLetterModal(studentId) {
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;
            const cls = getCurrentClass();
            const period = getActivePeriod(cls);
            const counts = getStudentAttendanceCounts(studentId, period);

            document.getElementById('letterStudentId').value = studentId;
            document.getElementById('letterStudentName').textContent = `${student.firstName} ${student.lastName}`;
            document.getElementById('letterStudentMeta').textContent = `Absences this period (${PERIOD_LABELS[period] || period}): ${counts.Absent} day(s)`;
            document.getElementById('letterIncludeAbsence').checked = counts.Absent > 0;
            document.getElementById('letterIncludeAbsence').dataset.count = counts.Absent;

            const hasIncidents = getIncidentsForStudent(studentId).length > 0;
            document.getElementById('letterIncludeIncidents').checked = hasIncidents;
            document.getElementById('letterIncludeIncidents').disabled = !hasIncidents;
            renderLetterIncidentChecklist();

            document.getElementById('letterMeetingDate').value = '';
            document.getElementById('letterMeetingTime').value = '';

            const info = cls.letterInfo || {};
            const profile = getTeacherProfile();
            document.getElementById('letterTeacherName').value = info.teacherName || profile.fullName || cls.sf2Info?.adviserName || '';
            document.getElementById('letterPosition').value = info.position || profile.position || '';
            document.getElementById('letterSchoolName').value = info.schoolName || profile.schoolName || cls.sf2Info?.schoolName || '';
            document.getElementById('letterCityMunicipality').value = info.cityMunicipality || profile.cityMunicipality || '';
            document.getElementById('letterContactNumber').value = info.contactNumber || profile.contactNumber || '';

            openModal('letterModal');
        }

        function renderLetterIncidentChecklist() {
            const studentId = document.getElementById('letterStudentId').value;
            const container = document.getElementById('letterIncidentChecklist');
            const include = document.getElementById('letterIncludeIncidents').checked;
            if (!include) { container.innerHTML = ''; return; }

            const incidents = getIncidentsForStudent(studentId);
            if (incidents.length === 0) {
                container.innerHTML = '<p class="text-xs text-slate-400">No incidents logged for this student.</p>';
                return;
            }
            container.innerHTML = incidents.map(inc => `
                <label class="flex items-start gap-2 text-xs text-slate-600">
                    <input type="checkbox" class="letter-incident-check mt-0.5 rounded" value="${inc.id}" checked>
                    <span><span class="font-semibold">${inc.date}</span> — ${inc.category}: ${inc.description}</span>
                </label>
            `).join('');
        }

        async function generateParentLetter() {
            if (typeof docx === 'undefined') {
                showToast('The Word document library has not finished loading (needs internet access). Please check your connection and try again in a moment.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }
            const studentId = document.getElementById('letterStudentId').value;
            const student = appData.students.find(s => s.id === studentId);
            if (!student) return;
            const cls = getCurrentClass();
            const studentName = `${student.firstName} ${student.lastName}`;
            const gradeSection = [cls.gradeLevel, (cls.sf2Info && cls.sf2Info.section) || cls.name].filter(Boolean).join(' - ');

            const includeAbsence = document.getElementById('letterIncludeAbsence').checked;
            const absenceCount = parseInt(document.getElementById('letterIncludeAbsence').dataset.count, 10) || 0;
            const includeIncidents = document.getElementById('letterIncludeIncidents').checked;
            const selectedIncidentIds = includeIncidents
                ? Array.from(document.querySelectorAll('.letter-incident-check:checked')).map(el => el.value)
                : [];
            const incidents = getIncidentsForStudent(studentId).filter(inc => selectedIncidentIds.includes(inc.id));

            if (!includeAbsence && incidents.length === 0) {
                showToast('Select at least an absence notice or one incident to include.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }

            const meetingDateVal = document.getElementById('letterMeetingDate').value;
            const meetingDate = meetingDateVal ? formatDateFilipino(new Date(meetingDateVal + 'T00:00:00')) : '';
            const meetingTime = formatTimeFilipino(document.getElementById('letterMeetingTime').value);

            const teacherName = document.getElementById('letterTeacherName').value.trim();
            const position = document.getElementById('letterPosition').value.trim();
            const schoolName = document.getElementById('letterSchoolName').value.trim();
            const cityMunicipality = document.getElementById('letterCityMunicipality').value.trim();
            const contactNumber = document.getElementById('letterContactNumber').value.trim();

            // Remember the signature block for next time.
            cls.letterInfo = { teacherName, position, schoolName, contactNumber, cityMunicipality };
            saveToStorage();

            const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, VerticalAlign } = docx;

            // Justified body paragraph, first-line indented - matches the reference letter's style.
            function bodyP(text, opts = {}) {
                return new Paragraph({
                    alignment: AlignmentType.JUSTIFIED,
                    spacing: { after: 160 },
                    indent: opts.noIndent ? undefined : { firstLine: 720 },
                    children: [new TextRun({ text, font: 'Arial', size: 22 })]
                });
            }
            function centerP(text, opts = {}) {
                return new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: opts.after !== undefined ? opts.after : 0 },
                    children: [new TextRun({ text, font: 'Arial', bold: !!opts.bold, italics: !!opts.italics, size: opts.size || 22 })]
                });
            }

            const children = [];
            children.push(centerP('REPUBLIC OF THE PHILIPPINES', { bold: true, size: 22 }));
            children.push(centerP('DEPARTMENT OF EDUCATION', { bold: true, size: 22 }));
            children.push(centerP((schoolName || 'Pangalan ng Paaralan').toUpperCase(), { bold: true, size: 24 }));
            if (cityMunicipality) children.push(centerP(cityMunicipality, { italics: true }));
            children.push(new Paragraph({ children: [] }));
            children.push(new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: `Petsa: ${formatDateFilipino(new Date())}`, font: 'Arial', size: 22 })]
            }));
            children.push(new Paragraph({ children: [] }));

            children.push(new Paragraph({
                children: [new TextRun({ text: 'Mahal na Magulang/Tagapag-alaga,', bold: true, font: 'Arial', size: 22 })]
            }));
            children.push(bodyP('Magandang araw po.'));

            // Opening paragraph - adapts to absence-only, incident-only, or both, closely following the
            // reference letter's exact wording and simply substituting in the real student/class data.
            const gradeSectionText = gradeSection || '____________________';
            if (includeAbsence && incidents.length > 0) {
                children.push(bodyP(`Ang liham na ito ay ipinaaabot po namin sa inyo upang ipabatid ang madalas na pagliban at ilang insidenteng naitala kaugnay ng pag-uugali ng inyong anak na si ${studentName}, mula sa Baitang at Seksyon ${gradeSectionText}. Batay sa talaan ng pagdalo, ang inyong anak ay nakapagtala na ng ${absenceCount} na araw ng pagliban ngayong markahan. Bukod dito, narito rin ang mga insidenteng naitala kaugnay sa kanyang pag-uugali sa paaralan:`));
            } else if (includeAbsence) {
                children.push(bodyP(`Ang liham na ito ay ipinaaabot po namin sa inyo upang ipabatid ang madalas na pagliban ng inyong anak na si ${studentName}, mula sa Baitang at Seksyon ${gradeSectionText}. Batay sa talaan ng pagdalo, ang inyong anak ay nakapagtala na ng ${absenceCount} na araw ng pagliban ngayong markahan, na maaaring makaapekto sa kanyang pagkatuto, pagganap sa mga gawain, at patuloy na pag-unlad sa paaralan.`));
            } else {
                children.push(bodyP(`Ang liham na ito ay ipinaaabot po namin sa inyo upang ipabatid ang ilang insidenteng naitala kaugnay ng pag-uugali ng inyong anak na si ${studentName}, mula sa Baitang at Seksyon ${gradeSectionText}. Batay sa mga talaang naitala, ang inyong anak ay nasangkot sa mga sumusunod na pangyayari:`));
            }

            if (incidents.length > 0) {
                incidents.forEach(inc => {
                    children.push(new Paragraph({
                        alignment: AlignmentType.JUSTIFIED,
                        spacing: { after: 100 },
                        indent: { left: 720 },
                        children: [new TextRun({ text: `•  ${inc.date} — ${inc.category}: ${inc.description}`, font: 'Arial', size: 21 })]
                    }));
                    if (inc.actionTaken) {
                        children.push(new Paragraph({
                            alignment: AlignmentType.JUSTIFIED,
                            spacing: { after: 100 },
                            indent: { left: 720 },
                            children: [new TextRun({ text: `Aksyong Ginawa: ${inc.actionTaken}`, italics: true, font: 'Arial', size: 21 })]
                        }));
                    }
                });
                if (includeAbsence) {
                    children.push(bodyP('Ang mga pangyayaring ito, kasabay ng kanyang pagliban, ay maaaring makaapekto sa kanyang pagkatuto, pagganap sa mga gawain, at patuloy na pag-unlad sa paaralan.', { noIndent: true }));
                } else {
                    children.push(bodyP('Ang mga pangyayaring ito ay maaaring makaapekto sa kanyang pagkatuto, pakikisalamuha, at patuloy na pag-unlad sa paaralan.', { noIndent: true }));
                }
            }

            // Second paragraph - the reference's attendance-importance paragraph when absences are
            // involved, or a parallel conduct-importance paragraph when the letter is incident-only.
            if (includeAbsence) {
                children.push(bodyP('Ang regular na pagpasok sa klase ay mahalaga upang masundan ng inyong anak ang mga aralin, makalahok sa mga talakayan at gawain, at maisumite ang mga kinakailangang gawain sa oras. Ang paulit-ulit na pagliban ay maaaring magdulot ng mga araling hindi matutuhan o hindi matapos, na maaaring makaapekto sa kanyang akademikong pagganap.'));
            } else {
                children.push(bodyP('Ang wastong pag-uugali sa loob ng paaralan ay mahalaga upang mapanatili ang maayos na kapaligiran sa pag-aaral, hindi lamang para sa kanyang sarili kundi pati na rin sa kanyang mga kaklase. Ang paulit-ulit na paglabag sa mga alituntunin ay maaaring makaapekto sa kanyang pakikisalamuha at pagganap sa paaralan.'));
            }

            children.push(bodyP('Nais po naming makipagtulungan sa inyo upang matukoy at matugunan ang mga dahilan ng nabanggit na alalahanin. Hinihiling po namin ang inyong pakikipag-ugnayan at suporta upang matulungan siyang maging mas responsable sa kanyang pag-aaral.'));

            let contactPara = 'Kung may mga suliranin o kalagayang nakaaapekto sa inyong anak, mangyari po lamang na ipagbigay-alam ito sa guro upang mapag-usapan at, kung kinakailangan, mahanapan ng angkop na paraan ng pagtulong.';
            if (meetingDate) {
                contactPara += ` Kung maaari po, maaari rin tayong magkita sa paaralan sa ${meetingDate}${meetingTime ? ', ' + meetingTime : ''}, upang mas mapag-usapan ito nang harapan.`;
            }
            children.push(bodyP(contactPara));

            children.push(bodyP('Umaasa po kami sa inyong pakikiisa at suporta para sa kapakanan at tagumpay ng inyong anak. Maraming salamat po sa inyong pang-unawa at pakikipagtulungan.'));

            children.push(new Paragraph({
                spacing: { before: 200 },
                children: [new TextRun({ text: 'Lubos na gumagalang,', bold: true, font: 'Arial', size: 22 })]
            }));
            children.push(new Paragraph({ children: [] }));
            const sigLines = [new TextRun({ text: '_______________________________', font: 'Arial', size: 22 })];
            sigLines.push(new TextRun({ text: teacherName || 'GURO / ADVISER', bold: true, font: 'Arial', size: 22, break: 1 }));
            sigLines.push(new TextRun({ text: position || 'Guro / Adviser', font: 'Arial', size: 22, break: 1 }));
            if (contactNumber) sigLines.push(new TextRun({ text: contactNumber, font: 'Arial', size: 22, break: 1 }));
            children.push(new Paragraph({ children: sigLines }));
            children.push(new Paragraph({ children: [] }));

            children.push(centerP('ACKNOWLEDGEMENT RECEIPT', { bold: true, size: 22 }));

            const subjectPhrase = includeAbsence && incidents.length > 0 ? 'madalas na pagliban at ilang insidenteng naitala'
                : includeAbsence ? 'madalas na pagliban'
                : 'ilang insidenteng naitala';
            children.push(new Paragraph({
                alignment: AlignmentType.JUSTIFIED,
                spacing: { after: 160 },
                children: [new TextRun({ text: `Ipinahahayag ko na natanggap ko at nabasa ang liham na ito hinggil sa ${subjectPhrase} ng aking anak. Nauunawaan ko ang kahalagahan nito at nakahanda akong makipagtulungan sa guro at paaralan upang matugunan ang isyung ito.`, font: 'Arial', size: 22 })]
            }));
            children.push(new Paragraph({ children: [] }));

            function ackRow(label, value) {
                const cellStyle = { width: { size: 4680, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, margins: { top: 60, bottom: 60, left: 100, right: 100 } };
                return new TableRow({
                    children: [
                        new TableCell({ ...cellStyle, children: [new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: label, bold: true, font: 'Arial', size: 21 })] })] }),
                        new TableCell({ ...cellStyle, children: [new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: value || '_________________________________', font: 'Arial', size: 21 })] })] })
                    ]
                });
            }
            children.push(new Table({
                alignment: AlignmentType.CENTER,
                width: { size: 9360, type: WidthType.DXA },
                columnWidths: [4680, 4680],
                borders: {
                    top: { style: 'none', size: 0, color: 'FFFFFF' }, bottom: { style: 'none', size: 0, color: 'FFFFFF' },
                    left: { style: 'none', size: 0, color: 'FFFFFF' }, right: { style: 'none', size: 0, color: 'FFFFFF' },
                    insideHorizontal: { style: 'none', size: 0, color: 'FFFFFF' }, insideVertical: { style: 'none', size: 0, color: 'FFFFFF' }
                },
                rows: [
                    ackRow('Pangalan ng Mag-aaral:', studentName),
                    ackRow('Pangalan ng Magulang/Tagapag-alaga:', ''),
                    ackRow('Lagda:', ''),
                    ackRow('Petsa ng Pagtanggap:', '')
                ]
            }));

            const doc = new Document({
                sections: [{
                    properties: { page: { margin: { top: 1152, bottom: 1152, left: 1440, right: 1440 } } },
                    children
                }]
            });

            try {
                const blob = await Packer.toBlob(doc);
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                const safeName = studentName.replace(/[^a-z0-9]+/gi, '-');
                a.href = url;
                a.download = `Liham-${safeName}-${formatDateLocal(new Date())}.docx`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                closeModal('letterModal');
                showToast('Letter downloaded as a Word document!');
            } catch (err) {
                console.error(err);
                showToast('Could not generate the Word document.', 'fa-solid fa-triangle-exclamation text-rose-400');
            }
        }

        // ============================================================
        // EXAM MAKER & CHECKER
        // ============================================================
        const EXAM_ALL_LETTERS = ['A', 'B', 'C', 'D', 'E'];
        function examGetOptionLabels(optionsPerItem) {
            if (optionsPerItem === 'TF') return ['T', 'F'];
            return EXAM_ALL_LETTERS.slice(0, parseInt(optionsPerItem, 10) || 4);
        }

        // --- Multi-section support (e.g. Section 1: Multiple Choice, Section 2: True/False,
        // both printed on the same sheet). ex.sections is the source of truth going forward;
        // ex.numItems / ex.optionsPerItem are kept in sync as aggregate/legacy values so older
        // single-section exams and any code that still reads them keep working unchanged.
        function examSectionLabels(sec) {
            if (!sec) return EXAM_ALL_LETTERS.slice(0, 4);
            if (sec.type === 'TF') return ['T', 'F'];
            if (sec.type === 'MATCH') return EXAM_ALL_LETTERS.slice(0, 5);
            return EXAM_ALL_LETTERS.slice(0, parseInt(sec.optionsPerItem, 10) || 4);
        }
        function examGetSections(ex) {
            if (ex && Array.isArray(ex.sections) && ex.sections.length) return ex.sections;
            if (ex) return [{ type: ex.optionsPerItem === 'TF' ? 'TF' : (ex.type === 'MATCH' || ex.type === 'Matching Type' ? 'MATCH' : 'MC'), optionsPerItem: (ex.type === 'MATCH' || ex.type === 'Matching Type') ? '5' : (ex.optionsPerItem || '4'), numItems: ex.numItems || 0 }];
            return [{ type: 'MC', optionsPerItem: '4', numItems: 20 }];
        }
        function examSectionsTotalItems(sections) {
            return (sections || []).reduce((sum, s) => sum + (parseInt(s.numItems, 10) || 0), 0);
        }
        function examAllLabelsForSections(sections) {
            const set = [];
            (sections || []).forEach(sec => examSectionLabels(sec).forEach(l => { if (!set.includes(l)) set.push(l); }));
            return set;
        }
        // Which option labels apply to item `index` (0-based, across all sections combined).
        function examItemLabels(sections, index) {
            let idx = index;
            for (const sec of (sections || [])) {
                const n = parseInt(sec.numItems, 10) || 0;
                if (idx < n) return examSectionLabels(sec);
                idx -= n;
            }
            return sections && sections.length ? examSectionLabels(sections[sections.length - 1]) : EXAM_ALL_LETTERS.slice(0, 4);
        }
        function examSectionsSummary(sections) {
            if (!sections || sections.length <= 1) {
                const sec = (sections && sections[0]) || { type: 'MC', optionsPerItem: '4', numItems: 0 };
                return `${sec.numItems} items &bull; ${examSectionLabels(sec).join('/')}`;
            }
            return sections.map(s => `${s.numItems} ${s.type === 'TF' ? 'T/F' : s.type === 'MATCH' ? 'Matching A-E' : examSectionLabels(s).join('/')}`).join(' + ');
        }

        // Single source of truth for where every corner marker, the QR code, every section
        // header, and every answer box sits on a printed sheet, expressed as fractions (0-1) of
        // one quadrant. Both the Word generator and the camera scanner use this exact function,
        // so what gets printed always matches what the scanner expects to find.
        function examComputeBubbleLayout(sections) {
            sections = (sections && sections.length) ? sections : [{ type: 'MC', optionsPerItem: '4', numItems: 20 }];
            const corners = [
                { corner: 'TL', xFrac: 0.05, yFrac: 0.045 },
                { corner: 'TR', xFrac: 0.95, yFrac: 0.045 },
                { corner: 'BL', xFrac: 0.05, yFrac: 0.955 },
                { corner: 'BR', xFrac: 0.95, yFrac: 0.955 }
            ];
            const qr = { xFrac: 0.75, yFrac: 0.06, wFrac: 0.17, hFrac: 0.17 };
            // Compact, single-spaced answer grid. The number of columns is calculated from
            // the number of items so the bubbles stay comfortably separated while using the
            // available height efficiently (2 columns for small tests, then progressively more).
            const gridTop = 0.335, gridBottom = 0.935, gridLeft = 0.055, gridRight = 0.945;
            const sectionHeaderFrac = 0.040; // compact single-line section/column header area

            const totalItems = Math.max(1, examSectionsTotalItems(sections));
            const availableH = gridBottom - gridTop;
            const headerBudget = Math.min(availableH * 0.6, sectionHeaderFrac * sections.length);
            const bodyBudget = availableH - headerBudget;

            const items = [];
            const sectionMeta = [];
            let cursorY = gridTop;
            let itemCounter = 0;
            sections.forEach((sec, sIdx) => {
                const labels = examSectionLabels(sec);
                const secItems = Math.max(0, parseInt(sec.numItems, 10) || 0);
                const secHeaderH = headerBudget / sections.length;
                const secBodyH = bodyBudget * (secItems / totalItems);
                const secTop = cursorY;
                const secBodyTop = secTop + secHeaderH;
                const secBottom = secBodyTop + secBodyH;

                // Automatically choose a compact column count. Keep each column at roughly
                // 7-12 rows whenever possible, avoiding tiny or overlapping bubbles.
                const preferredRows = secItems <= 12 ? secItems : secItems <= 24 ? 12 : secItems <= 36 ? 12 : secItems <= 60 ? 12 : 14;
                const numCols = Math.max(1, Math.ceil(secItems / preferredRows));
                const rowsPerCol = Math.max(1, Math.ceil(secItems / numCols));
                const colWidth = (gridRight - gridLeft) / numCols;
                const rowHeight = secItems > 0 ? secBodyH / rowsPerCol : secBodyH;

                const colHeaders = [];
                for (let col = 0; col < numCols; col++) {
                    const colLeft = gridLeft + col * colWidth;
                    const numberWidth = colWidth * 0.20;
                    const optionsLeft = colLeft + numberWidth;
                    const optionsWidth = colWidth * 0.78;
                    const spacing = optionsWidth / labels.length;
                    colHeaders.push({
                        labels: labels.map((label, oi) => ({ label, xFrac: optionsLeft + spacing * oi + spacing / 2 })),
                        yFrac: secTop + secHeaderH * 0.82
                    });
                }

                for (let i = 0; i < secItems; i++) {
                    const col = Math.floor(i / rowsPerCol);
                    const rowInCol = i % rowsPerCol;
                    const colLeft = gridLeft + col * colWidth;
                    const rowCenterY = secBodyTop + rowInCol * rowHeight + rowHeight / 2;
                    const numberWidth = colWidth * 0.20;
                    const optionsLeft = colLeft + numberWidth;
                    const optionsWidth = colWidth * 0.78;
                    const spacing = optionsWidth / labels.length;
                    const options = labels.map((label, oi) => ({
                        label,
                        xFrac: optionsLeft + spacing * oi + spacing / 2,
                        yFrac: rowCenterY,
                        boxWidthFrac: Math.min(0.095, spacing * 0.82)
                    }));
                    items.push({ item: ++itemCounter, sectionIndex: sIdx, numberXFrac: colLeft + numberWidth * 0.42, numberYFrac: rowCenterY, rowHeightFrac: rowHeight, options });
                }

                sectionMeta.push({
                    index: sIdx,
                    type: sec.type === 'TF' ? 'TF' : sec.type === 'MATCH' ? 'MATCH' : 'MC',
                    title: sections.length > 1 ? `Section ${sIdx + 1} \u2014 ${sec.type === 'TF' ? 'True / False' : sec.type === 'MATCH' ? 'Matching Type' : 'Multiple Choice'}` : '',
                    titleYFrac: secTop + secHeaderH * 0.28,
                    colHeaders,
                    top: secTop, bottom: secBottom
                });
                cursorY = secBottom;
            });
            return { corners, qr, items, sections: sectionMeta, gridTop, gridBottom, gridLeft, gridRight };
        }

        function examQrDataUrl(payload) {
            const text = JSON.stringify(payload);
            let qr = null;
            for (let typeNumber = 4; typeNumber <= 30 && !qr; typeNumber++) {
                try {
                    const candidate = qrcode(typeNumber, 'M');
                    candidate.addData(text);
                    candidate.make();
                    qr = candidate;
                } catch (e) { /* try a larger type number */ }
            }
            return qr ? qr.createDataURL(6, 0) : null;
        }

        function examDataUrlToBytes(dataUrl) {
            const base64 = dataUrl.split(',')[1];
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            return bytes;
        }

        // --- Exam list & CRUD ---
        function getExamsForCurrentClass() {
            const exams = appData.exams.filter(ex => ex.classId === appData.currentClassId);
            exams.forEach(ex => { if (!ex.category) ex.category = 'Exam'; if (!ex.subcategory) ex.subcategory = ex.category === 'Quiz' ? 'Quiz' : 'Exam'; if (!ex.dateGiven) ex.dateGiven = ''; if (!ex.assessmentId) examEnsureEclassAssessment(ex); });
            return exams.sort((a, b) => b.createdAt - a.createdAt);
        }

        function examResponseCountFor(examId) {
            return appData.examResponses.filter(r => r.examId === examId).length;
        }

        function examSafeText(value) { return String(value == null ? '' : value).replace(/[&<>\"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[ch])); }
        function renderExamToolTab() {
            const container = document.getElementById('examListContainer');
            const exams = getExamsForCurrentClass();
            if (!container) return;
            if (exams.length === 0) {
                container.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-10 text-center text-slate-400"><i class="fa-solid fa-file-pen text-4xl mb-2 opacity-50"></i><p class="font-medium">No exams yet.</p><p class="text-xs mt-1">Create an exam to generate answer sheets, set an answer key, check student responses, and analyze results.</p><button onclick="examOpenEditor(null)" class="mt-4 px-4 py-2 bg-brand-600 text-white rounded-lg text-xs font-semibold"><i class="fa-solid fa-plus mr-1"></i>Create First Exam</button></div>`;
            } else {
                const students = getStudentsForCurrentClass();
                container.innerHTML = exams.map(ex => {
                    const count = examResponseCountFor(ex.id);
                    return `<div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div class="min-w-0"><p class="font-bold text-slate-800 truncate">${examSafeText(ex.title || 'Untitled exam')}</p><p class="text-xs text-slate-500 mt-0.5">${examSafeText(ex.subcategory || (ex.category === 'Quiz' ? 'Quiz' : 'Exam'))} &bull; ${examSectionsSummary(examGetSections(ex))} &bull; ${examSafeText(PERIOD_LABELS[ex.period] || ex.period || '')} &bull; ${count}/${students.length} recorded</p></div><div class="flex items-center gap-1.5 flex-wrap flex-shrink-0"><button onclick="examOpenSheetGenModal('${ex.id}')" class="px-2.5 py-1.5 bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-100 text-xs font-semibold rounded-lg" title="Generate Answer Sheets"><i class="fa-solid fa-print"></i> Sheets</button><button onclick="examStartScan('${ex.id}')" class="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold rounded-lg" title="Scan Answers"><i class="fa-solid fa-camera"></i> Scan</button><button onclick="examOpenUploadScan('${ex.id}')" class="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold rounded-lg" title="Upload Answer Sheet Photo"><i class="fa-solid fa-image"></i> Upload</button><button onclick="examOpenAnswerKey('${ex.id}')" class="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-semibold rounded-lg" title="Answer Key"><i class="fa-solid fa-key"></i> Key</button><button onclick="examOpenAnalysis('${ex.id}')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg" title="Item Analysis"><i class="fa-solid fa-chart-simple"></i> Analysis</button><button onclick="examOpenEditor('${ex.id}')" class="w-8 h-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg" title="Edit"><i class="fa-solid fa-pen"></i></button><button onclick="examDeleteExam('${ex.id}')" class="w-8 h-8 inline-flex items-center justify-center text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg" title="Delete"><i class="fa-solid fa-trash"></i></button></div></div>`;
                }).join('');
            }
            renderExamCheckerList();
            renderExamAnswerKeyList();
            renderExamAnalysisList();
        }

        // In-memory list of sections/parts while the exam editor is open. Each entry is
        // { type: 'MC'|'TF', optionsPerItem: '2'..'5', numItems: n }.
        let examEditorParts = [{ type: 'MC', optionsPerItem: '4', numItems: 20 }];

        function examOpenEditor(examId) {
            const cls = getCurrentClass();
            const periodSelect = document.getElementById('examPeriod');
            periodSelect.innerHTML = getPeriodsForClass(cls).map(p => `<option value="${p}">${PERIOD_LABELS[p] || p}</option>`).join('');

            if (examId) {
                const ex = appData.exams.find(e => e.id === examId);
                if (!ex) return;
                document.getElementById('examEditorTitle').textContent = 'Edit Exam';
                document.getElementById('examEditingId').value = ex.id;
                document.getElementById('examTitle').value = ex.title;
                document.getElementById('examCategory').value = ex.category || 'Exam';
                document.getElementById('examDate').value = ex.dateGiven || '';
                document.getElementById('examSubcategory').value = ex.subcategory || 'Quarterly Exam';
                periodSelect.value = ex.period;
                document.getElementById('examPoints').value = ex.pointsPerItem;
                examEditorParts = examGetSections(ex).map(s => ({ type: s.type === 'TF' ? 'TF' : s.type === 'MATCH' ? 'MATCH' : 'MC', optionsPerItem: s.type === 'MATCH' ? '5' : (s.optionsPerItem || '4'), numItems: s.numItems || 1 }));
                document.getElementById('examApplyAllSections').checked = false;
                document.getElementById('examApplyAllSectionsWrap').classList.add('hidden');
                examRenderPartsList();
            } else {
                document.getElementById('examEditorTitle').textContent = 'Create Exam';
                document.getElementById('examEditingId').value = '';
                document.getElementById('examTitle').value = '';
                document.getElementById('examCategory').value = 'Exam';
                document.getElementById('examDate').value = new Date().toISOString().slice(0,10);
                document.getElementById('examSubcategory').value = 'Quarterly Exam';
                periodSelect.value = cls.activePeriod;
                document.getElementById('examPoints').value = 1;
                examEditorParts = [{ type: 'MC', optionsPerItem: '4', numItems: 20 }];
                document.getElementById('examApplyAllSections').checked = false;
                document.getElementById('examApplyAllSectionsWrap').classList.remove('hidden');
                examRenderPartsList();
            }
            openModal('examEditorModal');
        }

        function examRenderPartsList() {
            const wrap = document.getElementById('examPartsList');
            if (!wrap) return;
            wrap.innerHTML = examEditorParts.map((part, i) => `
                <div class="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg p-2">
                    <span class="text-[11px] font-bold text-slate-500 w-12 flex-shrink-0">${examEditorParts.length > 1 ? 'Sec ' + (i + 1) : 'Items'}</span>
                    <select onchange="examUpdatePart(${i}, 'type', this.value)" class="text-xs border border-slate-300 rounded-lg p-1.5 flex-1 min-w-0">
                        <option value="MC" ${part.type === 'MC' ? 'selected' : ''}>Multiple Choice</option>
                        <option value="TF" ${part.type === 'TF' ? 'selected' : ''}>True / False</option>
                        <option value="MATCH" ${part.type === 'MATCH' ? 'selected' : ''}>Matching Type (A-E)</option>
                    </select>
                    <select onchange="examUpdatePart(${i}, 'optionsPerItem', this.value)" class="text-xs border border-slate-300 rounded-lg p-1.5 w-24 flex-shrink-0 ${part.type === 'TF' ? 'invisible' : ''}">
                        <option value="2" ${part.optionsPerItem === '2' ? 'selected' : ''}>A - B</option>
                        <option value="3" ${part.optionsPerItem === '3' ? 'selected' : ''}>A - C</option>
                        <option value="4" ${(!part.optionsPerItem || part.optionsPerItem === '4') ? 'selected' : ''}>A - D</option>
                        <option value="5" ${part.optionsPerItem === '5' ? 'selected' : ''}>A - E</option>
                    </select>
                    <input type="number" value="${part.numItems}" min="1" max="100" onchange="examUpdatePart(${i}, 'numItems', this.value)" class="w-16 text-xs border border-slate-300 rounded-lg p-1.5 flex-shrink-0" placeholder="Items">
                    ${examEditorParts.length > 1 ? `<button type="button" onclick="examRemovePart(${i})" class="w-7 h-7 flex-shrink-0 inline-flex items-center justify-center text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg"><i class="fa-solid fa-trash"></i></button>` : ''}
                </div>
            `).join('');
        }

        function examAddPart() {
            if (examEditorParts.length >= 6) { showToast('Up to 6 sections per sheet.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            examEditorParts.push({ type: 'MC', optionsPerItem: '4', numItems: 10 });
            examRenderPartsList();
            examRenderAnswerKeyGrid();
        }

        function examRemovePart(i) {
            if (examEditorParts.length <= 1) return;
            examEditorParts.splice(i, 1);
            examRenderPartsList();
            examRenderAnswerKeyGrid();
        }

        function examUpdatePart(i, field, value) {
            if (!examEditorParts[i]) return;
            if (field === 'numItems') value = Math.max(1, Math.min(100, parseInt(value, 10) || 1));
            examEditorParts[i][field] = value;
            if (field === 'type' && value === 'MATCH') examEditorParts[i].optionsPerItem = '5';
            if (field === 'type') examRenderPartsList();
            examRenderAnswerKeyGrid();
        }

        function examRenderAnswerKeyGrid(existingKey) {
            const parts = examEditorParts;
            const totalItems = Math.max(1, examSectionsTotalItems(parts));
            const grid = document.getElementById('examAnswerKeyGrid');
            const previous = Array.from(document.querySelectorAll('.exam-key-select')).map(sel => sel.value || '');
            const key = Array.from({ length: totalItems }, (_, i) => (existingKey && existingKey[i]) || previous[i] || '');

            let html = '';
            let offset = 0;
            parts.forEach((part, pIdx) => {
                const labels = examSectionLabels(part);
                const n = Math.max(0, parseInt(part.numItems, 10) || 0);
                if (parts.length > 1) {
                    html += `<p class="text-[11px] font-bold text-slate-500 mt-2 mb-1">Section ${pIdx + 1} \u2014 ${part.type === 'TF' ? 'True/False' : part.type === 'MATCH' ? 'Matching Type' : 'Multiple Choice'}</p>`;
                }
                html += `<table class="exam-answer-key-table">
                    <thead><tr><th>Item</th>${labels.map(l => `<th>${l}</th>`).join('')}</tr></thead>
                    <tbody>
                        ${Array.from({ length: n }, (_, j) => {
                            const i = offset + j;
                            const current = key[i];
                            return `<tr>
                                <td><span class="inline-block min-w-[52px]">${i + 1}</span><input type="hidden" data-key-index="${i}" class="exam-key-select" value="${current}"></td>
                                ${labels.map(l => `<td class="text-center">
                                    <button type="button" data-key-button="${i}-${l}" onclick="examSetAnswerKey(${i}, '${l}')" class="exam-key-button ${current === l ? 'is-selected' : ''}">${l}</button>
                                </td>`).join('')}
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>`;
                offset += n;
            });
            grid.innerHTML = html;
        }

        function examSetAnswerKey(index, value) {
            const input = document.querySelector(`.exam-key-select[data-key-index="${index}"]`);
            if (!input) return;
            input.value = value;
            const labels = examItemLabels(examEditorParts, index);
            labels.forEach(l => {
                const btn = document.querySelector(`[data-key-button="${index}-${l}"]`);
                if (!btn) return;
                btn.classList.toggle('is-selected', l === value);
            });
        }

        function examSaveExam() {
            const editingId = document.getElementById('examEditingId').value;
            const title = document.getElementById('examTitle').value.trim();
            if (!title) { showToast('Enter an exam title.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            const currentClass = getCurrentClass();
            if (!currentClass) { showToast('Select a class/section first.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            const period = document.getElementById('examPeriod').value;
            const category = document.getElementById('examCategory').value === 'Quiz' ? 'Quiz' : 'Exam';
            const subcategory = document.getElementById('examSubcategory').value || 'Other';
            const dateGiven = document.getElementById('examDate').value || new Date().toISOString().slice(0,10);
            const pointsPerItem = parseFloat(document.getElementById('examPoints').value) || 1;
            const sections = examEditorParts.map(p => ({ type: p.type === 'TF' ? 'TF' : p.type === 'MATCH' ? 'MATCH' : 'MC', optionsPerItem: p.type === 'MATCH' ? '5' : (p.optionsPerItem || '4'), numItems: Math.max(1, Math.min(100, parseInt(p.numItems, 10) || 1)) }));
            const numItems = examSectionsTotalItems(sections);
            if (numItems < 1) { showToast('Add at least one item.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            if (numItems > 100) { showToast('Answer sheets support up to 100 items in total.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            const optionsPerItem = sections.length === 1 ? sections[0].optionsPerItem : 'MIXED';
            if (editingId) {
                const ex = appData.exams.find(e => e.id === editingId);
                if (ex) {
                    Object.assign(ex, { title, period, category, subcategory, dateGiven, pointsPerItem, numItems, optionsPerItem, sections });
                    ex.answerKey = Array.isArray(ex.answerKey) ? ex.answerKey.slice(0, numItems) : Array(numItems).fill(null);
                    while (ex.answerKey.length < numItems) ex.answerKey.push(null);
                    if (ex.assessmentId) {
                        const linked = appData.assessments.find(a => a.id === ex.assessmentId);
                        if (linked) Object.assign(linked, { title, category, maxScore: numItems * pointsPerItem, dateGiven, period });
                    }
                    examEnsureEclassAssessment(ex);
                }
                saveToStorage();
                closeModal('examEditorModal');
                renderExamToolTab();
                renderActiveTab();
                showToast('Exam updated and E-Class Record entry synchronized.');
                return;
            }

            const applyAll = !!document.getElementById('examApplyAllSections')?.checked;
            const targets = applyAll
                ? appData.classes.filter(c => String(c.gradeLevel || '') === String(currentClass.gradeLevel || '') && String(c.subject || '').trim().toLowerCase() === String(currentClass.subject || '').trim().toLowerCase())
                : [currentClass];
            const targetClasses = targets.length ? targets : [currentClass];
            const created = [];
            targetClasses.forEach((cls, idx) => {
                const ex = {
                    id: 'exam-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2,7),
                    classId: cls.id, title, period, category, subcategory, dateGiven,
                    numItems, optionsPerItem, sections, answerKey: Array(numItems).fill(null), pointsPerItem, createdAt: Date.now(), assessmentId: null
                };
                appData.exams.push(ex);
                examEnsureEclassAssessment(ex);
                created.push(cls.name || 'Section');
            });
            saveToStorage();
            closeModal('examEditorModal');
            renderExamToolTab();
            renderActiveTab();
            if (applyAll) {
                showToast(`Exam applied to ${created.length} section(s).`, 'fa-solid fa-layer-group text-indigo-500');
            } else {
                showToast(category === 'Quiz' ? 'Exam created under Written Works.' : 'Exam created under Examinations.');
            }
        }

        function examEnsureEclassAssessment(ex) {
            if (!ex) return null;
            if (!Array.isArray(appData.assessments)) appData.assessments = [];
            const category = ex.category === 'Quiz' ? 'Quiz' : 'Exam';
            let assessment = ex.assessmentId ? appData.assessments.find(a => a.id === ex.assessmentId) : null;
            if (!assessment) {
                assessment = appData.assessments.find(a => a.examId === ex.id);
            }
            if (!assessment) {
                assessment = {
                    id: 'asm-exam-' + ex.id,
                    classId: ex.classId,
                    title: ex.title,
                    category,
                    maxScore: ex.numItems * ex.pointsPerItem,
                    dateGiven: ex.dateGiven || '',
                    period: ex.period,
                    examId: ex.id
                };
                appData.assessments.push(assessment);
            } else {
                Object.assign(assessment, {
                    classId: ex.classId, title: ex.title, category,
                    maxScore: ex.numItems * ex.pointsPerItem, dateGiven: ex.dateGiven || '',
                    period: ex.period, examId: ex.id
                });
            }
            ex.assessmentId = assessment.id;
            return assessment;
        }

        function examDeleteExam(examId) {
            if (!confirmDangerousDelete('Delete this exam? All scanned/entered results for it will be deleted too.')) return;
            const ex = appData.exams.find(e => e.id === examId);
            const assessmentId = ex && ex.assessmentId;
            appData.exams = appData.exams.filter(e => e.id !== examId);
            appData.examResponses = appData.examResponses.filter(r => r.examId !== examId);
            if (assessmentId) {
                appData.assessments = appData.assessments.filter(a => a.id !== assessmentId);
                Object.keys(appData.scores || {}).forEach(k => { if (k.endsWith('_' + assessmentId)) delete appData.scores[k]; });
            }
            saveToStorage();
            renderExamToolTab();
            showToast('Exam deleted.');
        }

        // --- Answer sheet generation (Word, 4-up on A4) ---
        function examOpenSheetGenModal(examId) {
            document.getElementById('sheetGenExamId').value = examId;
            examSetSheetGenMode('personalized');
            openModal('examSheetGenModal');
        }

        function examSetSheetGenMode(mode) {
            const isPersonalized = mode === 'personalized';
            document.getElementById('sheetGenModePersonalized').className = `px-3 py-2.5 rounded-lg text-xs font-semibold border-2 ${isPersonalized ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500'}`;
            document.getElementById('sheetGenModeBlank').className = `px-3 py-2.5 rounded-lg text-xs font-semibold border-2 ${!isPersonalized ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500'}`;
            document.getElementById('sheetGenBlankCount').classList.toggle('hidden', isPersonalized);
            document.getElementById('sheetGenModeHint').textContent = isPersonalized
                ? "Prints one sheet per student in the current roster, with their name and a scan-ready QR code already on it - no handwriting to identify later."
                : "Prints blank copies with a scan-ready QR code, but the student's name is written by hand - scanning will ask you to match it to a roster name.";
            document.getElementById('examSheetGenModal').dataset.mode = mode;
        }

        function examBubblePngBytes() {
            if (window.__examBubblePngBytes) return window.__examBubblePngBytes;
            try {
                const c = document.createElement('canvas');
                c.width = 96; c.height = 96;
                const ctx = c.getContext('2d');
                ctx.clearRect(0, 0, 96, 96);
                ctx.strokeStyle = '#111827';
                ctx.lineWidth = 7;
                ctx.beginPath();
                ctx.arc(48, 48, 35, 0, Math.PI * 2);
                ctx.stroke();
                const dataUrl = c.toDataURL('image/png');
                window.__examBubblePngBytes = examDataUrlToBytes(dataUrl);
                return window.__examBubblePngBytes;
            } catch (e) {
                return null;
            }
        }

        // PNG sample generator integrated with the app's live exam model. It deliberately
        // uses examComputeBubbleLayout(), the same coordinate source used by the DOCX generator
        // and OMR scanner, rather than the separate demo widget's hard-coded/random data.
        async function examDownloadPngSample() {
            const examId = document.getElementById('sheetGenExamId')?.value;
            const ex = appData.exams.find(e => e.id === examId);
            if (!ex) { showToast('Select an exam before generating a sheet.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            const mode = document.getElementById('examSheetGenModal')?.dataset.mode || 'personalized';
            const students = getOrderedStudentsForCurrentClass();
            if (mode === 'personalized' && !students.length) { showToast('No students in this class yet.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            const student = mode === 'personalized' ? students[0] : null;
            const layout = examComputeBubbleLayout(examGetSections(ex));
            const W = 1000, H = 1414;
            const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
            const x = f => Math.round(f * W), y = f => Math.round(f * H);
            const line = (x1,y1,x2,y2,sw=2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111827" stroke-width="${sw}"/>`;
            const rect = (xx,yy,ww,hh,fill='none',stroke='#111827',sw=2,rx=0) => `<rect x="${xx}" y="${yy}" width="${ww}" height="${hh}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" rx="${rx}"/>`;
            let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="white"/>`;
            // Four clean square fiducials, kept clear of the student/exam details.
            layout.corners.forEach(c => { const size=26; svg += `<rect x="${x(c.xFrac)-size/2}" y="${y(c.yFrac)-size/2}" width="${size}" height="${size}" fill="#000"/>`; });
            const teacher = getTeacherProfile();
            const cls = getCurrentClass();
            const school = teacher.schoolName || (cls?.sf2Info && cls.sf2Info.schoolName) || (cls?.letterInfo && cls.letterInfo.schoolName) || '';
            svg += `<g font-family="Arial, sans-serif" fill="#111827">`;
            svg += `<text x="${x(.08)}" y="${y(.075)}" font-size="20" font-weight="700">${esc((school || 'ANSWER SHEET').toUpperCase())}</text>`;
            svg += `<text x="${x(.08)}" y="${y(.125)}" font-size="24" font-weight="700">${esc(ex.title)}</text>`;
            svg += `<text x="${x(.08)}" y="${y(.165)}" font-size="15" font-style="italic">${ex.numItems} items • ${ex.pointsPerItem} point(s) per item</text>`;
            svg += `<text x="${x(.08)}" y="${y(.205)}" font-size="16" font-weight="700">NAME:</text>${line(x(.18),y(.211),x(.69),y(.211),1)}`;
            svg += `<text x="${x(.08)}" y="${y(.255)}" font-size="15" font-weight="700">GRADE &amp; SECTION:</text>${line(x(.28),y(.261),x(.52),y(.261),1)}<text x="${x(.56)}" y="${y(.255)}" font-size="15" font-weight="700">DATE:</text>${line(x(.64),y(.261),x(.91),y(.261),1)}`;
            if (student) svg += `<text x="${x(.18)}" y="${y(.205)}" font-size="15">${esc((student.lastName || '') + ', ' + (student.firstName || ''))}</text>`;
            svg += `<text x="${x(.08)}" y="${y(.295)}" font-size="13">Completely shade one circle for each answer. Keep all four corner squares visible when scanning.</text>`;
            svg += `</g>`;
            try {
                const qr = examQrDataUrl({examId:ex.id, studentId:student?.id || null, blankIndex:student ? null : 1});
                if (qr) svg += `<image href="${qr}" x="${x(layout.qr.xFrac)}" y="${y(layout.qr.yFrac)}" width="${x(layout.qr.wFrac)}" height="${y(layout.qr.hFrac)}" preserveAspectRatio="none"/>`;
            } catch (e) { console.warn('PNG QR generation unavailable', e); }
            layout.sections.forEach(sec => {
                if (sec.title) svg += `<text x="${x(layout.gridLeft)}" y="${y(sec.titleYFrac)}" font-family="Arial" font-size="13" font-weight="700" fill="#111827">${esc(sec.title)}</text>`;
                sec.colHeaders.forEach(head => head.labels.forEach(lbl => { svg += `<text x="${x(lbl.xFrac)}" y="${y(head.yFrac)}" text-anchor="middle" font-family="Arial" font-size="13" font-weight="700" fill="#111827">${esc(lbl.label)}</text>`; }));
            });
            layout.items.forEach(item => {
                svg += `<text x="${x(item.numberXFrac)}" y="${y(item.numberYFrac)+5}" text-anchor="middle" font-family="Arial" font-size="13" font-weight="700" fill="#111827">${item.item}.</text>`;
                item.options.forEach(opt => { const r=Math.max(8, Math.min(13, Math.round(opt.boxWidthFrac*W*.36))); svg += `<circle cx="${x(opt.xFrac)}" cy="${y(opt.yFrac)}" r="${r}" fill="white" stroke="#111827" stroke-width="2"/>`; });
            });
            svg += `${line(x(.08),y(.965),x(.92),y(.965),1)}<text x="${x(.08)}" y="${y(.982)}" font-family="Arial" font-size="11" fill="#475569">${esc(ex.title)} • OMR answer sheet</text></svg>`;
            try {
                const blob = new Blob([svg], {type:'image/svg+xml;charset=utf-8'});
                const url = URL.createObjectURL(blob);
                const img = new Image();
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas'); canvas.width=W*2; canvas.height=H*2;
                        const ctx = canvas.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height);
                        canvas.toBlob(png => {
                            URL.revokeObjectURL(url);
                            if (!png) { showToast('PNG export failed. Try the Word answer-sheet option.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
                            const a=document.createElement('a'); a.href=URL.createObjectURL(png); a.download=`${String(ex.title||'Exam').replace(/[^a-z0-9_-]+/gi,'_')}_Answer_Sheet_Sample.png`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),1500);
                            showToast('PNG sample downloaded. Use Word generation for all students and scanner-matched bulk sheets.');
                        },'image/png');
                    } catch(err) { URL.revokeObjectURL(url); console.error(err); showToast('Could not export PNG. Try the Word answer-sheet option.', 'fa-solid fa-triangle-exclamation text-rose-400'); }
                };
                img.onerror=()=>{ URL.revokeObjectURL(url); showToast('PNG preview could not be rendered. Use the Word answer-sheet option.', 'fa-solid fa-triangle-exclamation text-rose-400'); };
                img.src=url;
            } catch(err) { console.error(err); showToast('PNG export failed. Try the Word answer-sheet option.', 'fa-solid fa-triangle-exclamation text-rose-400'); }
        }

        async function examGenerateAnswerSheets() {
            if (typeof docx === 'undefined') {
                showToast('The Word document library has not finished loading (needs internet access). Please try again in a moment.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }
            const examId = document.getElementById('sheetGenExamId').value;
            const ex = appData.exams.find(e => e.id === examId);
            if (!ex) return;
            const mode = document.getElementById('examSheetGenModal').dataset.mode || 'personalized';
            const cls = getCurrentClass();
            const teacherProfile = getTeacherProfile();
            const schoolName = teacherProfile.schoolName || (cls.sf2Info && cls.sf2Info.schoolName) || (cls.letterInfo && cls.letterInfo.schoolName) || '';

            let sheetDefs = [];
            if (mode === 'personalized') {
                const students = getOrderedStudentsForCurrentClass();
                if (students.length === 0) { showToast('No students in this class yet.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
                sheetDefs = students.map(s => ({ studentId: s.id, studentName: `${s.lastName}, ${s.firstName}`, studentNumber: s.studentNumber || '' }));
            } else {
                const count = Math.max(1, Math.min(200, parseInt(document.getElementById('sheetGenCount').value, 10) || 1));
                sheetDefs = Array.from({ length: count }, (_, i) => ({ studentId: null, studentName: '', studentNumber: '', blankIndex: i + 1 }));
            }

            const layout = examComputeBubbleLayout(examGetSections(ex));
            const { Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType, FrameAnchorType, BorderStyle } = docx;

            // Page: A4 portrait. Choose either 4-up (quarter-page) or 2-up (half-page).
            // The cutting guides are placed exactly between the generated regions.
            const pageWidth = 11906, pageHeight = 16838; // twips (A4)
            const margin = 360; // 0.25in
            const contentW = pageWidth - margin * 2;
            const contentH = pageHeight - margin * 2;
            const requestedUp = document.getElementById('sheetGenLayout')?.value === '2' ? 2 : 4;
            const regionCols = requestedUp === 2 ? 1 : 2;
            const regionRows = requestedUp === 2 ? 2 : 2;
            const regionW = contentW / regionCols;
            const regionH = contentH / regionRows;
            const regionOrigins = Array.from({length: requestedUp}, (_, i) => ({
                x: margin + (i % regionCols) * regionW,
                y: margin + Math.floor(i / regionCols) * regionH
            }));

            function frameP(qx, qy, qw, qh, children, opts = {}) {
                return new Paragraph({
                    frame: { position: { x: Math.round(qx), y: Math.round(qy) }, width: Math.max(1, Math.round(qw)), height: Math.max(1, Math.round(qh)), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                    alignment: opts.align || AlignmentType.CENTER,
                    spacing: { after: 0, line: 240 },
                    border: opts.border,
                    children
                });
            }

            const allChildren = [];
            const pagesNeeded = Math.ceil(sheetDefs.length / requestedUp);
            const cutGuide = { style: (BorderStyle && BorderStyle.DASHED) || 'dashed', size: 8, color: '777777' };
            for (let page = 0; page < pagesNeeded; page++) {
                // Cutting guides: 4-up = cross; 2-up = one horizontal guide.
                const guideY = margin + contentH / 2;
                allChildren.push(new Paragraph({
                    frame: { position: { x: margin, y: Math.round(guideY) }, width: Math.round(contentW), height: 1, anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                    spacing: { after: 0 },
                    border: { bottom: cutGuide },
                    children: []
                }));
                if (requestedUp === 4) {
                    const guideX = margin + contentW / 2;
                    allChildren.push(new Paragraph({
                        frame: { position: { x: Math.round(guideX), y: margin }, width: 1, height: Math.round(contentH), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                        spacing: { after: 0 },
                        border: { right: cutGuide },
                        children: []
                    }));
                }
                for (let q = 0; q < requestedUp; q++) {
                    const defIndex = page * requestedUp + q;
                    if (defIndex >= sheetDefs.length) continue;
                    const def = sheetDefs[defIndex];
                    const origin = regionOrigins[q];
                    const regionWHere = regionW;
                    const regionHHere = regionH;
                    const F = (xFrac, yFrac) => ({ x: origin.x + xFrac * regionWHere, y: origin.y + yFrac * regionHHere });
                    const quadW = regionWHere;
                    const quadH = regionHHere;

                    // Corner fiducial squares (solid black)
                    layout.corners.forEach(c => {
                        const p = F(c.xFrac, c.yFrac);
                        const size = quadW * 0.025;
                        allChildren.push(new Paragraph({
                            frame: { position: { x: Math.round(p.x - size / 2), y: Math.round(p.y - size / 2) }, width: Math.round(size), height: Math.round(size), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                            shading: { fill: '000000' },
                            children: []
                        }));
                    });

                    // Header text
                    const headerP = F(0.08, 0.045);
                    allChildren.push(frameP(headerP.x, headerP.y, quadW * 0.62, quadH * 0.05,
                        [new TextRun({ text: (schoolName || 'Answer Sheet').toUpperCase(), bold: true, size: 16, font: 'Arial' })], { align: AlignmentType.LEFT }));
                    const titleP = F(0.08, 0.10);
                    allChildren.push(frameP(titleP.x, titleP.y, quadW * 0.62, quadH * 0.06,
                        [new TextRun({ text: ex.title, bold: true, size: 18, font: 'Arial' })], { align: AlignmentType.LEFT }));
                    const metaP = F(0.08, 0.155);
                    allChildren.push(frameP(metaP.x, metaP.y, quadW * 0.62, quadH * 0.04,
                        [new TextRun({ text: `${ex.numItems} items - ${ex.pointsPerItem} pt/item`, italics: true, size: 14, font: 'Arial' })], { align: AlignmentType.LEFT }));

                    // Name / ID lines
                    const namePt = F(0.08, 0.235);
                    allChildren.push(frameP(namePt.x, namePt.y, quadW * 0.86, quadH * 0.035, [
                        new TextRun({ text: 'Name: ', bold: true, size: 15, font: 'Arial' }),
                        new TextRun({ text: def.studentName || '_______________________________', size: 15, font: 'Arial' })
                    ], { align: AlignmentType.LEFT }));
                    const idPt = F(0.08, 0.275);
                    allChildren.push(frameP(idPt.x, idPt.y, quadW * 0.6, quadH * 0.035, [
                        new TextRun({ text: 'No: ', bold: true, size: 15, font: 'Arial' }),
                        new TextRun({ text: def.studentNumber || '____________', size: 15, font: 'Arial' })
                    ], { align: AlignmentType.LEFT }));

                    // QR code (identity)
                    try {
                        const qrPayload = { examId: ex.id, studentId: def.studentId, blankIndex: def.blankIndex || null };
                        const qrUrl = examQrDataUrl(qrPayload);
                        if (qrUrl) {
                            const qp = F(layout.qr.xFrac, layout.qr.yFrac);
                            const qw = layout.qr.wFrac * quadW, qh = layout.qr.hFrac * quadH;
                            allChildren.push(new Paragraph({
                                frame: { position: { x: Math.round(qp.x), y: Math.round(qp.y) }, width: Math.round(qw), height: Math.round(qh), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                                children: [new ImageRun({ type: 'gif', data: examDataUrlToBytes(qrUrl), transformation: { width: Math.round(qw / 20), height: Math.round(qh / 20) } })]
                            }));
                        }
                    } catch (err) { console.error('QR generation failed', err); }

                    // Section titles (only shown when more than one section shares the sheet)
                    // and a column-letter header printed once above each block of bubbles -
                    // e.g. "A  B  C  D" once at the top of a column instead of a tiny letter
                    // crammed under every single circle.
                    layout.sections.forEach(sec => {
                        if (sec.title) {
                            const tp = F(layout.gridLeft, sec.titleYFrac - 0.020);
                            allChildren.push(frameP(tp.x, tp.y, quadW * (layout.gridRight - layout.gridLeft), quadH * 0.028,
                                [new TextRun({ text: sec.title, bold: true, size: 16, font: 'Arial' })], { align: AlignmentType.LEFT }));
                        }
                        sec.colHeaders.forEach(colHead => {
                            colHead.labels.forEach(lbl => {
                                const hp = F(lbl.xFrac, colHead.yFrac);
                                allChildren.push(new Paragraph({
                                    frame: { position: { x: Math.round(hp.x - quadW * 0.035), y: Math.round(hp.y - quadH * 0.015) }, width: Math.round(quadW * 0.07), height: Math.round(quadH * 0.028), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                                    alignment: AlignmentType.CENTER,
                                    spacing: { after: 0, line: 240 },
                                    children: [new TextRun({ text: lbl.label, bold: true, size: 16, font: 'Arial', underline: {} })]
                                }));
                            });
                        });
                    });

                    // Answer boxes: bigger, bolder circles for reliable shading/scanning.
                    // The letter each column stands for is shown once in the header above,
                    // not repeated under every bubble.
                    layout.items.forEach(itemDef => {
                        const np = F(itemDef.numberXFrac, itemDef.numberYFrac);
                        allChildren.push(new Paragraph({
                            frame: { position: { x: Math.round(np.x - quadW * 0.02), y: Math.round(np.y - quadH * 0.014) }, width: Math.round(quadW * 0.06), height: Math.round(quadH * 0.028), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                            alignment: AlignmentType.LEFT,
                            children: [new TextRun({ text: String(itemDef.item), bold: true, size: 15, font: 'Arial' })]
                        }));
                        itemDef.options.forEach(opt => {
                            const op = F(opt.xFrac, opt.yFrac);
                            // Use an actual PNG circle instead of a font glyph. This prevents the
                            // right side of the circle from being clipped/merged with adjacent
                            // choices in Word/Android document viewers. Size is derived from the
                            // row/column spacing so it automatically scales with item count.
                            const boxSize = Math.min(opt.boxWidthFrac * quadW, itemDef.rowHeightFrac * quadH * 0.62);
                            const bubbleBytes = examBubblePngBytes();
                            const bubblePx = Math.max(10, Math.min(22, Math.round((boxSize / 20) * 0.72)));
                            if (bubbleBytes) {
                                allChildren.push(new Paragraph({
                                    frame: { position: { x: Math.round(op.x - boxSize / 2), y: Math.round(op.y - boxSize / 2) }, width: Math.round(boxSize), height: Math.round(boxSize), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                                    alignment: AlignmentType.CENTER,
                                    spacing: { after: 0, line: 240 },
                                    children: [new ImageRun({ type: 'png', data: bubbleBytes, transformation: { width: bubblePx, height: bubblePx } })]
                                }));
                            } else {
                                allChildren.push(new Paragraph({
                                    frame: { position: { x: Math.round(op.x - boxSize / 2), y: Math.round(op.y - boxSize / 2) }, width: Math.round(boxSize), height: Math.round(boxSize), anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE } },
                                    alignment: AlignmentType.CENTER,
                                    spacing: { after: 0, line: 240 },
                                    children: [new TextRun({ text: '○', bold: true, size: 14, font: 'Arial' })]
                                }));
                            }
                        });
                    });
                }
                if (page < pagesNeeded - 1) {
                    allChildren.push(new Paragraph({ children: [new TextRun('')], pageBreakBefore: true }));
                }
            }

            const doc = new Document({
                sections: [{
                    properties: { page: { size: { width: pageWidth, height: pageHeight }, margin: { top: margin, bottom: margin, left: margin, right: margin } } },
                    children: allChildren
                }]
            });

            try {
                const blob = await Packer.toBlob(doc);
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `AnswerSheets-${ex.title.replace(/[^a-z0-9]+/gi, '-')}-${requestedUp}up-A4.docx`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                closeModal('examSheetGenModal');
                showToast(`${requestedUp}-up A4 answer sheets downloaded with cutting guides!`);
            } catch (err) {
                console.error(err);
                showToast('Could not generate the answer sheets.', 'fa-solid fa-triangle-exclamation text-rose-400');
            }
        }

        // --- Camera + image-upload + manual-corner scanning ---
        // A temporary exam-like target lets the same scanner read a teacher-filled answer sheet
        // before the exam is saved. The scanned letters are written directly into the answer key.
        let examKeyScanTarget = null;
        function examGetScanTarget(examId) {
            if (examId === '__keyscan__' && examKeyScanTarget) return examKeyScanTarget;
            return appData.exams.find(e => e.id === examId) || null;
        }

        function examOpenKeyScan() {
            const sections = examEditorParts.map(p => ({ type: p.type === 'TF' ? 'TF' : p.type === 'MATCH' ? 'MATCH' : 'MC', optionsPerItem: p.type === 'MATCH' ? '5' : (p.optionsPerItem || '4'), numItems: Math.max(1, Math.min(100, parseInt(p.numItems, 10) || 1)) }));
            const numItems = examSectionsTotalItems(sections);
            const optionsPerItem = sections.length === 1 ? sections[0].optionsPerItem : 'MIXED';
            examKeyScanTarget = { id: '__keyscan__', numItems, optionsPerItem, sections, answerKey: [], targetExamId: null };
            document.getElementById('scanExamId').value = '__keyscan__';
            document.getElementById('examScanImageInput').value = '';
            openModal('examScanModal');
            examSetScanMode('upload');
            document.getElementById('examScanStatus').textContent = 'Fill the correct answers on a generated answer sheet, then choose Upload Image or Capture & Scan.';
        }

        let examScanStream = null;
        let examScanRAF = null;
        let examCameraReady = false;
        let examAutoCaptureRAF = null;
        let examAutoCaptureBusy = false;
        let examAutoCaptureLastAt = 0;
        let examPendingCapture = null;
        let examManualCanvasImage = null;
        let examManualCornerPts = [];
        const examManualCornerLabels = ['TOP-LEFT','TOP-RIGHT','BOTTOM-RIGHT','BOTTOM-LEFT'];

        function examOpenUploadScan(examId) {
            document.getElementById('scanExamId').value = examId;
            document.getElementById('examScanImageInput').value = '';
            openModal('examScanModal');
            examSetScanMode('upload');
            document.getElementById('examScanStatus').textContent = 'Choose a clear photo of the answer sheet.';
        }

        // Draws bracket marks over the live camera / preview at the exact fractional
        // positions the printed corner-fiducial squares occupy (same corners array used by
        // examComputeBubbleLayout), so the teacher can see precisely where to line the sheet
        // up before capturing - instead of a generic centered rectangle.
        function examRenderScanGuide() {
            const svg = document.getElementById('examScanGuideSvg');
            if (!svg) return;
            const VB_W = 100, VB_H = 144; // ~0.694 aspect, matching a printed quadrant (half A4)
            const layout = examComputeBubbleLayout([{ type: 'MC', optionsPerItem: '4', numItems: 1 }]);
            const dirs = { TL: [1, 1], TR: [-1, 1], BL: [1, -1], BR: [-1, -1] };
            const pts = layout.corners.map(c => ({ x: c.xFrac * VB_W, y: c.yFrac * VB_H, corner: c.corner }));
            const bracketLen = 9;
            let brackets = '';
            pts.forEach(p => {
                const [dx, dy] = dirs[p.corner] || [1, 1];
                brackets += `<path d="M ${p.x} ${p.y + dy * bracketLen} L ${p.x} ${p.y} L ${p.x + dx * bracketLen} ${p.y}" fill="none" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
                brackets += `<circle cx="${p.x}" cy="${p.y}" r="1.7" fill="#34d399"/>`;
            });
            const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
            const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
            svg.setAttribute('viewBox', `0 0 ${VB_W} ${VB_H}`);
            svg.innerHTML = `
                <rect x="${minX}" y="${minY}" width="${maxX - minX}" height="${maxY - minY}" rx="2"
                    fill="none" stroke="#34d399" stroke-width="0.6" stroke-dasharray="3 2" opacity="0.5"/>
                ${brackets}
            `;
        }

        function examSetScanMode(mode) {
            const camera = mode === 'camera';
            document.getElementById('examCameraPanel').classList.toggle('hidden', !camera);
            document.getElementById('examUploadPanel').classList.toggle('hidden', camera);
            document.getElementById('examManualPanel').classList.add('hidden');
            examToggleScannerTools(false);
            const cameraBtn = document.getElementById('examCameraModeBtn');
            cameraBtn.className = camera
                ? 'px-3 py-2.5 rounded-lg border-2 border-brand-600 bg-brand-50 text-brand-700 text-xs font-semibold'
                : 'px-3 py-2.5 rounded-lg border-2 border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold';
            if (camera) examRenderScanGuide();
        }

        function examToggleScannerTools(force) {
            const tools = document.getElementById('examScannerTools');
            if (!tools) return;
            const shouldOpen = typeof force === 'boolean'
                ? force
                : tools.classList.contains('hidden');
            tools.classList.toggle('hidden', !shouldOpen);
        }

        async function examUseCamera() {
            examSetScanMode('camera');
            await examStartScan(document.getElementById('scanExamId').value);
        }

        function examIsAndroidDevice() {
            return /Android/i.test(navigator.userAgent || '');
        }

        function examChooseScanImage() {
            const input = document.getElementById('examScanImageInput');
            if (input) input.click();
        }

        async function examStartScan(examId) {
            document.getElementById('scanExamId').value = examId;
            document.getElementById('examScanImageInput').value = '';
            closeModal('examReviewModal');
            openModal('examScanModal');
            examSetScanMode('camera');
            const status = document.getElementById('examScanStatus');
            const captureBtn = document.getElementById('examCaptureBtn');
            examCameraReady = false;
            if (captureBtn) captureBtn.disabled = true;
            status.textContent = 'Requesting camera permission...';

            // Android browsers do not consistently allow getUserMedia from a local HTML
            // file. Open the rear-camera capture intent directly in that case so the
            // scanner still works when this standalone file is opened on a phone/tablet.
            const secure = window.isSecureContext || location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
            if (!secure || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                if (examIsAndroidDevice()) {
                    status.textContent = 'Opening the Android rear camera...';
                    examOpenDeviceCamera();
                } else {
                    status.textContent = 'Live camera is unavailable in this browser/file mode. Tap the shutter to open the phone camera, or use Upload Image.';
                }
                return;
            }
            try {
                if (examScanStream) examScanStream.getTracks().forEach(t => t.stop());
                examScanStream = null;
                const attempts = [
                    {video:{facingMode:{exact:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false},
                    {video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false},
                    {video:{width:{ideal:1280},height:{ideal:720}},audio:false},
                    {video:true,audio:false}
                ];
                let lastErr = null;
                for (const constraints of attempts) {
                    try { examScanStream = await navigator.mediaDevices.getUserMedia(constraints); break; }
                    catch(err){ lastErr=err; }
                }
                if (!examScanStream) throw lastErr || new Error('Camera unavailable');
                const video=document.getElementById('examScanVideo');
                video.srcObject=examScanStream;
                video.muted=true;
                video.setAttribute('autoplay','');
                video.setAttribute('playsinline','');
                await new Promise((resolve,reject)=>{
                    let done=false;
                    const finish=()=>{if(done)return;done=true;resolve();};
                    video.onloadedmetadata=finish;
                    video.oncanplay=finish;
                    setTimeout(finish,2500);
                });
                await video.play();
                // Wait briefly for actual camera dimensions, not merely metadata.
                const deadline=Date.now()+3000;
                while((!video.videoWidth || !video.videoHeight) && Date.now()<deadline){ await new Promise(r=>setTimeout(r,100)); }
                if(!video.videoWidth || !video.videoHeight) throw new Error('Camera stream has no video dimensions');
                examCameraReady = true;
                if(captureBtn) captureBtn.disabled=false;
                status.textContent='Line up all 4 corner squares with the blue boxes. The camera will capture automatically.';
                examStartAutoCaptureAlignment();
            } catch(err) {
                console.error('Exam camera error:',err);
                examCameraReady = false;
                if(captureBtn) captureBtn.disabled=true;
                const reason=err?.name==='NotAllowedError'?'Camera permission was denied.':err?.name==='NotFoundError'?'No camera was found.':err?.name==='NotReadableError'?'The camera is being used by another app.':err?.name==='OverconstrainedError'?'The selected camera mode is unavailable.':'The live camera could not be opened.';
                status.textContent=examIsAndroidDevice()
                    ? 'Live preview is unavailable. Opening the Android rear camera instead...'
                    : `${reason} Use the scanner menu to choose another camera source.`;
                showToast('Live camera failed. The phone-camera fallback is ready.','fa-solid fa-mobile-screen-button text-brand-500');
                if (examIsAndroidDevice()) setTimeout(examOpenDeviceCamera, 80);
            }
        }

        async function examRetryCamera(){
            const id=document.getElementById('scanExamId')?.value;
            if(id) await examStartScan(id);
        }

        function examOpenDeviceCamera() {
            const input = document.getElementById('examScanCameraInput');
            if (!input) return;
            examCameraReady = false;
            const captureBtn = document.getElementById('examCaptureBtn');
            if (captureBtn) captureBtn.disabled = true;
            if (examScanStream) {
                examScanStream.getTracks().forEach(t => t.stop());
                examScanStream = null;
            }
            const video = document.getElementById('examScanVideo');
            if (video) video.srcObject = null;
            input.value = '';
            input.click();
        }

        function examStopScan() {
            if (examAutoCaptureRAF) {
                cancelAnimationFrame(examAutoCaptureRAF);
                examAutoCaptureRAF = null;
            }
            examAutoCaptureBusy = false;
            if (examScanStream) {
                examScanStream.getTracks().forEach(t => t.stop());
                examScanStream = null;
            }
            if (examScanRAF) {
                cancelAnimationFrame(examScanRAF);
                examScanRAF = null;
            }
            const video = document.getElementById('examScanVideo');
            if (video) video.srcObject = null;
            examCameraReady = false;
            closeModal('examScanModal');
        }

        function examDecodeQrFromImageData(imageData) {
            if (typeof jsQR !== 'function') return null;
            try {
                const code = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: 'attemptBoth' });
                if (code && code.data) {
                    try { return JSON.parse(code.data); } catch (_) { return { raw: code.data }; }
                }
            } catch (_) {}
            return null;
        }

        function examPrepareImageData(image, canvas, maxDimension = 2400) {
            const iw = image.naturalWidth || image.width;
            const ih = image.naturalHeight || image.height;
            const scale = Math.min(1, maxDimension / Math.max(iw, ih));
            canvas.width = Math.max(1, Math.round(iw * scale));
            canvas.height = Math.max(1, Math.round(ih * scale));
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
        }

        async function examHandleImageUpload(input) {
            const file = input && input.files && input.files[0];
            const examId = document.getElementById('scanExamId').value;
            if (!file || !examId) return;
            document.getElementById('examScanStatus').textContent = 'Reading photo...';

            try {
                const dataUrl = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = reject;
                    reader.readAsDataURL(file);
                });
                const img = new Image();
                await new Promise((resolve, reject) => {
                    img.onload = resolve;
                    img.onerror = reject;
                    img.src = dataUrl;
                });
                const canvas = document.getElementById('examScanCanvas');
                const imageData = examPrepareImageData(img, canvas);
                const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9);
                examProcessScanImage(examId, imageData, imageDataUrl);
            } catch (err) {
                console.error(err);
                showToast('Could not read that image. Try another JPG/PNG photo.', 'fa-solid fa-triangle-exclamation text-rose-400');
            }
        }

        function examFindCornerBlob(imageData, guessX, guessY, searchRadius) {
            const { width, height, data } = imageData;
            const x0 = Math.max(0, Math.floor(guessX - searchRadius));
            const x1 = Math.min(width, Math.floor(guessX + searchRadius));
            const y0 = Math.max(0, Math.floor(guessY - searchRadius));
            const y1 = Math.min(height, Math.floor(guessY + searchRadius));
            const winSize = Math.max(6, Math.floor(searchRadius * 0.045));
            const step = Math.max(3, Math.floor(winSize / 2));
            let best = null, bestScore = -1;

            for (let cy = y0; cy < y1; cy += step) {
                for (let cx = x0; cx < x1; cx += step) {
                    let sum = 0, count = 0, veryDark = 0;
                    for (let dy = -winSize; dy <= winSize; dy += 2) {
                        for (let dx = -winSize; dx <= winSize; dx += 2) {
                            const px = cx + dx, py = cy + dy;
                            if (px < 0 || py < 0 || px >= width || py >= height) continue;
                            const idx = (py * width + px) * 4;
                            const g = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
                            sum += g; count++;
                            if (g < 75) veryDark++;
                        }
                    }
                    if (!count) continue;
                    const darkness = 255 - sum / count;
                    const darkRatio = veryDark / count;
                    const score = darkness * 0.55 + darkRatio * 255 * 0.45;
                    if (score > bestScore) { bestScore = score; best = { x: cx, y: cy }; }
                }
            }
            return bestScore >= 85 ? best : null;
        }

        function examDetectCornerMarkers(imageData, layout) {
            const { width, height } = imageData;
            const searchRadius = Math.min(width, height) * 0.28;
            const regions = layout.corners.map(c => ({
                x: c.xFrac * width,
                y: c.yFrac * height
            }));
            const points = regions.map(p => examFindCornerBlob(imageData, p.x, p.y, searchRadius));
            if (points.some(p => !p)) return null;

            const xs = points.map(p => p.x), ys = points.map(p => p.y);
            if ((Math.max(...xs) - Math.min(...xs)) < width * 0.35 ||
                (Math.max(...ys) - Math.min(...ys)) < height * 0.35) return null;
            return points;
        }

        function examComputeHomography(src, dst) {
            const A = [], b = [];
            for (let i = 0; i < 4; i++) {
                const [x, y] = src[i], [u, v] = dst[i];
                A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.push(u);
                A.push([0, 0, 0, x, y, 1, -x * v, -y * v]); b.push(v);
            }
            const n = 8;
            for (let col = 0; col < n; col++) {
                let maxRow = col;
                for (let row = col + 1; row < n; row++)
                    if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) maxRow = row;
                [A[col], A[maxRow]] = [A[maxRow], A[col]];
                [b[col], b[maxRow]] = [b[maxRow], b[col]];
                if (Math.abs(A[col][col]) < 1e-10) return null;
                for (let row = col + 1; row < n; row++) {
                    const factor = A[row][col] / A[col][col];
                    for (let k = col; k < n; k++) A[row][k] -= factor * A[col][k];
                    b[row] -= factor * b[col];
                }
            }
            const h = new Array(n).fill(0);
            for (let row = n - 1; row >= 0; row--) {
                let sum = b[row];
                for (let k = row + 1; k < n; k++) sum -= A[row][k] * h[k];
                h[row] = sum / A[row][row];
            }
            return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
        }

        function examApplyHomography(H, x, y) {
            const w = H[6] * x + H[7] * y + H[8];
            return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
        }

        function examSampleDarkness(imageData, x, y, radius) {
            const { width, height, data } = imageData;
            let sum = 0, count = 0;
            for (let dy = -radius; dy <= radius; dy++) {
                for (let dx = -radius; dx <= radius; dx++) {
                    const px = Math.round(x + dx), py = Math.round(y + dy);
                    if (px < 0 || py < 0 || px >= width || py >= height) continue;
                    const idx = (py * width + px) * 4;
                    sum += (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
                    count++;
                }
            }
            return count > 0 ? 255 - (sum / count) : 0;
        }

        function examSampleIntensity(imageData, cx, cy, r) {
            const { data, width, height } = imageData;
            let sum = 0, count = 0;
            const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(width - 1, Math.ceil(cx + r));
            const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(height - 1, Math.ceil(cy + r));
            for (let y = y0; y <= y1; y++) {
                for (let x = x0; x <= x1; x++) {
                    if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
                    const i = (y * width + x) * 4;
                    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
                    count++;
                }
            }
            return count ? sum / count : 255;
        }

        function examDetectAnswersFromImageData(imageData, layout, suppliedCorners) {
            const detected = suppliedCorners || examDetectCornerMarkers(imageData, layout);
            if (!detected) return { ok: false, reason: 'corners' };

            const src = layout.corners.map(c => [c.xFrac, c.yFrac]);
            const dst = detected.map(d => [d.x, d.y]);
            const H = examComputeHomography(src, dst);
            if (!H) return { ok: false, reason: 'homography' };

            // Use both darkness scoring and the uploaded Bubble Check algorithm's relative
            // intensity thresholding, which is more tolerant of shadows and uneven lighting.
            const answers = layout.items.map(itemDef => {
                const vals = itemDef.options.map(opt => {
                    const [px, py] = examApplyHomography(H, opt.xFrac, opt.yFrac);
                    const radius = Math.max(3, Math.min(24, Math.round(opt.boxWidthFrac * imageData.width * 0.32)));
                    return examSampleIntensity(imageData, px, py, radius);
                });
                const sorted = [...vals].sort((a, b) => a - b);
                const best = vals.indexOf(sorted[0]);
                const second = sorted[1] === undefined ? 255 : sorted[1];
                const whiteRef = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.85))];
                if (sorted[0] > whiteRef - 25) return null;
                if ((second - sorted[0]) < 10) return null;
                return itemDef.options[best].label;
            });
            return { ok: true, answers, corners: detected };
        }

        function examProcessScanImage(examId, imageData, imageDataUrl) {
            const ex = examGetScanTarget(examId);
            if (!ex) return;

            const qrData = examDecodeQrFromImageData(imageData);
            if (examId !== '__keyscan__' && qrData && qrData.examId && qrData.examId !== examId) {
                document.getElementById('examScanStatus').textContent = 'This answer sheet belongs to a different exam.';
                showToast('The QR code belongs to a different exam.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }

            const layout = examComputeBubbleLayout(examGetSections(ex));
            const result = examDetectAnswersFromImageData(imageData, layout);

            if (!result.ok) {
                // Integrated from the supplied Bubble Check scanner: let the teacher tap
                // the four printed corner squares when automatic alignment cannot locate them.
                examOpenManualAlignment(examId, imageData, imageDataUrl);
                return;
            }

            examPendingCapture = {
                examId,
                keyScan: examId === '__keyscan__',
                studentId: qrData && qrData.studentId ? qrData.studentId : null,
                blankIndex: qrData && qrData.blankIndex != null ? qrData.blankIndex : null,
                answers: result.answers,
                imageDataUrl
            };
            examStopScan();
            examShowReview();
        }

        // Automatic document alignment: the four blue guide boxes are fixed at
        // the same positions as the printed corner fiducials. We sample small ROIs
        // around their centers and look for compact, dark square marks. When all four
        // are simultaneously aligned, capture is triggered without pressing the shutter.
        function examDetectCornerAlignment(video) {
            if (!video || !video.videoWidth || !video.videoHeight) return {ok:false, score:0};
            const w = video.videoWidth, h = video.videoHeight;
            const canvas = document.getElementById('examScanCanvas');
            if (!canvas) return {ok:false, score:0};
            const sampleW = Math.min(720, w);
            const sampleH = Math.max(1, Math.round(h * sampleW / w));
            canvas.width = sampleW; canvas.height = sampleH;
            const ctx = canvas.getContext('2d', {willReadFrequently:true});
            ctx.drawImage(video, 0, 0, sampleW, sampleH);
            const data = ctx.getImageData(0,0,sampleW,sampleH).data;
            const expected = [
                [0.125,0.175,'TOP-LEFT'], [0.875,0.175,'TOP-RIGHT'],
                [0.125,0.825,'BOTTOM-LEFT'], [0.875,0.825,'BOTTOM-RIGHT']
            ];
            let hits=0, totalScore=0;
            const details=[];
            for (const [fx,fy,label] of expected) {
                const cx=Math.round(fx*sampleW), cy=Math.round(fy*sampleH);
                const rw=Math.max(12,Math.round(sampleW*0.075));
                const rh=Math.max(12,Math.round(sampleH*0.075));
                const x0=Math.max(0,cx-rw), x1=Math.min(sampleW,cx+rw);
                const y0=Math.max(0,cy-rh), y1=Math.min(sampleH,cy+rh);
                let dark=0, count=0, minX=x1,maxX=x0,minY=y1,maxY=y0;
                for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
                    const i=(y*sampleW+x)*4, r=data[i], g=data[i+1], b=data[i+2];
                    const lum=0.299*r+0.587*g+0.114*b;
                    // Black/dark fiducial; exclude the blue guide itself by requiring
                    // all channels to be relatively dark.
                    if(lum<85 && Math.max(r,g,b)-Math.min(r,g,b)<45){
                        dark++; minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y);
                    }
                    count++;
                }
                const ratio=dark/count;
                const bw=maxX>=minX?maxX-minX+1:0, bh=maxY>=minY?maxY-minY+1:0;
                const compact=(bw>0&&bh>0)?Math.min(1,(bw*bh)/(4*rw*rh)):0;
                const hit=ratio>0.035 && ratio<0.42 && compact>0.12;
                if(hit) hits++;
                totalScore += Math.min(1, ratio/0.12) * (hit?1:0.25);
                details.push({label,hit,ratio});
            }
            return {ok:hits===4, score:totalScore/4, hits, details};
        }

        function examStartAutoCaptureAlignment(){
            if(examAutoCaptureRAF) cancelAnimationFrame(examAutoCaptureRAF);
            examAutoCaptureRAF=null;
            let lastCheck=0, consecutive=0;
            const loop=(now)=>{
                if(!examCameraReady || !examScanStream || examAutoCaptureBusy){ examAutoCaptureRAF=null; return; }
                if(now-lastCheck<140){ examAutoCaptureRAF=requestAnimationFrame(loop); return; }
                lastCheck=now;
                const result=examDetectCornerAlignment(document.getElementById('examScanVideo'));
                const status=document.getElementById('examScanStatus');
                if(result.ok){
                    consecutive++;
                    if(status) status.textContent = consecutive>=2 ? 'All 4 corners aligned. Capturing…' : 'Corners aligned. Hold steady…';
                    if(consecutive>=2 && now-examAutoCaptureLastAt>1200){
                        examAutoCaptureBusy=true;
                        examAutoCaptureLastAt=now;
                        examCaptureFrame(document.getElementById('scanExamId').value);
                        examAutoCaptureRAF=null;
                        return;
                    }
                } else {
                    consecutive=0;
                    if(status) status.textContent=`Align all 4 corner squares with the blue boxes (${result.hits}/4 detected).`;
                }
                examAutoCaptureRAF=requestAnimationFrame(loop);
            };
            examAutoCaptureRAF=requestAnimationFrame(loop);
        }

        function examCaptureFrame(examId) {
            if (examAutoCaptureRAF) { cancelAnimationFrame(examAutoCaptureRAF); examAutoCaptureRAF=null; }
            const video = document.getElementById('examScanVideo');
            const canvas = document.getElementById('examScanCanvas');
            if (!video || !examCameraReady || !video.videoWidth || !video.videoHeight) {
                const status = document.getElementById('examScanStatus');
                status.textContent = examIsAndroidDevice()
                    ? 'Opening the Android rear camera...'
                    : 'Camera preview is still starting. Use the scanner menu if you need another source.';
                if (examIsAndroidDevice()) examOpenDeviceCamera();
                return;
            }
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            document.getElementById('examScanStatus').textContent = 'Scanning answer sheet...';
            examProcessScanImage(examId, imageData, canvas.toDataURL('image/jpeg', 0.9));
        }

        // ---------- manual four-corner fallback (from supplied Bubble Check) ----------
        function examOpenManualAlignment(examId, imageData, imageDataUrl) {
            const canvas = document.getElementById('examScanCanvas');
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const maxDim = 1800;
            const scale = Math.min(1, maxDim / Math.max(imageData.width, imageData.height));
            canvas.width = Math.round(imageData.width * scale);
            canvas.height = Math.round(imageData.height * scale);
            ctx.putImageData(imageData, 0, 0);

            examManualCanvasImage = {
                canvas: document.createElement('canvas'),
                examId,
                imageDataUrl
            };
            examManualCanvasImage.canvas.width = canvas.width;
            examManualCanvasImage.canvas.height = canvas.height;
            examManualCanvasImage.canvas.getContext('2d').drawImage(canvas, 0, 0);

            examManualCornerPts = [];
            document.getElementById('examCameraPanel').classList.add('hidden');
            document.getElementById('examUploadPanel').classList.add('hidden');
            document.getElementById('examManualPanel').classList.remove('hidden');
            document.getElementById('examScanStatus').textContent =
                'Automatic alignment could not find the corners. Tap the four black squares manually.';
            const mc = document.getElementById('examManualCanvas');
            mc.width = canvas.width;
            mc.height = canvas.height;
            examRedrawManualCanvas();
            examUpdateManualUI();
        }

        function examRedrawManualCanvas() {
            const mc = document.getElementById('examManualCanvas');
            const ctx = mc.getContext('2d');
            ctx.drawImage(examManualCanvasImage.canvas, 0, 0);
            examManualCornerPts.forEach((p, i) => {
                const r = Math.max(8, mc.width * 0.018);
                ctx.strokeStyle = '#C23B22';
                ctx.lineWidth = Math.max(2, mc.width * 0.003);
                ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(p.x-r, p.y); ctx.lineTo(p.x+r, p.y); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(p.x, p.y-r); ctx.lineTo(p.x, p.y+r); ctx.stroke();
                ctx.fillStyle = '#C23B22';
                ctx.font = Math.max(16, mc.width * 0.03) + 'px monospace';
                ctx.fillText(String(i + 1), p.x + r + 4, p.y - r);
            });
        }

        function examUpdateManualUI() {
            const dots = document.getElementById('examManualDots');
            dots.innerHTML = '';
            for (let i = 0; i < 4; i++) {
                const d = document.createElement('span');
                d.className = 'w-2.5 h-2.5 rounded-full ' + (i < examManualCornerPts.length ? 'bg-rose-500' : 'bg-slate-300');
                dots.appendChild(d);
            }
            const status = document.getElementById('examManualStatus');
            status.textContent = examManualCornerPts.length < 4
                ? 'Tap the ' + examManualCornerLabels[examManualCornerPts.length] + ' corner square.'
                : 'All 4 corners marked — ready to analyze.';
            document.getElementById('examManualAnalyzeBtn').disabled = examManualCornerPts.length < 4;
        }

        document.getElementById('examManualCanvas').addEventListener('click', function(e) {
            if (examManualCornerPts.length >= 4 || !examManualCanvasImage) return;
            const rect = this.getBoundingClientRect();
            const scaleX = this.width / rect.width;
            const scaleY = this.height / rect.height;
            examManualCornerPts.push({
                x: (e.clientX - rect.left) * scaleX,
                y: (e.clientY - rect.top) * scaleY
            });
            examRedrawManualCanvas();
            examUpdateManualUI();
        });

        function examResetManualCorners() {
            examManualCornerPts = [];
            examRedrawManualCanvas();
            examUpdateManualUI();
        }

        function examAnalyzeManualCorners() {
            if (!examManualCanvasImage || examManualCornerPts.length !== 4) return;
            const examId = examManualCanvasImage.examId;
            const ex = examGetScanTarget(examId);
            if (!ex) return;

            const canvas = examManualCanvasImage.canvas;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const layout = examComputeBubbleLayout(examGetSections(ex));

            // Manual canvas is displayed in original pixel coordinates, while layout corners
            // are fractions; convert the four taps directly to image coordinates.
            const result = examDetectAnswersFromImageData(imageData, layout, examManualCornerPts);
            if (!result.ok) {
                showToast('The four corners could not be used. Retap the black squares carefully.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }

            // Try QR again on the same image; manual alignment does not require QR.
            const qrData = examDecodeQrFromImageData(imageData);
            if (examId !== '__keyscan__' && qrData && qrData.examId && qrData.examId !== examId) {
                showToast('This sheet belongs to a different exam.', 'fa-solid fa-triangle-exclamation text-rose-400');
                return;
            }

            examPendingCapture = {
                examId,
                keyScan: examId === '__keyscan__',
                studentId: qrData && qrData.studentId ? qrData.studentId : null,
                blankIndex: qrData && qrData.blankIndex != null ? qrData.blankIndex : null,
                answers: result.answers,
                imageDataUrl: examManualCanvasImage.imageDataUrl
            };
            examStopScan();
            examShowReview();
        }

        function examShowKeyScanReview(answers) {
            const valid = answers.map(a => a || '');
            const filled = valid.filter(Boolean).length;
            const blanks = valid.length - filled;
            const target = examKeyScanTarget;
            const existingKey = target && Array.isArray(target.answerKey) ? target.answerKey : [];
            const existing = Array.from({length: valid.length}, (_, i) => existingKey[i] || '');
            const content = document.getElementById('examKeyScanReviewContent');
            if (!content) return;
            content.innerHTML = `
                <div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3 mb-4">
                    <p class="text-sm font-bold text-emerald-800">Detected ${filled} of ${valid.length} answers</p>
                    <p class="text-xs text-emerald-700 mt-1">${blanks ? `${blanks} item(s) could not be detected. You may scan again or fill those items manually after applying the key.` : 'All items were detected.'}</p>
                </div>
                <div class="exam-answer-key-scroll">
                    <table class="exam-answer-key-table">
                        <thead><tr><th>Item</th><th>Scanned</th><th>Current</th></tr></thead>
                        <tbody>${valid.map((a,i)=>`<tr><td>${i+1}</td><td class="text-center font-bold ${a ? 'text-emerald-700' : 'text-rose-600'}">${a || '—'}</td><td class="text-center text-slate-500">${existing[i] || '—'}</td></tr>`).join('')}</tbody>
                    </table>
                </div>
                <div class="grid grid-cols-2 gap-2 mt-4">
                    <button type="button" onclick="examCancelKeyScanReview()" class="px-3 py-2.5 rounded-lg border border-slate-200 text-slate-600 font-semibold text-sm hover:bg-slate-50">Cancel</button>
                    <button type="button" onclick="examApplyScannedAnswerKey()" class="px-3 py-2.5 rounded-lg bg-brand-600 text-white font-semibold text-sm hover:bg-brand-700">Use Scanned Key</button>
                </div>`;
            openModal('examKeyScanReviewModal');
        }

        function examCancelKeyScanReview() {
            examPendingCapture = null;
            examKeyScanTarget = null;
            closeModal('examKeyScanReviewModal');
        }

        function examApplyScannedAnswerKey() {
            const cap = examPendingCapture;
            if (!cap || !Array.isArray(cap.answers)) return;
            const numItems = examSectionsTotalItems(examEditorParts) || cap.answers.length;
            const key = Array.from({length:numItems}, (_, i) => cap.answers[i] || null);
            const target = examKeyScanTarget;
            if (target && target.targetExamId) {
                const ex = appData.exams.find(e => e.id === target.targetExamId);
                if (ex) {
                    const merged = Array.from({length:numItems}, (_, i) => key[i] || (Array.isArray(ex.answerKey) ? ex.answerKey[i] : null) || null);
                    ex.answerKey = merged;
                    saveToStorage();
                    closeModal('examKeyScanReviewModal');
                    examPendingCapture = null;
                    examKeyScanTarget = null;
                    renderExamToolTab();
                    renderExamAnswerKeyList();
                    showToast('Scanned answer key saved. You can edit it anytime.', 'fa-solid fa-check text-emerald-500');
                    return;
                }
            }
            examRenderAnswerKeyGrid(key);
            examPendingCapture = null;
            examKeyScanTarget = null;
            closeModal('examKeyScanReviewModal');
            showToast('Scanned answers have been placed into the answer key.', 'fa-solid fa-check text-emerald-500');
        }

        function examShowReview() {
            const cap = examPendingCapture;
            if (!cap) return;
            const ex = examGetScanTarget(cap.examId);
            if (!ex) return;
            if (cap.keyScan || cap.examId === '__keyscan__') {
                examShowKeyScanReview(cap.answers || []);
                return;
            }
            document.getElementById('scanExamId').value = cap.examId;
            document.getElementById('examReviewImage').src = cap.imageDataUrl;

            const student = cap.studentId ? appData.students.find(s => s.id === cap.studentId) : null;
            const studentBox = document.getElementById('examReviewStudentBox');
            if (student) {
                studentBox.innerHTML = `<div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5"><p class="text-xs text-slate-500">Student</p><p class="text-sm font-bold text-slate-800">${student.lastName}, ${student.firstName}</p></div>`;
            } else {
                const students = getOrderedStudentsForCurrentClass();
                studentBox.innerHTML = `<div class="bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    <p class="text-xs text-amber-700 mb-1">This was a blank copy - pick the student whose handwriting is on it:</p>
                    <select id="examReviewStudentSelect" class="w-full text-xs border border-slate-300 rounded-lg p-1.5">
                        <option value="">-- Select student --</option>
                        ${students.map(s => `<option value="${s.id}">${s.lastName}, ${s.firstName}</option>`).join('')}
                    </select>
                </div>`;
            }

            const sections = examGetSections(ex);
            const answersEl = document.getElementById('examReviewAnswers');
            answersEl.innerHTML = cap.answers.map((ans, i) => { const labels = examItemLabels(sections, i); return `
                <div class="border border-slate-200 rounded-lg p-1.5">
                    <p class="text-[10px] font-semibold text-slate-500 mb-1">Item ${i + 1}${ex.answerKey[i] ? ' (key: ' + ex.answerKey[i] + ')' : ''}</p>
                    <div class="flex flex-wrap gap-1">
                        <button type="button" onclick="examReviewSetAnswer(${i}, '')" data-review-index="${i}" data-review-value=""
                            class="exam-review-answer-btn px-2 py-1 rounded border text-xs font-bold ${!ans ? 'bg-amber-100 border-amber-400 text-amber-800' : 'border-slate-200 text-slate-500'}">Blank</button>
                        ${labels.map(l => `<button type="button" onclick="examReviewSetAnswer(${i}, '${l}')" data-review-index="${i}" data-review-value="${l}"
                            class="exam-review-answer-btn px-2 py-1 rounded border text-xs font-bold ${ans === l ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-200 text-slate-600'}">${l}</button>`).join('')}
                    </div>
                </div>
            `; }).join('');

            openModal('examReviewModal');
        }

        function examReviewSetAnswer(index, value) {
            const buttons = document.querySelectorAll(`.exam-review-answer-btn[data-review-index="${index}"]`);
            buttons.forEach(btn => {
                const selected = btn.dataset.reviewValue === value;
                btn.className = 'exam-review-answer-btn px-2 py-1 rounded border text-xs font-bold ' +
                    (selected
                        ? (value ? 'bg-brand-600 border-brand-600 text-white' : 'bg-amber-100 border-amber-400 text-amber-800')
                        : 'border-slate-200 text-slate-600');
            });
        }

        function examGetReviewedAnswers() {
            const ex = appData.exams.find(e => e.id === document.getElementById('scanExamId').value);
            if (!ex) return [];
            return Array.from({ length: ex.numItems }, (_, i) => {
                const selected = document.querySelector(`.exam-review-answer-btn[data-review-index="${i}"].bg-brand-600, .exam-review-answer-btn[data-review-index="${i}"].bg-amber-100`);
                return selected ? (selected.dataset.reviewValue || null) : null;
            });
        }

        function examSaveReviewedResponse() {
            const cap = examPendingCapture;
            if (!cap) return;
            const ex = appData.exams.find(e => e.id === cap.examId);
            if (!ex) return;

            let studentId = cap.studentId;
            if (!studentId) {
                const sel = document.getElementById('examReviewStudentSelect');
                studentId = sel ? sel.value : '';
                if (!studentId) { showToast('Select which student this sheet belongs to.', 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            }

            const answers = examGetReviewedAnswers();
            let correctCount = 0;
            answers.forEach((a, i) => { if (a && ex.answerKey[i] && a === ex.answerKey[i]) correctCount++; });
            const score = correctCount * ex.pointsPerItem;
            const assessment = examEnsureEclassAssessment(ex);

            const existing = appData.examResponses.find(r => r.examId === ex.id && r.studentId === studentId);
            if (existing) {
                Object.assign(existing, { answers, score, method: 'scan', scannedAt: Date.now() });
            } else {
                appData.examResponses.push({ id: 'resp-' + Date.now(), examId: ex.id, studentId, answers, score, method: 'scan', scannedAt: Date.now() });
            }
            // Reflect the checked score in the normal E-Class Record gradebook.
            if (assessment) {
                if (!appData.scores) appData.scores = {};
                appData.scores[`${studentId}_${assessment.id}`] = score;
            }
            saveToStorage();
            examPendingCapture = null;
            closeModal('examReviewModal');
            renderExamToolTab();
            showToast(`Saved: ${correctCount}/${ex.numItems} correct (${score} pts).`);
        }

        function examSwitchSubtab(tab) {
            const panels = { maker: 'examSubpanelMaker', key: 'examSubpanelKey', checker: 'examSubpanelChecker', analysis: 'examSubpanelAnalysis' };
            Object.keys(panels).forEach(k => document.getElementById(panels[k])?.classList.toggle('hidden', k !== tab));
            const buttons = { maker: 'examSubtabMaker', key: 'examSubtabKey', checker: 'examSubtabChecker', analysis: 'examSubtabAnalysis' };
            Object.entries(buttons).forEach(([k, id]) => {
                const btn = document.getElementById(id);
                if (btn) btn.className = 'exam-subtab px-3 py-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 ' + (k === tab ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100');
            });
            if (tab === 'key') renderExamAnswerKeyList();
            if (tab === 'checker') renderExamCheckerList();
            if (tab === 'analysis') renderExamAnalysisList();
        }

        function renderExamCheckerList() {
            const wrap = document.getElementById('examCheckerList');
            if (!wrap) return;
            const exams = getExamsForCurrentClass();
            if (!exams.length) {
                wrap.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500"><i class="fa-solid fa-file-circle-question text-3xl mb-2"></i><p class="font-semibold">No exams to check yet</p><p class="text-xs mt-1">Create an exam in Sheet Generator first.</p></div>`;
                return;
            }
            const students = getStudentsForCurrentClass();
            wrap.innerHTML = exams.map(ex => {
                const count = examResponseCountFor(ex.id);
                const keyed = (ex.answerKey || []).filter(Boolean).length;
                const total = Number(ex.numItems) || examSectionsTotalItems(examGetSections(ex));
                return `<div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div class="min-w-0"><p class="font-bold text-slate-800">${examSafeText(ex.title || 'Untitled exam')}</p><p class="text-xs text-slate-500 mt-1">${examSafeText(ex.subcategory || ex.category || 'Exam')} · ${count}/${students.length} responses saved · Answer key ${keyed}/${total}</p>${keyed < total ? '<p class="text-[11px] text-amber-700 mt-1">Set the answer key before checking for reliable scores.</p>' : ''}</div>
                    <div class="flex flex-wrap gap-2"><button onclick="examStartScan('${ex.id}')" class="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold rounded-lg"><i class="fa-solid fa-camera mr-1"></i> Scan with Camera</button><button onclick="examOpenUploadScan('${ex.id}')" class="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold rounded-lg"><i class="fa-solid fa-image mr-1"></i> Upload Sheet</button><button onclick="examOpenAnswerKey('${ex.id}')" class="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-semibold rounded-lg"><i class="fa-solid fa-key mr-1"></i> Answer Key</button><button onclick="examOpenAnalysis('${ex.id}')" class="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg"><i class="fa-solid fa-chart-simple mr-1"></i> Results</button></div>
                </div>`;
            }).join('');
        }

        function renderExamAnswerKeyList() {
            const wrap = document.getElementById('examAnswerKeyList');
            if (!wrap) return;
            const exams = getExamsForCurrentClass();
            wrap.innerHTML = exams.length ? exams.map(ex => {
                const keyed = (ex.answerKey || []).filter(Boolean).length;
                const total = ex.numItems || examSectionsTotalItems(examGetSections(ex));
                return `<div class="border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div><p class="font-bold text-sm text-slate-800">${ex.title}</p><p class="text-[11px] text-slate-500 mt-0.5">${ex.subcategory || 'Exam'} &bull; ${keyed}/${total} answers set</p></div>
                    <button onclick="examOpenAnswerKey('${ex.id}')" class="px-3 py-2 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg text-xs font-semibold"><i class="fa-solid fa-key mr-1"></i>${keyed === total ? 'Edit Answer Key' : 'Set Answer Key'}</button>
                </div>`;
            }).join('') : '<div class="p-8 text-center text-slate-400 text-sm">Create an exam first to set its answer key.</div>';
        }

        function renderExamAnalysisList() {
            const wrap = document.getElementById('examAnalysisList');
            if (!wrap) return;
            const exams = getExamsForCurrentClass();
            wrap.innerHTML = exams.length ? exams.map(ex => {
                const count = examResponseCountFor(ex.id);
                return `<div class="border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div><p class="font-bold text-sm text-slate-800">${ex.title}</p><p class="text-[11px] text-slate-500 mt-0.5">${ex.subcategory || 'Exam'} &bull; ${count} recorded sheet(s)</p></div>
                    <button onclick="examOpenAnalysis('${ex.id}')" class="px-3 py-2 bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold"><i class="fa-solid fa-chart-simple mr-1"></i>View Item Analysis</button>
                </div>`;
            }).join('') : '<div class="p-8 text-center text-slate-400 text-sm">No exams available for analysis.</div>';
        }

        function examOpenAnswerKey(examId) {
            const ex = appData.exams.find(e => e.id === examId);
            if (!ex) return;
            examEditorParts = examGetSections(ex).map(s => ({ type: s.type === 'TF' ? 'TF' : s.type === 'MATCH' ? 'MATCH' : 'MC', optionsPerItem: s.type === 'MATCH' ? '5' : (s.optionsPerItem || '4'), numItems: s.numItems || 1 }));
            document.getElementById('examAnswerKeyEditorTitle').textContent = `Answer Key — ${ex.title}`;
            document.getElementById('examAnswerKeyEditingId').value = ex.id;
            document.getElementById('examStandaloneKeyData').value = JSON.stringify(ex.answerKey || []);
            examRenderStandaloneAnswerKeyGrid(ex.answerKey || []);
            openModal('examAnswerKeyModal');
        }

        function examRenderStandaloneAnswerKeyGrid(existingKey) {
            const grid = document.getElementById('examStandaloneAnswerKeyGrid');
            if (!grid) return;
            let html = '', offset = 0;
            examEditorParts.forEach((part, pIdx) => {
                const labels = examSectionLabels(part), n = Math.max(0, parseInt(part.numItems,10)||0);
                if (examEditorParts.length > 1) html += `<p class="text-[11px] font-bold text-slate-500 mt-2 mb-1">Section ${pIdx+1} — ${part.type === 'TF' ? 'True/False' : part.type === 'MATCH' ? 'Matching Type' : 'Multiple Choice'}</p>`;
                html += '<div class="overflow-x-auto"><table class="exam-answer-key-table"><thead><tr><th>Item</th>' + labels.map(l=>`<th>${l}</th>`).join('') + '</tr></thead><tbody>';
                for(let j=0;j<n;j++){ const i=offset+j, current=existingKey[i]||''; html += `<tr><td>${i+1}</td>${labels.map(l=>`<td class="text-center"><button type="button" data-standalone-key="${i}-${l}" onclick="examSetStandaloneAnswerKey(${i}, '${l}')" class="exam-key-button ${current===l?'is-selected':''}">${l}</button></td>`).join('')}</tr>`; }
                html += '</tbody></table></div>'; offset += n;
            });
            grid.innerHTML = html;
        }

        function examSetStandaloneAnswerKey(index, value) {
            const btns = document.querySelectorAll(`[data-standalone-key^="${index}-"]`);
            btns.forEach(b => b.classList.toggle('is-selected', b.dataset.standaloneKey === `${index}-${value}`));
            const store = document.getElementById('examStandaloneKeyData');
            let key = JSON.parse(store.value || '[]'); key[index] = value; store.value = JSON.stringify(key);
        }

        function examSaveStandaloneAnswerKey() {
            const id = document.getElementById('examAnswerKeyEditingId').value;
            const ex = appData.exams.find(e => e.id === id); if (!ex) return;
            const key = JSON.parse(document.getElementById('examStandaloneKeyData').value || '[]');
            const total = ex.numItems || 0;
            while (key.length < total) key.push(null);
            key.length = total;
            const missing = key.filter(v => !v).length;
            if (missing) { showToast(`${missing} answer(s) are still blank.`, 'fa-solid fa-triangle-exclamation text-rose-400'); return; }
            ex.answerKey = key; saveToStorage(); closeModal('examAnswerKeyModal'); renderExamToolTab(); renderExamAnswerKeyList(); showToast('Answer key saved and remains editable.');
        }


        function examOpenKeyScanFromStandalone() {
            const id = document.getElementById('examAnswerKeyEditingId').value;
            const ex = appData.exams.find(e => e.id === id);
            if (!ex) return;
            closeModal('examAnswerKeyModal');
            document.getElementById('examEditingId').value = ex.id;
            examEditorParts = examGetSections(ex).map(s => ({ type: s.type === 'TF' ? 'TF' : s.type === 'MATCH' ? 'MATCH' : 'MC', optionsPerItem: s.type === 'MATCH' ? '5' : (s.optionsPerItem || '4'), numItems: s.numItems || 1 }));
            if (typeof examOpenKeyScan === 'function') {
                examOpenKeyScan();
                if (examKeyScanTarget) examKeyScanTarget.targetExamId = ex.id;
                examKeyScanTarget.answerKey = Array.isArray(ex.answerKey) ? [...ex.answerKey] : [];
            }
        }
        // --- Item analysis ---
        function examOpenAnalysis(examId) {
            const ex = appData.exams.find(e => e.id === examId);
            if (!ex) return;
            document.getElementById('examAnalysisTitle').textContent = `Item Analysis - ${ex.title}`;
            const responses = appData.examResponses.filter(r => r.examId === examId);
            const sections = examGetSections(ex);
            const allLabels = examAllLabelsForSections(sections);
            const headRow = document.getElementById('examAnalysisHeadRow');
            if (headRow) {
                headRow.innerHTML = `<th class="py-2 px-3">Item</th><th class="py-2 px-3">Key</th>` +
                    allLabels.map(l => `<th class="py-2 px-3 text-center">${l}</th>`).join('') +
                    `<th class="py-2 px-3 text-center">Blank</th><th class="py-2 px-3 text-center">Correct %</th>`;
            }

            const scores = responses.map(r => r.score);
            const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
            const maxPossible = ex.numItems * ex.pointsPerItem;
            document.getElementById('examAnalysisSummary').innerHTML = `
                <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-center"><p class="text-lg font-bold text-slate-800">${responses.length}</p><p class="text-[10px] font-semibold text-slate-500 uppercase">Sheets Recorded</p></div>
                <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-center"><p class="text-lg font-bold text-slate-800">${avg.toFixed(1)}</p><p class="text-[10px] font-semibold text-slate-500 uppercase">Average Score</p></div>
                <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-center"><p class="text-lg font-bold text-slate-800">${maxPossible}</p><p class="text-[10px] font-semibold text-slate-500 uppercase">Max Possible</p></div>
                <div class="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-center"><p class="text-lg font-bold text-slate-800">${maxPossible > 0 ? (avg / maxPossible * 100).toFixed(0) : 0}%</p><p class="text-[10px] font-semibold text-slate-500 uppercase">Average %</p></div>
            `;

            const tbody = document.getElementById('examAnalysisBody');
            tbody.innerHTML = Array.from({ length: ex.numItems }, (_, i) => {
                const itemLabels = examItemLabels(sections, i);
                const counts = {}; allLabels.forEach(l => counts[l] = 0);
                let blank = 0, correct = 0;
                responses.forEach(r => {
                    const a = r.answers[i];
                    if (!a) { blank++; return; }
                    if (counts[a] !== undefined) counts[a]++;
                    if (ex.answerKey[i] && a === ex.answerKey[i]) correct++;
                });
                const pct = responses.length > 0 ? (correct / responses.length * 100) : 0;
                const pctClass = pct < 50 ? 'text-rose-600' : (pct < 75 ? 'text-amber-600' : 'text-emerald-600');
                const cell = (label) => itemLabels.includes(label)
                    ? `<td class="py-1.5 px-3 text-center ${ex.answerKey[i] === label ? 'bg-emerald-50 font-bold' : ''}">${counts[label]}</td>`
                    : `<td class="py-1.5 px-3 text-center text-slate-300">-</td>`;
                return `
                    <tr class="border-t border-slate-100">
                        <td class="py-1.5 px-3 font-semibold text-slate-700">${i + 1}</td>
                        <td class="py-1.5 px-3 text-slate-500">${ex.answerKey[i] || '-'}</td>
                        ${allLabels.map(cell).join('')}
                        <td class="py-1.5 px-3 text-center text-slate-500">${blank}</td>
                        <td class="py-1.5 px-3 text-center font-bold ${pctClass}">${pct.toFixed(0)}%</td>
                    </tr>`;
            }).join('');

            openModal('examAnalysisModal');
        }

        // --- Interface & Display Preferences ---
        function applyAppFontSize(value, persist = true) {
            const scale = Math.max(0.8, Math.min(1.3, Number(value) || 1));
            document.documentElement.style.setProperty('--app-font-scale', scale);
            document.body.classList.add('app-font-scaled');
            const el = document.getElementById('appFontSizeSetting');
            if (el) el.value = scale.toFixed(2);
            if (persist) localStorage.setItem('classhub_font_scale', String(scale));
            updateAppDisplaySettingsStatus('Font size updated.');
        }

        function applyAppFontFamily(value, persist = true) {
            const allowed = ['Times New Roman', 'Century Gothic', 'Garamond', 'Roboto'];
            const family = allowed.includes(value) ? value : 'Roboto';
            /* Full fallback stacks, not just the bare family name:
               - Each stack lists the real typeface first (used if the OS has it installed),
                 then a loaded Google Fonts look-alike, then a generic family.
               - Times New Roman and Garamond are serif faces; falling back to "sans-serif"
                 (the previous behavior) silently swapped them for the default sans font and
                 made the change look like it did nothing. Serif families now fall back to serif.
               - Roboto and Century Gothic weren't loaded as webfonts at all, so selecting them
                 rendered the browser's default font every time. Roboto is now loaded directly;
                 Century Gothic isn't a licensed webfont, so Poppins (a close geometric-sans
                 look-alike) is loaded as its stand-in fallback. */
            const STACKS = {
                'Times New Roman': `'Times New Roman', Times, 'Liberation Serif', Georgia, serif`,
                'Century Gothic': `'Century Gothic', 'Century Gothic MT', Poppins, 'Apple Gothic', sans-serif`,
                'Garamond': `Garamond, 'EB Garamond', 'Adobe Garamond Pro', Georgia, serif`,
                'Roboto': `Roboto, 'Helvetica Neue', Arial, sans-serif`
            };
            /* Use a CSS variable + !important app-wide rule so every element reflects the
               selected font, even if the original markup supplied its own font-family. */
            document.documentElement.style.setProperty('--app-font-family', STACKS[family]);
            document.body.classList.add('app-font-family-set');
            document.body.dataset.appFontFamily = family;
            const el = document.getElementById('appFontFamilySetting');
            if (el) el.value = family;
            if (persist) localStorage.setItem('classhub_font_family', family);
            updateAppDisplaySettingsStatus('Font type applied to the entire app.');
        }

        function applyAppPopupSize(enabled, persist = true) {
            const on = enabled !== false;
            document.body.classList.toggle('app-90-popups', on);
            const el = document.getElementById('app90PopupsSetting');
            if (el) el.checked = on;
            if (persist) localStorage.setItem('classhub_popup_90', on ? '1' : '0');
            updateAppDisplaySettingsStatus(on ? 'Popup windows set to 90% of the screen.' : 'Popup size reset to the original layout.');
        }

        function updateAppDisplaySettingsStatus(message) {
            const el = document.getElementById('appDisplaySettingsStatus');
            if (!el) return;
            el.textContent = message;
            clearTimeout(window.__displaySettingsStatusTimer);
            window.__displaySettingsStatusTimer = setTimeout(() => { if (el) el.textContent = ''; }, 2200);
        }

        function resetAppDisplaySettings() {
            applyAppFontSize('1.00');
            applyAppFontFamily('Roboto');
            applyAppPopupSize(true);
            updateAppDisplaySettingsStatus('Display settings restored to defaults.');
        }

        function loadAppDisplaySettings() {
            const scale = localStorage.getItem('classhub_font_scale') || '1.00';
            const family = localStorage.getItem('classhub_font_family') || 'Roboto';
            const popups = localStorage.getItem('classhub_popup_90');
            applyAppFontSize(scale, false);
            applyAppFontFamily(family, false);
            applyAppPopupSize(popups === null ? true : popups === '1', false);
        }

        function openModal(id) {
            // On phones, the navigation drawer must not cover the dialog.
            if (typeof closeMobileSidebar === 'function') {
                closeMobileSidebar();
            }
            const modal = document.getElementById(id);
            if (modal) {
                modal.classList.remove('hidden');
                modal.setAttribute('aria-hidden', 'false');
            }
        }

        function closeModal(id) {
            const modal = document.getElementById(id);
            if (modal) {
                modal.classList.add('hidden');
                modal.setAttribute('aria-hidden', 'true');
            }
        }

        // Close transient dialogs before changing application sections. This prevents
        // a modal created in one tab (especially the group editor) from remaining
        // visually on top of the newly selected tab.
        function closeAllModals() {
            document.querySelectorAll('[id$="Modal"]').forEach(modal => {
                modal.classList.add('hidden');
                modal.setAttribute('aria-hidden', 'true');
            });
        }

        // Clicking a modal backdrop dismisses that modal. Clicks inside the dialog
        // remain untouched.
        document.addEventListener('click', (event) => {
            const modal = event.target.closest('[id$="Modal"]');
            if (modal && event.target === modal && !modal.classList.contains('hidden')) {
                closeModal(modal.id);
            }
        });

        // Escape should always dismiss the currently open popup.
        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            const open = Array.from(document.querySelectorAll('[id$="Modal"]'))
                .filter(modal => !modal.classList.contains('hidden'));
            if (open.length) closeModal(open[open.length - 1].id);
        });

        // Scoped print: only the Student Summary modal's printable area is isolated on the
        // page for this print job, so it doesn't affect printing from any other section
        // (e.g. the Analytics & Reports "Print Class Grade Report" button).
        function printStudentSummary() {
            document.body.classList.add('printing-student-summary');
            window.print();
        }
        window.addEventListener('afterprint', () => {
            document.body.classList.remove('printing-student-summary');
        });
    