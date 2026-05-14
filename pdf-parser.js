class PDFParser {
    constructor(data) {
        this.data = new Uint8Array(data);
        this.objects = {};
        this.xrefOffset = 0;
        this.pages = [];
        this.pageCount = 0;
    }

    readString(offset, length) {
        let str = '';
        for (let i = 0; i < length && offset + i < this.data.length; i++) {
            str += String.fromCharCode(this.data[offset + i]);
        }
        return str;
    }

    findString(str, start = 0) {
        for (let i = start; i < this.data.length - str.length; i++) {
            let found = true;
            for (let j = 0; j < str.length; j++) {
                if (this.data[i + j] !== str.charCodeAt(j)) {
                    found = false;
                    break;
                }
            }
            if (found) return i;
        }
        return -1;
    }

    parse() {
        if (this.readString(0, 5) !== '%PDF-') {
            throw new Error('不是有效的PDF文件');
        }

        this.xrefOffset = this.findXrefOffset();
        this.parseXref();
        this.findRoot();
        this.parsePages();
    }

    findXrefOffset() {
        const eofMarker = '%%EOF';
        let offset = this.data.length - 50;
        while (offset > 0) {
            const startxrefPos = this.findString('startxref', offset);
            if (startxrefPos === -1) break;
            
            const numStart = startxrefPos + 10;
            let numStr = '';
            for (let i = numStart; i < this.data.length; i++) {
                const c = this.data[i];
                if (c >= 48 && c <= 57) {
                    numStr += String.fromCharCode(c);
                } else if (numStr.length > 0) {
                    break;
                }
            }
            
            if (numStr) {
                return parseInt(numStr, 10);
            }
            offset = startxrefPos - 1;
        }
        throw new Error('找不到xref表位置');
    }

    parseXref() {
        let offset = this.xrefOffset;
        
        while (offset < this.data.length && (this.data[offset] === 10 || this.data[offset] === 13)) {
            offset++;
        }
        
        const headerStr = this.readString(offset, 50);
        const objMatch = headerStr.match(/^(\d+)\s+(\d+)\s+obj/);
        
        if (objMatch) {
            this.parseXrefStream(offset);
        } else if (headerStr.startsWith('xref')) {
            this.parseClassicXref(offset);
        } else {
            throw new Error('无效的xref表');
        }
    }

    parseClassicXref(offset) {
        offset += 4;
        
        while (offset < this.data.length) {
            while (offset < this.data.length && (this.data[offset] === 10 || this.data[offset] === 13)) {
                offset++;
            }
            
            let line = '';
            while (offset < this.data.length) {
                const c = this.data[offset];
                if (c === 10 || c === 13) break;
                line += String.fromCharCode(c);
                offset++;
            }
            
            line = line.trim();
            if (line === 'trailer') break;
            
            const parts = line.split(/\s+/);
            if (parts.length === 2) {
                const startObj = parseInt(parts[0], 10);
                const count = parseInt(parts[1], 10);
                
                for (let i = 0; i < count; i++) {
                    while (offset < this.data.length && (this.data[offset] === 10 || this.data[offset] === 13)) {
                        offset++;
                    }
                    
                    let entryLine = '';
                    while (offset < this.data.length) {
                        const c = this.data[offset];
                        if (c === 10 || c === 13) break;
                        entryLine += String.fromCharCode(c);
                        offset++;
                    }
                    
                    const entryParts = entryLine.trim().split(/\s+/);
                    if (entryParts.length === 3) {
                        const objOffset = parseInt(entryParts[0], 10);
                        const genNum = parseInt(entryParts[1], 10);
                        const type = entryParts[2];
                        
                        if (type === 'n') {
                            this.objects[startObj + i] = {
                                offset: objOffset,
                                generation: genNum
                            };
                        }
                    }
                }
            }
        }
    }

    parseXrefStream(offset) {
        const obj = this.parseObjectAt(offset);
        if (!obj || !obj.stream) return;

        const sizeMatch = obj.content.match(/\/Size\s+(\d+)/);
        const indexMatch = obj.content.match(/\/Index\s*\[([\d\s]+)\]/);
        const wMatch = obj.content.match(/\/W\s*\[([\d\s]+)\]/);
        
        if (!sizeMatch || !wMatch) return;

        const size = parseInt(sizeMatch[1], 10);
        const wParts = wMatch[1].trim().split(/\s+/).map(Number);
        
        let sections = [];
        if (indexMatch) {
            const indexParts = indexMatch[1].trim().split(/\s+/).map(Number);
            for (let i = 0; i < indexParts.length; i += 2) {
                sections.push({
                    start: indexParts[i],
                    count: indexParts[i + 1]
                });
            }
        } else {
            sections.push({ start: 0, count: size });
        }

        const entrySize = wParts[0] + wParts[1] + wParts[2];
        let streamOffset = 0;

        for (const section of sections) {
            for (let i = 0; i < section.count; i++) {
                const objNum = section.start + i;
                
                let type = 0;
                for (let j = 0; j < wParts[0]; j++) {
                    type = (type << 8) | obj.stream[streamOffset + j];
                }
                streamOffset += wParts[0];
                
                let field1 = 0;
                for (let j = 0; j < wParts[1]; j++) {
                    field1 = (field1 << 8) | obj.stream[streamOffset + j];
                }
                streamOffset += wParts[1];
                
                let field2 = 0;
                for (let j = 0; j < wParts[2]; j++) {
                    field2 = (field2 << 8) | obj.stream[streamOffset + j];
                }
                streamOffset += wParts[2];
                
                if (type === 1) {
                    this.objects[objNum] = {
                        offset: field1,
                        generation: field2
                    };
                } else if (type === 2) {
                    this.objects[objNum] = {
                        offset: objNum,
                        generation: 0,
                        isCompressed: true,
                        streamObj: field1,
                        streamIndex: field2
                    };
                }
            }
        }
    }

    parseObjectAt(offset) {
        while (offset < this.data.length && (this.data[offset] === 10 || this.data[offset] === 13)) {
            offset++;
        }

        const headerMatch = this.readString(offset, 50).match(/^(\d+)\s+(\d+)\s+obj/);
        if (!headerMatch) return null;
        
        offset += headerMatch[0].length;
        
        let content = '';
        let depth = 0;
        let inStream = false;
        let streamStart = 0;
        let foundEndstream = false;
        
        while (offset < this.data.length) {
            const c = this.data[offset];
            
            if (!inStream) {
                if (c === 60) {
                    if (this.data[offset + 1] === 60) {
                        depth++;
                        offset++;
                    }
                } else if (c === 62) {
                    if (this.data[offset + 1] === 62) {
                        depth--;
                        offset++;
                        if (depth === 0) {
                            content += '>>';
                            offset++;
                            
                            while (offset < this.data.length && (this.data[offset] === 10 || this.data[offset] === 13 || this.data[offset] === 32)) {
                                offset++;
                            }
                            
                            const streamCheck = this.readString(offset, 20);
                            if (streamCheck.trim().startsWith('stream')) {
                                inStream = true;
                                streamStart = offset + streamCheck.indexOf('stream') + 6;
                                while (streamStart < this.data.length && (this.data[streamStart] === 10 || this.data[streamStart] === 13)) {
                                    streamStart++;
                                }
                                break;
                            }
                            break;
                        }
                    }
                }
                
                const streamMatch = this.readString(offset, 20).match(/^stream\s*$/m);
                if (streamMatch) {
                    inStream = true;
                    streamStart = offset + streamMatch[0].length;
                    while (this.data[streamStart] === 10 || this.data[streamStart] === 13) {
                        streamStart++;
                    }
                    break;
                }
            }
            
            content += String.fromCharCode(c);
            offset++;
        }

        const result = {
            objNum: parseInt(headerMatch[1], 10),
            content: content.trim()
        };

        if (inStream) {
            const lengthMatch = result.content.match(/\/Length\s+(\d+)/);
            let streamLength = 0;
            if (lengthMatch) {
                streamLength = parseInt(lengthMatch[1], 10);
            } else {
                let endstreamPos = streamStart;
                while (endstreamPos < this.data.length) {
                    const checkStr = this.readString(endstreamPos, 10);
                    if (checkStr.startsWith('endstream')) {
                        streamLength = endstreamPos - streamStart;
                        break;
                    }
                    endstreamPos++;
                }
            }
            
            result.stream = this.data.slice(streamStart, streamStart + streamLength);
        }

        return result;
    }

    findRoot() {
        let trailerPos = this.findString('trailer', this.xrefOffset);
        
        if (trailerPos === -1) {
            let offset = this.xrefOffset;
            while (offset < this.data.length && (this.data[offset] === 10 || this.data[offset] === 13)) {
                offset++;
            }
            const headerStr = this.readString(offset, 50);
            const objMatch = headerStr.match(/^(\d+)\s+(\d+)\s+obj/);
            if (objMatch) {
                const obj = this.parseObjectAt(offset);
                if (obj) {
                    const rootMatch = obj.content.match(/\/Root\s+(\d+)\s+(\d+)\s+R/);
                    if (rootMatch) {
                        this.rootRef = {
                            objNum: parseInt(rootMatch[1], 10),
                            genNum: parseInt(rootMatch[2], 10)
                        };
                        return;
                    }
                }
            }
            throw new Error('找不到Root');
        }

        const rootPos = this.findString('/Root', trailerPos);
        if (rootPos === -1) throw new Error('找不到Root');

        const refMatch = this.readString(rootPos, 50).match(/\/Root\s+(\d+)\s+(\d+)\s+R/);
        if (!refMatch) throw new Error('无效的Root引用');

        this.rootRef = {
            objNum: parseInt(refMatch[1], 10),
            genNum: parseInt(refMatch[2], 10)
        };
    }

    parseObject(objNum) {
        const objInfo = this.objects[objNum];
        if (!objInfo) return null;

        return this.parseObjectAt(objInfo.offset);
    }

    parsePages() {
        const catalog = this.parseObject(this.rootRef.objNum);
        if (!catalog) throw new Error('无法解析Catalog');

        const pagesMatch = catalog.content.match(/\/Pages\s+(\d+)\s+(\d+)\s+R/);
        if (!pagesMatch) throw new Error('找不到Pages引用');

        const pagesObj = this.parseObject(parseInt(pagesMatch[1], 10));
        if (!pagesObj) throw new Error('无法解析Pages对象');

        this.parsePageTree(pagesObj);
    }

    parsePageTree(pagesObj) {
        const kidsMatch = pagesObj.content.match(/\/Kids\s*\[(.*?)\]/s);
        if (!kidsMatch) return;

        const kidsStr = kidsMatch[1];
        const refRegex = /(\d+)\s+(\d+)\s+R/g;
        let match;

        while ((match = refRegex.exec(kidsStr)) !== null) {
            const kidObj = this.parseObject(parseInt(match[1], 10));
            if (kidObj) {
                if (kidObj.content.includes('/Type/Page') || kidObj.content.includes('/Type /Page')) {
                    this.pages.push(kidObj);
                } else {
                    this.parsePageTree(kidObj);
                }
            }
        }

        this.pageCount = this.pages.length;
    }

    getPageContent(pageObj) {
        const contentsMatch = pageObj.content.match(/\/Contents\s+(\d+)\s+(\d+)\s+R/);
        if (!contentsMatch) return '';

        const contentObj = this.parseObject(parseInt(contentsMatch[1], 10));
        if (!contentObj || !contentObj.stream) return '';

        let text = '';
        for (let i = 0; i < contentObj.stream.length; i++) {
            text += String.fromCharCode(contentObj.stream[i]);
        }
        return text;
    }

    extractTextOperators(content) {
        const textBlocks = [];
        let inTextBlock = false;
        let textContent = '';
        let start = 0;

        for (let i = 0; i < content.length - 1; i++) {
            if (content[i] === 'B' && content[i + 1] === 'T') {
                inTextBlock = true;
                start = i + 2;
            } else if (content[i] === 'E' && content[i + 1] === 'T') {
                if (inTextBlock) {
                    textBlocks.push(content.substring(start, i).trim());
                }
                inTextBlock = false;
            }
        }

        return textBlocks;
    }

    parseTextBlock(block) {
        const texts = [];
        const lines = block.split('\n');
        
        let tm = [1, 0, 0, 1, 0, 0];
        let tlm = [1, 0, 0, 1, 0, 0];
        let fontSize = 12;
        let charSpacing = 0;
        let wordSpacing = 0;
        let horizontalScaling = 1;
        let leading = 0;
        let rise = 0;

        for (let line of lines) {
            line = line.trim();
            
            const tdMatch = line.match(/^([\d.-]+)\s+([\d.-]+)\s+Td$/);
            if (tdMatch) {
                const tx = parseFloat(tdMatch[1]);
                const ty = parseFloat(tdMatch[2]);
                tlm = [1, 0, 0, 1, tlm[4] + tx, tlm[5] + ty];
                tm = [...tlm];
                continue;
            }

            const tdPosMatch = line.match(/^([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+Tm$/);
            if (tdPosMatch) {
                tm = [
                    parseFloat(tdPosMatch[1]),
                    parseFloat(tdPosMatch[2]),
                    parseFloat(tdPosMatch[3]),
                    parseFloat(tdPosMatch[4]),
                    parseFloat(tdPosMatch[5]),
                    parseFloat(tdPosMatch[6])
                ];
                tlm = [...tm];
                continue;
            }

            const tfMatch = line.match(/^\/\w+\s+([\d.]+)\s+Tf$/);
            if (tfMatch) {
                fontSize = parseFloat(tfMatch[1]);
                continue;
            }

            const tcMatch = line.match(/^([\d.-]+)\s+Tc$/);
            if (tcMatch) {
                charSpacing = parseFloat(tcMatch[1]);
                continue;
            }

            const twMatch = line.match(/^([\d.-]+)\s+Tw$/);
            if (twMatch) {
                wordSpacing = parseFloat(twMatch[1]);
                continue;
            }

            const tzMatch = line.match(/^([\d.-]+)\s+Tz$/);
            if (tzMatch) {
                horizontalScaling = parseFloat(tzMatch[1]) / 100;
                continue;
            }

            const tlMatch = line.match(/^([\d.-]+)\s+TL$/);
            if (tlMatch) {
                leading = parseFloat(tlMatch[1]);
                continue;
            }

            const tjMatch = line.match(/^\[(.*?)\]\s*TJ$/);
            if (tjMatch) {
                const content = tjMatch[1];
                this.parseTJContent(content, tm, fontSize, charSpacing, wordSpacing, horizontalScaling, texts);
                continue;
            }

            const tMatch = line.match(/^\((.*?)\)\s*Tj$/);
            if (tMatch) {
                let text = tMatch[1].replace(/\\./g, ' ');
                if (text.trim()) {
                    this.addTextWithPositions(text, tm, fontSize, charSpacing, wordSpacing, horizontalScaling, texts);
                }
            }
        }

        return texts;
    }

    parseTJContent(content, tm, fontSize, charSpacing, wordSpacing, horizontalScaling, texts) {
        const parts = content.match(/\([^)]*\)|-?\d+(\.\d+)?/g) || [];
        let tx = 0;
        
        for (const part of parts) {
            if (part.startsWith('(')) {
                const text = part.slice(1, -1).replace(/\\./g, ' ');
                if (text.trim()) {
                    const adjustedTm = [...tm];
                    adjustedTm[4] += tx * 0.001 * fontSize * horizontalScaling;
                    this.addTextWithPositions(text, adjustedTm, fontSize, charSpacing, wordSpacing, horizontalScaling, texts);
                    
                    for (const char of text) {
                        const width = fontSize * 0.5;
                        tx += width * 1000 / fontSize;
                        if (char === ' ') tx += wordSpacing * 1000 / fontSize;
                        else tx += charSpacing * 1000 / fontSize;
                    }
                }
            } else {
                tx -= parseFloat(part);
            }
        }
    }

    addTextWithPositions(text, tm, fontSize, charSpacing, wordSpacing, horizontalScaling, texts) {
        const charWidths = [];
        let currentX = tm[4];
        
        for (let i = 0; i < text.length; i++) {
            const char = text[i];
            const charWidth = fontSize * 0.5 * horizontalScaling;
            
            charWidths.push({
                char: char,
                x: currentX,
                y: tm[5],
                width: charWidth,
                height: fontSize
            });
            
            currentX += charWidth + charSpacing;
            if (char === ' ') currentX += wordSpacing;
        }

        texts.push({
            x: tm[4],
            y: tm[5],
            text: text,
            fontSize: fontSize,
            tm: [...tm],
            chars: charWidths,
            totalWidth: currentX - tm[4]
        });
    }

    getPageTexts(pageIndex) {
        if (pageIndex < 0 || pageIndex >= this.pages.length) return [];

        const page = this.pages[pageIndex];
        const content = this.getPageContent(page);
        const textBlocks = this.extractTextOperators(content);
        
        let allTexts = [];
        for (const block of textBlocks) {
            const texts = this.parseTextBlock(block);
            allTexts = allTexts.concat(texts);
        }

        return allTexts;
    }

    getPageSize(pageIndex) {
        if (pageIndex < 0 || pageIndex >= this.pages.length) {
            return { width: 612, height: 792 };
        }

        const page = this.pages[pageIndex];
        const mediaBoxMatch = page.content.match(/\/MediaBox\s*\[([\d.\s-]+)\]/);
        
        if (mediaBoxMatch) {
            const parts = mediaBoxMatch[1].trim().split(/\s+/).map(parseFloat);
            return {
                width: parts[2] - parts[0],
                height: parts[3] - parts[1]
            };
        }

        return { width: 612, height: 792 };
    }
}