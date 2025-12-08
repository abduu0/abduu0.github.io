/**
 * Data Manager
 * Handles fetching, parsing, and dynamic filtering of SWEBOK data.
 */

// Data URLs - try local first (dev), fallback to GitHub Releases (production)
const LOCAL_DATA_URL = "data/swebok_data.csv";
const REMOTE_DATA_URL = "https://github.com/abduu0/abduu0.github.io/releases/download/data/swebok_data.csv";

// Raw Data Storage
let rawRows = [];

// Derived State (Filtered)
const state = {
    courses: {},        // code -> { metadata, coverage: [], total_score, covered_subtopics }
    swebokTree: {},     // ka -> topic -> subtopic
    flatSubtopics: {},  // id -> { name, parent, courses: [] }
    isReady: false,
    threshold: 0
};

// Event System for UI Updates
const listeners = [];
export function subscribe(callback) {
    listeners.push(callback);
}
function notify() {
    listeners.forEach(cb => cb());
}

/**
 * Attempts to parse CSV from a URL, returns a Promise
 */
function tryParseCSV(url) {
    return new Promise((resolve, reject) => {
        Papa.parse(url, {
            download: true,
            header: true,
            skipEmptyLines: true,
            complete: (results) => resolve(results),
            error: (err) => reject(err)
        });
    });
}

export async function initData() {
    if (state.isReady) return;

    let results;
    
    // Try local URL first (for development)
    try {
        console.log("Attempting to load data from local path...");
        results = await tryParseCSV(LOCAL_DATA_URL);
        console.log("Successfully loaded data from local path.");
    } catch (localErr) {
        console.warn("Local data not found, falling back to GitHub Releases...", localErr);
        
        // Fallback to GitHub Releases URL (for production)
        try {
            results = await tryParseCSV(REMOTE_DATA_URL);
            console.log("Successfully loaded data from GitHub Releases.");
        } catch (remoteErr) {
            console.error("Failed to load data from both sources:", remoteErr);
            throw new Error("Could not load SWEBOK data from any source.");
        }
    }
    
    rawRows = results.data;
    // Build static structure once (names/IDs don't change)
    buildStructure(rawRows);
    // Initial calculation
    recalculateState(0); 
    state.isReady = true;
}

/**
 * Builds the static SWEBOK tree structure and generic course metadata
 * independent of coverage scores.
 */
function buildStructure(rows) {
    rows.forEach(row => {
        // 1. Course Metadata (idempotent overwrite)
        if (!state.courses[row.course_code]) {
            state.courses[row.course_code] = {
                code: row.course_code,
                name: row.course_name,
                level: row.course_level,
                type: row.course_type,
                is_compulsory: row.is_compulsory === "true" || row.is_compulsory === true,
                // Stats will be reset during recalculate
                total_score: 0,
                covered_subtopics: 0
            };
        }

        // 2. SWEBOK Tree Logic
        const ka = row.knowledge_area;
        const topic = row.topic;
        const subId = row.subtopic_id;
        const subName = row.subtopic_name;

        if (!state.swebokTree[ka]) state.swebokTree[ka] = {};
        if (!state.swebokTree[ka][topic]) state.swebokTree[ka][topic] = {};
        if (!state.swebokTree[ka][topic][subId]) {
            state.swebokTree[ka][topic][subId] = subName;
        }

        if (!state.flatSubtopics[subId]) {
            state.flatSubtopics[subId] = {
                id: subId,
                name: subName,
                topic: topic,
                ka: ka,
                courses: []
            };
        }
    });
}

/**
 * Re-runs the aggregation logic based on a minimum score threshold.
 */
export function recalculateState(minScore) {
    console.time("recalculate");
    state.threshold = minScore;

    // Reset Aggregates
    Object.values(state.courses).forEach(c => {
        c.total_score = 0;
        c.covered_subtopics = 0;
    });
    Object.values(state.flatSubtopics).forEach(s => {
        s.courses = [];
    });

    // Aggregate
    for (let i = 0; i < rawRows.length; i++) {
        const row = rawRows[i];
        const score = parseFloat(row.coverage_score) || 0;

        if (score > minScore) {
            // Update Course
            const c = state.courses[row.course_code];
            if (c) {
                c.total_score += score;
                c.covered_subtopics += 1;
            }

            // Update Subtopic
            const s = state.flatSubtopics[row.subtopic_id];
            if (s) {
                s.courses.push({
                    code: row.course_code,
                    score: score,
                    reasoning: row.reasoning
                });
            }
        }
    }

    // Sort Subtopic lists
    Object.values(state.flatSubtopics).forEach(sub => {
        sub.courses.sort((a, b) => b.score - a.score);
    });

    console.timeEnd("recalculate");
    notify();
}

// Getters
export const getCourses = () => Object.values(state.courses);
export const getCourse = (code) => state.courses[code];
export const getTree = () => state.swebokTree;
export const getSubtopic = (id) => state.flatSubtopics[id];

export function search(query) {
    query = query.toLowerCase();
    const results = {
        courses: getCourses().filter(c => 
            (c.code.toLowerCase().includes(query) || 
            c.name.toLowerCase().includes(query)) &&
            c.covered_subtopics > 0 // Only show relevant courses
        ),
        subtopics: Object.values(state.flatSubtopics).filter(s => 
            s.name.toLowerCase().includes(query) || 
            s.id.includes(query)
        )
    };
    return results;
}

export const getCourseCoverage = (courseCode) => {
    const coverage = [];
    Object.values(state.flatSubtopics).forEach(sub => {
        const connection = sub.courses.find(c => c.code === courseCode);
        if (connection) {
            coverage.push({
                ...sub,
                ...connection // adds score and reasoning
            });
        }
    });
    return coverage;
}

export const getSubtopicMap = () => state.flatSubtopics;
