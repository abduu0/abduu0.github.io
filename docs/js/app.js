import { 
    initData, 
    getCourses, 
    getTree, 
    getCourse, 
    getSubtopic, 
    getCourseCoverage, 
    search,
    recalculateState,
    subscribe,
    getSubtopicMap 
} from './data_manager.js';

const contentArea = document.getElementById('content-area');
const pageTitle = document.getElementById('page-title');
const loadingSpinner = document.getElementById('loading-spinner');
const statusText = document.getElementById('status-text');

// Settings UI Elements
const scoreSlider = document.getElementById('score-threshold');
const scoreDisplay = document.getElementById('score-display');
const chartToggles = document.getElementById('chart-toggles');
const qualityModeToggle = document.getElementById('quality-mode-toggle');

// Chart Configuration
// Chart Configuration
const CHART_TYPES = [
    { id: 'quality-coverage', name: 'Quality-Weighted Coverage', type: 'bar' },
    { id: 'ka-coverage', name: 'KA Coverage (Bar)', type: 'bar' },
    { id: 'score-dist', name: 'Score Distribution', type: 'bar' },
    { id: 'top-courses', name: 'Top 10 Broadest Courses', type: 'bar' },
    { id: 'ka-radar', name: 'KA Heatmap (Radar)', type: 'radar' },
    { id: 'ka-topics-radar', name: 'Detailed KA Analysis (Grid)', type: 'custom' },
];

// Persistent State
// 1. Get Stored
const stored = JSON.parse(localStorage.getItem('swebok_settings')) || {};

// 2. Define Defaults (all enabled by default)
const defaults = {
    threshold: 0,
    visibleCharts: CHART_TYPES.map(c => c.id),
    qualityMode: false
};

// 3. Merge: Use stored values, but if a CHART_TYPE is missing from stored 'visibleCharts' ONLY because it wasn't there before, we want to add it?
// Actually simpler: If stored exists, use it. But for this specific rollout, let's force 'ka-topics-radar' if it's missing.
// A robust way for future:
const userSettings = {
    threshold: stored.threshold !== undefined ? stored.threshold : defaults.threshold,
    visibleCharts: stored.visibleCharts || defaults.visibleCharts,
    qualityMode: stored.qualityMode !== undefined ? stored.qualityMode : defaults.qualityMode
};

// Force enable new features if not present (migration hack)
if (!userSettings.visibleCharts.includes('ka-topics-radar')) {
    userSettings.visibleCharts.push('ka-topics-radar');
}
if (!userSettings.visibleCharts.includes('quality-coverage')) {
    userSettings.visibleCharts.unshift('quality-coverage'); // Add at beginning
}

// --- Initialization ---
async function init() {
    try {
        // Init UI from Settings
        scoreSlider.value = userSettings.threshold;
        scoreDisplay.innerText = userSettings.threshold;
        qualityModeToggle.checked = userSettings.qualityMode;
        updateQualityModeUI();
        renderChartToggles();

        // Data Init
        await initData();
        // Correctly apply saved threshold
        recalculateState(userSettings.threshold);

        loadingSpinner.style.display = 'none';
        statusText.innerText = 'Data Ready';
        
        // Listeners
        window.addEventListener('hashchange', handleRoute);
        subscribe(handleDataUpdate); // Redraw on data change
        
        // Settings Listeners
        scoreSlider.addEventListener('input', (e) => {
            const val = e.target.value;
            scoreDisplay.innerText = val;
            saveSettings({ threshold: val });
            // Debounce recalculation could be good here, but let's try direct first
            recalculateState(val);
        });

        // Quality Mode Toggle Listener
        qualityModeToggle.addEventListener('change', (e) => {
            saveSettings({ qualityMode: e.target.checked });
            updateQualityModeUI();
            handleRoute(); // Re-render current view
        });

        handleRoute(); // Initial Route
    } catch (e) {
        statusText.innerText = 'Error loading data';
        console.error(e);
    }
}

function updateQualityModeUI() {
    const label = qualityModeToggle.parentElement;
    if (userSettings.qualityMode) {
        label.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
        statusText.innerText = 'Quality Mode ON';
    } else {
        label.style.background = 'linear-gradient(135deg, #6b7280 0%, #4b5563 100%)';
        statusText.innerText = 'Data Ready';
    }
}

function saveSettings(updates) {
    Object.assign(userSettings, updates);
    localStorage.setItem('swebok_settings', JSON.stringify(userSettings));
}

function renderChartToggles() {
    chartToggles.innerHTML = CHART_TYPES.map(c => `
        <label style="display: flex; align-items: center; font-size: 0.8rem; cursor: pointer; color: var(--text-secondary);">
            <input type="checkbox" value="${c.id}" 
                ${userSettings.visibleCharts.includes(c.id) ? 'checked' : ''}
                style="margin-right: 0.5rem;">
            ${c.name}
        </label>
    `).join('');

    // Toggle Listener
    chartToggles.querySelectorAll('input').forEach(cb => {
        cb.addEventListener('change', () => {
            const checked = Array.from(chartToggles.querySelectorAll('input:checked')).map(i => i.value);
            saveSettings({ visibleCharts: checked });
            // Re-render dashboard if we are on it
            if (window.location.hash === '#/' || window.location.hash === '') {
                renderDashboard();
            }
        });
    });
}

function handleDataUpdate() {
    // Re-render current view to reflect filtered data
    handleRoute();
}

// --- Routing ---
function handleRoute() {
    const hash = window.location.hash || '#/';
    
    // Reset Scroll
    // contentArea.scrollTop = 0; // Annoying if typing search? Maybe keep it.

    // Update Nav
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    const navLink = document.querySelector(`a[href="${hash.split('/')[0] === '#/course' ? '#/courses' : hash}"]`);
    if(navLink) navLink.classList.add('active');

    // Route Matching
    if (hash === '#/' || hash === '') {
        renderDashboard();
    } else if (hash === '#/tree') {
        renderTree();
    } else if (hash === '#/courses') {
        renderCourseList();
    } else if (hash.startsWith('#/course/')) {
        const code = hash.split('/')[2];
        renderCourseDetail(decodeURIComponent(code)); 
    } else if (hash.startsWith('#/chart/')) {
        const id = hash.split('/')[2];
        renderChartPage(id);
    } else if (hash.startsWith('#/ka-radar/')) {
        const ka = decodeURIComponent(hash.split('/')[2]);
        renderKARadarPage(ka);
    }
}

// --- Renderers ---

function renderKARadarPage(kaName) {
    pageTitle.innerText = `KA Analysis: ${kaName}`;
    const tree = getTree();
    
    // Validate
    if (!tree[kaName]) {
        contentArea.innerHTML = `<div>Knowledge Area not found: ${kaName}</div>`;
        return;
    }

    contentArea.innerHTML = `
        <div class="card" style="min-height: 80vh;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                <h3>${kaName} (Subtopic Coverage)</h3>
                <a href="#/" style="font-size: 0.9rem; color: var(--primary); text-decoration: none;">&larr; Back to Dashboard</a>
            </div>
            <div class="chart-container" style="height: 60vh;">
                <canvas id="single-ka-radar"></canvas>
            </div>
        </div>
    `;

    // Generate Data for this KA
    const topics = tree[kaName];
    const labels = [];
    const data = [];
    
    Object.values(topics).forEach(subtopicsMap => {
            Object.entries(subtopicsMap).forEach(([subId, subName]) => {
                labels.push(`${subId} ${subName.substring(0, 30)}...`);
                const sub = getSubtopic(subId);
                let score = 0;
                if (sub.courses.length > 0) {
                    score = sub.courses.reduce((s,c) => s + c.score, 0) / sub.courses.length;
                }
                data.push(score.toFixed(2));
            });
    });

    new Chart(document.getElementById('single-ka-radar'), {
        type: 'radar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Avg Coverage Score',
                data: data,
                backgroundColor: 'rgba(16, 185, 129, 0.2)',
                borderColor: '#10b981',
                borderWidth: 2,
                pointRadius: 3,
                pointHoverRadius: 5
            }]
        },
        options: {
            responsive: true, 
            maintainAspectRatio: false,
            scales: { 
                r: { 
                    beginAtZero: true, 
                    max: 5,
                    pointLabels: { font: { size: 11 } }
                } 
            }
        }
    });
}

function renderChartPage(chartId) {
    const config = CHART_TYPES.find(c => c.id === chartId);
    if (!config) {
        contentArea.innerHTML = `<div>Chart not found: ${chartId}</div>`;
        return;
    }

    pageTitle.innerText = config.name;

    // Reuse the rendering logic from renderDashboard, but focused
    // We can cheat slightly by "mocking" the dashboard rendering but only for this chart
    // OR, better, extract the specific chart rendering logic.
    // Given the complexity of `renderdashboardCharts`, let's create a container and call the same logic,
    // but we need to ensure we only get THE chart we want.
    
    let html = `
        <div class="card" style="min-height: 80vh;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                <h3>${config.name}</h3>
                <a href="#/" style="font-size: 0.9rem; color: var(--primary); text-decoration: none;">&larr; Back to Dashboard</a>
            </div>
    `;

    if (config.id === 'ka-topics-radar') {
        // Special case for the Grid
        html += `
            <div id="ka-topics-radar-container" class="grid-cols-3">
                <!-- Injected via JS -->
            </div>
        </div>`;
    } else {
        html += `
            <div class="chart-container" style="height: 60vh;">
                <canvas id="${config.id}"></canvas>
            </div>
        </div>`;
    }

    contentArea.innerHTML = html;

    // Trigger Render
    const courses = getCourses();
    const tree = getTree();
    
    // We can reuse `renderdashboardCharts` but we need to hack the "visibility" 
    // settings temporarily so it renders ONLY this chart, OR just let it try to find matching DOM IDs.
    // `renderdashboardCharts` checks `userSettings.visibleCharts`.
    // If we call it, it will try to render ALL visible charts.
    // But since we only have DOM for THIS chart, the others will fail (canvas not found).
    // Chart.js / our logic needs to be robust against missing DOM elements.
    // Let's modify `renderdashboardCharts` to be safe.
    
    // Actually, `renderdashboardCharts` loops through `CHART_TYPES` and checks `visible`.
    // If element not found, `new Chart(...)` will allow it? 
    // No, `document.getElementById` returns null -> error.
    
    // Quick fix: Pass an override list of charts to render?
    renderdashboardCharts(courses, tree, [config.id]); 
}

function renderDashboard() {
    pageTitle.innerText = 'Dashboard';
    const courses = getCourses();
    const tree = getTree();
    
    // 1. Stats Cards
    const totalCourses = courses.length;
    const avgSubtopics = totalCourses > 0 
        ? (courses.reduce((sum, c) => sum + c.covered_subtopics, 0) / totalCourses).toFixed(1) 
        : 0;
    
    let html = `
        <div class="metric-grid">
            <div class="metric-card">
                <div class="metric-value">${totalCourses}</div>
                <div class="metric-label">Courses (Matching Filter)</div>
            </div>
            <div class="metric-card">
                <div class="metric-value">${avgSubtopics}</div>
                <div class="metric-label">Avg. Subtopics Covered</div>
            </div>
        </div>
        <div class="grid-cols-2">
    `;

    // 2. Dynamic Charts Grid
    CHART_TYPES.forEach(ct => {
        if (userSettings.visibleCharts.includes(ct.id)) {
            const link = `<a href="#/chart/${ct.id}" style="text-decoration: none; color: inherit; display: flex; align-items: center; gap: 0.5rem; width: fit-content;">${ct.name} <span class="material-symbols-rounded" style="font-size: 1rem; color: var(--primary);">open_in_new</span></a>`;
            
            if (ct.type === 'custom') {
                 html += `</div>`; // Close grid
                 html += `
                    <div style="margin-top: 2rem;">
                        <h3 style="margin-bottom: 1rem;">${link}</h3>
                        <div id="${ct.id}-container" class="grid-cols-3"></div>
                    </div>
                 `;
                 html += `<div class="grid-cols-2" style="margin-top: 2rem;">`;
            } else {
                html += `
                    <div class="card">
                        <h3 style="margin-bottom: 1rem;">${link}</h3>
                        <div class="chart-container">
                            <canvas id="${ct.id}"></canvas>
                        </div>
                    </div>
                `;
            }
        }
    });

    html += `</div>`; // Close grid
    contentArea.innerHTML = html;

    renderdashboardCharts(courses, tree);
}

function renderdashboardCharts(courses, tree, forceRenderIds = null) {
    // If forceRenderIds is provided, we MUST render those.
    // Otherwise rely on userSettings.
    const chartsToRender = forceRenderIds || userSettings.visibleCharts;

    // Quality Weighting Function
    const qualityWeight = (score) => {
        if (score >= 5) return 100;
        if (score >= 4) return 50;
        if (score >= 3) return 20;
        return 0;
    };

    // 0. Quality-Weighted Coverage Chart (NEW)
    if (chartsToRender.includes('quality-coverage')) {
        const ctx = document.getElementById('quality-coverage');
        if (ctx) {
            // Group by KA -> subtopic -> max score
            const kaSubtopicMax = {};
            Object.values(getSubtopicMap()).forEach(sub => {
                if (!kaSubtopicMax[sub.ka]) kaSubtopicMax[sub.ka] = {};
                const maxScore = sub.courses.length > 0 
                    ? Math.max(...sub.courses.map(c => c.score))
                    : 0;
                kaSubtopicMax[sub.ka][sub.id] = maxScore;
            });

            // Calculate quality coverage per KA
            const kaQuality = [];
            Object.entries(kaSubtopicMax).forEach(([ka, subtopics]) => {
                const maxScores = Object.values(subtopics);
                const totalPoints = maxScores.reduce((sum, s) => sum + qualityWeight(s), 0);
                const maxPossible = maxScores.length * 100;
                const qualityCov = maxPossible > 0 ? (totalPoints / maxPossible * 100) : 0;
                kaQuality.push({ ka, qualityCov: qualityCov.toFixed(1) });
            });

            // Sort by quality coverage
            kaQuality.sort((a, b) => b.qualityCov - a.qualityCov);

            new Chart(ctx, {
                type: 'bar',
                indexAxis: 'y',
                data: {
                    labels: kaQuality.map(k => k.ka),
                    datasets: [{
                        label: 'Quality Coverage %',
                        data: kaQuality.map(k => k.qualityCov),
                        backgroundColor: kaQuality.map(k => {
                            // Color based on coverage level
                            const v = parseFloat(k.qualityCov);
                            if (v >= 70) return '#10b981'; // Green
                            if (v >= 50) return '#3b82f6'; // Blue
                            if (v >= 30) return '#f59e0b'; // Orange
                            return '#ef4444'; // Red
                        })
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    indexAxis: 'y',
                    scales: {
                        x: { 
                            beginAtZero: true, 
                            max: 100,
                            title: { display: true, text: 'Quality Coverage %' }
                        }
                    },
                    plugins: {
                        tooltip: {
                            callbacks: {
                                label: (ctx) => `${ctx.raw}% (5→100, 4→50, 3→20 pts)`
                            }
                        }
                    }
                }
            });
        }
    }

    // A. KA Coverage Bar
    if (chartsToRender.includes('ka-coverage')) {
        const ctx = document.getElementById('ka-coverage');
        if (ctx) {
            const kaScores = {};
            const kaCounts = {};
            
            if (userSettings.qualityMode) {
                // Quality Mode: Use MAX score per subtopic, apply quality weighting
                const kaSubtopicMax = {};
                Object.values(getSubtopicMap()).forEach(sub => {
                    if (!kaSubtopicMax[sub.ka]) kaSubtopicMax[sub.ka] = {};
                    const maxScore = sub.courses.length > 0 
                        ? Math.max(...sub.courses.map(c => c.score))
                        : 0;
                    kaSubtopicMax[sub.ka][sub.id] = maxScore;
                });
                
                Object.entries(kaSubtopicMax).forEach(([ka, subtopics]) => {
                    const maxScores = Object.values(subtopics);
                    const totalPoints = maxScores.reduce((sum, s) => sum + qualityWeight(s), 0);
                    const maxPossible = maxScores.length * 100;
                    kaScores[ka] = maxPossible > 0 ? (totalPoints / maxPossible * 100) : 0;
                });
            } else {
                // Standard Mode: Average score
                Object.values(getSubtopicMap()).forEach(sub => {
                    if (!kaScores[sub.ka]) { kaScores[sub.ka] = 0; kaCounts[sub.ka] = 0; }
                    if (sub.courses.length > 0) {
                        const avgSub = sub.courses.reduce((s, c) => s + c.score, 0) / sub.courses.length;
                        kaScores[sub.ka] += avgSub;
                        kaCounts[sub.ka] += 1;
                    }
                });
            }
            
            const labels = Object.keys(kaScores);
            const data = userSettings.qualityMode 
                ? labels.map(k => kaScores[k].toFixed(1))
                : labels.map(k => (kaScores[k] / (kaCounts[k] || 1)).toFixed(2));
            
            new Chart(ctx, {
                type: 'bar',
                data: { 
                    labels: labels, 
                    datasets: [{ 
                        label: userSettings.qualityMode ? 'Quality %' : 'Avg Score', 
                        data: data, 
                        backgroundColor: userSettings.qualityMode ? '#10b981' : '#3b82f6' 
                    }] 
                },
                options: { 
                    responsive: true, 
                    maintainAspectRatio: false,
                    scales: userSettings.qualityMode ? { y: { beginAtZero: true, max: 100 } } : {}
                }
            });
        }
    }

    // B. Score Dist
    if (chartsToRender.includes('score-dist')) {
        const ctx = document.getElementById('score-dist');
        if (ctx) {
            const buckets = [0, 0, 0, 0, 0];
            Object.values(getSubtopicMap()).forEach(sub => {
                sub.courses.forEach(c => {
                    const b = Math.min(4, Math.floor(c.score));
                    if (b >= 0) buckets[b]++;
                });
            });
            new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: ['0-1', '1-2', '2-3', '3-4', '4-5+'],
                    datasets: [{ label: 'Instances', data: buckets, backgroundColor: '#10b981' }]
                },
                options: { responsive: true, maintainAspectRatio: false }
            });
        }
    }

    // C. Top 10
    if (chartsToRender.includes('top-courses')) {
        const ctx = document.getElementById('top-courses');
        if (ctx) {
            const sorted = [...courses].sort((a,b) => b.covered_subtopics - a.covered_subtopics).slice(0, 10);
            new Chart(ctx, {
                type: 'bar',
                indexAxis: 'y',
                data: {
                    labels: sorted.map(c => c.code),
                    datasets: [{ label: 'Subtopics', data: sorted.map(c => c.covered_subtopics), backgroundColor: '#8b5cf6' }]
                },
                options: { responsive: true, maintainAspectRatio: false }
            });
        }
    }

    // D. KA Radar
    if (chartsToRender.includes('ka-radar')) {
        const ctx = document.getElementById('ka-radar');
        if (ctx) {
            const kaScores = {};
            const kaCounts = {};
            
            if (userSettings.qualityMode) {
                // Quality Mode: Use MAX score per subtopic, apply quality weighting
                const kaSubtopicMax = {};
                Object.values(getSubtopicMap()).forEach(sub => {
                    if (!kaSubtopicMax[sub.ka]) kaSubtopicMax[sub.ka] = {};
                    const maxScore = sub.courses.length > 0 
                        ? Math.max(...sub.courses.map(c => c.score))
                        : 0;
                    kaSubtopicMax[sub.ka][sub.id] = maxScore;
                });
                
                Object.entries(kaSubtopicMax).forEach(([ka, subtopics]) => {
                    const maxScores = Object.values(subtopics);
                    const totalPoints = maxScores.reduce((sum, s) => sum + qualityWeight(s), 0);
                    const maxPossible = maxScores.length * 100;
                    kaScores[ka] = maxPossible > 0 ? (totalPoints / maxPossible * 100) : 0;
                });
            } else {
                // Standard Mode
                Object.values(getSubtopicMap()).forEach(sub => {
                    if (!kaScores[sub.ka]) { kaScores[sub.ka] = 0; kaCounts[sub.ka] = 0; }
                    if (sub.courses.length > 0) {
                        const avgSub = sub.courses.reduce((s, c) => s + c.score, 0) / sub.courses.length;
                        kaScores[sub.ka] += avgSub;
                        kaCounts[sub.ka] += 1;
                    }
                });
            }
            
            const labels = Object.keys(kaScores);
            const data = userSettings.qualityMode 
                ? labels.map(k => kaScores[k].toFixed(1))
                : labels.map(k => (kaScores[k] / (kaCounts[k] || 1)).toFixed(2));
            
            new Chart(ctx, {
                type: 'radar',
                data: {
                    labels: labels,
                    datasets: [{ 
                        label: userSettings.qualityMode ? 'Quality %' : 'Avg Score', 
                        data: data,
                        backgroundColor: userSettings.qualityMode ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                        borderColor: userSettings.qualityMode ? '#10b981' : '#ef4444',
                        borderWidth: 1
                    }]
                },
                options: { 
                    responsive: true, maintainAspectRatio: false,
                    scales: { r: { beginAtZero: true, max: userSettings.qualityMode ? 100 : 5 } }
                }
            });
        }
    }

    // E. Grid
    if (chartsToRender.includes('ka-topics-radar')) {
        const container = document.getElementById('ka-topics-radar-container');
        if (container) {
            container.innerHTML = '';
            Object.entries(tree).forEach(([kaName, topics]) => {
                const labels = [];
                const data = [];
                Object.values(topics).forEach(subtopicsMap => {
                     Object.entries(subtopicsMap).forEach(([subId, subName]) => {
                         labels.push(subName.substring(0, 20) + '...');
                         const sub = getSubtopic(subId);
                         let score = 0;
                         if (userSettings.qualityMode) {
                             // Quality Mode: MAX score, then apply quality weight
                             if (sub.courses.length > 0) {
                                 const maxScore = Math.max(...sub.courses.map(c => c.score));
                                 score = qualityWeight(maxScore); // 0-100 scale
                             }
                         } else {
                             // Standard Mode: Average score
                             if (sub.courses.length > 0) {
                                 score = sub.courses.reduce((s,c) => s + c.score, 0) / sub.courses.length;
                             }
                         }
                         data.push(userSettings.qualityMode ? score : score.toFixed(2));
                     });
                });

                // Create Card
                const wrapper = document.createElement('div');
                wrapper.className = 'card';
                wrapper.innerHTML = `
                    <div style="display: flex; justify-content: center; margin-bottom: 0.5rem;">
                        <a href="#/ka-radar/${encodeURIComponent(kaName)}" class="chart-link" title="View Detail">
                            <h4 style="font-size: 0.9rem; text-align: center; color: var(--text-secondary); min-height: 2.5em; display: flex; align-items: center; gap: 4px;">
                                ${kaName} <span class="material-symbols-rounded" style="font-size: 0.8rem; opacity: 0.5;">open_in_new</span>
                            </h4>
                        </a>
                    </div>
                    <div class="chart-container" style="height: 300px;">
                        <canvas></canvas>
                    </div>
                `;
                container.appendChild(wrapper);

                new Chart(wrapper.querySelector('canvas'), {
                    type: 'radar',
                    data: {
                        labels: labels,
                        datasets: [{
                            label: userSettings.qualityMode ? 'Quality Points' : 'Avg Coverage',
                            data: data,
                            backgroundColor: userSettings.qualityMode ? 'rgba(16, 185, 129, 0.3)' : 'rgba(16, 185, 129, 0.2)',
                            borderColor: '#10b981',
                            borderWidth: 1,
                            pointRadius: 2
                        }]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        scales: { r: { beginAtZero: true, max: userSettings.qualityMode ? 100 : 5, ticks: { display: false }, pointLabels: { font: { size: 9 }, display: true } } },
                        plugins: { legend: { display: false } }
                    }
                });
            });
        }
    }
}

// Helper: need to access state.flatSubtopics, but it wasn't exported.
// `getSubtopic` is ID based.

function renderTree() {
    pageTitle.innerText = 'SWEBOK Tree';
    const tree = getTree();
    
    let html = '<div class="tree-container">';
    
    for (const [ka, topics] of Object.entries(tree)) {
        html += `
            <div class="card">
                <h3 style="margin-bottom: 1rem; color: var(--primary);">${ka}</h3>
                <div style="padding-left: 1rem;">
        `;
        
        for (const [topic, subtopics] of Object.entries(topics)) {
            // Count valid subtopics (that have courses)
            // If filtering is on, we might hide empty topics?
            // For now, let's show all but grey out if empty
            
            html += `
                <details style="margin-bottom: 0.5rem;">
                    <summary style="cursor: pointer; font-weight: 500; margin-bottom: 0.25rem;">${topic}</summary>
                    <div style="padding-left: 1.5rem; margin-top: 0.5rem;">
            `;
            
            for (const [id, name] of Object.entries(subtopics)) {
                // Get Quick Stats
                const sub = getSubtopic(id);
                const count = sub.courses.length;
                
                html += `
                    <div style="margin-bottom: 0.25rem; font-size: 0.9rem; display: flex; align-items: center; justify-content: space-between; padding: 0.25rem; border-radius: 4px; background: #f8fafc;">
                        <span><b style="color: var(--text-secondary)">${id}</b> ${name}</span>
                        <span class="ka-badge" style="background: ${count > 0 ? '#e0f2fe' : '#f1f5f9'}; color: ${count > 0 ? '#0369a1' : '#94a3b8'}">${count} Courses</span>
                    </div>
                    <!-- Course List for Subtopic -->
                    ${count > 0 ? `
                        <div style="font-size: 0.85rem; color: var(--text-secondary); margin-left: 1rem; margin-bottom: 0.5rem; border-left: 2px solid var(--border); padding-left: 0.5rem;">
                            ${sub.courses.slice(0, 5).map(c => `
                                <div title="${c.reasoning.replace(/"/g, '&quot;')}" style="cursor: help;">
                                    <a href="#/course/${c.code}">${c.code}</a> (${c.score})
                                </div>
                            `).join('')}
                            ${count > 5 ? `<div>+${count - 5} more...</div>` : ''}
                        </div>
                    ` : ''}
                `;
            }
            
            html += `</div></details>`;
        }
        
        html += `</div></div>`;
    }
    
    html += '</div>';
    contentArea.innerHTML = html;
}

function renderCourseList() {
    pageTitle.innerText = 'All Courses';
    const courses = getCourses().filter(c => c.covered_subtopics > 0).sort((a,b) => b.total_score - a.total_score);
    
    if (courses.length === 0) {
        contentArea.innerHTML = `<div class="card">No courses match the current filter (Score > ${userSettings.threshold}).</div>`;
        return;
    }

    let html = '<div class="grid-cols-3">';
    courses.forEach(c => {
        html += `
            <a href="#/course/${c.code}" style="text-decoration: none; color: inherit;">
                <div class="card" style="height: 100%; transition: transform 0.2s; cursor: pointer;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='translateY(0)'">
                    <div style="display: flex; justify-content: space-between;">
                        <h3 style="color: var(--primary);">${c.code}</h3>
                        <span style="font-size: 0.8rem; background: #f1f5f9; padding: 2px 6px; border-radius: 4px;">${c.type}</span>
                    </div>
                    <p style="font-weight: 600; margin: 0.5rem 0; height: 3rem; overflow: hidden;">${c.name}</p>
                    <div style="font-size: 0.85rem; color: var(--text-secondary);">
                        <div>Coverage Score: <b>${c.total_score.toFixed(1)}</b></div>
                        <div>Subtopics: <b>${c.covered_subtopics}</b></div>
                    </div>
                </div>
            </a>
        `;
    });
    html += '</div>';
    contentArea.innerHTML = html;
}

function renderCourseDetail(code) {
    const course = getCourse(code);
    if (!course) {
        contentArea.innerHTML = `<div>Course not found: ${code}</div>`;
        return;
    }
    
    pageTitle.innerText = `${course.code}: ${course.name}`;
    
    const coverage = getCourseCoverage(code);
    
    // Group by KA
    const byKA = {};
    coverage.forEach(item => {
        if(!byKA[item.ka]) byKA[item.ka] = [];
        byKA[item.ka].push(item);
    });

    let html = `
        <div class="card">
            <div class="grid-cols-3" style="gap: 2rem;">
                <div>
                    <div class="metric-label">Level</div>
                    <div>${course.level}</div>
                </div>
                 <div>
                    <div class="metric-label">Type</div>
                    <div>${course.type}</div>
                </div>
                 <div>
                    <div class="metric-label">Compulsory</div>
                    <div>${course.is_compulsory ? 'Yes' : 'No'}</div>
                </div>
            </div>
        </div>
        
        <h2>Coverage Analysis (Score > ${userSettings.threshold})</h2>
        <br>
    `;
    
    for (const [ka, items] of Object.entries(byKA)) {
        html += `
            <div class="card">
                <h3>${ka}</h3>
                <div style="margin-top: 1rem;">
                    ${items.map(item => `
                        <div style="margin-bottom: 1rem; border-bottom: 1px solid #f1f5f9; padding-bottom: 1rem;">
                            <div style="display: flex; justify-content: space-between; margin-bottom: 0.25rem;">
                                <b>${item.id} - ${item.name}</b>
                                <span style="color: var(--primary); font-weight: bold;">Score: ${item.score}</span>
                            </div>
                            <div style="font-size: 0.9rem; color: var(--text-secondary); background: #f8fafc; padding: 0.5rem; border-radius: 4px;">
                                ${item.reasoning}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }
    
    if (Object.keys(byKA).length === 0) {
        html += `<div>No coverage data found for this course with current filters.</div>`;
    }
    
    contentArea.innerHTML = html;
}

// Start
init();
