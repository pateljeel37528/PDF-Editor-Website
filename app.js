/**
 * AeroPDF — Client-Side PDF Editor Engine
 * All logic runs locally in the browser with 100% data privacy.
 */

// Configure PDF.js Worker
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// --- APPLICATION STATE ---
let pdfDocument = null;
let fileName = "Untitled_Document.pdf";
let fileSizeStr = "0 KB";
let pages = []; // Array of page state objects: { index, pdfPage, fabricCanvas, rotation, isBlank, width, height }
let activePageIndex = 0;
let activeTool = 'select'; // select, text, pencil, shape, whiteout, stamp, signature
let activeShapeType = 'rect'; // rect, circle, line, arrow
let activeStampType = 'APPROVED'; // APPROVED, DRAFT, CONFIDENTIAL, SIGN_HERE
let zoomScale = 1.0;
let clipboardObject = null;

// History State Management
const maxHistoryStates = 30;
let isApplyingHistory = false;

// Drawing Shape Temporary State
let isDrawingShape = false;
let shapeStartPointer = null;
let activeDrawingShapeObject = null;

// Signature Modal State
let signaturePadCanvas = null;
let signaturePadContext = null;
let signatureInkColor = '#000000';
let isDrawingSignature = false;
let lastSigPos = { x: 0, y: 0 };
let activeSignatureFont = 'Alex Brush';

// --- DOCUMENT LOAD & INITIALIZATION ---
window.addEventListener('DOMContentLoaded', () => {
    initApp();
});

function initApp() {
    setupDragAndDrop();
    setupNavbarEvents();
    setupToolEvents();
    setupPropertiesPanelEvents();
    setupPageManagerEvents();
    setupSignatureModalEvents();
    setupKeyboardShortcuts();
    
    // Default Zoom Fit listener
    window.addEventListener('resize', () => {
        if (pdfDocument) {
            adjustSidebarHeights();
        }
    });

    // Sample Document Button
    document.getElementById('load-sample-btn').addEventListener('click', () => {
        loadSamplePDF();
    });

    // Help button
    document.getElementById('btn-help').addEventListener('click', openHelpModal);
}

// --- SETUP EVENT LISTENERS ---

// Drag and Drop Ingestion
function setupDragAndDrop() {
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('pdf-file-input');

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            handleFileSelection(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            handleFileSelection(e.target.files[0]);
        }
    });
}

// Navbar operations
function setupNavbarEvents() {
    // Back to Home logo click
    document.getElementById('nav-logo-btn').addEventListener('click', () => {
        if (confirm("Are you sure you want to exit the editor? Any unsaved edits will be lost.")) {
            resetAppToWelcome();
        }
    });

    // Editable Filename
    document.getElementById('edit-filename-btn').addEventListener('click', () => {
        const name = prompt("Rename Document:", fileName);
        if (name && name.trim()) {
            fileName = name.trim();
            if (!fileName.toLowerCase().endsWith('.pdf')) {
                fileName += '.pdf';
            }
            document.getElementById('current-filename').innerText = fileName;
        }
    });

    // Zoom buttons
    document.getElementById('zoom-in').addEventListener('click', () => changeZoom(0.1));
    document.getElementById('zoom-out').addEventListener('click', () => changeZoom(-0.1));
    document.getElementById('zoom-fit').addEventListener('click', fitZoomToWidth);

    // Export dropdown toggle
    const exportBtn = document.getElementById('btn-export-trigger');
    const exportMenu = document.querySelector('.export-menu');
    
    exportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        exportMenu.classList.toggle('active');
        closeAllDropdownsExcept(exportMenu);
    });

    document.addEventListener('click', () => {
        exportMenu.classList.remove('active');
    });

    // Export clicks
    document.getElementById('export-pdf-standard').addEventListener('click', () => exportPDF(150));
    document.getElementById('export-pdf-high').addEventListener('click', () => exportPDF(300));
    document.getElementById('export-images-zip').addEventListener('click', exportPagesAsImages);

    // Undo/Redo Buttons
    document.getElementById('btn-undo').addEventListener('click', undoGlobal);
    document.getElementById('btn-redo').addEventListener('click', redoGlobal);
}

// Tool Selection floating toolbar
function setupToolEvents() {
    const tools = ['select', 'text', 'pencil', 'whiteout', 'signature'];
    
    tools.forEach(toolId => {
        const btn = document.getElementById(`tool-${toolId}`);
        btn.addEventListener('click', () => {
            setActiveTool(toolId);
        });
    });

    // Shape dropdown click
    const shapeBtn = document.getElementById('tool-shape');
    const shapeMenu = document.querySelector('.shape-menu');
    shapeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        shapeMenu.classList.toggle('active');
        closeAllDropdownsExcept(shapeMenu);
    });

    // Select shape items
    document.querySelectorAll('.shape-menu-item').forEach(item => {
        item.addEventListener('click', () => {
            const shape = item.getAttribute('data-shape');
            activeShapeType = shape;
            setActiveTool('shape');
            shapeMenu.classList.remove('active');
            
            // Update shape button icon dynamically to match selection
            const iconMap = {
                rect: 'fa-regular fa-square',
                circle: 'fa-regular fa-circle',
                line: 'fa-solid fa-minus',
                arrow: 'fa-solid fa-arrow-right'
            };
            shapeBtn.querySelector('i:first-child').className = iconMap[shape];
        });
    });

    // Stamp dropdown click
    const stampBtn = document.getElementById('tool-stamp');
    const stampMenu = document.querySelector('.stamp-menu');
    stampBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        stampMenu.classList.toggle('active');
        closeAllDropdownsExcept(stampMenu);
    });

    // Predefined stamps click
    document.querySelectorAll('.stamp-menu-item').forEach(item => {
        item.addEventListener('click', () => {
            const stampType = item.getAttribute('data-stamp');
            activeStampType = stampType;
            setActiveTool('stamp');
            stampMenu.classList.remove('active');
            
            // Add stamp directly to the active page
            addPredefinedStamp(stampType);
        });
    });

    // Insert custom image upload
    document.getElementById('insert-image-btn').addEventListener('click', () => {
        document.getElementById('image-upload-input').click();
        stampMenu.classList.remove('active');
    });

    document.getElementById('image-upload-input').addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            insertUploadedImage(e.target.files[0]);
        }
    });

    // Global click listener to close floating dropdowns
    document.addEventListener('click', () => {
        closeAllDropdownsExcept(null);
    });
}

function closeAllDropdownsExcept(exceptMenu) {
    const menus = [
        document.querySelector('.shape-menu'),
        document.querySelector('.stamp-menu'),
        document.querySelector('.export-menu')
    ];
    menus.forEach(menu => {
        if (menu && menu !== exceptMenu) {
            menu.classList.remove('active');
        }
    });
}

// Sidebars tab toggling
function setupPageManagerEvents() {
    document.getElementById('tab-pages').addEventListener('click', () => {
        document.getElementById('tab-pages').classList.add('active');
        document.getElementById('tab-layers').classList.remove('active');
        document.getElementById('pages-tab-content').style.display = 'flex';
        document.getElementById('layers-tab-content').style.display = 'none';
    });

    document.getElementById('tab-layers').addEventListener('click', () => {
        document.getElementById('tab-layers').classList.add('active');
        document.getElementById('tab-pages').classList.remove('active');
        document.getElementById('pages-tab-content').style.display = 'none';
        document.getElementById('layers-tab-content').style.display = 'block';
        updateLayersList();
    });

    document.getElementById('sidebar-add-blank').addEventListener('click', () => {
        insertBlankPage(activePageIndex + 1);
    });

    // Bottom floating navigation
    document.getElementById('floating-prev-page').addEventListener('click', () => {
        navigateToPage(activePageIndex - 1);
    });
    document.getElementById('floating-next-page').addEventListener('click', () => {
        navigateToPage(activePageIndex + 1);
    });
}

// Right Properties Panel Controls
function setupPropertiesPanelEvents() {
    // Quick Text Colors
    setupQuickColors('text-color', 'prop-text-color', 'prop-text-color-label', (color) => {
        applyActiveObjectStyle('fill', color);
    });
    document.getElementById('prop-text-color').addEventListener('input', (e) => {
        const color = e.target.value;
        document.getElementById('prop-text-color-label').innerText = color;
        applyActiveObjectStyle('fill', color);
    });

    // Quick Shape Fills
    setupQuickColors('shape-fill', 'prop-shape-fill', 'prop-shape-fill-label', (color) => {
        if (color === 'transparent') {
            applyActiveObjectStyle('fill', '');
        } else {
            applyActiveObjectStyle('fill', color);
        }
    });
    document.getElementById('prop-shape-fill').addEventListener('input', (e) => {
        const color = e.target.value;
        document.getElementById('prop-shape-fill-label').innerText = color;
        applyActiveObjectStyle('fill', color);
    });
    document.getElementById('prop-clear-shape-fill').addEventListener('click', () => {
        document.getElementById('prop-shape-fill-label').innerText = "Transparent";
        applyActiveObjectStyle('fill', 'transparent');
    });

    // Quick Shape Strokes
    setupQuickColors('shape-stroke', 'prop-shape-stroke', 'prop-shape-stroke-label', (color) => {
        applyActiveObjectStyle('stroke', color);
    });
    document.getElementById('prop-shape-stroke').addEventListener('input', (e) => {
        const color = e.target.value;
        document.getElementById('prop-shape-stroke-label').innerText = color;
        applyActiveObjectStyle('stroke', color);
    });

    // Quick Pencil Brush Colors
    setupQuickColors('brush-color', 'prop-brush-color', 'prop-brush-color-label', (color) => {
        updateBrushColor(color);
    });
    document.getElementById('prop-brush-color').addEventListener('input', (e) => {
        const color = e.target.value;
        document.getElementById('prop-brush-color-label').innerText = color;
        updateBrushColor(color);
    });

    // Text Background Highlight
    document.getElementById('prop-text-bg').addEventListener('input', (e) => {
        const color = e.target.value;
        document.getElementById('prop-text-bg-label').innerText = color;
        applyActiveObjectStyle('textBackgroundColor', color);
    });
    document.getElementById('prop-clear-text-bg').addEventListener('click', () => {
        document.getElementById('prop-text-bg-label').innerText = "None";
        applyActiveObjectStyle('textBackgroundColor', '');
    });

    // Text styles font sizes / bold / italics / alignment
    document.getElementById('prop-font-family').addEventListener('change', (e) => {
        applyActiveObjectStyle('fontFamily', e.target.value);
    });
    document.getElementById('prop-font-size').addEventListener('input', (e) => {
        applyActiveObjectStyle('fontSize', parseInt(e.target.value) || 16);
    });

    document.getElementById('prop-bold').addEventListener('click', () => {
        const btn = document.getElementById('prop-bold');
        btn.classList.toggle('active');
        const isBold = btn.classList.contains('active');
        applyActiveObjectStyle('fontWeight', isBold ? 'bold' : 'normal');
    });

    document.getElementById('prop-italic').addEventListener('click', () => {
        const btn = document.getElementById('prop-italic');
        btn.classList.toggle('active');
        const isItalic = btn.classList.contains('active');
        applyActiveObjectStyle('fontStyle', isItalic ? 'italic' : 'normal');
    });

    document.querySelectorAll('.segment-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.segment-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            applyActiveObjectStyle('textAlign', btn.getAttribute('data-align'));
        });
    });

    // Thickness stroke sliders
    const strokeWidthSlider = document.getElementById('prop-stroke-width');
    strokeWidthSlider.addEventListener('input', (e) => {
        const val = e.target.value;
        document.getElementById('prop-stroke-width-val').innerText = `${val}px`;
        applyActiveObjectStyle('strokeWidth', parseInt(val));
    });

    // Brush Width slider
    const brushWidthSlider = document.getElementById('prop-brush-width');
    brushWidthSlider.addEventListener('input', (e) => {
        const val = e.target.value;
        document.getElementById('prop-brush-width-val').innerText = `${val}px`;
        updateBrushWidth(parseInt(val));
    });

    // Common Opacity
    const opacitySlider = document.getElementById('prop-opacity');
    opacitySlider.addEventListener('input', (e) => {
        const val = e.target.value;
        document.getElementById('prop-opacity-val').innerText = `${val}%`;
        applyActiveObjectStyle('opacity', parseFloat(val) / 100);
    });

    // Layers Ordering Actions
    document.getElementById('btn-layer-forward').addEventListener('click', () => {
        const obj = getActiveFabricObject();
        if (obj) { obj.bringForward(); updateLayersList(); saveCanvasHistoryState(activePageIndex); }
    });
    document.getElementById('btn-layer-backward').addEventListener('click', () => {
        const obj = getActiveFabricObject();
        if (obj) { obj.sendBackwards(); updateLayersList(); saveCanvasHistoryState(activePageIndex); }
    });
    document.getElementById('btn-layer-front').addEventListener('click', () => {
        const obj = getActiveFabricObject();
        if (obj) { obj.bringToFront(); updateLayersList(); saveCanvasHistoryState(activePageIndex); }
    });
    document.getElementById('btn-layer-back').addEventListener('click', () => {
        const obj = getActiveFabricObject();
        if (obj) { obj.sendToBack(); updateLayersList(); saveCanvasHistoryState(activePageIndex); }
    });

    // Duplicate/Delete Objects
    document.getElementById('btn-duplicate-element').addEventListener('click', duplicateActiveObject);
    document.getElementById('btn-delete-element').addEventListener('click', deleteActiveObject);
}

function setupQuickColors(targetClass, pickerId, labelId, onApply) {
    document.querySelectorAll(`.quick-colors[data-target="${targetClass}"] .quick-color-dot`).forEach(dot => {
        dot.addEventListener('click', () => {
            const color = dot.getAttribute('data-color');
            const picker = document.getElementById(pickerId);
            const label = document.getElementById(labelId);
            
            if (color !== 'transparent') {
                picker.value = color;
                label.innerText = color;
            } else {
                label.innerText = "Transparent";
            }
            onApply(color);
        });
    });
}

// --- FILE SELECTION & LOADING ---

function handleFileSelection(file) {
    if (!file) return;
    fileName = file.name;
    
    // File Size Formatting
    if (file.size > 1024 * 1024) {
        fileSizeStr = (file.size / (1024 * 1024)).toFixed(2) + " MB";
    } else {
        fileSizeStr = (file.size / 1024).toFixed(0) + " KB";
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        const arrayBuffer = e.target.result;
        loadPDFArrayBuffer(arrayBuffer);
    };
    reader.readAsArrayBuffer(file);
}

function loadPDFArrayBuffer(arrayBuffer) {
    // Show Loading Export Indicator briefly
    const statusModal = document.getElementById('export-modal');
    document.getElementById('export-status-title').innerText = "Loading PDF...";
    document.getElementById('export-status-desc').innerText = "Parsing vector document properties safely...";
    statusModal.style.display = 'flex';

    pdfjsLib.getDocument({ data: arrayBuffer }).promise.then(pdf => {
        pdfDocument = pdf;
        pages = [];
        
        document.getElementById('current-filename').innerText = fileName;
        document.getElementById('info-filesize').innerText = fileSizeStr;
        document.getElementById('info-pages').innerText = pdf.numPages;
        document.getElementById('floating-total-pages').innerText = pdf.numPages;

        // Reset workspace layout
        const scrollContainer = document.getElementById('canvas-scroll-container');
        scrollContainer.innerHTML = '';

        // Build internal page slots
        let loadedCount = 0;
        for (let i = 0; i < pdf.numPages; i++) {
            pages.push({
                index: i,
                pdfPage: null,
                fabricCanvas: null,
                rotation: 0,
                isBlank: false,
                width: 612, // fallback US Letter sizes
                height: 792,
                historyUndo: ['{"version":"5.3.0","objects":[]}'],
                historyRedo: []
            });

            // Get PDFJS page object
            pdf.getPage(i + 1).then(pageObj => {
                const pageIndex = i;
                pages[pageIndex].pdfPage = pageObj;
                pages[pageIndex].width = pageObj.view[2];
                pages[pageIndex].height = pageObj.view[3];
                
                loadedCount++;
                if (loadedCount === pdf.numPages) {
                    statusModal.style.display = 'none';
                    renderWorkspace();
                }
            });
        }
    }).catch(err => {
        console.error("PDF Parsing Error", err);
        alert("Failed to load PDF document: " + err.message);
        statusModal.style.display = 'none';
    });
}

// --- WORKSPACE RENDERING PIPELINE ---

function renderWorkspace(focusPageIndex) {
    // Determine which page to focus after re-render
    const targetFocus = (typeof focusPageIndex === 'number') ? focusPageIndex : activePageIndex;

    // CRITICAL: Dispose all old Fabric.Canvas instances BEFORE destroying DOM
    // This prevents ghost event handlers from intercepting mouse events
    pages.forEach((pageState) => {
        if (pageState.fabricCanvas) {
            // Serialize current Fabric state so objects survive re-render
            try {
                const currentState = JSON.stringify(pageState.fabricCanvas.toJSON());
                // Only save if the canvas actually has content or differs from last undo state
                if (pageState.historyUndo.length === 0 || pageState.historyUndo[pageState.historyUndo.length - 1] !== currentState) {
                    pageState.historyUndo.push(currentState);
                    if (pageState.historyUndo.length > maxHistoryStates) {
                        pageState.historyUndo.shift();
                    }
                }
            } catch (e) {
                console.warn('Could not serialize Fabric canvas state:', e);
            }
            // Dispose the old Fabric.Canvas to remove all internal event listeners
            try {
                pageState.fabricCanvas.dispose();
            } catch (e) {
                console.warn('Could not dispose Fabric canvas:', e);
            }
            pageState.fabricCanvas = null;
        }
    });

    // Transition viewport layout
    const appContainer = document.getElementById('app-container');
    appContainer.classList.remove('welcome-active');
    appContainer.classList.add('editor-active');

    const scrollContainer = document.getElementById('canvas-scroll-container');
    scrollContainer.innerHTML = '';
    
    const thumbnailsContainer = document.getElementById('thumbnails-container');
    thumbnailsContainer.innerHTML = '';

    pages.forEach((pageState, i) => {
        createPageCanvasElements(pageState, i);
    });

    // Wait a brief tick to load Fabric layers and establish coordinates
    setTimeout(() => {
        pages.forEach((pageState, i) => {
            initializeFabricLayer(pageState, i);
            renderPDFPageToCanvas(pageState, i);
            renderPageThumbnail(pageState, i);
        });

        adjustSidebarHeights();
        
        // Clamp target focus to valid range
        const safeFocus = Math.max(0, Math.min(targetFocus, pages.length - 1));
        navigateToPage(safeFocus);
        
        // Push initial global history state
        updateHistoryButtons();
    }, 100);
}

// Create wrapper elements in scroll container
function createPageCanvasElements(pageState, index) {
    const scrollContainer = document.getElementById('canvas-scroll-container');

    const pageWrapper = document.createElement('div');
    pageWrapper.className = 'page-container';
    pageWrapper.id = `page-wrapper-${index}`;
    pageWrapper.setAttribute('data-index', index);
    
    // Bottom PDF.js canvas
    const pdfCanvas = document.createElement('canvas');
    pdfCanvas.className = 'pdf-canvas-layer';
    pdfCanvas.id = `pdf-canvas-${index}`;
    
    // Top Fabric.js canvas
    const fabricCanvasElement = document.createElement('canvas');
    fabricCanvasElement.className = 'fabric-canvas-layer';
    fabricCanvasElement.id = `fabric-canvas-${index}`;

    const numLabel = document.createElement('div');
    numLabel.className = 'page-num-label';
    numLabel.innerText = `Page ${index + 1}`;

    pageWrapper.appendChild(pdfCanvas);
    pageWrapper.appendChild(fabricCanvasElement);
    pageWrapper.appendChild(numLabel);
    
    scrollContainer.appendChild(pageWrapper);

    // Event tracking for current focused page
    pageWrapper.addEventListener('mousedown', () => {
        setActivePage(index);
    });
}

// Initialize Fabric.js dynamic overlay layer on top of PDF page
function initializeFabricLayer(pageState, index) {
    const viewportWidth = pageState.width;
    const viewportHeight = pageState.height;
    const scale = zoomScale;

    const wrapper = document.getElementById(`page-wrapper-${index}`);
    
    // Set container dimensions (DPI scaled styled size)
    let w = viewportWidth * scale;
    let h = viewportHeight * scale;
    if (pageState.rotation % 180 !== 0) {
        w = viewportHeight * scale;
        h = viewportWidth * scale;
    }

    wrapper.style.width = `${w}px`;
    wrapper.style.height = `${h}px`;

    // Instantiate fabric canvas (at high-DPI scaling internally, i.e., 2x of current view sizes)
    const fabricCanvas = new fabric.Canvas(`fabric-canvas-${index}`, {
        width: w * 2,
        height: h * 2,
        selection: true,
        preserveObjectStacking: true
    });

    // Style the fabric canvas DOM wrapper dynamically
    const fabricContainer = wrapper.querySelector('.canvas-container');
    if (fabricContainer) {
        fabricContainer.style.width = `${w}px`;
        fabricContainer.style.height = `${h}px`;
        fabricContainer.style.position = 'absolute';
        fabricContainer.style.top = '0';
        fabricContainer.style.left = '0';
        fabricContainer.style.zIndex = '2';
    }
    
    fabricCanvas.getElement().style.width = `${w}px`;
    fabricCanvas.getElement().style.height = `${h}px`;
    fabricCanvas.upperCanvasEl.style.width = `${w}px`;
    fabricCanvas.upperCanvasEl.style.height = `${h}px`;

    // Apply viewport transformation (so shapes added map to the high DPI grid smoothly)
    fabricCanvas.setZoom(scale * 2.0);

    // Set brush options
    fabricCanvas.freeDrawingBrush.color = document.getElementById('prop-brush-color').value;
    fabricCanvas.freeDrawingBrush.width = parseInt(document.getElementById('prop-brush-width').value) || 5;

    pageState.fabricCanvas = fabricCanvas;

    // Load any existing objects if applying reorders or actions
    if (pageState.historyUndo.length > 0) {
        const lastState = pageState.historyUndo[pageState.historyUndo.length - 1];
        fabricCanvas.loadFromJSON(lastState, () => {
            fabricCanvas.renderAll();
        });
    }

    // Set active page on click
    fabricCanvas.on('mouse:down', () => {
        setActivePage(index);
    });

    // Fabric Object select change listeners
    fabricCanvas.on('selection:created', (e) => {
        setActivePage(index);
        handleFabricSelection(e, index);
    });
    fabricCanvas.on('selection:updated', (e) => {
        setActivePage(index);
        handleFabricSelection(e, index);
    });
    fabricCanvas.on('selection:cleared', (e) => {
        handleFabricSelection(e, index);
    });

    // History state tracking on change
    fabricCanvas.on('object:added', () => onCanvasObjectsChange(index));
    fabricCanvas.on('object:modified', () => onCanvasObjectsChange(index));
    fabricCanvas.on('object:removed', () => onCanvasObjectsChange(index));

    // Shape drawing helpers
    setupShapeDrawingInteractions(fabricCanvas, index);
}

// Render original PDF page onto the bottom canvas layer
function renderPDFPageToCanvas(pageState, index) {
    const pdfCanvas = document.getElementById(`pdf-canvas-${index}`);
    const scale = zoomScale;
    
    let w = pageState.width * scale;
    let h = pageState.height * scale;
    if (pageState.rotation % 180 !== 0) {
        w = pageState.height * scale;
        h = pageState.width * scale;
    }

    // Size the backing raster canvas at 2x DPI for super-crisp letters
    pdfCanvas.width = w * 2;
    pdfCanvas.height = h * 2;
    pdfCanvas.style.width = `${w}px`;
    pdfCanvas.style.height = `${h}px`;

    const ctx = pdfCanvas.getContext('2d');
    
    if (pageState.isBlank) {
        // Render a blank white background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pdfCanvas.width, pdfCanvas.height);
        return;
    }

    if (pageState.pdfPage) {
        const renderViewport = pageState.pdfPage.getViewport({ 
            scale: scale * 2.0, 
            rotation: pageState.rotation 
        });

        const renderContext = {
            canvasContext: ctx,
            viewport: renderViewport
        };

        pageState.pdfPage.render(renderContext);
    }
}

// Sidebars layout calculations
function adjustSidebarHeights() {
    const leftSidebar = document.getElementById('left-sidebar');
    const rightSidebar = document.getElementById('right-sidebar');
    if (!leftSidebar) return;
    
    const tabsHeight = 44;
    const padding = 30;
    const totalHeight = window.innerHeight - 64;
    
    document.querySelectorAll('.sidebar-scroll-area').forEach(scrollArea => {
        scrollArea.style.maxHeight = `${totalHeight - tabsHeight}px`;
    });
}

// Active Page states
function setActivePage(index) {
    if (index < 0 || index >= pages.length) return;
    
    activePageIndex = index;
    
    // Style containers
    document.querySelectorAll('.page-container').forEach((wrapper, i) => {
        if (i === index) {
            wrapper.classList.add('active');
        } else {
            wrapper.classList.remove('active');
            // De-select items on other canvases to avoid multiple focus frames
            if (pages[i] && pages[i].fabricCanvas) {
                pages[i].fabricCanvas.discardActiveObject().requestRenderAll();
            }
        }
    });

    // Style page number thumbnail active state
    document.querySelectorAll('.thumbnail-wrapper').forEach((thumb, i) => {
        if (i === index) {
            thumb.classList.add('active');
        } else {
            thumb.classList.remove('active');
        }
    });

    // Update floating navigation counter
    document.getElementById('floating-current-page').innerText = index + 1;

    // Update Layers sidebar if active
    if (document.getElementById('tab-layers').classList.contains('active')) {
        updateLayersList();
    }
}

// navigate scrolling
function navigateToPage(index) {
    if (index < 0 || index >= pages.length) return;
    setActivePage(index);
    
    const pageWrapper = document.getElementById(`page-wrapper-${index}`);
    if (pageWrapper) {
        pageWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

// --- RENDERING THUMBNAILS SIDEBAR ---

function renderPageThumbnail(pageState, index) {
    const thumbnailsContainer = document.getElementById('thumbnails-container');

    const wrapper = document.createElement('div');
    wrapper.className = `thumbnail-wrapper ${index === activePageIndex ? 'active' : ''}`;
    wrapper.id = `thumbnail-wrapper-${index}`;
    
    const canvasContainer = document.createElement('div');
    canvasContainer.className = 'thumbnail-canvas-container';
    
    const canvas = document.createElement('canvas');
    canvasContainer.appendChild(canvas);
    
    const info = document.createElement('div');
    info.className = 'thumbnail-info';
    
    const num = document.createElement('span');
    num.className = 'thumbnail-page-num';
    num.innerText = index + 1;
    
    const actions = document.createElement('div');
    actions.className = 'thumbnail-actions';
    
    // Rotate Page Action
    const rotateBtn = document.createElement('button');
    rotateBtn.className = 'thumb-action-btn';
    rotateBtn.title = "Rotate 90°";
    rotateBtn.innerHTML = '<i class="fa-solid fa-rotate"></i>';
    rotateBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        rotatePage(index);
    });

    // Duplicate Page Action
    const dupBtn = document.createElement('button');
    dupBtn.className = 'thumb-action-btn';
    dupBtn.title = "Duplicate Page";
    dupBtn.innerHTML = '<i class="fa-solid fa-copy"></i>';
    dupBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        duplicatePage(index);
    });

    // Delete Page Action
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'thumb-action-btn delete';
    deleteBtn.title = "Delete Page";
    deleteBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
    deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deletePage(index);
    });

    actions.appendChild(rotateBtn);
    actions.appendChild(dupBtn);
    actions.appendChild(deleteBtn);
    
    info.appendChild(num);
    info.appendChild(actions);
    
    wrapper.appendChild(canvasContainer);
    wrapper.appendChild(info);
    
    thumbnailsContainer.appendChild(wrapper);

    wrapper.addEventListener('click', () => {
        navigateToPage(index);
    });

    // Render page thumbnail to canvas asynchronously
    setTimeout(() => {
        const thumbScale = 160 / Math.max(pageState.width, pageState.height);
        canvas.width = pageState.width * thumbScale;
        canvas.height = pageState.height * thumbScale;
        if (pageState.rotation % 180 !== 0) {
            canvas.width = pageState.height * thumbScale;
            canvas.height = pageState.width * thumbScale;
        }

        const thumbCtx = canvas.getContext('2d');
        
        if (pageState.isBlank) {
            thumbCtx.fillStyle = '#ffffff';
            thumbCtx.fillRect(0, 0, canvas.width, canvas.height);
            drawFabricOverlayOnThumbnail(thumbCtx, pageState, thumbScale);
            return;
        }

        if (pageState.pdfPage) {
            const viewport = pageState.pdfPage.getViewport({ scale: thumbScale, rotation: pageState.rotation });
            const renderContext = {
                canvasContext: thumbCtx,
                viewport: viewport
            };
            pageState.pdfPage.render(renderContext).promise.then(() => {
                drawFabricOverlayOnThumbnail(thumbCtx, pageState, thumbScale);
            });
        }
    }, 200);
}

function drawFabricOverlayOnThumbnail(ctx, pageState, scaleFactor) {
    if (!pageState.fabricCanvas) return;
    
    // Draw the Fabric.js dynamic contents at scaled sizes onto thumbnail canvas
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = pageState.fabricCanvas.width;
    tempCanvas.height = pageState.fabricCanvas.height;
    
    // Clear active selection borders on the temp export
    const objects = pageState.fabricCanvas.getObjects();
    if (objects.length === 0) return;
    
    // Create static image representation from Fabric element
    const img = new Image();
    img.src = pageState.fabricCanvas.toDataURL({
        format: 'png',
        quality: 1.0,
        multiplier: 0.5 // scale down high-dpi internal sizes
    });
    
    img.onload = function() {
        ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
    };
}

// --- PROPERTIES INSPECTOR ROUTINES ---

function handleFabricSelection(event, pageIndex) {
    const canvas = pages[pageIndex].fabricCanvas;
    const activeObject = canvas.getActiveObject();
    
    // Toggle active tools toolbar states if needed
    if (!activeObject) {
        showPropertiesSection('empty');
        updateLayersList();
        return;
    }

    // Identify active object type and show sections
    showPropertiesSection('common'); // common buttons (duplicate, delete, opacity)
    
    // Fill opacity slider values
    const opacitySlider = document.getElementById('prop-opacity');
    opacitySlider.value = Math.round((activeObject.opacity || 1) * 100);
    document.getElementById('prop-opacity-val').innerText = `${opacitySlider.value}%`;

    const type = activeObject.type;
    
    if (type === 'textbox' || type === 'i-text' || type === 'text') {
        showPropertiesSection('text');
        
        // Fill properties inputs
        document.getElementById('prop-font-family').value = activeObject.fontFamily || 'Inter';
        document.getElementById('prop-font-size').value = activeObject.fontSize || 16;
        
        const isBold = activeObject.fontWeight === 'bold';
        document.getElementById('prop-bold').classList.toggle('active', isBold);
        
        const isItalic = activeObject.fontStyle === 'italic';
        document.getElementById('prop-italic').classList.toggle('active', isItalic);

        const align = activeObject.textAlign || 'left';
        document.querySelectorAll('.segment-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-align') === align);
        });

        // Set colors
        const color = activeObject.fill || '#000000';
        document.getElementById('prop-text-color').value = color;
        document.getElementById('prop-text-color-label').innerText = color.toUpperCase();

        const bg = activeObject.textBackgroundColor || '';
        document.getElementById('prop-text-bg-label').innerText = bg ? bg.toUpperCase() : "None";
    } 
    else if (type === 'rect' || type === 'circle' || type === 'line' || type === 'path' || type === 'group') {
        showPropertiesSection('shape');
        
        // Fill shape strokes / bounds
        const fill = activeObject.fill || 'transparent';
        if (fill === 'transparent' || fill === '') {
            document.getElementById('prop-shape-fill-label').innerText = "Transparent";
        } else {
            document.getElementById('prop-shape-fill').value = fill;
            document.getElementById('prop-shape-fill-label').innerText = fill.toUpperCase();
        }

        const stroke = activeObject.stroke || '#000000';
        document.getElementById('prop-shape-stroke').value = stroke;
        document.getElementById('prop-shape-stroke-label').innerText = stroke.toUpperCase();

        const strokeWidth = activeObject.strokeWidth || 1;
        document.getElementById('prop-stroke-width').value = strokeWidth;
        document.getElementById('prop-stroke-width-val').innerText = `${strokeWidth}px`;
    }

    // Refresh active layers active styling
    updateLayersList();
}

function showPropertiesSection(sectionId) {
    // Hide all first
    if (sectionId === 'empty') {
        document.getElementById('prop-section-empty').style.display = 'block';
        document.getElementById('prop-section-text').style.display = 'none';
        document.getElementById('prop-section-shape').style.display = 'none';
        document.getElementById('prop-section-pencil').style.display = 'none';
        document.getElementById('prop-section-common').style.display = 'none';
    } else {
        document.getElementById('prop-section-empty').style.display = 'none';
        
        if (sectionId === 'text') {
            document.getElementById('prop-section-text').style.display = 'block';
            document.getElementById('prop-section-shape').style.display = 'none';
            document.getElementById('prop-section-pencil').style.display = 'none';
        } else if (sectionId === 'shape') {
            document.getElementById('prop-section-text').style.display = 'none';
            document.getElementById('prop-section-shape').style.display = 'block';
            document.getElementById('prop-section-pencil').style.display = 'none';
        } else if (sectionId === 'pencil') {
            document.getElementById('prop-section-text').style.display = 'none';
            document.getElementById('prop-section-shape').style.display = 'none';
            document.getElementById('prop-section-pencil').style.display = 'block';
            document.getElementById('prop-section-common').style.display = 'none';
            return;
        }
        document.getElementById('prop-section-common').style.display = 'block';
    }
}

function applyActiveObjectStyle(property, value) {
    const canvas = pages[activePageIndex].fabricCanvas;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    if (activeObject.type === 'activeSelection') {
        activeObject.forEachObject(obj => {
            obj.set(property, value);
        });
    } else {
        activeObject.set(property, value);
    }
    
    canvas.renderAll();
    saveCanvasHistoryState(activePageIndex);
    updateLayersList();
}

function getActiveFabricObject() {
    const canvas = pages[activePageIndex].fabricCanvas;
    return canvas ? canvas.getActiveObject() : null;
}

// --- EDITOR CORE UTILITIES ---

function setActiveTool(tool) {
    activeTool = tool;
    
    // Style active navbar buttons
    const tools = ['select', 'text', 'pencil', 'whiteout', 'signature'];
    tools.forEach(t => {
        const btn = document.getElementById(`tool-${t}`);
        if (btn) btn.classList.toggle('active', t === tool);
    });
    
    // Shape tool styles
    const shapeBtn = document.getElementById('tool-shape');
    shapeBtn.classList.toggle('active', tool === 'shape');

    // Reset drawing status on pages
    pages.forEach(page => {
        if (!page.fabricCanvas) return;
        
        page.fabricCanvas.isDrawingMode = (tool === 'pencil');
        page.fabricCanvas.selection = (tool === 'select');
        
        if (tool !== 'select') {
            // Discard active objects in edit modes
            page.fabricCanvas.discardActiveObject().requestRenderAll();
        }

        // Configure cursor hover representations
        if (tool === 'text') {
            page.fabricCanvas.defaultCursor = 'text';
        } else if (tool === 'pencil') {
            page.fabricCanvas.defaultCursor = 'crosshair';
        } else if (tool === 'shape') {
            page.fabricCanvas.defaultCursor = 'crosshair';
        } else if (tool === 'whiteout') {
            page.fabricCanvas.defaultCursor = 'cell';
        } else {
            page.fabricCanvas.defaultCursor = 'default';
        }
    });

    if (tool === 'pencil') {
        showPropertiesSection('pencil');
    } else {
        showPropertiesSection('empty');
    }

    if (tool === 'signature') {
        openSignatureModal();
    }
}

// Nudge brush elements
function updateBrushColor(color) {
    pages.forEach(p => {
        if (p.fabricCanvas) {
            p.fabricCanvas.freeDrawingBrush.color = color;
        }
    });
}
function updateBrushWidth(width) {
    pages.forEach(p => {
        if (p.fabricCanvas) {
            p.fabricCanvas.freeDrawingBrush.width = width;
        }
    });
}

// Zoom operations
function changeZoom(factor) {
    let newScale = zoomScale + factor;
    if (newScale < 0.25) newScale = 0.25;
    if (newScale > 4.0) newScale = 4.0;
    
    zoomScale = parseFloat(newScale.toFixed(2));
    document.getElementById('zoom-percent').innerText = `${Math.round(zoomScale * 100)}%`;

    // Re-render completely at new scales, keeping focus on the same page
    renderWorkspace(activePageIndex);
}

function fitZoomToWidth() {
    const scrollContainer = document.getElementById('canvas-scroll-container');
    const containerWidth = scrollContainer.clientWidth - 100; // padding boundary
    
    // Find largest page width
    let maxWidth = 0;
    pages.forEach(p => {
        const w = (p.rotation % 180 !== 0) ? p.height : p.width;
        if (w > maxWidth) maxWidth = w;
    });

    if (maxWidth > 0) {
        zoomScale = parseFloat((containerWidth / maxWidth).toFixed(2));
        if (zoomScale < 0.25) zoomScale = 0.25;
        if (zoomScale > 3.0) zoomScale = 3.0;
        
        document.getElementById('zoom-percent').innerText = `${Math.round(zoomScale * 100)}%`;
        renderWorkspace(activePageIndex);
    }
}

// Add textbox
function addTextboxAtPointer(pointer, pageIndex) {
    const canvas = pages[pageIndex].fabricCanvas;
    
    // Adjust coordinates based on internal high-DPI zoom viewport mapping
    const text = new fabric.Textbox('Double click to edit text', {
        left: pointer.x,
        top: pointer.y,
        width: 250,
        fontSize: 20,
        fontFamily: 'Inter',
        fill: '#000000',
        borderColor: '#3b82f6',
        cornerColor: '#3b82f6',
        cornerSize: 8,
        transparentCorners: false,
        hasRotatingPoint: true
    });

    canvas.add(text);
    canvas.setActiveObject(text);
    setActiveTool('select');
    canvas.renderAll();
    
    // Shift focus inside textbox
    text.enterEditing();
    text.selectAll();
}

// Predefined Stamps
function addPredefinedStamp(type) {
    const canvas = pages[activePageIndex].fabricCanvas;
    if (!canvas) return;

    let textStr = "APPROVED";
    let color = "#10b981"; // success green
    
    if (type === 'DRAFT') {
        textStr = "DRAFT";
        color = "#f59e0b"; // warning amber
    } else if (type === 'CONFIDENTIAL') {
        textStr = "CONFIDENTIAL";
        color = "#ef4444"; // danger red
    } else if (type === 'SIGN_HERE') {
        textStr = "SIGN HERE";
        color = "#3b82f6"; // primary blue
    }

    // Creating beautiful rubber stamps using dynamic shapes groups
    const stampText = new fabric.Text(textStr, {
        fontSize: 24,
        fontWeight: 'bold',
        fontFamily: 'Montserrat',
        fill: color,
        originX: 'center',
        originY: 'center',
        top: 0,
        left: 0
    });

    const borderRect = new fabric.Rect({
        width: stampText.width + 20,
        height: stampText.height + 12,
        fill: 'transparent',
        stroke: color,
        strokeWidth: 3,
        rx: 4, // rounded corners
        ry: 4,
        originX: 'center',
        originY: 'center',
        top: 0,
        left: 0
    });

    const stampGroup = new fabric.Group([borderRect, stampText], {
        top: 150,
        left: 150,
        angle: -5, // rotated stamp aesthetics
        borderColor: '#3b82f6',
        cornerColor: '#3b82f6',
        cornerSize: 8,
        transparentCorners: false
    });

    canvas.add(stampGroup);
    canvas.setActiveObject(stampGroup);
    setActiveTool('select');
    canvas.renderAll();
}

// Add Whiteout Box
function addWhiteoutAtPointer(pointer, pageIndex) {
    const canvas = pages[pageIndex].fabricCanvas;
    
    const rect = new fabric.Rect({
        left: pointer.x,
        top: pointer.y,
        width: 120,
        height: 40,
        fill: '#ffffff',
        stroke: '#f1f5f9',
        strokeWidth: 1,
        borderColor: '#3b82f6',
        cornerColor: '#3b82f6',
        cornerSize: 8,
        transparentCorners: false
    });

    canvas.add(rect);
    canvas.setActiveObject(rect);
    setActiveTool('select');
    canvas.renderAll();
}

// Insert Image
function insertUploadedImage(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const dataUrl = e.target.result;
        
        fabric.Image.fromURL(dataUrl, (img) => {
            const canvas = pages[activePageIndex].fabricCanvas;
            
            // Adjust bounds to fit active screen margins
            const maxW = 300;
            const scale = maxW / img.width;
            
            img.set({
                left: 100,
                top: 100,
                scaleX: Math.min(scale, 1.0),
                scaleY: Math.min(scale, 1.0),
                borderColor: '#3b82f6',
                cornerColor: '#3b82f6',
                cornerSize: 8,
                transparentCorners: false
            });

            canvas.add(img);
            canvas.setActiveObject(img);
            setActiveTool('select');
            canvas.renderAll();
        });
    };
    reader.readAsDataURL(file);
}

// Delete and Duplicate
function deleteActiveObject() {
    const canvas = pages[activePageIndex].fabricCanvas;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    if (activeObject.type === 'activeSelection') {
        activeObject.forEachObject(obj => {
            canvas.remove(obj);
        });
        canvas.discardActiveObject();
    } else {
        canvas.remove(activeObject);
    }
    
    canvas.renderAll();
    saveCanvasHistoryState(activePageIndex);
    showPropertiesSection('empty');
    updateLayersList();
}

function duplicateActiveObject() {
    const canvas = pages[activePageIndex].fabricCanvas;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    activeObject.clone((cloned) => {
        canvas.discardActiveObject();
        cloned.set({
            left: cloned.left + 20,
            top: cloned.top + 20,
            evented: true
        });
        
        if (cloned.type === 'activeSelection') {
            cloned.canvas = canvas;
            cloned.forEachObject(obj => {
                canvas.add(obj);
            });
            cloned.setCoords();
        } else {
            canvas.add(cloned);
        }
        
        canvas.setActiveObject(cloned);
        canvas.renderAll();
        saveCanvasHistoryState(activePageIndex);
        updateLayersList();
    });
}

// --- SHAPE INTERACTIVE DRAGGING CREATION ---

function setupShapeDrawingInteractions(canvas, pageIndex) {
    // Listeners for mouse down/move/up for vector shapes
    canvas.on('mouse:down', (options) => {
        if (activeTool !== 'shape' && activeTool !== 'text' && activeTool !== 'whiteout') return;
        
        const pointer = canvas.getPointer(options.e);
        
        if (activeTool === 'text') {
            addTextboxAtPointer(pointer, pageIndex);
            return;
        }

        if (activeTool === 'whiteout') {
            addWhiteoutAtPointer(pointer, pageIndex);
            return;
        }

        // Draw Shape Setup
        isDrawingShape = true;
        shapeStartPointer = pointer;
        
        const strokeColor = document.getElementById('prop-shape-stroke').value;
        const strokeWidth = parseInt(document.getElementById('prop-stroke-width').value) || 3;
        const fillColor = document.getElementById('prop-shape-fill-label').innerText === "Transparent" ? 'transparent' : document.getElementById('prop-shape-fill').value;

        if (activeShapeType === 'rect') {
            activeDrawingShapeObject = new fabric.Rect({
                left: pointer.x,
                top: pointer.y,
                width: 0,
                height: 0,
                fill: fillColor,
                stroke: strokeColor,
                strokeWidth: strokeWidth,
                borderColor: '#3b82f6',
                cornerColor: '#3b82f6',
                cornerSize: 8,
                transparentCorners: false
            });
        } 
        else if (activeShapeType === 'circle') {
            activeDrawingShapeObject = new fabric.Circle({
                left: pointer.x,
                top: pointer.y,
                radius: 0,
                fill: fillColor,
                stroke: strokeColor,
                strokeWidth: strokeWidth,
                borderColor: '#3b82f6',
                cornerColor: '#3b82f6',
                cornerSize: 8,
                transparentCorners: false
            });
        } 
        else if (activeShapeType === 'line') {
            activeDrawingShapeObject = new fabric.Line([pointer.x, pointer.y, pointer.x, pointer.y], {
                stroke: strokeColor,
                strokeWidth: strokeWidth,
                borderColor: '#3b82f6',
                cornerColor: '#3b82f6',
                cornerSize: 8,
                transparentCorners: false
            });
        }
        else if (activeShapeType === 'arrow') {
            // Arrow is built as a custom line paths group or simply custom line with polygon heads.
            // Let's create arrow using simple line segments representation
            activeDrawingShapeObject = new fabric.Line([pointer.x, pointer.y, pointer.x, pointer.y], {
                stroke: strokeColor,
                strokeWidth: strokeWidth,
                borderColor: '#3b82f6',
                cornerColor: '#3b82f6',
                cornerSize: 8,
                transparentCorners: false
            });
        }

        canvas.add(activeDrawingShapeObject);
        canvas.renderAll();
    });

    canvas.on('mouse:move', (options) => {
        if (!isDrawingShape || !activeDrawingShapeObject) return;
        
        const pointer = canvas.getPointer(options.e);
        
        if (activeShapeType === 'rect') {
            const w = pointer.x - shapeStartPointer.x;
            const h = pointer.y - shapeStartPointer.y;
            activeDrawingShapeObject.set({
                width: Math.abs(w),
                height: Math.abs(h),
                left: w < 0 ? pointer.x : shapeStartPointer.x,
                top: h < 0 ? pointer.y : shapeStartPointer.y
            });
        } 
        else if (activeShapeType === 'circle') {
            const dx = pointer.x - shapeStartPointer.x;
            const dy = pointer.y - shapeStartPointer.y;
            const r = Math.sqrt(dx * dx + dy * dy) / 2;
            activeDrawingShapeObject.set({
                radius: r,
                left: dx < 0 ? pointer.x : shapeStartPointer.x,
                top: dy < 0 ? pointer.y : shapeStartPointer.y
            });
        } 
        else if (activeShapeType === 'line' || activeShapeType === 'arrow') {
            activeDrawingShapeObject.set({
                x2: pointer.x,
                y2: pointer.y
            });
        }

        canvas.renderAll();
    });

    canvas.on('mouse:up', () => {
        if (!isDrawingShape) return;
        isDrawingShape = false;
        
        // If arrow shape, append arrowhead
        if (activeShapeType === 'arrow' && activeDrawingShapeObject) {
            const strokeColor = document.getElementById('prop-shape-stroke').value;
            const strokeWidth = parseInt(document.getElementById('prop-stroke-width').value) || 3;
            
            const line = activeDrawingShapeObject;
            const x1 = line.x1, y1 = line.y1, x2 = line.x2, y2 = line.y2;
            
            // Calc arrow tip angle
            const angle = Math.atan2(y2 - y1, x2 - x1);
            
            // Build simple arrowhead triangle
            const headLength = 15 + strokeWidth;
            const arrowHead = new fabric.Triangle({
                left: x2,
                top: y2,
                originX: 'center',
                originY: 'center',
                pointType: 'arrow_start',
                angle: (angle * 180 / Math.PI) + 90,
                width: headLength,
                height: headLength,
                fill: strokeColor,
                stroke: 'transparent',
                selectable: true
            });

            // Group arrow line and head together
            canvas.remove(line);
            
            const arrowGroup = new fabric.Group([line, arrowHead], {
                borderColor: '#3b82f6',
                cornerColor: '#3b82f6',
                cornerSize: 8,
                transparentCorners: false
            });

            canvas.add(arrowGroup);
            canvas.setActiveObject(arrowGroup);
        }

        activeDrawingShapeObject = null;
        setActiveTool('select');
        saveCanvasHistoryState(pageIndex);
        updateLayersList();
    });
}

// --- LAYERS SIDEBAR MANAGEMENT ---

function updateLayersList() {
    const list = document.getElementById('layers-list');
    const emptyState = document.getElementById('layers-empty-state');
    if (!list) return;

    list.innerHTML = '';
    
    const canvas = pages[activePageIndex]?.fabricCanvas;
    if (!canvas) return;

    const objects = canvas.getObjects();
    
    if (objects.length === 0) {
        emptyState.style.display = 'block';
        return;
    }

    emptyState.style.display = 'none';

    // Loop backward so top layers render at the top of the UI list
    for (let i = objects.length - 1; i >= 0; i--) {
        const obj = objects[i];
        const isActive = canvas.getActiveObject() === obj;

        const li = document.createElement('li');
        li.className = `layer-item ${isActive ? 'active' : ''}`;
        
        const meta = document.createElement('div');
        meta.className = 'layer-meta';
        
        const icon = document.createElement('i');
        
        // Icon and display name matching types
        let name = "Object";
        if (obj.type === 'textbox' || obj.type === 'i-text' || obj.type === 'text') {
            icon.className = 'fa-solid fa-font';
            name = obj.text ? (obj.text.substring(0, 15) + (obj.text.length > 15 ? '...' : '')) : "Text Box";
        } else if (obj.type === 'rect') {
            icon.className = 'fa-regular fa-square';
            name = (obj.fill === '#ffffff' || obj.fill === 'white') ? "Whiteout Block" : "Rectangle";
        } else if (obj.type === 'circle') {
            icon.className = 'fa-regular fa-circle';
            name = "Circle";
        } else if (obj.type === 'line') {
            icon.className = 'fa-solid fa-minus';
            name = "Line";
        } else if (obj.type === 'group') {
            icon.className = 'fa-solid fa-shapes';
            name = "Stamp/Arrow Group";
        } else if (obj.type === 'path') {
            icon.className = 'fa-solid fa-signature';
            name = "Pencil Path";
        } else if (obj.type === 'image') {
            icon.className = 'fa-solid fa-image';
            name = "Signature/Image";
        }

        const span = document.createElement('span');
        span.className = 'layer-name';
        span.innerText = name;

        meta.appendChild(icon);
        meta.appendChild(span);

        const actions = document.createElement('div');
        actions.className = 'layer-actions-group';

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'layer-action-btn';
        deleteBtn.title = "Delete layer";
        deleteBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            canvas.remove(obj);
            canvas.renderAll();
            saveCanvasHistoryState(activePageIndex);
            updateLayersList();
        });

        actions.appendChild(deleteBtn);
        
        li.appendChild(meta);
        li.appendChild(actions);
        
        list.appendChild(li);

        // Click layer item to focus on element
        li.addEventListener('click', () => {
            canvas.setActiveObject(obj);
            canvas.renderAll();
        });
    }
}

// --- SIGNATURE PAD MODAL CORE ---

function openSignatureModal() {
    document.getElementById('signature-modal').style.display = 'flex';
    
    // Init vector pad canvas
    if (!signaturePadCanvas) {
        signaturePadCanvas = document.getElementById('signature-pad-canvas');
        signaturePadContext = signaturePadCanvas.getContext('2d');
        
        // Match canvas dimensions to wrapper bounds
        const rect = signaturePadCanvas.parentElement.getBoundingClientRect();
        signaturePadCanvas.width = rect.width;
        signaturePadCanvas.height = rect.height;

        // Custom Bezier line smooth logic
        signaturePadCanvas.addEventListener('mousedown', startSignatureDrawing);
        signaturePadCanvas.addEventListener('mousemove', drawSignatureInk);
        signaturePadCanvas.addEventListener('mouseup', stopSignatureDrawing);
        signaturePadCanvas.addEventListener('mouseleave', stopSignatureDrawing);

        // Touch support
        signaturePadCanvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            const touch = e.touches[0];
            const mEvent = new MouseEvent('mousedown', {
                clientX: touch.clientX,
                clientY: touch.clientY
            });
            signaturePadCanvas.dispatchEvent(mEvent);
        });
        signaturePadCanvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            const touch = e.touches[0];
            const mEvent = new MouseEvent('mousemove', {
                clientX: touch.clientX,
                clientY: touch.clientY
            });
            signaturePadCanvas.dispatchEvent(mEvent);
        });
        signaturePadCanvas.addEventListener('touchend', (e) => {
            e.preventDefault();
            const mEvent = new MouseEvent('mouseup', {});
            signaturePadCanvas.dispatchEvent(mEvent);
        });
    } else {
        clearSignaturePad();
    }
}

function closeSignatureModal() {
    document.getElementById('signature-modal').style.display = 'none';
    setActiveTool('select');
}

function clearSignaturePad() {
    if (signaturePadContext && signaturePadCanvas) {
        signaturePadContext.clearRect(0, 0, signaturePadCanvas.width, signaturePadCanvas.height);
    }
}

function startSignatureDrawing(e) {
    isDrawingSignature = true;
    const rect = signaturePadCanvas.getBoundingClientRect();
    lastSigPos = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
    signaturePadContext.beginPath();
    signaturePadContext.moveTo(lastSigPos.x, lastSigPos.y);
}

function drawSignatureInk(e) {
    if (!isDrawingSignature) return;
    const rect = signaturePadCanvas.getBoundingClientRect();
    const currentPos = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };

    signaturePadContext.lineWidth = 3;
    signaturePadContext.lineCap = 'round';
    signaturePadContext.lineJoin = 'round';
    signaturePadContext.strokeStyle = signatureInkColor;

    // Ink Bezier pathing curves
    signaturePadContext.quadraticCurveTo(
        lastSigPos.x,
        lastSigPos.y,
        (lastSigPos.x + currentPos.x) / 2,
        (lastSigPos.y + currentPos.y) / 2
    );
    signaturePadContext.stroke();
    
    lastSigPos = currentPos;
}

function stopSignatureDrawing() {
    isDrawingSignature = false;
}

function setupSignatureModalEvents() {
    // Tabs draws / text signature
    document.getElementById('sig-tab-draw').addEventListener('click', () => {
        document.getElementById('sig-tab-draw').classList.add('active');
        document.getElementById('sig-tab-type').classList.remove('active');
        document.getElementById('sig-content-draw').style.display = 'block';
        document.getElementById('sig-content-type').style.display = 'none';
    });

    document.getElementById('sig-tab-type').addEventListener('click', () => {
        document.getElementById('sig-tab-type').classList.add('active');
        document.getElementById('sig-tab-draw').classList.remove('active');
        document.getElementById('sig-content-type').style.display = 'block';
        document.getElementById('sig-content-draw').style.display = 'none';
        
        // trigger preview update
        updateSignatureTypePreview();
    });

    // Clear Pad button
    document.getElementById('sig-clear-pad').addEventListener('click', clearSignaturePad);

    // Save and insert stamp signature
    document.getElementById('sig-save-btn').addEventListener('click', saveAndAddSignature);

    // Colors selectors for Ink
    document.querySelectorAll('.sig-ink-colors .sig-color-dot').forEach(dot => {
        dot.addEventListener('click', () => {
            document.querySelectorAll('.sig-ink-colors .sig-color-dot').forEach(d => d.classList.remove('active'));
            dot.classList.add('active');
            signatureInkColor = dot.getAttribute('data-color');
            
            // update typography previews coloring
            document.querySelectorAll('.typed-sig-display').forEach(display => {
                display.style.color = signatureInkColor;
            });
        });
    });

    // Handwriting font selectors
    document.querySelectorAll('.typed-sig-option').forEach(option => {
        option.addEventListener('click', () => {
            document.querySelectorAll('.typed-sig-option').forEach(o => o.classList.remove('active'));
            option.classList.add('active');
            activeSignatureFont = option.getAttribute('data-font');
        });
    });

    // Font typing updates preview
    document.getElementById('sig-type-input').addEventListener('input', updateSignatureTypePreview);
}

function updateSignatureTypePreview() {
    let name = document.getElementById('sig-type-input').value.trim();
    if (!name) name = "Your Signature";
    
    document.getElementById('sig-preview-alex').innerText = name;
    document.getElementById('sig-preview-caveat').innerText = name;
    document.getElementById('sig-preview-vibes').innerText = name;
}

function saveAndAddSignature() {
    const isDrawTab = document.getElementById('sig-tab-draw').classList.contains('active');
    let dataUrl = "";

    if (isDrawTab) {
        // Draw path check (ensure canvas is not blank completely)
        const isBlank = isSignaturePadEmpty();
        if (isBlank) {
            alert("Please draw your signature inside the box first!");
            return;
        }
        dataUrl = signaturePadCanvas.toDataURL('image/png');
    } else {
        // Typed signature - compile styled canvas
        const typedText = document.getElementById('sig-type-input').value.trim();
        if (!typedText) {
            alert("Please type a name to generate signature!");
            return;
        }

        // Draw styled text on a high resolution offscreen canvas
        const offCanvas = document.createElement('canvas');
        offCanvas.width = 450;
        offCanvas.height = 150;
        const ctx = offCanvas.getContext('2d');
        
        ctx.fillStyle = 'rgba(0,0,0,0)'; // transparent backgrounds
        ctx.fillRect(0, 0, offCanvas.width, offCanvas.height);
        
        ctx.fillStyle = signatureInkColor;
        ctx.font = `64px '${activeSignatureFont}'`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(typedText, offCanvas.width / 2, offCanvas.height / 2);
        
        dataUrl = offCanvas.toDataURL('image/png');
    }

    // Place image on the canvas
    fabric.Image.fromURL(dataUrl, (img) => {
        const canvas = pages[activePageIndex].fabricCanvas;
        
        // Rescale signature properly
        const maxW = 180;
        const scale = maxW / img.width;
        
        img.set({
            left: 150,
            top: 200,
            scaleX: scale,
            scaleY: scale,
            borderColor: '#3b82f6',
            cornerColor: '#3b82f6',
            cornerSize: 8,
            transparentCorners: false
        });

        canvas.add(img);
        canvas.setActiveObject(img);
        closeSignatureModal();
        canvas.renderAll();
    });
}

function isSignaturePadEmpty() {
    const buffer = new Uint32Array(
        signaturePadContext.getImageData(0, 0, signaturePadCanvas.width, signaturePadCanvas.height).data.buffer
    );
    return !buffer.some(color => color !== 0);
}

// --- PAGE ACTIONS (DUPLICATE / DELETE / ROTATE) ---

function rotatePage(pageIndex) {
    const page = pages[pageIndex];
    page.rotation = (page.rotation + 90) % 360;
    
    // Refresh page containers, keep focus on the rotated page
    renderWorkspace(pageIndex);
}

function duplicatePage(pageIndex) {
    const sourcePage = pages[pageIndex];
    
    // Serialize source Fabric items BEFORE dispose (renderWorkspace will dispose)
    let sourceJSON = '{"version":"5.3.0","objects":[]}';
    try {
        if (sourcePage.fabricCanvas) {
            sourceJSON = JSON.stringify(sourcePage.fabricCanvas.toJSON());
        }
    } catch (e) {
        console.warn('Could not serialize source page for duplication:', e);
    }

    // Create duplicate page state object
    const newPage = {
        index: pages.length,
        pdfPage: sourcePage.pdfPage,
        fabricCanvas: null,
        rotation: sourcePage.rotation,
        isBlank: sourcePage.isBlank,
        width: sourcePage.width,
        height: sourcePage.height,
        historyUndo: [sourceJSON],
        historyRedo: []
    };

    // Insert directly after source page in sequence
    pages.splice(pageIndex + 1, 0, newPage);
    
    // Renumber page indexes
    renumberPagesArray();
    
    // Render and focus on the new duplicate page
    renderWorkspace(pageIndex + 1);
}

function deletePage(pageIndex) {
    if (pages.length <= 1) {
        alert("Cannot delete the only page in the document!");
        return;
    }

    if (confirm(`Are you sure you want to delete Page ${pageIndex + 1}? This action is permanent.`)) {
        // Dispose the Fabric canvas of the page being deleted
        const deletedPage = pages[pageIndex];
        if (deletedPage.fabricCanvas) {
            try {
                deletedPage.fabricCanvas.dispose();
            } catch (e) { /* ignore */ }
            deletedPage.fabricCanvas = null;
        }

        pages.splice(pageIndex, 1); // remove item
        
        renumberPagesArray();
        
        // Update focused indices
        let nextFocus = pageIndex;
        if (nextFocus >= pages.length) nextFocus = pages.length - 1;
        
        renderWorkspace(nextFocus);
    }
}

function insertBlankPage(insertIndex) {
    const standardWidth = 612; // Letter width (72 DPI baseline)
    const standardHeight = 792; // Letter height

    const blankPage = {
        index: insertIndex,
        pdfPage: null,
        fabricCanvas: null,
        rotation: 0,
        isBlank: true,
        width: standardWidth,
        height: standardHeight,
        historyUndo: ['{"version":"5.3.0","objects":[]}'],
        historyRedo: []
    };

    pages.splice(insertIndex, 0, blankPage);
    renumberPagesArray();
    
    // Render and focus on the newly inserted blank page
    renderWorkspace(insertIndex);
}

function renumberPagesArray() {
    pages.forEach((p, idx) => {
        p.index = idx;
    });
    document.getElementById('info-pages').innerText = pages.length;
    document.getElementById('floating-total-pages').innerText = pages.length;
}

// --- STATE MACHINE HISTORY (UNDO / REDO) ---

function onCanvasObjectsChange(pageIndex) {
    if (isApplyingHistory) return;
    saveCanvasHistoryState(pageIndex);
}

function saveCanvasHistoryState(pageIndex) {
    const page = pages[pageIndex];
    if (!page || !page.fabricCanvas) return;

    // Serialize Fabric layer
    const stateStr = JSON.stringify(page.fabricCanvas.toJSON());
    
    // Avoid repeating identical top state items
    if (page.historyUndo.length > 0 && page.historyUndo[page.historyUndo.length - 1] === stateStr) {
        return;
    }

    page.historyUndo.push(stateStr);
    
    // Clear redo states
    page.historyRedo = [];

    // Limit memory usage
    if (page.historyUndo.length > maxHistoryStates) {
        page.historyUndo.shift();
    }

    updateHistoryButtons();
}

function undoGlobal() {
    const page = pages[activePageIndex];
    if (!page || page.historyUndo.length <= 1) return;

    // Pop current state and move to Redo
    const currentState = page.historyUndo.pop();
    page.historyRedo.push(currentState);

    // Fetch previous state
    const prevState = page.historyUndo[page.historyUndo.length - 1];

    isApplyingHistory = true;
    page.fabricCanvas.loadFromJSON(prevState, () => {
        page.fabricCanvas.renderAll();
        isApplyingHistory = false;
        updateLayersList();
        updateHistoryButtons();
    });
}

function redoGlobal() {
    const page = pages[activePageIndex];
    if (!page || page.historyRedo.length === 0) return;

    const nextState = page.historyRedo.pop();
    page.historyUndo.push(nextState);

    isApplyingHistory = true;
    page.fabricCanvas.loadFromJSON(nextState, () => {
        page.fabricCanvas.renderAll();
        isApplyingHistory = false;
        updateLayersList();
        updateHistoryButtons();
    });
}

function updateHistoryButtons() {
    const page = pages[activePageIndex];
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    
    if (page) {
        undoBtn.disabled = page.historyUndo.length <= 1;
        redoBtn.disabled = page.historyRedo.length === 0;
    } else {
        undoBtn.disabled = true;
        redoBtn.disabled = true;
    }
}

// --- KEYBOARD SHORTCUTS INTEGRATIONS ---

function setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        // Exclude inputs, typing triggers, and dialog modals
        const activeTag = document.activeElement.tagName.toLowerCase();
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
            return;
        }

        // Hotkey bindings
        const key = e.key.toLowerCase();
        
        // Select Tool (V)
        if (key === 'v') {
            setActiveTool('select');
        }
        // Text Box (T)
        else if (key === 't') {
            setActiveTool('text');
        }
        // Pencil Draw (P)
        else if (key === 'p') {
            setActiveTool('pencil');
        }
        // Whiteout Box (W)
        else if (key === 'w') {
            setActiveTool('whiteout');
        }
        // Signature Pad (G)
        else if (key === 'g') {
            setActiveTool('signature');
        }
        // Delete objects (Delete or Backspace)
        else if (e.key === 'Delete' || e.key === 'Backspace') {
            deleteActiveObject();
        }
        // Undo (Ctrl+Z)
        else if (key === 'z' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            undoGlobal();
        }
        // Redo (Ctrl+Y)
        else if (key === 'y' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            redoGlobal();
        }
        // Copy (Ctrl+C)
        else if (key === 'c' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            copyObjectToBuffer();
        }
        // Paste (Ctrl+V)
        else if (key === 'v' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            pasteObjectFromBuffer();
        }
        // Nudge Movement (Arrow Keys)
        else if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) {
            nudgeActiveObject(e);
        }
    });
}

function copyObjectToBuffer() {
    const canvas = pages[activePageIndex]?.fabricCanvas;
    if (!canvas) return;

    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    activeObject.clone((cloned) => {
        clipboardObject = cloned;
    });
}

function pasteObjectFromBuffer() {
    const canvas = pages[activePageIndex]?.fabricCanvas;
    if (!canvas || !clipboardObject) return;

    clipboardObject.clone((cloned) => {
        canvas.discardActiveObject();
        cloned.set({
            left: cloned.left + 25,
            top: cloned.top + 25,
            evented: true
        });

        if (cloned.type === 'activeSelection') {
            cloned.canvas = canvas;
            cloned.forEachObject(obj => {
                canvas.add(obj);
            });
            cloned.setCoords();
        } else {
            canvas.add(cloned);
        }

        clipboardObject.top += 25;
        clipboardObject.left += 25;
        canvas.setActiveObject(cloned);
        canvas.renderAll();
        saveCanvasHistoryState(activePageIndex);
        updateLayersList();
    });
}

function nudgeActiveObject(e) {
    const obj = getActiveFabricObject();
    if (!obj) return;

    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    
    if (e.key === 'ArrowUp') obj.top -= step;
    else if (e.key === 'ArrowDown') obj.top += step;
    else if (e.key === 'ArrowLeft') obj.left -= step;
    else if (e.key === 'ArrowRight') obj.left += step;

    obj.setCoords();
    pages[activePageIndex].fabricCanvas.renderAll();
    saveCanvasHistoryState(activePageIndex);
}

// --- DYNAMIC DEMO / SAMPLE GENERATION ---

function loadSamplePDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
        orientation: 'p',
        unit: 'pt',
        format: 'letter'
    });

    // PAGE 1: Welcome aero sample details
    doc.setFillColor(15, 23, 42); // slate 900 background accent header block
    doc.rect(0, 0, 612, 160, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(32);
    doc.text("AeroPDF", 50, 75);
    
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(13);
    doc.setTextColor(148, 163, 184); // muted slate
    doc.text("High-Fidelity Client-Side Interactive PDF Editor Sample", 50, 105);
    doc.text("Loaded automatically to demonstrate online editor capabilities.", 50, 122);

    // Body texts
    doc.setTextColor(15, 23, 42); // slate dark body
    doc.setFontSize(16);
    doc.setFont("Helvetica", "bold");
    doc.text("Welcome to AeroPDF!", 50, 210);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(71, 85, 105);
    doc.text("AeroPDF allows you to interactively edit and mark up PDF files inside your browser. No files", 50, 235);
    doc.text("ever leave your device — assuring absolute safety, compliance, and privacy.", 50, 250);

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text("Standard Interactive Capabilities:", 50, 290);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(71, 85, 105);
    doc.text("• Add custom text blocks using the (T) text tool.", 70, 315);
    doc.text("• Add rectangles, circles, custom lines, and directional arrows.", 70, 332);
    doc.text("• Use the (P) drawing pencil brush for annotations or marking key parts.", 70, 349);
    doc.text("• Block out private metadata/text elements using Whiteout boxes.", 70, 366);
    doc.text("• Create customized ink signatures or stamp typed handwriting styles.", 70, 383);
    doc.text("• Reorder pages, duplicate structures, insert blank nodes, or remove sheets.", 70, 400);

    // Decorative dummy form blocks on Page 1
    doc.setFillColor(248, 250, 252); // extremely light backgrounds
    doc.roundedRect(50, 430, 512, 140, 6, 6, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(50, 430, 512, 140, 6, 6, 'D');

    doc.setTextColor(15, 23, 42);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(11);
    doc.text("Sample Interactive Fillable Block Form:", 65, 455);

    doc.setFont("Helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    doc.text("Full Client Name:  _________________________", 65, 485);
    doc.text("Authorized Signature: ______________________", 65, 510);
    doc.text("Authorized Date:   _________________________", 65, 535);

    // Page 2: Blank page layout with custom headers
    doc.addPage();
    
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 612, 40, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(12);
    doc.text("AeroPDF Interactive Workspace — Page 2", 50, 25);

    doc.setTextColor(15, 23, 42);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Feel Free to Draw or Type on this Page!", 50, 100);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(71, 85, 105);
    doc.text("This page is loaded to demonstrate page-scrolling behaviors and thumbnail manipulation.", 50, 125);
    doc.text("Try duplicating this page or rotating it in the Left Thumbnails Panel to see it work!", 50, 140);

    // Save as Uint8Array
    const pdfData = doc.output('arraybuffer');
    fileName = "AeroPDF_Demo_Document.pdf";
    fileSizeStr = "12 KB";
    
    loadPDFArrayBuffer(pdfData);
}

// --- EXPORT AND PDF MERGER COMPILER ---

function exportPDF(qualityDPI = 150) {
    const statusModal = document.getElementById('export-modal');
    const progressBar = statusModal.querySelector('.export-progress-bar-container');
    const progressFill = document.getElementById('export-progress-fill');
    const progressText = document.getElementById('export-progress-text');
    
    document.getElementById('export-status-title').innerText = "Compiling PDF...";
    document.getElementById('export-status-desc').innerText = "Merging vector annotations and raster pages at high DPI...";
    
    progressBar.style.display = 'block';
    progressFill.style.style = "0%";
    progressText.style.display = 'block';
    statusModal.style.display = 'flex';

    setTimeout(() => {
        compilePDFDocument(qualityDPI);
    }, 150);
}

function compilePDFDocument(qualityDPI) {
    const { jsPDF } = window.jspdf;
    
    // Scale multiplication calculation (Letter size is 612x792 pt, which is 8.5x11 inches)
    // 72 pt/inch. Standard A4/Letter formats.
    const ptPerInch = 72;
    const exportScale = qualityDPI / ptPerInch; // resolution multipliers (e.g. 150 DPI is ~2.08x, 300 DPI is ~4.16x)

    // Instantiate jsPDF
    const pdf = new jsPDF({
        orientation: 'p',
        unit: 'pt',
        compress: true
    });

    let renderedPagesCount = 0;

    function renderPageToPDF(index) {
        if (index >= pages.length) {
            // Save and download document
            pdf.save(fileName);
            
            // Hide progress modal
            document.getElementById('export-modal').style.display = 'none';
            document.querySelector('.export-progress-bar-container').style.display = 'none';
            document.getElementById('export-progress-text').style.display = 'none';
            return;
        }

        // Update progress displays
        const progressPercent = Math.round((index / pages.length) * 100);
        document.getElementById('export-progress-fill').style.width = `${progressPercent}%`;
        document.getElementById('export-progress-text').innerText = `Processing Page ${index + 1} of ${pages.length}`;

        const page = pages[index];
        const canvas = page.fabricCanvas;

        // Deselect active object to avoid copying bounding handles
        canvas.discardActiveObject().requestRenderAll();

        setTimeout(() => {
            // Calculate pixel sizing for merging at the desired DPI
            const wPt = page.rotation % 180 !== 0 ? page.height : page.width;
            const hPt = page.rotation % 180 !== 0 ? page.width : page.height;
            
            const wPx = wPt * exportScale;
            const hPx = hPt * exportScale;

            // Setup an offscreen temporary merge canvas
            const mergeCanvas = document.createElement('canvas');
            mergeCanvas.width = wPx;
            mergeCanvas.height = hPx;
            const mergeCtx = mergeCanvas.getContext('2d');

            // Draw PDF.js underlying page content (raster PDF render)
            const pdfCanvas = document.getElementById(`pdf-canvas-${index}`);
            
            if (page.isBlank) {
                mergeCtx.fillStyle = '#ffffff';
                mergeCtx.fillRect(0, 0, wPx, hPx);
                drawFabricLayerAndAppend();
            } else {
                // If PDF.js canvas was rendered at a different size, scale it properly to match export size
                if (pdfCanvas) {
                    mergeCtx.drawImage(pdfCanvas, 0, 0, wPx, hPx);
                }
                drawFabricLayerAndAppend();
            }

            function drawFabricLayerAndAppend() {
                // Extract high-res Fabric.js PNG string
                // multiplier maps internal fabric coordinates (scaled at zoomScale * 2.0) to export DPI
                // Fabric canvas is sized at wrapperWidth * 2 (which is 2 * zoomScale * width)
                // We want final size to be width * exportScale.
                // The multiplier factor relative to Fabric.js standard 1.0 (internal size) is:
                // Fabric.js width is width * zoomScale * 2. We zoomed by zoomScale * 2.
                // We want multiplier that results in width * exportScale.
                // Multiplier = exportScale / (zoomScale * 2).
                const multiplier = exportScale / (zoomScale * 2);

                const dataUrl = canvas.toDataURL({
                    format: 'png',
                    quality: 1.0,
                    multiplier: multiplier
                });

                const img = new Image();
                img.src = dataUrl;
                img.onload = function() {
                    mergeCtx.drawImage(img, 0, 0, wPx, hPx);
                    
                    // Add page to PDF document
                    if (index > 0) {
                        pdf.addPage([wPt, hPt], wPt > hPt ? 'l' : 'p');
                    } else {
                        // Rescale first page in PDF
                        pdf.deletePage(1);
                        pdf.addPage([wPt, hPt], wPt > hPt ? 'l' : 'p');
                    }

                    // Append image node to jsPDF page
                    const imgData = mergeCanvas.toDataURL('image/jpeg', 0.92);
                    pdf.addImage(imgData, 'JPEG', 0, 0, wPt, hPt);

                    renderedPagesCount++;
                    renderPageToPDF(index + 1);
                };
                img.onerror = function(err) {
                    console.error("Fabric layer merge error on page " + index, err);
                    // fallback append raster only
                    const imgData = mergeCanvas.toDataURL('image/jpeg', 0.9);
                    pdf.addImage(imgData, 'JPEG', 0, 0, wPt, hPt);
                    renderPageToPDF(index + 1);
                };
            }
        }, 100);
    }

    renderPageToPDF(0);
}

// Export individual pages as PNG files
function exportPagesAsImages() {
    alert("This features downloads pages as separate high-resolution PNG images sequentially via browser downloads.");
    
    pages.forEach((page, index) => {
        const canvas = page.fabricCanvas;
        canvas.discardActiveObject().requestRenderAll();
        
        setTimeout(() => {
            const pdfCanvas = document.getElementById(`pdf-canvas-${index}`);
            const wPx = page.rotation % 180 !== 0 ? page.height * 2.5 : page.width * 2.5;
            const hPx = page.rotation % 180 !== 0 ? page.width * 2.5 : page.height * 2.5;

            const mergeCanvas = document.createElement('canvas');
            mergeCanvas.width = wPx;
            mergeCanvas.height = hPx;
            const mergeCtx = mergeCanvas.getContext('2d');

            if (page.isBlank) {
                mergeCtx.fillStyle = '#ffffff';
                mergeCtx.fillRect(0, 0, wPx, hPx);
            } else if (pdfCanvas) {
                mergeCtx.drawImage(pdfCanvas, 0, 0, wPx, hPx);
            }

            const multiplier = 2.5 / (zoomScale * 2);
            const dataUrl = canvas.toDataURL({
                format: 'png',
                quality: 1.0,
                multiplier: multiplier
            });

            const img = new Image();
            img.src = dataUrl;
            img.onload = function() {
                mergeCtx.drawImage(img, 0, 0, wPx, hPx);
                
                // Trigger download
                const link = document.createElement('a');
                link.download = `${fileName.replace('.pdf', '')}_Page_${index + 1}.png`;
                link.href = mergeCanvas.toDataURL('image/png');
                link.click();
            };
        }, index * 250);
    });
}

// --- MODALS TOGGLERS ---

function openHelpModal() {
    document.getElementById('help-modal').style.display = 'flex';
}
function closeHelpModal() {
    document.getElementById('help-modal').style.display = 'none';
}

function resetAppToWelcome() {
    pdfDocument = null;
    fileName = "Untitled_Document.pdf";
    fileSizeStr = "0 KB";
    pages = [];
    activePageIndex = 0;
    
    const appContainer = document.getElementById('app-container');
    appContainer.classList.add('welcome-active');
    appContainer.classList.remove('editor-active');
    
    document.getElementById('pdf-file-input').value = '';
}
