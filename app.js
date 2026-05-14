class PDFViewer {
    constructor() {
        this.parser = null;
        this.currentPage = 0;
        this.scale = 1.0;
        this.pageTexts = [];
        this.selection = {
            active: false,
            startX: 0,
            startY: 0,
            endX: 0,
            endY: 0
        };
        this.selectedTexts = [];
        this.selectedChars = [];
        this.thumbnailObserver = null;
        this.renderedThumbnails = new Set();

        this.initElements();
        this.bindEvents();
    }

    initElements() {
        this.openFileBtn = document.getElementById('openFileBtn');
        this.fileInput = document.getElementById('fileInput');
        this.prevBtn = document.getElementById('prevBtn');
        this.nextBtn = document.getElementById('nextBtn');
        this.pageInfo = document.getElementById('pageInfo');
        this.jumpInput = document.getElementById('jumpInput');
        this.zoomInBtn = document.getElementById('zoomInBtn');
        this.zoomOutBtn = document.getElementById('zoomOutBtn');
        this.zoomLevel = document.getElementById('zoomLevel');
        this.fitWidthBtn = document.getElementById('fitWidthBtn');
        this.dropZone = document.getElementById('dropZone');
        this.canvasContainer = document.getElementById('canvasContainer');
        this.pdfCanvas = document.getElementById('pdfCanvas');
        this.selectionLayer = document.getElementById('selectionLayer');
        this.thumbnailContainer = document.getElementById('thumbnailContainer');
        this.contentArea = document.getElementById('contentArea');
    }

    bindEvents() {
        this.openFileBtn.addEventListener('click', () => this.fileInput.click());
        this.fileInput.addEventListener('change', (e) => this.handleFileSelect(e));
        
        this.prevBtn.addEventListener('click', () => this.goToPrevPage());
        this.nextBtn.addEventListener('click', () => this.goToNextPage());
        this.jumpInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.jumpToPage();
        });

        this.zoomInBtn.addEventListener('click', () => this.zoomIn());
        this.zoomOutBtn.addEventListener('click', () => this.zoomOut());
        this.fitWidthBtn.addEventListener('click', () => this.fitWidth());

        this.dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            this.dropZone.classList.add('dragover');
        });
        this.dropZone.addEventListener('dragleave', () => {
            this.dropZone.classList.remove('dragover');
        });
        this.dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            this.dropZone.classList.remove('dragover');
            if (e.dataTransfer.files.length > 0) {
                this.loadPDF(e.dataTransfer.files[0]);
            }
        });

        this.pdfCanvas.addEventListener('mousedown', (e) => this.startSelection(e));
        this.pdfCanvas.addEventListener('mousemove', (e) => this.updateSelection(e));
        this.pdfCanvas.addEventListener('mouseup', (e) => this.endSelection(e));
        document.addEventListener('copy', (e) => this.handleCopy(e));
    }

    handleFileSelect(e) {
        if (e.target.files.length > 0) {
            this.loadPDF(e.target.files[0]);
        }
    }

    async loadPDF(file) {
        try {
            const arrayBuffer = await file.arrayBuffer();
            this.parser = new PDFParser(arrayBuffer);
            this.parser.parse();

            this.currentPage = 0;
            this.scale = 1.0;
            
            this.dropZone.style.display = 'none';
            this.canvasContainer.style.display = 'block';

            this.pageTexts = [];
            for (let i = 0; i < this.parser.pageCount; i++) {
                this.pageTexts.push(this.parser.getPageTexts(i));
            }

            this.generateThumbnails();
            this.renderPage();
            this.updateControls();
        } catch (error) {
            console.error('加载PDF失败:', error);
            alert('加载PDF失败: ' + error.message);
        }
    }

    renderPage() {
        if (!this.parser) return;

        const pageSize = this.parser.getPageSize(this.currentPage);
        const width = pageSize.width * this.scale;
        const height = pageSize.height * this.scale;

        this.pdfCanvas.width = width;
        this.pdfCanvas.height = height;
        this.selectionLayer.style.width = width + 'px';
        this.selectionLayer.style.height = height + 'px';

        const ctx = this.pdfCanvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);

        const texts = this.pageTexts[this.currentPage];
        
        ctx.fillStyle = '#000000';
        ctx.textBaseline = 'bottom';

        for (const text of texts) {
            const x = text.x * this.scale;
            const y = height - text.y * this.scale;
            const fontSize = text.fontSize * this.scale;
            
            ctx.font = `${fontSize}px sans-serif`;
            ctx.fillText(text.text, x, y);
        }
    }

    updateControls() {
        if (!this.parser) {
            this.prevBtn.disabled = true;
            this.nextBtn.disabled = true;
            this.pageInfo.textContent = '第 0 页 / 共 0 页';
            return;
        }

        this.prevBtn.disabled = this.currentPage === 0;
        this.nextBtn.disabled = this.currentPage === this.parser.pageCount - 1;
        this.pageInfo.textContent = `第 ${this.currentPage + 1} 页 / 共 ${this.parser.pageCount} 页`;
        this.jumpInput.max = this.parser.pageCount;
        this.zoomLevel.textContent = `${Math.round(this.scale * 100)}%`;

        const thumbnails = this.thumbnailContainer.querySelectorAll('.thumbnail-item');
        thumbnails.forEach((thumb, index) => {
            thumb.classList.toggle('active', index === this.currentPage);
        });
    }

    goToPrevPage() {
        if (this.currentPage > 0) {
            this.currentPage--;
            this.clearSelection();
            this.renderPage();
            this.updateControls();
        }
    }

    goToNextPage() {
        if (this.parser && this.currentPage < this.parser.pageCount - 1) {
            this.currentPage++;
            this.clearSelection();
            this.renderPage();
            this.updateControls();
        }
    }

    jumpToPage() {
        const page = parseInt(this.jumpInput.value, 10);
        if (this.parser && page >= 1 && page <= this.parser.pageCount) {
            this.currentPage = page - 1;
            this.clearSelection();
            this.renderPage();
            this.updateControls();
            this.jumpInput.value = '';
        }
    }

    zoomIn() {
        this.scale = Math.min(this.scale + 0.25, 5.0);
        this.renderPage();
        this.updateControls();
    }

    zoomOut() {
        this.scale = Math.max(this.scale - 0.25, 0.25);
        this.renderPage();
        this.updateControls();
    }

    fitWidth() {
        if (!this.parser) return;
        
        const pageSize = this.parser.getPageSize(this.currentPage);
        const containerWidth = this.contentArea.clientWidth - 40;
        this.scale = containerWidth / pageSize.width;
        
        this.renderPage();
        this.updateControls();
    }

    initThumbnailObserver() {
        if (this.thumbnailObserver) {
            this.thumbnailObserver.disconnect();
        }
        
        this.thumbnailObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const pageIndex = parseInt(entry.target.dataset.pageIndex, 10);
                
                if (entry.isIntersecting) {
                    if (!this.renderedThumbnails.has(pageIndex)) {
                        this.renderThumbnail(pageIndex, entry.target);
                        this.renderedThumbnails.add(pageIndex);
                    }
                } else {
                    if (entry.target.dataset.loaded === 'true') {
                        this.unloadThumbnail(entry.target);
                        this.renderedThumbnails.delete(pageIndex);
                    }
                }
            });
        }, {
            root: this.thumbnailContainer,
            rootMargin: '200px',
            threshold: 0.1
        });
    }

    generateThumbnails() {
        this.thumbnailContainer.innerHTML = '';
        this.renderedThumbnails.clear();
        
        this.initThumbnailObserver();
        
        for (let i = 0; i < this.parser.pageCount; i++) {
            const pageSize = this.parser.getPageSize(i);
            const thumbWidth = 160;
            const thumbHeight = (pageSize.height / pageSize.width) * thumbWidth;

            const canvas = document.createElement('canvas');
            canvas.width = thumbWidth;
            canvas.height = thumbHeight;

            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#f0f0f0';
            ctx.fillRect(0, 0, thumbWidth, thumbHeight);
            
            ctx.fillStyle = '#999';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`第 ${i + 1} 页`, thumbWidth / 2, thumbHeight / 2);

            const thumbItem = document.createElement('div');
            thumbItem.className = 'thumbnail-item';
            thumbItem.dataset.pageIndex = i;
            thumbItem.dataset.loaded = 'false';
            thumbItem.appendChild(canvas);
            thumbItem.addEventListener('click', () => {
                this.currentPage = i;
                this.clearSelection();
                this.renderPage();
                this.updateControls();
            });

            this.thumbnailContainer.appendChild(thumbItem);
            this.thumbnailObserver.observe(thumbItem);
        }
    }

    renderThumbnail(pageIndex, thumbItem) {
        const canvas = thumbItem.querySelector('canvas');
        const ctx = canvas.getContext('2d');
        const thumbWidth = canvas.width;
        const thumbHeight = canvas.height;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, thumbWidth, thumbHeight);

        const pageSize = this.parser.getPageSize(pageIndex);
        const texts = this.pageTexts[pageIndex];
        const scale = thumbWidth / pageSize.width;
        
        ctx.fillStyle = '#000000';
        ctx.textBaseline = 'bottom';

        for (const text of texts) {
            const x = text.x * scale;
            const y = thumbHeight - text.y * scale;
            const fontSize = text.fontSize * scale;
            
            ctx.font = `${fontSize}px sans-serif`;
            ctx.fillText(text.text, x, y);
        }
        
        thumbItem.dataset.loaded = 'true';
    }

    unloadThumbnail(thumbItem) {
        const canvas = thumbItem.querySelector('canvas');
        const ctx = canvas.getContext('2d');
        const thumbWidth = canvas.width;
        const thumbHeight = canvas.height;

        ctx.fillStyle = '#f0f0f0';
        ctx.fillRect(0, 0, thumbWidth, thumbHeight);
        
        ctx.fillStyle = '#999';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const pageIndex = parseInt(thumbItem.dataset.pageIndex, 10) + 1;
        ctx.fillText(`第 ${pageIndex} 页`, thumbWidth / 2, thumbHeight / 2);
        
        thumbItem.dataset.loaded = 'false';
    }

    startSelection(e) {
        const rect = this.pdfCanvas.getBoundingClientRect();
        this.selection.active = true;
        this.selection.startX = e.clientX - rect.left;
        this.selection.startY = e.clientY - rect.top;
        this.selection.endX = this.selection.startX;
        this.selection.endY = this.selection.startY;
        
        this.pdfCanvas.style.cursor = 'text';
        this.updateSelectionRect();
    }

    updateSelection(e) {
        if (!this.selection.active) return;

        const rect = this.pdfCanvas.getBoundingClientRect();
        this.selection.endX = e.clientX - rect.left;
        this.selection.endY = e.clientY - rect.top;
        
        this.updateSelectionRect();
    }

    endSelection(e) {
        if (!this.selection.active) return;

        this.selection.active = false;
        this.pdfCanvas.style.cursor = 'default';
        
        this.hitTest();
    }

    updateSelectionRect() {
        const x = Math.min(this.selection.startX, this.selection.endX);
        const y = Math.min(this.selection.startY, this.selection.endY);
        const width = Math.abs(this.selection.endX - this.selection.startX);
        const height = Math.abs(this.selection.endY - this.selection.startY);

        this.selectionLayer.innerHTML = '';
        
        if (width > 5 && height > 5) {
            const rect = document.createElement('div');
            rect.className = 'selection-rect';
            rect.style.left = x + 'px';
            rect.style.top = y + 'px';
            rect.style.width = width + 'px';
            rect.style.height = height + 'px';
            this.selectionLayer.appendChild(rect);
        }
    }

    hitTest() {
        this.selectedTexts = [];
        this.selectedChars = [];
        
        const selX1 = Math.min(this.selection.startX, this.selection.endX);
        const selY1 = Math.min(this.selection.startY, this.selection.endY);
        const selX2 = Math.max(this.selection.startX, this.selection.endX);
        const selY2 = Math.max(this.selection.startY, this.selection.endY);

        if (selX2 - selX1 < 5 || selY2 - selY1 < 5) {
            this.selectionLayer.innerHTML = '';
            return;
        }

        const texts = this.pageTexts[this.currentPage];
        const pageSize = this.parser.getPageSize(this.currentPage);
        const pageHeight = pageSize.height * this.scale;

        for (const text of texts) {
            if (text.chars) {
                for (const char of text.chars) {
                    const charX = char.x * this.scale;
                    const charY = pageHeight - char.y * this.scale;
                    const charWidth = char.width * this.scale;
                    const charHeight = char.height * this.scale;
                    
                    const charX1 = charX;
                    const charY1 = charY - charHeight;
                    const charX2 = charX + charWidth;
                    const charY2 = charY;

                    if (!(charX2 < selX1 || charX1 > selX2 || charY2 < selY1 || charY1 > selY2)) {
                        this.selectedChars.push({
                            char: char.char,
                            x: charX,
                            y: charY,
                            width: charWidth,
                            height: charHeight
                        });
                        if (!this.selectedTexts.includes(text.text)) {
                            this.selectedTexts.push(text.text);
                        }
                    }
                }
            } else {
                const textX = text.x * this.scale;
                const textY = pageHeight - text.y * this.scale;
                const fontSize = text.fontSize * this.scale;
                const charWidth = fontSize * 0.6;
                const textWidth = text.text.length * charWidth;
                
                const textX1 = textX;
                const textY1 = textY - fontSize;
                const textX2 = textX + textWidth;
                const textY2 = textY;

                if (!(textX2 < selX1 || textX1 > selX2 || textY2 < selY1 || textY1 > selY2)) {
                    this.selectedTexts.push(text.text);
                }
            }
        }

        this.highlightSelectedChars();
    }

    highlightSelectedChars() {
        const pageSize = this.parser.getPageSize(this.currentPage);
        const pageHeight = pageSize.height * this.scale;

        this.selectionLayer.innerHTML = '';

        if (this.selectedChars && this.selectedChars.length > 0) {
            for (const char of this.selectedChars) {
                const highlight = document.createElement('div');
                highlight.className = 'selection-rect';
                highlight.style.left = char.x + 'px';
                highlight.style.top = (char.y - char.height) + 'px';
                highlight.style.width = char.width + 'px';
                highlight.style.height = char.height + 'px';
                this.selectionLayer.appendChild(highlight);
            }
        } else {
            const texts = this.pageTexts[this.currentPage];
            for (const text of texts) {
                if (!this.selectedTexts.includes(text.text)) continue;

                const textX = text.x * this.scale;
                const textY = pageHeight - text.y * this.scale;
                const fontSize = text.fontSize * this.scale;
                const charWidth = fontSize * 0.6;
                const textWidth = text.text.length * charWidth;

                const highlight = document.createElement('div');
                highlight.className = 'selection-rect';
                highlight.style.left = textX + 'px';
                highlight.style.top = (textY - fontSize) + 'px';
                highlight.style.width = textWidth + 'px';
                highlight.style.height = fontSize + 'px';
                this.selectionLayer.appendChild(highlight);
            }
        }
    }

    clearSelection() {
        this.selection.active = false;
        this.selectedTexts = [];
        this.selectedChars = [];
        this.selectionLayer.innerHTML = '';
    }

    handleCopy(e) {
        if (this.selectedChars && this.selectedChars.length > 0) {
            e.preventDefault();
            const text = this.selectedChars.map(c => c.char).join('');
            e.clipboardData.setData('text/plain', text);
        } else if (this.selectedTexts.length > 0) {
            e.preventDefault();
            e.clipboardData.setData('text/plain', this.selectedTexts.join(' '));
        }
    }
}

const viewer = new PDFViewer();