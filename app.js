/* ================================================================
   CENSUS FIELD MAP BUILDER — Main Application Logic
   ================================================================ */

// ======================== CONFIGURATION ========================
const CONFIG = {
    // A3 landscape at 300 DPI
    A3_WIDTH: 4961,
    A3_HEIGHT: 3508,

    // Zoom limits
    MIN_ZOOM: 0.05,
    MAX_ZOOM: 20,

    // Snap distance in screen pixels
    SNAP_DIST: 10,

    // Road display width (in world units)
    ROAD_WIDTH_WORLD: 5,

    // Display colors (on-screen, over satellite image)
    COLORS: {
        BUILDING_FILL: 'rgba(255, 210, 60, 0.12)',
        BUILDING_STROKE: '#ffd23c',
        BUILDING_HOVER: 'rgba(255, 210, 60, 0.25)',
        BUILDING_SELECTED_STROKE: '#00ff88',
        BUILDING_SELECTED_FILL: 'rgba(0, 255, 136, 0.15)',

        ROAD_STROKE: '#58a6ff',
        ROAD_FILL: 'rgba(88, 166, 255, 0.08)',

        BOUNDARY_STROKE: '#f97316',
        BOUNDARY_FILL: 'rgba(0, 0, 0, 0.45)',

        START_COLOR: '#3fb950',
        FINISH_COLOR: '#f85149',

        ROUTE_STROKE: '#d2a8ff',
        ROUTE_FILL: 'rgba(210, 168, 255, 0.06)',

        NUMBER_BG: 'rgba(0, 0, 0, 0.65)',
        NUMBER_COLOR: '#ffffff',

        PREVIEW_STROKE: '#ffffff',
        PREVIEW_VERTEX: '#ffffff',

        SNAP_INDICATOR: '#ff6666',
    },

    // Export colors (pencil-sketch on white paper)
    EXPORT: {
        BG: '#ffffff',
        BUILDING_STROKE: '#1a1a1a',
        BUILDING_FILL: '#ffffff',
        ROAD_STROKE: '#666666',
        ROAD_FILL: '#f0f0f0',
        BOUNDARY_STROKE: '#000000',
        NUMBER_COLOR: '#000000',
        START_COLOR: '#000000',
        FINISH_COLOR: '#000000',
        ROUTE_STROKE: '#888888',
        HEADER_HEIGHT: 280,   // px at 300 DPI
        MARGIN: 60,
    },
};

// ======================== APPLICATION STATE ========================
const state = {
    // Image
    image: null,
    imageWidth: 0,
    imageHeight: 0,

    // Geometry
    boundary: [],        // [{x, y}, ...]  — the survey area polygon
    buildings: [],       // [{ id, points: [{x,y},...], number: null }, ...]
    roads: [],           // [{ id, points: [{x,y},...] }, ...]
    startPoint: null,    // {x, y} | null
    finishPoint: null,   // {x, y} | null
    routePoints: [],     // [{x, y}, ...]

    // ID counters
    nextBuildingId: 1,
    nextRoadId: 1,

    // View transform
    panX: 0,
    panY: 0,
    zoom: 1,

    // Current tool
    currentTool: 'pan',

    // Drawing in progress
    currentDrawing: [],  // points being drawn
    rectStart: null,     // first corner for rectangle tool

    // Selection
    selectedId: null,
    selectedType: null,  // 'building' | 'road'
    hoveredId: null,
    hoveredType: null,
    clipboard: null,

    // Mouse state
    isDragging: false,
    mouseWorld: null,
    dragStartX: 0,
    dragStartY: 0,
    panStartX: 0,
    panStartY: 0,
    mouseWorld: { x: 0, y: 0 },
    snappedPoint: null,  // snapped vertex position or null

    // Settings
    imageOpacity: 1.0,
    showNumbers: true,
    showBoundaryMask: true,
    snapToVertex: true,

    // Undo history
    history: [],
    historyIndex: -1,
    maxHistory: 60,
};

// ======================== DOM REFERENCES ========================
let canvas, ctx, canvasContainer;

// ======================== INITIALIZATION ========================
document.addEventListener('DOMContentLoaded', () => {
    canvas = document.getElementById('map-canvas');
    ctx = canvas.getContext('2d');
    canvasContainer = document.getElementById('canvas-container');

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    setupCanvasEvents();
    setupToolbarEvents();
    setupSidebarEvents();

    render();
});

function resizeCanvas() {
    const rect = canvasContainer.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    render();
}

// ======================== COORDINATE TRANSFORMS ========================
function screenToWorld(sx, sy) {
    return {
        x: (sx - state.panX) / state.zoom,
        y: (sy - state.panY) / state.zoom,
    };
}

function worldToScreen(wx, wy) {
    return {
        x: wx * state.zoom + state.panX,
        y: wy * state.zoom + state.panY,
    };
}

// ======================== UNDO SYSTEM ========================
function saveHistoryState() {
    // Trim future states if we've undone
    if (state.historyIndex < state.history.length - 1) {
        state.history = state.history.slice(0, state.historyIndex + 1);
    }
    // Deep clone relevant state
    const snapshot = {
        boundary: JSON.parse(JSON.stringify(state.boundary)),
        buildings: JSON.parse(JSON.stringify(state.buildings)),
        roads: JSON.parse(JSON.stringify(state.roads)),
        startPoint: state.startPoint ? { ...state.startPoint } : null,
        finishPoint: state.finishPoint ? { ...state.finishPoint } : null,
        routePoints: JSON.parse(JSON.stringify(state.routePoints)),
        nextBuildingId: state.nextBuildingId,
        nextRoadId: state.nextRoadId,
    };
    state.history.push(snapshot);
    if (state.history.length > state.maxHistory) {
        state.history.shift();
    }
    state.historyIndex = state.history.length - 1;
}

function undo() {
    if (state.historyIndex <= 0) return;
    state.historyIndex--;
    restoreFromHistory(state.history[state.historyIndex]);
    render();
    refreshSidebar();
    showToast('Undo');
}

function redo() {
    if (state.historyIndex >= state.history.length - 1) return;
    state.historyIndex++;
    restoreFromHistory(state.history[state.historyIndex]);
    render();
    refreshSidebar();
    showToast('Redo');
}

function restoreFromHistory(snapshot) {
    state.boundary = JSON.parse(JSON.stringify(snapshot.boundary));
    state.buildings = JSON.parse(JSON.stringify(snapshot.buildings));
    state.roads = JSON.parse(JSON.stringify(snapshot.roads));
    state.startPoint = snapshot.startPoint ? { ...snapshot.startPoint } : null;
    state.finishPoint = snapshot.finishPoint ? { ...snapshot.finishPoint } : null;
    state.routePoints = JSON.parse(JSON.stringify(snapshot.routePoints));
    state.nextBuildingId = snapshot.nextBuildingId;
    state.nextRoadId = snapshot.nextRoadId;
    state.selectedId = null;
    state.selectedType = null;
}

// ======================== SNAP LOGIC ========================
function findSnapTarget(worldPt) {
    if (!state.snapToVertex) return null;
    const threshold = CONFIG.SNAP_DIST / state.zoom;
    let best = null;
    let bestDist = threshold;

    const checkPoints = (points) => {
        for (const p of points) {
            const d = dist(worldPt, p);
            if (d < bestDist) {
                bestDist = d;
                best = { x: p.x, y: p.y };
            }
        }
    };

    // Snap to building vertices
    for (const b of state.buildings) checkPoints(b.points);
    // Snap to road vertices
    for (const r of state.roads) checkPoints(r.points);
    // Snap to boundary vertices
    checkPoints(state.boundary);
    // Snap to current drawing vertices
    checkPoints(state.currentDrawing);

    return best;
}

// ======================== CANVAS EVENTS ========================
function setupCanvasEvents() {
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('contextmenu', e => {
        e.preventDefault();
        // Right-click cancels current drawing
        if (state.currentDrawing.length > 0) {
            state.currentDrawing = [];
            state.rectStart = null;
            render();
        }
    });
    document.addEventListener('keydown', onKeyDown);
}

function getMousePos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function onWheel(e) {
    e.preventDefault();
    const pos = getMousePos(e);
    const zoomFactor = e.deltaY > 0 ? 0.92 : 1.08;
    const newZoom = clamp(state.zoom * zoomFactor, CONFIG.MIN_ZOOM, CONFIG.MAX_ZOOM);

    // Zoom towards mouse position
    state.panX = pos.x - (pos.x - state.panX) * (newZoom / state.zoom);
    state.panY = pos.y - (pos.y - state.panY) * (newZoom / state.zoom);
    state.zoom = newZoom;

    updateStatusBar();
    render();
}

function onMouseDown(e) {
    const pos = getMousePos(e);
    const rawWorld = screenToWorld(pos.x, pos.y);
    const world = state.snappedPoint || rawWorld;

    // Middle-click or Pan tool => start panning
    if (e.button === 1 || (e.button === 0 && state.currentTool === 'pan')) {
        state.isDragging = true;
        state.dragStartX = pos.x;
        state.dragStartY = pos.y;
        state.panStartX = state.panX;
        state.panStartY = state.panY;
        canvas.classList.add('grabbing');
        return;
    }

    if (e.button !== 0) return; // Only left-click for tools

    switch (state.currentTool) {
        case 'boundary':
        case 'building':
        case 'road':
            state.currentDrawing.push({ x: world.x, y: world.y });
            render();
            break;

        case 'rect':
            if (!state.rectStart) {
                state.rectStart = { x: world.x, y: world.y };
            } else {
                // Create rectangle building
                const r = state.rectStart;
                const pts = [
                    { x: r.x, y: r.y },
                    { x: world.x, y: r.y },
                    { x: world.x, y: world.y },
                    { x: r.x, y: world.y },
                ];
                saveHistoryState();
                state.buildings.push({
                    id: state.nextBuildingId++,
                    points: pts,
                    number: null,
                });
                state.rectStart = null;
                refreshSidebar();
                render();
                setStatusMessage(`Building added. Total: ${state.buildings.length}`);
            }
            break;

        case 'stamp':
            saveHistoryState();
            const size = 30; // standard stamp size
            const stampPts = [
                { x: world.x - size/2, y: world.y - size/2 },
                { x: world.x + size/2, y: world.y - size/2 },
                { x: world.x + size/2, y: world.y + size/2 },
                { x: world.x - size/2, y: world.y + size/2 },
            ];
            state.buildings.push({
                id: state.nextBuildingId++,
                points: stampPts,
                number: null,
            });
            refreshSidebar();
            render();
            setStatusMessage(`Stamped building. Total: ${state.buildings.length}`);
            break;

        case 'start':
            saveHistoryState();
            state.startPoint = { x: world.x, y: world.y };
            refreshSidebar();
            render();
            setStatusMessage('START point placed.');
            break;

        case 'finish':
            saveHistoryState();
            state.finishPoint = { x: world.x, y: world.y };
            refreshSidebar();
            render();
            setStatusMessage('FINISH point placed.');
            break;

        case 'route':
            saveHistoryState();
            state.routePoints.push({ x: world.x, y: world.y });
            refreshSidebar();
            render();
            break;

        case 'select':
            selectAt(rawWorld);
            render();
            break;

        case 'eraser':
            saveHistoryState();
            if (deleteAt(rawWorld)) {
                refreshSidebar();
                render();
                setStatusMessage('Element deleted.');
            }
            break;
    }
}

function onMouseMove(e) {
    const pos = getMousePos(e);
    const rawWorld = screenToWorld(pos.x, pos.y);
    state.mouseWorld = rawWorld;

    // Update snap
    state.snappedPoint = findSnapTarget(rawWorld);

    if (state.isDragging) {
        state.panX = state.panStartX + (pos.x - state.dragStartX);
        state.panY = state.panStartY + (pos.y - state.dragStartY);
        render();
        updateStatusBar();
        return;
    }

    // Hover detection for select/eraser tools
    if (state.currentTool === 'select' || state.currentTool === 'eraser') {
        const prev = state.hoveredId;
        detectHover(rawWorld);
        if (state.hoveredId !== prev) render();
    }

    // Re-render for preview lines and snap indicator
    if (state.currentDrawing.length > 0 || state.rectStart) {
        render();
    }

    updateStatusBar();
}

function onMouseUp(e) {
    if (state.isDragging) {
        state.isDragging = false;
        canvas.classList.remove('grabbing');
    }
}

function onDoubleClick(e) {
    e.preventDefault();

    if (state.currentDrawing.length < 2) return;

    // The double-click fires two click events first, so the last point is duplicated.
    // Remove the extra point added by the second click of the double-click.
    state.currentDrawing.pop();

    if (state.currentTool === 'building' && state.currentDrawing.length >= 3) {
        saveHistoryState();
        state.buildings.push({
            id: state.nextBuildingId++,
            points: [...state.currentDrawing],
            number: null,
        });
        state.currentDrawing = [];
        refreshSidebar();
        render();
        setStatusMessage(`Building added. Total: ${state.buildings.length}`);
    } else if (state.currentTool === 'boundary' && state.currentDrawing.length >= 3) {
        saveHistoryState();
        state.boundary = [...state.currentDrawing];
        state.currentDrawing = [];
        render();
        setStatusMessage('Boundary set.');
    } else if (state.currentTool === 'road' && state.currentDrawing.length >= 2) {
        saveHistoryState();
        state.roads.push({
            id: state.nextRoadId++,
            points: [...state.currentDrawing],
        });
        state.currentDrawing = [];
        refreshSidebar();
        render();
        setStatusMessage(`Road added. Total: ${state.roads.length}`);
    } else {
        state.currentDrawing = [];
        render();
    }
}

function onKeyDown(e) {
    // Escape — cancel current drawing / deselect
    if (e.key === 'Escape') {
        state.currentDrawing = [];
        state.rectStart = null;
        state.selectedId = null;
        state.selectedType = null;
        render();
        return;
    }

    // Delete — delete selected element
    if (e.key === 'Delete' && state.selectedId !== null) {
        saveHistoryState();
        if (state.selectedType === 'building') {
            state.buildings = state.buildings.filter(b => b.id !== state.selectedId);
        } else if (state.selectedType === 'road') {
            state.roads = state.roads.filter(r => r.id !== state.selectedId);
        }
        state.selectedId = null;
        state.selectedType = null;
        refreshSidebar();
        render();
        setStatusMessage('Deleted selected element.');
        return;
    }

    const isCtrl = e.ctrlKey || e.metaKey;

    // Ctrl+C — Copy selected building
    if (isCtrl && e.key.toLowerCase() === 'c') {
        if (state.selectedId !== null && state.selectedType === 'building') {
            const b = state.buildings.find(b => b.id === state.selectedId);
            if (b) {
                state.clipboard = { type: 'building', points: b.points.map(p => ({ x: p.x, y: p.y })) };
                setStatusMessage('Building copied to clipboard.');
            }
        }
        return;
    }

    // Ctrl+X — Cut selected building
    if (isCtrl && e.key.toLowerCase() === 'x') {
        if (state.selectedId !== null && state.selectedType === 'building') {
            const b = state.buildings.find(b => b.id === state.selectedId);
            if (b) {
                state.clipboard = { type: 'building', points: b.points.map(p => ({ x: p.x, y: p.y })) };
                
                // Now delete it
                saveHistoryState();
                state.buildings = state.buildings.filter(bldg => bldg.id !== state.selectedId);
                state.selectedId = null;
                state.selectedType = null;
                
                refreshSidebar();
                render();
                setStatusMessage('Building cut to clipboard.');
            }
        }
        return;
    }

    // Ctrl+V — Paste building from clipboard
    if (isCtrl && e.key.toLowerCase() === 'v') {
        if (state.clipboard && state.clipboard.type === 'building') {
            saveHistoryState();
            
            let newPoints;
            if (state.mouseWorld) {
                let cx = 0, cy = 0;
                for (let p of state.clipboard.points) { cx += p.x; cy += p.y; }
                cx /= state.clipboard.points.length;
                cy /= state.clipboard.points.length;
                
                const dx = state.mouseWorld.x - cx;
                const dy = state.mouseWorld.y - cy;
                
                newPoints = state.clipboard.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
            } else {
                const offset = 20; 
                newPoints = state.clipboard.points.map(p => ({ x: p.x + offset, y: p.y + offset }));
                state.clipboard.points = newPoints; // update clipboard points so next paste offsets again
            }
            
            const newId = state.nextBuildingId++;
            state.buildings.push({
                id: newId,
                points: newPoints,
                number: null,
            });
            
            state.selectedId = newId;
            state.selectedType = 'building';
            
            refreshSidebar();
            render();
            setStatusMessage('Building pasted.');
        }
        return;
    }

    // Ctrl+Z — Undo
    if (isCtrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
    }

    // Ctrl+Y or Ctrl+Shift+Z — Redo
    if ((isCtrl && e.key.toLowerCase() === 'y') || (isCtrl && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        redo();
        return;
    }

    // Ctrl+S — Save project
    if (isCtrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveProject();
        return;
    }

    // Tool shortcuts (only when not typing in an input)
    if (isCtrl || e.altKey) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    const toolMap = {
        'p': 'pan',
        'd': 'boundary',
        'b': 'building',
        'r': 'rect',
        'q': 'stamp',
        'l': 'road',
        's': 'start',
        'f': 'finish',
        'w': 'route',
        'v': 'select',
        'x': 'eraser',
    };

    const tool = toolMap[e.key.toLowerCase()];
    if (tool) {
        setTool(tool);
    }
}

// ======================== HIT DETECTION ========================
function selectAt(worldPt) {
    // Check buildings (reverse order — topmost first)
    for (let i = state.buildings.length - 1; i >= 0; i--) {
        if (pointInPolygon(worldPt, state.buildings[i].points)) {
            state.selectedId = state.buildings[i].id;
            state.selectedType = 'building';
            return;
        }
    }

    // Check roads
    for (let i = state.roads.length - 1; i >= 0; i--) {
        if (isNearPolyline(worldPt, state.roads[i].points, 8 / state.zoom)) {
            state.selectedId = state.roads[i].id;
            state.selectedType = 'road';
            return;
        }
    }

    state.selectedId = null;
    state.selectedType = null;
}

function deleteAt(worldPt) {
    // Check buildings
    for (let i = state.buildings.length - 1; i >= 0; i--) {
        if (pointInPolygon(worldPt, state.buildings[i].points)) {
            state.buildings.splice(i, 1);
            return true;
        }
    }
    // Check roads
    for (let i = state.roads.length - 1; i >= 0; i--) {
        if (isNearPolyline(worldPt, state.roads[i].points, 8 / state.zoom)) {
            state.roads.splice(i, 1);
            return true;
        }
    }
    return false;
}

function detectHover(worldPt) {
    for (let i = state.buildings.length - 1; i >= 0; i--) {
        if (pointInPolygon(worldPt, state.buildings[i].points)) {
            state.hoveredId = state.buildings[i].id;
            state.hoveredType = 'building';
            return;
        }
    }
    for (let i = state.roads.length - 1; i >= 0; i--) {
        if (isNearPolyline(worldPt, state.roads[i].points, 8 / state.zoom)) {
            state.hoveredId = state.roads[i].id;
            state.hoveredType = 'road';
            return;
        }
    }
    state.hoveredId = null;
    state.hoveredType = null;
}

// ======================== MAIN RENDER ========================
function render() {
    if (!canvas || !ctx) return;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    // Dark background
    ctx.fillStyle = '#0a0e14';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(state.panX, state.panY);
    ctx.scale(state.zoom, state.zoom);

    // 1. Satellite image
    if (state.image) {
        ctx.globalAlpha = state.imageOpacity;
        ctx.drawImage(state.image, 0, 0);
        ctx.globalAlpha = 1.0;
    }

    // 2. Boundary mask (dim outside)
    if (state.boundary.length >= 3 && state.showBoundaryMask) {
        ctx.save();
        ctx.beginPath();
        // Outer rectangle (huge)
        const m = 100000;
        ctx.rect(-m, -m, m * 2, m * 2);
        // Inner boundary polygon (reverse winding for hole)
        ctx.moveTo(state.boundary[0].x, state.boundary[0].y);
        for (let i = state.boundary.length - 1; i >= 0; i--) {
            ctx.lineTo(state.boundary[i].x, state.boundary[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = CONFIG.COLORS.BOUNDARY_FILL;
        ctx.fill('evenodd');
        ctx.restore();
    }

    // 3. Boundary outline
    if (state.boundary.length >= 2) {
        ctx.strokeStyle = CONFIG.COLORS.BOUNDARY_STROKE;
        ctx.lineWidth = 2.5 / state.zoom;
        ctx.setLineDash([12 / state.zoom, 6 / state.zoom]);
        ctx.beginPath();
        ctx.moveTo(state.boundary[0].x, state.boundary[0].y);
        for (let i = 1; i < state.boundary.length; i++) {
            ctx.lineTo(state.boundary[i].x, state.boundary[i].y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // 4. Roads
    for (const road of state.roads) {
        const isSelected = road.id === state.selectedId && state.selectedType === 'road';
        const isHovered = road.id === state.hoveredId && state.hoveredType === 'road';

        // Road fill (wider line)
        ctx.strokeStyle = isSelected ? CONFIG.COLORS.BUILDING_SELECTED_STROKE : CONFIG.COLORS.ROAD_STROKE;
        ctx.lineWidth = (isHovered ? 7 : 5) / state.zoom;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = isSelected ? 0.8 : 0.5;
        ctx.beginPath();
        ctx.moveTo(road.points[0].x, road.points[0].y);
        for (let i = 1; i < road.points.length; i++) {
            ctx.lineTo(road.points[i].x, road.points[i].y);
        }
        ctx.stroke();
        ctx.globalAlpha = 1.0;

        // Road center line
        ctx.strokeStyle = isSelected ? CONFIG.COLORS.BUILDING_SELECTED_STROKE : CONFIG.COLORS.ROAD_STROKE;
        ctx.lineWidth = 1.5 / state.zoom;
        ctx.beginPath();
        ctx.moveTo(road.points[0].x, road.points[0].y);
        for (let i = 1; i < road.points.length; i++) {
            ctx.lineTo(road.points[i].x, road.points[i].y);
        }
        ctx.stroke();
    }

    // 5. Buildings
    for (const building of state.buildings) {
        const isSelected = building.id === state.selectedId && state.selectedType === 'building';
        const isHovered = building.id === state.hoveredId && state.hoveredType === 'building';

        ctx.beginPath();
        ctx.moveTo(building.points[0].x, building.points[0].y);
        for (let i = 1; i < building.points.length; i++) {
            ctx.lineTo(building.points[i].x, building.points[i].y);
        }
        ctx.closePath();

        // Fill
        if (isSelected) {
            ctx.fillStyle = CONFIG.COLORS.BUILDING_SELECTED_FILL;
        } else if (isHovered) {
            ctx.fillStyle = CONFIG.COLORS.BUILDING_HOVER;
        } else {
            ctx.fillStyle = CONFIG.COLORS.BUILDING_FILL;
        }
        ctx.fill();

        // Stroke
        ctx.strokeStyle = isSelected ? CONFIG.COLORS.BUILDING_SELECTED_STROKE : CONFIG.COLORS.BUILDING_STROKE;
        ctx.lineWidth = (isSelected ? 2.5 : 1.5) / state.zoom;
        ctx.stroke();
    }

    // 6. Building numbers
    if (state.showNumbers) {
        for (const building of state.buildings) {
            if (building.number === null) continue;
            const c = polygonCentroid(building.points);
            const fontSize = Math.max(8, Math.min(14, 12 / state.zoom));

            // Background pill
            ctx.font = `bold ${fontSize}px 'Inter', Arial, sans-serif`;
            const text = building.number.toString();
            const tm = ctx.measureText(text);
            const pw = tm.width + 6 / state.zoom;
            const ph = fontSize + 4 / state.zoom;

            ctx.fillStyle = CONFIG.COLORS.NUMBER_BG;
            roundRect(ctx, c.x - pw / 2, c.y - ph / 2, pw, ph, 3 / state.zoom);
            ctx.fill();

            // Text
            ctx.fillStyle = CONFIG.COLORS.NUMBER_COLOR;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, c.x, c.y);
        }
    }

    // 7. Route line
    if (state.routePoints.length >= 2) {
        ctx.strokeStyle = CONFIG.COLORS.ROUTE_STROKE;
        ctx.lineWidth = 2.5 / state.zoom;
        ctx.setLineDash([10 / state.zoom, 5 / state.zoom]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(state.routePoints[0].x, state.routePoints[0].y);
        for (let i = 1; i < state.routePoints.length; i++) {
            ctx.lineTo(state.routePoints[i].x, state.routePoints[i].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrow heads along route
        for (let i = 1; i < state.routePoints.length; i++) {
            drawArrowHead(ctx,
                state.routePoints[i - 1], state.routePoints[i],
                CONFIG.COLORS.ROUTE_STROKE, 10 / state.zoom
            );
        }

        // Route waypoint dots
        for (const pt of state.routePoints) {
            ctx.fillStyle = CONFIG.COLORS.ROUTE_STROKE;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 3 / state.zoom, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // 8. Start marker
    if (state.startPoint) {
        drawMapMarker(ctx, state.startPoint, 'START', CONFIG.COLORS.START_COLOR);
    }

    // 9. Finish marker
    if (state.finishPoint) {
        drawMapMarker(ctx, state.finishPoint, 'FINISH', CONFIG.COLORS.FINISH_COLOR);
    }

    // 10. Current drawing preview
    if (state.currentDrawing.length > 0) {
        const pts = state.currentDrawing;
        const cursorPt = state.snappedPoint || state.mouseWorld;

        ctx.strokeStyle = CONFIG.COLORS.PREVIEW_STROKE;
        ctx.lineWidth = 1.5 / state.zoom;
        ctx.setLineDash([6 / state.zoom, 4 / state.zoom]);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i].x, pts[i].y);
        }
        // Line to cursor
        ctx.lineTo(cursorPt.x, cursorPt.y);
        // Close to start for polygon tools
        if (state.currentTool === 'building' || state.currentTool === 'boundary') {
            ctx.lineTo(pts[0].x, pts[0].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Vertices
        for (const p of pts) {
            ctx.fillStyle = CONFIG.COLORS.PREVIEW_VERTEX;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3.5 / state.zoom, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // 11. Rectangle preview
    if (state.rectStart) {
        const r = state.rectStart;
        const cursorPt = state.snappedPoint || state.mouseWorld;
        ctx.strokeStyle = CONFIG.COLORS.PREVIEW_STROKE;
        ctx.lineWidth = 1.5 / state.zoom;
        ctx.setLineDash([6 / state.zoom, 4 / state.zoom]);
        ctx.strokeRect(
            Math.min(r.x, cursorPt.x), Math.min(r.y, cursorPt.y),
            Math.abs(cursorPt.x - r.x), Math.abs(cursorPt.y - r.y)
        );
        ctx.setLineDash([]);
    }

    // 12. Snap indicator
    if (state.snappedPoint && (
        state.currentDrawing.length > 0 || state.rectStart ||
        ['building', 'boundary', 'road', 'rect'].includes(state.currentTool)
    )) {
        ctx.strokeStyle = CONFIG.COLORS.SNAP_INDICATOR;
        ctx.lineWidth = 1.5 / state.zoom;
        const sz = 6 / state.zoom;
        ctx.beginPath();
        ctx.arc(state.snappedPoint.x, state.snappedPoint.y, sz, 0, Math.PI * 2);
        ctx.stroke();
        // Crosshair
        ctx.beginPath();
        ctx.moveTo(state.snappedPoint.x - sz * 1.5, state.snappedPoint.y);
        ctx.lineTo(state.snappedPoint.x + sz * 1.5, state.snappedPoint.y);
        ctx.moveTo(state.snappedPoint.x, state.snappedPoint.y - sz * 1.5);
        ctx.lineTo(state.snappedPoint.x, state.snappedPoint.y + sz * 1.5);
        ctx.stroke();
    }

    ctx.restore();
}

// ======================== DRAWING HELPERS ========================
function drawMapMarker(ctx, pt, label, color) {
    const s = 1 / state.zoom;
    const pinH = 28 * s;
    const pinR = 10 * s;

    // Pin shape
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y - pinH + pinR, pinR, Math.PI, 0);
    ctx.lineTo(pt.x, pt.y);
    ctx.closePath();
    ctx.fill();

    // Inner dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y - pinH + pinR, pinR * 0.4, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.fillStyle = color;
    ctx.font = `bold ${12 * s}px 'Inter', Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, pt.x, pt.y - pinH - 4 * s);
}

function drawArrowHead(ctx, from, to, color, size) {
    // Draw arrowhead at midpoint of segment
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.6, -size * 0.5);
    ctx.lineTo(-size * 0.6, size * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
}

// ======================== GEOMETRY HELPERS ========================
function dist(a, b) {
    return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function polygonCentroid(points) {
    let cx = 0, cy = 0;
    for (const p of points) {
        cx += p.x;
        cy += p.y;
    }
    return { x: cx / points.length, y: cy / points.length };
}

function polygonArea(points) {
    let area = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        area += (points[j].x + points[i].x) * (points[j].y - points[i].y);
    }
    return Math.abs(area / 2);
}

function pointInPolygon(pt, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].x, yi = polygon[i].y;
        const xj = polygon[j].x, yj = polygon[j].y;
        if ((yi > pt.y) !== (yj > pt.y) &&
            pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

function isNearPolyline(pt, points, threshold) {
    for (let i = 1; i < points.length; i++) {
        if (distToSegment(pt, points[i - 1], points[i]) < threshold) return true;
    }
    return false;
}

function distToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return dist(p, a);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
    t = clamp(t, 0, 1);
    return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function projectOnPolyline(pt, polyline) {
    let bestDist = Infinity;
    let bestPos = 0;
    let totalLen = 0;

    for (let i = 1; i < polyline.length; i++) {
        const a = polyline[i - 1], b = polyline[i];
        const segLen = dist(a, b);
        const dx = b.x - a.x, dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        let t = lenSq === 0 ? 0 : clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq, 0, 1);
        const proj = { x: a.x + t * dx, y: a.y + t * dy };
        const d = dist(pt, proj);
        if (d < bestDist) {
            bestDist = d;
            bestPos = totalLen + t * segLen;
        }
        totalLen += segLen;
    }

    return { dist: bestDist, position: bestPos };
}

// ======================== AUTO-NUMBERING ========================
function autoNumberBuildings() {
    if (state.buildings.length === 0) {
        showToast('No buildings to number.', 'error');
        return;
    }

    saveHistoryState();

    const items = state.buildings.map(b => ({
        building: b,
        centroid: polygonCentroid(b.points),
    }));

    if (state.routePoints.length >= 2) {
        // Number by proximity to route
        for (const item of items) {
            const proj = projectOnPolyline(item.centroid, state.routePoints);
            item.routePosition = proj.position;
            item.perpDist = proj.dist;
        }
        items.sort((a, b) => a.routePosition - b.routePosition);
    } else if (state.startPoint) {
        // Number by distance from start (spiral out)
        for (const item of items) {
            item.distFromStart = dist(item.centroid, state.startPoint);
        }
        items.sort((a, b) => a.distFromStart - b.distFromStart);
    } else {
        // Serpentine: top-to-bottom in rows, alternating left/right
        const avgHeight = estimateAvgBuildingHeight(items);
        const rowHeight = Math.max(avgHeight * 1.5, 30);

        for (const item of items) {
            item.row = Math.floor(item.centroid.y / rowHeight);
        }
        items.sort((a, b) => {
            if (a.row !== b.row) return a.row - b.row;
            return (a.row % 2 === 0)
                ? a.centroid.x - b.centroid.x
                : b.centroid.x - a.centroid.x;
        });
    }

    // Assign sequential numbers
    items.forEach((item, i) => {
        item.building.number = i + 1;
    });

    refreshSidebar();
    render();
    showToast(`Numbered ${state.buildings.length} buildings.`, 'success');
}

function estimateAvgBuildingHeight(items) {
    if (items.length === 0) return 50;
    let totalH = 0;
    for (const item of items) {
        const pts = item.building.points;
        let minY = Infinity, maxY = -Infinity;
        for (const p of pts) {
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
        }
        totalH += maxY - minY;
    }
    return totalH / items.length;
}

// ======================== A3 EXPORT ========================
function exportA3Map() {
    if (state.buildings.length === 0 && state.roads.length === 0) {
        showToast('Nothing to export — draw some buildings first.', 'error');
        return;
    }

    showToast('Generating A3 map...', 'success');

    // Use requestAnimationFrame to let toast show
    requestAnimationFrame(() => {
        try {
            doExport();
        } catch (err) {
            console.error('Export error:', err);
            showToast('Export failed: ' + err.message, 'error');
        }
    });
}

function doExport() {
    const E = CONFIG.EXPORT;
    const W = CONFIG.A3_WIDTH;
    const H = CONFIG.A3_HEIGHT;

    const offscreen = document.createElement('canvas');
    offscreen.width = W;
    offscreen.height = H;
    const ectx = offscreen.getContext('2d');

    // White background
    ectx.fillStyle = E.BG;
    ectx.fillRect(0, 0, W, H);

    // Outer border
    ectx.strokeStyle = '#000000';
    ectx.lineWidth = 4;
    ectx.strokeRect(E.MARGIN / 2, E.MARGIN / 2, W - E.MARGIN, H - E.MARGIN);

    // ---- HEADER ----
    drawExportHeader(ectx, W, E);

    // ---- MAP CONTENT ----
    // Calculate bounds
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    const expandBounds = (pts) => {
        for (const p of pts) {
            minX = Math.min(minX, p.x);
            minY = Math.min(minY, p.y);
            maxX = Math.max(maxX, p.x);
            maxY = Math.max(maxY, p.y);
        }
    };

    if (state.boundary.length > 0) {
        expandBounds(state.boundary);
    }
    for (const b of state.buildings) expandBounds(b.points);
    for (const r of state.roads) expandBounds(r.points);
    if (state.startPoint) expandBounds([state.startPoint]);
    if (state.finishPoint) expandBounds([state.finishPoint]);
    if (state.routePoints.length > 0) expandBounds(state.routePoints);

    if (minX === Infinity) return; // Nothing to draw

    // Add some padding
    const pad = 30;
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;

    const contentW = maxX - minX;
    const contentH = maxY - minY;

    // Map area on A3
    const mapX = E.MARGIN;
    const mapY = E.HEADER_HEIGHT + E.MARGIN / 2;
    const mapW = W - E.MARGIN * 2;
    const mapH = H - E.HEADER_HEIGHT - E.MARGIN * 1.5;

    const scale = Math.min(mapW / contentW, mapH / contentH);
    const offsetX = mapX + (mapW - contentW * scale) / 2;
    const offsetY = mapY + (mapH - contentH * scale) / 2;

    // Map border
    ectx.strokeStyle = '#000000';
    ectx.lineWidth = 2;
    ectx.strokeRect(mapX - 2, mapY - 2, mapW + 4, mapH + 4);

    ectx.save();
    ectx.translate(offsetX, offsetY);
    ectx.scale(scale, scale);
    ectx.translate(-minX, -minY);

    // Helper for pencil-sketch line width
    const lw = (px) => px / scale;

    // -- Boundary --
    if (state.boundary.length >= 3) {
        ectx.strokeStyle = E.BOUNDARY_STROKE;
        ectx.lineWidth = lw(3);
        ectx.setLineDash([lw(18), lw(9)]);
        ectx.beginPath();
        ectx.moveTo(state.boundary[0].x, state.boundary[0].y);
        for (let i = 1; i < state.boundary.length; i++) {
            ectx.lineTo(state.boundary[i].x, state.boundary[i].y);
        }
        ectx.closePath();
        ectx.stroke();
        ectx.setLineDash([]);

        // "SURVEY BOUNDARY" label along top edge
        ectx.font = `bold ${lw(10)}px 'Inter', Arial, sans-serif`;
        ectx.fillStyle = '#999999';
        ectx.textAlign = 'center';
        ectx.textBaseline = 'bottom';
        const bc = polygonCentroid(state.boundary);
        ectx.fillText('— SURVEY BOUNDARY —', bc.x, state.boundary[0].y - lw(6));
    }

    // -- Roads --
    for (const road of state.roads) {
        // Road background (wider grey)
        ectx.strokeStyle = E.ROAD_FILL;
        ectx.lineWidth = lw(8);
        ectx.lineCap = 'round';
        ectx.lineJoin = 'round';
        ectx.beginPath();
        ectx.moveTo(road.points[0].x, road.points[0].y);
        for (let i = 1; i < road.points.length; i++) {
            ectx.lineTo(road.points[i].x, road.points[i].y);
        }
        ectx.stroke();

        // Road edges (parallel lines)
        ectx.strokeStyle = E.ROAD_STROKE;
        ectx.lineWidth = lw(1.5);
        ectx.beginPath();
        ectx.moveTo(road.points[0].x, road.points[0].y);
        for (let i = 1; i < road.points.length; i++) {
            ectx.lineTo(road.points[i].x, road.points[i].y);
        }
        ectx.stroke();
    }

    // -- Buildings --
    for (const building of state.buildings) {
        ectx.fillStyle = E.BUILDING_FILL;
        ectx.strokeStyle = E.BUILDING_STROKE;
        ectx.lineWidth = lw(1.8);

        ectx.beginPath();
        ectx.moveTo(building.points[0].x, building.points[0].y);
        for (let i = 1; i < building.points.length; i++) {
            ectx.lineTo(building.points[i].x, building.points[i].y);
        }
        ectx.closePath();
        ectx.fill();
        ectx.stroke();
    }

    // -- Building numbers --
    for (const building of state.buildings) {
        if (building.number === null) continue;
        const c = polygonCentroid(building.points);
        const fontSize = lw(9);
        ectx.font = `bold ${fontSize}px 'JetBrains Mono', 'Courier New', monospace`;
        ectx.fillStyle = E.NUMBER_COLOR;
        ectx.textAlign = 'center';
        ectx.textBaseline = 'middle';
        ectx.fillText(building.number.toString(), c.x, c.y);
    }

    // -- Route --
    if (state.routePoints.length >= 2) {
        ectx.strokeStyle = E.ROUTE_STROKE;
        ectx.lineWidth = lw(2);
        ectx.setLineDash([lw(12), lw(6)]);
        ectx.lineCap = 'round';
        ectx.beginPath();
        ectx.moveTo(state.routePoints[0].x, state.routePoints[0].y);
        for (let i = 1; i < state.routePoints.length; i++) {
            ectx.lineTo(state.routePoints[i].x, state.routePoints[i].y);
        }
        ectx.stroke();
        ectx.setLineDash([]);

        // Arrow heads
        for (let i = 1; i < state.routePoints.length; i++) {
            drawArrowHead(ectx,
                state.routePoints[i - 1], state.routePoints[i],
                E.ROUTE_STROKE, lw(10)
            );
        }
    }

    // -- Start marker --
    if (state.startPoint) {
        drawExportMarker(ectx, state.startPoint, 'START', lw);
    }

    // -- Finish marker --
    if (state.finishPoint) {
        drawExportMarker(ectx, state.finishPoint, 'FINISH', lw);
    }

    ectx.restore();

    // ---- LEGEND (bottom-right) ----
    drawExportLegend(ectx, W, H, E);

    // ---- COMPASS ROSE (bottom-left of map) ----
    drawCompassRose(ectx, mapX + 60, mapY + mapH - 60);

    // Download — use toDataURL for reliable filename in all browsers
    const baseFilename = `Census_Field_Map_A3_${new Date().toISOString().slice(0, 10)}`;
    const dataUrl = offscreen.toDataURL('image/png');
    
    // 1. Download PNG
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${baseFilename}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    // 2. Download PDF
    if (window.jspdf && window.jspdf.jsPDF) {
        try {
            // A3 landscape is 420x297 mm
            const doc = new window.jspdf.jsPDF({
                orientation: 'landscape',
                unit: 'mm',
                format: 'a3'
            });
            doc.addImage(dataUrl, 'PNG', 0, 0, 420, 297);
            doc.save(`${baseFilename}.pdf`);
            showToast('A3 map exported as PNG and PDF successfully!', 'success');
        } catch (e) {
            console.error("PDF generation error:", e);
            showToast('A3 map exported as PNG, but PDF failed.', 'warning');
        }
    } else {
        showToast('A3 map exported as PNG!', 'success');
    }
}

function drawExportHeader(ectx, W, E) {
    const hx = E.MARGIN;
    const hy = E.MARGIN / 2;
    const hw = W - E.MARGIN * 2;
    const hh = E.HEADER_HEIGHT - E.MARGIN / 2;

    // Header box
    ectx.strokeStyle = '#000000';
    ectx.lineWidth = 2;
    ectx.strokeRect(hx, hy, hw, hh);

    // Title
    ectx.fillStyle = '#000000';
    ectx.font = 'bold 56px "Inter", Arial, sans-serif';
    ectx.textAlign = 'center';
    ectx.textBaseline = 'top';
    ectx.fillText('CENSUS FIELD MAP', W / 2, hy + 20);

    // Subtitle
    ectx.font = '24px "Inter", Arial, sans-serif';
    ectx.fillStyle = '#444444';
    ectx.fillText('Census Enumeration Block — Field Survey Map', W / 2, hy + 85);

    // Info columns
    ectx.font = '22px "Inter", Arial, sans-serif';
    ectx.fillStyle = '#000000';
    ectx.textAlign = 'left';

    const col1x = hx + 40;
    const col2x = hx + hw / 2 + 40;
    let y = hy + 130;
    const lineH = 34;

    // Column 1
    ectx.fillText(`AREA / BLOCK: ________________________________`, col1x, y);
    ectx.fillText(`TOTAL BUILDINGS: ${state.buildings.length}`, col1x, y + lineH);
    ectx.fillText(`DATE: _______________`, col1x, y + lineH * 2);

    // Column 2
    ectx.fillText(`START: ${state.startPoint ? 'Marked on map' : 'Not set'}`, col2x, y);
    ectx.fillText(`FINISH: ${state.finishPoint ? 'Marked on map' : 'Not set'}`, col2x, y + lineH);
    ectx.fillText(`ENUMERATOR: ________________________________`, col2x, y + lineH * 2);

    // Divider line between header columns
    ectx.strokeStyle = '#cccccc';
    ectx.lineWidth = 1;
    ectx.beginPath();
    ectx.moveTo(hx + hw / 2, hy + 125);
    ectx.lineTo(hx + hw / 2, hy + hh - 10);
    ectx.stroke();
}

function drawExportMarker(ectx, pt, label, lw) {
    const r = lw(14);

    // Circle
    ectx.strokeStyle = '#000000';
    ectx.lineWidth = lw(2.5);
    ectx.fillStyle = label === 'START' ? '#e6ffe6' : '#ffe6e6';
    ectx.beginPath();
    ectx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ectx.fill();
    ectx.stroke();

    // Inner symbol
    ectx.fillStyle = '#000000';
    ectx.font = `bold ${lw(10)}px "Inter", Arial, sans-serif`;
    ectx.textAlign = 'center';
    ectx.textBaseline = 'middle';
    ectx.fillText(label === 'START' ? 'S' : 'F', pt.x, pt.y);

    // Label above
    ectx.font = `bold ${lw(11)}px "Inter", Arial, sans-serif`;
    ectx.textBaseline = 'bottom';
    ectx.fillText(label, pt.x, pt.y - r - lw(4));
}

function drawExportLegend(ectx, W, H, E) {
    const lx = W - E.MARGIN - 320;
    const ly = H - E.MARGIN - 130;
    const lw = 310;
    const lh = 120;

    ectx.strokeStyle = '#000000';
    ectx.lineWidth = 1;
    ectx.fillStyle = '#fafafa';
    ectx.fillRect(lx, ly, lw, lh);
    ectx.strokeRect(lx, ly, lw, lh);

    ectx.fillStyle = '#000000';
    ectx.font = 'bold 16px "Inter", Arial, sans-serif';
    ectx.textAlign = 'left';
    ectx.textBaseline = 'top';
    ectx.fillText('LEGEND', lx + 12, ly + 8);

    const items = [
        { label: 'Building', draw: (x, y) => { ectx.strokeStyle = '#000'; ectx.lineWidth = 1.5; ectx.strokeRect(x, y, 20, 14); } },
        { label: 'Road', draw: (x, y) => { ectx.strokeStyle = '#666'; ectx.lineWidth = 3; ectx.beginPath(); ectx.moveTo(x, y + 7); ectx.lineTo(x + 20, y + 7); ectx.stroke(); } },
        { label: 'Survey Boundary', draw: (x, y) => { ectx.strokeStyle = '#000'; ectx.lineWidth = 1.5; ectx.setLineDash([6, 3]); ectx.beginPath(); ectx.moveTo(x, y + 7); ectx.lineTo(x + 20, y + 7); ectx.stroke(); ectx.setLineDash([]); } },
        { label: 'Survey Route', draw: (x, y) => { ectx.strokeStyle = '#888'; ectx.lineWidth = 1.5; ectx.setLineDash([6, 3]); ectx.beginPath(); ectx.moveTo(x, y + 7); ectx.lineTo(x + 20, y + 7); ectx.stroke(); ectx.setLineDash([]); } },
    ];

    let iy = ly + 30;
    ectx.font = '14px "Inter", Arial, sans-serif';
    for (const item of items) {
        item.draw(lx + 12, iy);
        ectx.fillStyle = '#000000';
        ectx.textBaseline = 'middle';
        ectx.fillText(item.label, lx + 40, iy + 7);
        iy += 22;
    }
}

function drawCompassRose(ectx, cx, cy) {
    const size = 30;

    ectx.save();
    ectx.translate(cx, cy);

    // N arrow
    ectx.fillStyle = '#000000';
    ectx.beginPath();
    ectx.moveTo(0, -size);
    ectx.lineTo(-8, 0);
    ectx.lineTo(0, -6);
    ectx.closePath();
    ectx.fill();

    // S arrow (outline)
    ectx.strokeStyle = '#000000';
    ectx.lineWidth = 1.5;
    ectx.beginPath();
    ectx.moveTo(0, size * 0.6);
    ectx.lineTo(8, 0);
    ectx.lineTo(0, -6);
    ectx.closePath();
    ectx.stroke();

    // N label
    ectx.fillStyle = '#000000';
    ectx.font = 'bold 16px "Inter", Arial, sans-serif';
    ectx.textAlign = 'center';
    ectx.textBaseline = 'bottom';
    ectx.fillText('N', 0, -size - 4);

    ectx.restore();
}

// ======================== TOOL MANAGEMENT ========================
function setTool(toolName) {
    state.currentTool = toolName;
    state.currentDrawing = [];
    state.rectStart = null;

    // Update button active states
    document.querySelectorAll('.tool-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tool === toolName);
    });

    // Update cursor
    canvas.className = '';
    if (toolName === 'pan') {
        canvas.style.cursor = 'grab';
    } else {
        canvas.classList.add('crosshair');
        canvas.style.cursor = '';
    }

    // Update status bar
    const names = {
        pan: 'Pan', boundary: 'Draw Boundary', building: 'Draw Building',
        rect: 'Draw Rectangle', road: 'Draw Road', start: 'Set Start',
        finish: 'Set Finish', route: 'Draw Route', select: 'Select', eraser: 'Eraser',
    };
    document.getElementById('current-tool-display').textContent = names[toolName] || toolName;

    const tips = {
        pan: 'Click and drag to move the map. Scroll to zoom.',
        boundary: 'Click corners of the yellow boundary polygon. Double-click to close.',
        building: 'Click corners of a building. Double-click to close the polygon.',
        rect: 'Click two opposite corners to create a rectangular building.',
        road: 'Click points along the road. Double-click to finish.',
        start: 'Click on the map to place the START marker.',
        finish: 'Click on the map to place the FINISH marker.',
        route: 'Click waypoints along the survey route.',
        select: 'Click on a building or road to select it. Press Delete to remove.',
        eraser: 'Click on a building or road to delete it.',
    };
    setStatusMessage(tips[toolName] || '');
}

// ======================== IMAGE LOADING ========================
function loadImage() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        setStatusMessage('Loading image...');

        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                state.image = img;
                state.imageWidth = img.width;
                state.imageHeight = img.height;

                // Fit to canvas
                const scaleX = canvas.width / img.width;
                const scaleY = canvas.height / img.height;
                state.zoom = Math.min(scaleX, scaleY) * 0.95;
                state.panX = (canvas.width - img.width * state.zoom) / 2;
                state.panY = (canvas.height - img.height * state.zoom) / 2;

                // Hide welcome overlay
                document.getElementById('welcome-overlay').classList.add('hidden');

                // Save initial state for undo
                saveHistoryState();

                render();
                updateStatusBar();
                setStatusMessage(`Image loaded: ${img.width}×${img.height}px. Start by tracing the boundary (D).`);
                showToast('Image loaded successfully!', 'success');
            };
            img.onerror = () => {
                showToast('Failed to load image.', 'error');
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    };
    input.click();
}

// ======================== SAVE / LOAD PROJECT ========================
function saveProject() {
    const data = {
        version: 1,
        timestamp: new Date().toISOString(),
        boundary: state.boundary,
        buildings: state.buildings,
        roads: state.roads,
        startPoint: state.startPoint,
        finishPoint: state.finishPoint,
        routePoints: state.routePoints,
        nextBuildingId: state.nextBuildingId,
        nextRoadId: state.nextRoadId,
    };

    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `census_map_project_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Project saved!', 'success');
}

function loadProject() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = JSON.parse(ev.target.result);
                saveHistoryState();
                state.boundary = data.boundary || [];
                state.buildings = data.buildings || [];
                state.roads = data.roads || [];
                state.startPoint = data.startPoint || null;
                state.finishPoint = data.finishPoint || null;
                state.routePoints = data.routePoints || [];
                state.nextBuildingId = data.nextBuildingId || (state.buildings.length + 1);
                state.nextRoadId = data.nextRoadId || (state.roads.length + 1);
                refreshSidebar();
                render();
                showToast('Project loaded!', 'success');
                setStatusMessage(`Loaded: ${state.buildings.length} buildings, ${state.roads.length} roads.`);
            } catch (err) {
                showToast('Error: ' + err.message, 'error');
            }
        };
        reader.readAsText(file);
    };
    input.click();
}

// ======================== SIDEBAR MANAGEMENT ========================
function refreshSidebar() {
    // Building count
    document.getElementById('building-count').textContent = state.buildings.length;
    document.getElementById('road-count').textContent = state.roads.length;

    // Start / Finish status
    const startEl = document.getElementById('start-status');
    const finishEl = document.getElementById('finish-status');
    if (state.startPoint) {
        startEl.textContent = `(${Math.round(state.startPoint.x)}, ${Math.round(state.startPoint.y)})`;
        startEl.className = 'info-value set';
    } else {
        startEl.textContent = 'Not set';
        startEl.className = 'info-value not-set';
    }
    if (state.finishPoint) {
        finishEl.textContent = `(${Math.round(state.finishPoint.x)}, ${Math.round(state.finishPoint.y)})`;
        finishEl.className = 'info-value set';
    } else {
        finishEl.textContent = 'Not set';
        finishEl.className = 'info-value not-set';
    }

    // Route count
    document.getElementById('route-count').textContent = state.routePoints.length;

    // Building list
    const list = document.getElementById('building-list');
    const emptyMsg = document.getElementById('building-list-empty');

    if (state.buildings.length === 0) {
        list.innerHTML = '';
        emptyMsg.style.display = 'block';
        return;
    }

    emptyMsg.style.display = 'none';

    const sorted = [...state.buildings].sort((a, b) => {
        if (a.number !== null && b.number !== null) return a.number - b.number;
        if (a.number !== null) return -1;
        if (b.number !== null) return 1;
        return a.id - b.id;
    });

    list.innerHTML = sorted.map(b => {
        const label = b.number !== null ? `#${b.number}` : `ID:${b.id}`;
        const isSelected = b.id === state.selectedId && state.selectedType === 'building';
        return `<li data-building-id="${b.id}" class="${isSelected ? 'selected' : ''}">${label} — ${b.points.length} pts</li>`;
    }).join('');

    // Click handlers for building list items
    list.querySelectorAll('li').forEach(li => {
        li.addEventListener('click', () => {
            const bid = parseInt(li.dataset.buildingId);
            const building = state.buildings.find(b => b.id === bid);
            if (!building) return;

            state.selectedId = bid;
            state.selectedType = 'building';

            // Pan to building
            const c = polygonCentroid(building.points);
            const screen = worldToScreen(c.x, c.y);
            state.panX += canvas.width / 2 - screen.x;
            state.panY += canvas.height / 2 - screen.y;

            refreshSidebar();
            render();
        });
    });
}

// ======================== TOOLBAR EVENT SETUP ========================
function setupToolbarEvents() {
    // Tool buttons
    document.querySelectorAll('.tool-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.dataset.tool) setTool(btn.dataset.tool);
        });
    });

    // Header buttons
    document.getElementById('btn-load-image').addEventListener('click', loadImage);
    document.getElementById('btn-load-welcome')?.addEventListener('click', loadImage);
    document.getElementById('btn-save').addEventListener('click', saveProject);
    document.getElementById('btn-load-project').addEventListener('click', loadProject);
    document.getElementById('btn-export').addEventListener('click', exportA3Map);
}

function setupSidebarEvents() {
    // Auto-number
    document.getElementById('btn-auto-number').addEventListener('click', autoNumberBuildings);

    // Clear route
    document.getElementById('btn-clear-route').addEventListener('click', () => {
        if (state.routePoints.length === 0) return;
        saveHistoryState();
        state.routePoints = [];
        refreshSidebar();
        render();
        showToast('Route cleared.');
    });

    // Clear all
    document.getElementById('btn-clear-all').addEventListener('click', () => {
        if (state.buildings.length === 0 && state.roads.length === 0 && state.boundary.length === 0) return;
        if (!confirm('Clear ALL drawings? This cannot be undone beyond the undo history.')) return;
        saveHistoryState();
        state.buildings = [];
        state.roads = [];
        state.boundary = [];
        state.startPoint = null;
        state.finishPoint = null;
        state.routePoints = [];
        state.nextBuildingId = 1;
        state.nextRoadId = 1;
        state.selectedId = null;
        state.selectedType = null;
        refreshSidebar();
        render();
        showToast('All drawings cleared.');
    });

    // Image opacity slider
    const opacitySlider = document.getElementById('image-opacity');
    const opacityLabel = document.getElementById('opacity-value');
    opacitySlider.addEventListener('input', () => {
        state.imageOpacity = opacitySlider.value / 100;
        opacityLabel.textContent = opacitySlider.value + '%';
        render();
    });

    // Checkboxes
    document.getElementById('show-numbers').addEventListener('change', (e) => {
        state.showNumbers = e.target.checked;
        render();
    });
    document.getElementById('show-boundary-mask').addEventListener('change', (e) => {
        state.showBoundaryMask = e.target.checked;
        render();
    });
    document.getElementById('snap-to-vertex').addEventListener('change', (e) => {
        state.snapToVertex = e.target.checked;
    });
}

// ======================== STATUS BAR ========================
function updateStatusBar() {
    const w = state.mouseWorld;
    document.getElementById('coords').textContent =
        `${Math.round(w.x)}, ${Math.round(w.y)}`;
    document.getElementById('zoom-level').textContent =
        `${Math.round(state.zoom * 100)}%`;
}

function setStatusMessage(msg) {
    document.getElementById('status-message').textContent = msg;
}

// ======================== TOAST NOTIFICATIONS ========================
let toastTimeout = null;

function showToast(message, type = '') {
    // Remove existing toast
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    if (toastTimeout) clearTimeout(toastTimeout);

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    // Trigger animation
    requestAnimationFrame(() => {
        toast.classList.add('show');
    });

    toastTimeout = setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 2500);
}
