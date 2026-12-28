// Overlay.tsx - Handles overlay components and UI

import { FC, useEffect, useState, useRef, useCallback, useMemo } from "react";
import { TranslatedRegion } from "./TextTranslator";
import { logger } from "./Logger";
import { buildTranslatedFontFamily, ensureFontLoaded, resolveFontStyleCSS } from "./fonts";
import type { FontStyleOption } from "./fonts";
import { CompositionRequest, UIComposition } from "./uiComposition";

export type HorizontalTextAlignment = 'left' | 'right' | 'center' | 'justify';

export interface OverlaySnapshot {
    visible: boolean;
    imageData: string;
    regions: TranslatedRegion[];
    loading: boolean;
    processingStep: string;
    processingDetail: string;
    processingIsError: boolean;
    translationsVisible: boolean;
    fontScale: number;
    allowLabelGrowth: boolean;
    adaptiveOverlayColors: boolean;
    overlayOpacity: number;
    translatedTextAlignment: HorizontalTextAlignment;
    translatedTextFontFamily: string;
    translatedTextFontStyle: FontStyleOption;
}

export type OverlayStateListener = (snapshot: OverlaySnapshot) => void;

// Enhanced ImageState to handle translated text regions
export class ImageState {
    private visible = false;
    private imageData = "";
    private translatedRegions: TranslatedRegion[] = [];
    private loading = false;
    private processingStep = "";
    private processingDetail = "";
    private processingIsError = false;
    private translationsVisible = true;
    private fontScale = 1.0;
    private allowLabelGrowth = false;
    private adaptiveOverlayColors = true;
    private overlayOpacity = 0.95;
    private translatedTextAlignment: HorizontalTextAlignment = 'center';
    private translatedTextFontFamily = "";
    private translatedTextFontStyle: FontStyleOption = 'normal';
    private onStateChangedListeners: OverlayStateListener[] = [];

    getSnapshot(): OverlaySnapshot {
        return {
            visible: this.visible,
            imageData: this.imageData,
            regions: this.translatedRegions,
            loading: this.loading,
            processingStep: this.processingStep,
            processingDetail: this.processingDetail,
            processingIsError: this.processingIsError,
            translationsVisible: this.translationsVisible,
            fontScale: this.fontScale,
            allowLabelGrowth: this.allowLabelGrowth,
            adaptiveOverlayColors: this.adaptiveOverlayColors,
            overlayOpacity: this.overlayOpacity,
            translatedTextAlignment: this.translatedTextAlignment,
            translatedTextFontFamily: this.translatedTextFontFamily,
            translatedTextFontStyle: this.translatedTextFontStyle,
        };
    }

    onStateChanged(callback: OverlayStateListener): void {
        this.onStateChangedListeners.push(callback);
    }

    offStateChanged(callback: OverlayStateListener): void {
        const index = this.onStateChangedListeners.indexOf(callback);
        if (index !== -1) {
            this.onStateChangedListeners.splice(index, 1);
        }
    }

    // Show the overlay with loading indicator immediately
    startLoading(step: string = "Capturing"): void {
        this.visible = true;
        this.loading = true;
        this.processingStep = step;
        this.processingDetail = "";
        this.processingIsError = false;
        this.translationsVisible = true;

        // Show loading indicator immediately - no stealth mode
        // This ensures the overlay has visible content which properly maintains UI composition
        this.notifyListeners();
    }

    // Toggle translation visibility
    toggleTranslationsVisibility(): void {
        this.translationsVisible = !this.translationsVisible;
        logger.debug('ImageState', `Translations visibility toggled to: ${this.translationsVisible}`);
        this.notifyListeners();
    }

    // Getter for translation visibility state
    areTranslationsVisible(): boolean {
        return this.translationsVisible;
    }

    setFontScale(scale: number): void {
        this.fontScale = scale;
        this.notifyListeners();
    }

    getFontScale(): number {
        return this.fontScale;
    }

    setAllowLabelGrowth(allow: boolean): void {
        this.allowLabelGrowth = allow;
        this.notifyListeners();
    }

    getAllowLabelGrowth(): boolean {
        return this.allowLabelGrowth;
    }

    setAdaptiveOverlayColors(adaptive: boolean): void {
        this.adaptiveOverlayColors = adaptive;
        this.notifyListeners();
    }

    setOverlayOpacity(opacity: number): void {
        this.overlayOpacity = Math.max(0.5, Math.min(1.0, opacity));
        this.notifyListeners();
    }

    setTranslatedTextAlignment(alignment: HorizontalTextAlignment): void {
        this.translatedTextAlignment = alignment;
        this.notifyListeners();
    }

    getTranslatedTextAlignment(): HorizontalTextAlignment {
        return this.translatedTextAlignment;
    }

    setTranslatedTextFontFamily(fontFamily: string): void {
        this.translatedTextFontFamily = fontFamily;
        this.notifyListeners();
    }

    getTranslatedTextFontFamily(): string {
        return this.translatedTextFontFamily;
    }

    setTranslatedTextFontStyle(style: FontStyleOption): void {
        this.translatedTextFontStyle = style;
        this.notifyListeners();
    }

    getTranslatedTextFontStyle(): FontStyleOption {
        return this.translatedTextFontStyle;
    }

    // Update the current processing step
    updateProcessingStep(step: string, isError: boolean = false, detail: string = ""): void {
        this.processingStep = step;
        this.processingDetail = detail;
        this.processingIsError = isError;
        // Update the loading state and keep the current image displayed
        this.loading = true;
        // Force immediate update
        this.notifyListeners();
    }

    showImage(imageData: string): void {
        this.imageData = imageData;
        this.translatedRegions = [];
        this.visible = true;
        this.translationsVisible = true;
        this.loading = this.processingStep !== "";

        logger.debug('ImageState', `Showing new image, length: ${imageData.length}, loading: ${this.loading}, step: ${this.processingStep}`);
        this.notifyListeners();
    }

    showTranslatedImage(imageData: string, regions: TranslatedRegion[]): void {
        this.imageData = imageData;
        this.translatedRegions = regions;
        this.visible = true;
        this.translationsVisible = true;
        this.loading = false;
        this.processingStep = "";
        this.processingDetail = "";
        this.processingIsError = false;

        logger.info('ImageState', `Showing translated image with ${regions.length} text regions`);
        this.notifyListeners();
    }

    hideImage(): void {
        this.visible = false;
        this.loading = false;
        this.processingStep = "";
        this.processingDetail = "";
        this.processingIsError = false;
        this.translationsVisible = true;
        this.imageData = "";
        this.translatedRegions = [];

        logger.debug('ImageState', 'Hiding image and clearing all state');
        this.notifyListeners();
    }

    private notifyListeners(): void {
        const snapshot = this.getSnapshot();
        for (const callback of this.onStateChangedListeners) {
            callback(snapshot);
        }
    }

    isVisible(): boolean {
        return this.visible;
    }

    isLoading(): boolean {
        return this.loading;
    }

    getCurrentStep(): string {
        return this.processingStep;
    }
}

// Redistribute text evenly across maxLines via binary search for minimum line width.
// CJK (no spaces): splits by character count.
function redistributeText(flat: string, maxLines: number): string {
    if (maxLines <= 1 || flat.length === 0) return flat;

    const hasSpaces = flat.includes(' ');

    if (hasSpaces) {
        const words = flat.split(/\s+/);
        if (words.length <= maxLines) return words.join('\n');

        // Binary search: find minimum max-line-width that fits in maxLines
        const longestWord = Math.max(...words.map(w => w.length));
        let lo = longestWord;
        let hi = flat.length;

        const canFit = (maxWidth: number): boolean => {
            let lines = 1;
            let lineLen = 0;
            for (const word of words) {
                if (lineLen === 0) {
                    lineLen = word.length;
                } else if (lineLen + 1 + word.length <= maxWidth) {
                    lineLen += 1 + word.length;
                } else {
                    lines++;
                    lineLen = word.length;
                    if (lines > maxLines) return false;
                }
            }
            return lines <= maxLines;
        };

        while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (canFit(mid)) {
                hi = mid;
            } else {
                lo = mid + 1;
            }
        }

        const optimalWidth = lo;
        const lines: string[] = [];
        let currentLine = '';
        for (const word of words) {
            if (currentLine.length === 0) {
                currentLine = word;
            } else if (currentLine.length + 1 + word.length <= optimalWidth) {
                currentLine += ' ' + word;
            } else {
                lines.push(currentLine);
                currentLine = word;
            }
        }
        if (currentLine) lines.push(currentLine);

        return lines.join('\n');
    } else {
        const charsPerLine = Math.ceil(flat.length / maxLines);
        const lines: string[] = [];
        for (let i = 0; i < flat.length; i += charsPerLine) {
            lines.push(flat.slice(i, i + charsPerLine));
        }
        return lines.join('\n');
    }
}

// Single shared canvas context for fast, zero-reflow text measurement
let _measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
    if (_measureCtx) return _measureCtx;
    try {
        const canvas = document.createElement('canvas');
        _measureCtx = canvas.getContext('2d');
    } catch {
        _measureCtx = null;
    }
    return _measureCtx;
}

function relativeLuminance(r: number, g: number, b: number): number {
    const toLin = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastRatio(rgbA: [number, number, number], rgbB: [number, number, number]): number {
    const l1 = relativeLuminance(rgbA[0], rgbA[1], rgbA[2]);
    const l2 = relativeLuminance(rgbB[0], rgbB[1], rgbB[2]);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function parseHexRgb(hex?: string): [number, number, number] | null {
    if (!hex || hex.length !== 7 || hex[0] !== '#') return null;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
}

function resolveRegionColors(
    region: TranslatedRegion,
    adaptive: boolean,
    opacity: number
): { backgroundColor: string; color: string; edgeShadow: string } {
    const clampedOpacity = Math.max(0.5, Math.min(1.0, opacity));
    if (adaptive && region.bgColor && region.bgColor.length === 3) {
        const [br, bg, bb] = region.bgColor;
        const bgRgb: [number, number, number] = [br, bg, bb];
        const backgroundColor = `rgba(${br}, ${bg}, ${bb}, ${clampedOpacity})`;
        const edgeShadow = `0 0 2px rgba(${br}, ${bg}, ${bb}, ${Math.min(1, clampedOpacity * 0.85)})`;

        const fgRgb = parseHexRgb(region.textColor);
        if (fgRgb && contrastRatio(fgRgb, bgRgb) >= 4.5) {
            return { backgroundColor, color: region.textColor!, edgeShadow };
        }

        const whiteContrast = contrastRatio([255, 255, 255], bgRgb);
        const darkContrast = contrastRatio([17, 17, 17], bgRgb);
        return {
            backgroundColor,
            color: whiteContrast >= darkContrast ? "#FFFFFF" : "#111111",
            edgeShadow,
        };
    }

    return {
        backgroundColor: `rgba(0, 0, 0, ${clampedOpacity})`,
        color: "#FFFFFF",
        edgeShadow: "none",
    };
}

function countWrappedLines(
    text: string,
    maxWidth: number,
    fontSize: number,
    fontFamily: string,
    fontWeight: string,
    fontStyle: string
): number {
    const ctx = getMeasureCtx();
    const explicitLines = text.split('\n');
    if (!ctx || maxWidth <= 0) {
        const charsPerLine = Math.max(1, Math.floor(maxWidth / Math.max(1, fontSize * 0.58)));
        return explicitLines.reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
    }

    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
    let totalLines = 0;

    for (const rawLine of explicitLines) {
        if (!rawLine) {
            totalLines += 1;
            continue;
        }
        const words = rawLine.split(/\s+/).filter(Boolean);
        if (words.length <= 1) {
            const w = ctx.measureText(rawLine).width;
            totalLines += Math.max(1, Math.ceil(w / maxWidth));
            continue;
        }
        let lines = 1;
        let current = words[0];
        for (let i = 1; i < words.length; i++) {
            const candidate = current + ' ' + words[i];
            if (ctx.measureText(candidate).width <= maxWidth) {
                current = candidate;
            } else {
                const wordW = ctx.measureText(words[i]).width;
                lines += Math.max(1, Math.ceil(wordW / maxWidth));
                current = words[i];
            }
        }
        totalLines += lines;
    }

    return totalLines;
}

function measureSingleLineWidth(
    text: string,
    fontSize: number,
    fontFamily: string,
    fontWeight: string,
    fontStyle: string
): number {
    const ctx = getMeasureCtx();
    const lines = text.split('\n');
    if (!ctx) {
        const maxLen = Math.max(...lines.map(l => l.length), 1);
        return maxLen * fontSize * 0.58;
    }
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
    let maxW = 0;
    for (const line of lines) {
        maxW = Math.max(maxW, ctx.measureText(line).width);
    }
    return maxW;
}

function getTargetFontSize(
    region: TranslatedRegion,
    heightFactor: number,
    generalFactor: number,
    fontScale: number
): { minFont: number; targetFont: number; scaledLineH: number } {
    const minFont = Math.max(11, Math.round(12 * generalFactor));
    const maxFont = Math.max(48, Math.round(96 * generalFactor));
    const rawLineH = region.originalLineHeight ?? (region.rect.bottom - region.rect.top);
    const scaledLineH = rawLineH * heightFactor;
    // Small lines need a slightly higher fill ratio (~86%) so they don't shrink smaller than the game text
    const fillRatio = rawLineH < 28 ? 0.86 : 0.76;
    const targetFont = Math.max(minFont, Math.min(maxFont, scaledLineH * fillRatio * fontScale));
    return { minFont, targetFont, scaledLineH };
}

function calculateAdaptiveFontSize(
    region: TranslatedRegion,
    availableWidth: number,
    availableHeight: number,
    heightFactor: number,
    generalFactor: number,
    fontScale: number,
    fontFamily: string,
    fontStyleOpt: FontStyleOption
): { fontSize: number; targetFont: number; scaledLineH: number } {
    const text = region.translatedText || region.text;
    const { minFont, targetFont, scaledLineH } = getTargetFontSize(region, heightFactor, generalFactor, fontScale);
    if (!text || availableWidth <= 0 || availableHeight <= 0) {
        return { fontSize: Math.max(8, Math.round(10 * generalFactor)), targetFont, scaledLineH };
    }

    const { fontWeight, fontStyle } = resolveFontStyleCSS(fontStyleOpt);
    const lineHeightRatio = 1.12;
    const effectiveHeight = Math.max(availableHeight, minFont * lineHeightRatio);

    const fits = (size: number): boolean => {
        const lines = countWrappedLines(text, availableWidth, size, fontFamily, fontWeight, fontStyle);
        return lines * size * lineHeightRatio <= effectiveHeight + size * 0.15;
    };

    if (fits(targetFont)) {
        return { fontSize: targetFont, targetFont, scaledLineH };
    }

    let lo = minFont;
    let hi = targetFont;
    for (let iter = 0; iter < 8; iter++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    return { fontSize: Math.max(minFont, lo), targetFont, scaledLineH };
}

function allocateHorizontalExpansion(
    origLeft: number,
    origWidth: number,
    neededExtra: number,
    maxExpandLeft: number,
    maxExpandRight: number,
    alignment: HorizontalTextAlignment
): { left: number; width: number } {
    if (neededExtra <= 0) {
        return { left: origLeft, width: origWidth };
    }

    let addLeft = 0;
    let addRight = 0;

    if (alignment === 'left' || alignment === 'justify') {
        addRight = Math.min(neededExtra, maxExpandRight);
        addLeft = Math.min(neededExtra - addRight, maxExpandLeft);
    } else if (alignment === 'right') {
        addLeft = Math.min(neededExtra, maxExpandLeft);
        addRight = Math.min(neededExtra - addLeft, maxExpandRight);
    } else {
        // Center: expand symmetrically first, then spill into whichever side has free space
        // while always keeping the original OCR box 100% covered.
        const half = neededExtra / 2;
        addLeft = Math.min(half, maxExpandLeft);
        addRight = Math.min(half, maxExpandRight);
        let rem = neededExtra - addLeft - addRight;
        if (rem > 0 && maxExpandRight > addRight) {
            const extra = Math.min(rem, maxExpandRight - addRight);
            addRight += extra;
            rem -= extra;
        }
        if (rem > 0 && maxExpandLeft > addLeft) {
            const extra = Math.min(rem, maxExpandLeft - addLeft);
            addLeft += extra;
        }
    }

    return {
        left: Math.round(origLeft - addLeft),
        width: Math.round(origWidth + addLeft + addRight),
    };
}

// Overlay component to display translated text
export const TranslatedTextOverlay: FC<{
    visible: boolean,
    imageData: string,
    regions: TranslatedRegion[],
    loading: boolean,
    processingStep: string,
    processingDetail: string,
    processingIsError: boolean,
    translationsVisible: boolean,
    fontScale: number,
    allowLabelGrowth: boolean,
    adaptiveOverlayColors: boolean,
    overlayOpacity: number,
    translatedTextAlignment: HorizontalTextAlignment,
    translatedTextFontFamily: string,
    translatedTextFontStyle: FontStyleOption
}> = ({ visible, imageData, regions, loading, processingStep, processingDetail, processingIsError, translationsVisible, fontScale, allowLabelGrowth, adaptiveOverlayColors, overlayOpacity, translatedTextAlignment, translatedTextFontFamily, translatedTextFontStyle }) => {
    // Composition layer is handled by CompositionRequest below -- only mounted when visible

    // Ref to the screenshot image element
    const imgRef = useRef<HTMLImageElement>(null);

    // State to track actual rendered image dimensions
    const [imageDimensions, setImageDimensions] = useState({ width: 0, height: 0 });

    // State to track the natural (original) image dimensions from the screenshot
    const [naturalDimensions, setNaturalDimensions] = useState({ width: 1280, height: 800 });

    // Load font as a side-effect (network request / DOM injection)
    useEffect(() => {
        ensureFontLoaded(translatedTextFontFamily);
    }, [translatedTextFontFamily]);

    // Pure computation — no side-effects
    const translatedOverlayFontFamily = useMemo(
        () => {
            const resolved = buildTranslatedFontFamily(translatedTextFontFamily);
            logger.debug('Overlay', `Font resolved: "${translatedTextFontFamily}" → "${resolved}"`);
            return resolved;
        },
        [translatedTextFontFamily]
    );

    const formattedImageData = imageData && imageData.startsWith('data:')
        ? imageData
        : imageData ? `data:image/png;base64,${imageData}` : "";

    // Update image dimensions when the image loads or window resizes
    const updateImageDimensions = useCallback(() => {
        if (imgRef.current) {
            const rect = imgRef.current.getBoundingClientRect();
            setImageDimensions(prev => {
                if (prev.width === rect.width && prev.height === rect.height) return prev;
                logger.debug('Overlay', `Rendered image dimensions: ${rect.width}x${rect.height}`);
                return { width: rect.width, height: rect.height };
            });

            const natWidth = imgRef.current.naturalWidth;
            const natHeight = imgRef.current.naturalHeight;
            if (natWidth > 0 && natHeight > 0) {
                setNaturalDimensions(prev => {
                    if (prev.width === natWidth && prev.height === natHeight) return prev;
                    logger.debug('Overlay', `Natural image dimensions: ${natWidth}x${natHeight}`);
                    return { width: natWidth, height: natHeight };
                });
            }
        }
    }, []);

    // Listen for window resize and img ResizeObserver (handles handheld <-> Dock transitions)
    useEffect(() => {
        window.addEventListener('resize', updateImageDimensions);
        let ro: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined' && imgRef.current) {
            ro = new ResizeObserver(updateImageDimensions);
            ro.observe(imgRef.current);
        }
        return () => {
            window.removeEventListener('resize', updateImageDimensions);
            ro?.disconnect();
        };
    }, [updateImageDimensions, imageData]);

    // Function to calculate the scaling factor based on actual rendered image size
    function getScalingFactor() {
        // Use natural image dimensions as base (the actual screenshot resolution)
        // OCR coordinates are based on these dimensions
        const baseWidth = naturalDimensions.width;
        const baseHeight = naturalDimensions.height;

        // Use actual rendered image dimensions if available
        let renderedWidth = imageDimensions.width;
        let renderedHeight = imageDimensions.height;

        // Fallback: try to get dimensions from the img element directly
        if ((renderedWidth === 0 || renderedHeight === 0) && imgRef.current) {
            const rect = imgRef.current.getBoundingClientRect();
            renderedWidth = rect.width;
            renderedHeight = rect.height;
        }

        // Final fallback: use viewport dimensions if image not yet loaded
        if (renderedWidth === 0 || renderedHeight === 0) {
            // Calculate based on viewport while maintaining aspect ratio
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;
            const aspectRatio = baseWidth / baseHeight;

            if (viewportWidth / viewportHeight > aspectRatio) {
                // Viewport is wider - height is the constraint
                renderedHeight = viewportHeight;
                renderedWidth = viewportHeight * aspectRatio;
            } else {
                // Viewport is taller - width is the constraint
                renderedWidth = viewportWidth;
                renderedHeight = viewportWidth / aspectRatio;
            }
        }

        return {
            widthFactor: renderedWidth / baseWidth,
            heightFactor: renderedHeight / baseHeight,
            generalFactor: ((renderedWidth / baseWidth) + (renderedHeight / baseHeight)) / 2
        };
    }

    return (
        <>
        {visible && <CompositionRequest level={UIComposition.Notification} />}
        <div id='translation-overlay'
             style={{
                 height: "100vh",
                 width: "100vw",
                 display: "flex",
                 justifyContent: "center",
                 alignItems: "center",
                 zIndex: 7002,
                 position: "fixed",
                 top: 0,
                 left: 0,
                 backgroundColor: "transparent",
                 opacity: visible ? 1 : 0,
                 pointerEvents: visible ? "auto" : "none",
             }}>

            {/* Screenshot with Translations */}
            {imageData && (
                <div style={{
                    position: "relative",
                    maxHeight: "100vh",
                    maxWidth: "100vw",
                }}>
                    {/* Base screenshot image */}
                    <img
                        ref={imgRef}
                        src={formattedImageData}
                        onLoad={updateImageDimensions}
                        style={{
                            maxHeight: "calc(100vh - 2px)",
                            maxWidth: "calc(100vw - 2px)",
                            objectFit: "contain",
                            backgroundColor: "rgba(0, 0, 0, 0.15)",
                            border: translationsVisible ? "1px solid #f44336" : "1px solid #ffc107",
                        }}
                        alt="Screenshot"
                    />

                    {/* Overlay translated text boxes with adaptive font sizing & resolution scaling */}
                    {translationsVisible && (() => {
                        const { widthFactor, heightFactor, generalFactor } = getScalingFactor();
                        const pad = Math.max(2, Math.round(4 * generalFactor));
                        const gap = Math.max(1, Math.round(2 * generalFactor));
                        const innerPadY = Math.max(1, Math.round(2 * generalFactor));
                        const innerPadX = Math.max(2, Math.round(4 * generalFactor));
                        const imgWidth = imageDimensions.width || window.innerWidth;

                        const scaled = regions.map(region => ({
                            left: Math.round(region.rect.left * widthFactor - pad),
                            top: Math.round(region.rect.top * heightFactor - pad),
                            width: Math.round((region.rect.right - region.rect.left) * widthFactor + pad * 2),
                            height: Math.round((region.rect.bottom - region.rect.top) * heightFactor + pad * 2),
                        }));

                        const expansionLimits = scaled.map((rect, i) => {
                            let maxRight = imgWidth;
                            let minLeft = 0;
                            const rectBottom = rect.top + rect.height;

                            for (let j = 0; j < scaled.length; j++) {
                                if (i === j) continue;
                                const other = scaled[j];

                                if (rect.top < other.top + other.height && rectBottom > other.top) {
                                    if (other.left > rect.left) {
                                        maxRight = Math.min(maxRight, other.left - gap);
                                    }
                                    if (other.left < rect.left) {
                                        minLeft = Math.max(minLeft, other.left + other.width + gap);
                                    }
                                }
                            }

                            const maxExpandRight = Math.max(0, maxRight - (rect.left + rect.width));
                            const maxExpandLeft = Math.max(0, rect.left - minLeft);

                            return { maxExpandRight, maxExpandLeft };
                        });

                        const { fontWeight, fontStyle } = resolveFontStyleCSS(translatedTextFontStyle);

                        // Pass 1: Compute safe horizontal box & fitted font size per region
                        const layouts = regions.map((region, index) => {
                            const orig = scaled[index];
                            const { maxExpandLeft, maxExpandRight } = expansionLimits[index];
                            const fitHeight = Math.max(10, orig.height - innerPadY * 2);
                            const rawText = region.translatedText || region.text;

                            let boxLeft = orig.left;
                            let boxWidth = orig.width;
                            let useMaxContentWidth = false;

                            const initialFitWidth = Math.max(10, orig.width - innerPadX * 2);
                            let { fontSize, targetFont, scaledLineH } = calculateAdaptiveFontSize(
                                region,
                                initialFitWidth,
                                fitHeight,
                                heightFactor,
                                generalFactor,
                                fontScale,
                                translatedOverlayFontFamily,
                                translatedTextFontStyle
                            );

                            const totalFreeSpace = maxExpandLeft + maxExpandRight;

                            if (allowLabelGrowth && totalFreeSpace > 0) {
                                // Full safe expansion into available neighbor-free space
                                const expanded = allocateHorizontalExpansion(
                                    orig.left,
                                    orig.width,
                                    totalFreeSpace,
                                    maxExpandLeft,
                                    maxExpandRight,
                                    translatedTextAlignment
                                );
                                boxLeft = expanded.left;
                                boxWidth = expanded.width;
                                useMaxContentWidth = true;

                                const fitWidth = Math.max(10, boxWidth - innerPadX * 2);
                                ({ fontSize, targetFont, scaledLineH } = calculateAdaptiveFontSize(
                                    region,
                                    fitWidth,
                                    fitHeight,
                                    heightFactor,
                                    generalFactor,
                                    fontScale,
                                    translatedOverlayFontFamily,
                                    translatedTextFontStyle
                                ));
                            } else if (fontSize < targetFont * 0.9 && totalFreeSpace > 0) {
                                // Smart safe expansion: prevent short labels ("Play" -> "Empezar a jugar")
                                // from shrinking tiny when there is free space around them.
                                const desiredLines = Math.max(1, Math.round(fitHeight / Math.max(1, targetFont * 1.12)));
                                const singleLineW = measureSingleLineWidth(
                                    rawText,
                                    targetFont,
                                    translatedOverlayFontFamily,
                                    fontWeight,
                                    fontStyle
                                );
                                const neededTextW = desiredLines > 1
                                    ? (singleLineW / desiredLines) * 1.18
                                    : singleLineW + 6 * generalFactor;
                                const neededBoxW = Math.ceil(neededTextW + innerPadX * 2);
                                // Cap auto-expansion so a tiny box doesn't stretch excessively across the screen
                                const maxAutoExtra = Math.min(
                                    totalFreeSpace,
                                    Math.max(orig.width * 2.0, 220 * generalFactor)
                                );
                                const desiredExtra = Math.min(Math.max(0, neededBoxW - orig.width), maxAutoExtra);

                                if (desiredExtra > 2) {
                                    const expanded = allocateHorizontalExpansion(
                                        orig.left,
                                        orig.width,
                                        desiredExtra,
                                        maxExpandLeft,
                                        maxExpandRight,
                                        translatedTextAlignment
                                    );
                                    boxLeft = expanded.left;
                                    boxWidth = expanded.width;

                                    const fitWidth = Math.max(10, boxWidth - innerPadX * 2);
                                    ({ fontSize, targetFont, scaledLineH } = calculateAdaptiveFontSize(
                                        region,
                                        fitWidth,
                                        fitHeight,
                                        heightFactor,
                                        generalFactor,
                                        fontScale,
                                        translatedOverlayFontFamily,
                                        translatedTextFontStyle
                                    ));
                                }
                            }

                            return {
                                index,
                                region,
                                orig,
                                boxLeft,
                                boxWidth,
                                useMaxContentWidth,
                                fitHeight,
                                fontSize,
                                targetFont,
                                scaledLineH,
                            };
                        });

                        // Pass 2: Harmonize font sizes across peer regions with similar original line height
                        // so sibling menu items / labels look visually uniform instead of jagged.
                        if (layouts.length >= 2) {
                            const sortedByLineH = [...layouts].sort((a, b) => a.scaledLineH - b.scaledLineH);
                            const groups: (typeof layouts)[] = [];
                            let currentGroup: typeof layouts = [sortedByLineH[0]];

                            for (let i = 1; i < sortedByLineH.length; i++) {
                                const item = sortedByLineH[i];
                                const anchor = currentGroup[0].scaledLineH;
                                if (anchor > 0 && item.scaledLineH / anchor <= 1.22) {
                                    currentGroup.push(item);
                                } else {
                                    groups.push(currentGroup);
                                    currentGroup = [item];
                                }
                            }
                            groups.push(currentGroup);

                            for (const group of groups) {
                                if (group.length < 2) continue;
                                const sizes = group.map(g => g.fontSize).sort((a, b) => a - b);
                                const median = sizes[Math.floor(sizes.length / 2)];
                                const minSize = sizes[0];

                                // If all peers fit close to the median, unify to the common minimum so
                                // every label in the menu has the exact same crisp size.
                                // Otherwise cap larger outliers near the median so short words don't tower over peers.
                                const cap = minSize >= median * 0.78 ? minSize : median * 1.05;
                                for (const item of group) {
                                    item.fontSize = Math.min(item.fontSize, cap);
                                }
                            }
                        }

                        return layouts.map((layout) => {
                            const { index, region, orig, boxLeft, boxWidth, useMaxContentWidth, fitHeight, fontSize } = layout;
                            let displayText = region.translatedText || region.text;

                            if (allowLabelGrowth || boxWidth > orig.width) {
                                const lineHeight = fontSize * 1.15;
                                const maxLines = Math.max(1, Math.floor(fitHeight / lineHeight));

                                const flatText = displayText.replace(/\n/g, ' ').trim();
                                if (maxLines > 1 && flatText.length > 0) {
                                    displayText = redistributeText(flatText, maxLines);
                                }
                            }

                            const alignmentStyles =
                                translatedTextAlignment === 'right'
                                    ? { textAlign: 'right' as const, justifyContent: 'flex-end' as const }
                                    : translatedTextAlignment === 'center'
                                        ? { textAlign: 'center' as const, justifyContent: 'center' as const }
                                        : translatedTextAlignment === 'justify'
                                            ? { textAlign: 'justify' as const, justifyContent: 'flex-start' as const }
                                            : { textAlign: 'left' as const, justifyContent: 'flex-start' as const };

                            const colors = resolveRegionColors(region, adaptiveOverlayColors, overlayOpacity);

                            return (
                                <div
                                    key={index}
                                    style={{
                                        position: "absolute",
                                        display: 'flex',
                                        justifyContent: alignmentStyles.justifyContent,
                                        alignItems: 'center',
                                        left: `${boxLeft}px`,
                                        top: `${orig.top}px`,
                                        minWidth: `${orig.width}px`,
                                        ...(useMaxContentWidth
                                            ? { width: 'max-content', maxWidth: `${boxWidth}px` }
                                            : { width: `${boxWidth}px`, maxWidth: `${boxWidth}px` }),
                                        minHeight: `${orig.height}px`,
                                        boxSizing: 'border-box',

                                        backgroundColor: colors.backgroundColor,
                                        color: colors.color,
                                        boxShadow: colors.edgeShadow,

                                        padding: `${innerPadY}px ${innerPadX}px`,
                                        borderRadius: `${Math.max(2, Math.round(4 * generalFactor))}px`,

                                        fontSize: `${Math.round(fontSize)}px`,
                                        lineHeight: '1.12',
                                        ...resolveFontStyleCSS(translatedTextFontStyle),
                                        fontFamily: translatedOverlayFontFamily,

                                        overflowWrap: "break-word",
                                        whiteSpace: "pre-wrap",

                                        animation: "fadeInTranslation 0.2s ease-out forwards"
                                    }}
                                >
                                    <div style={{
                                        width: '100%',
                                        textAlign: alignmentStyles.textAlign,
                                        textAlignLast: translatedTextAlignment === 'justify' ? 'justify' : alignmentStyles.textAlign,
                                    }}>
                                        {displayText}
                                    </div>
                                </div>
                            );
                        });
                    })()}

                    {/* Indicator when translations are hidden - eye closed icon */}
                    {!translationsVisible && !loading && (
                        <div style={{
                            position: "absolute",
                            bottom: "20px",
                            left: "20px",
                            background: "rgba(0, 0, 0, 0.7)",
                            padding: '10px',
                            borderRadius: '50%',
                            zIndex: 7003,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}>
                            <svg
                                width="24"
                                height="24"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="#ffc107"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                {/* Eye closed icon */}
                                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                                <path d="M1 1l22 22" />
                                <path d="M8.71 8.71a4 4 0 1 0 5.66 5.66" />
                            </svg>
                        </div>
                    )}
                </div>
            )}

            {/* Loading Indicator - now shown on top of the image when processing */}
            {loading && processingStep && (
                <div style={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    position: "absolute",
                    bottom: "20px",
                    left: "20px",
                    color: "#ffffff",
                    background: "rgba(0, 0, 0, 0.7)",
                    padding: '8px 12px',
                    borderRadius: '20px',
                    maxWidth: "420px",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
                    zIndex: 7003, // Higher than the image
                }}>
                    {processingIsError ? (
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="#ff6b6b"
                            style={{ flexShrink: 0, marginRight: "10px" }}
                        >
                            <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" />
                        </svg>
                    ) : (
                        <div className="loader" style={{
                            border: "3px solid #f3f3f3",
                            borderTop: "3px solid #3498db",
                            borderRadius: "50%",
                            width: "16px",
                            height: "16px",
                            flexShrink: 0,
                            animation: "spin 1.5s linear infinite",
                            marginRight: "10px",
                        }}></div>
                    )}
                    <div style={{ fontSize: "14px", whiteSpace: "pre-line", lineHeight: "1.3" }}>
                        {processingIsError ? processingStep : `${processingStep}...`}
                        {!processingIsError && processingDetail && (
                            <div style={{ fontSize: "10px", opacity: 0.7 }}>{processingDetail}</div>
                        )}
                    </div>
                </div>
            )}
            <style>{`
                @keyframes spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
                @keyframes fadeInTranslation {
                    0% { opacity: 0; transform: translateY(10px); }
                    100% { opacity: 1; transform: translateY(0); }
                }
            `}</style>
        </div>
        </>
    );
};



// Main image overlay component
export const ImageOverlay: FC<{ state: ImageState, onDismiss: () => void }> = ({ state, onDismiss }) => {
    const [snapshot, setSnapshot] = useState<OverlaySnapshot>(() => state.getSnapshot());

    useEffect(() => {
        logger.debug('ImageOverlay', 'useEffect mounting, registering state listener');

        const handleStateChanged = (next: OverlaySnapshot) => {
            logger.debug('ImageOverlay', `State changed - visible=${next.visible}, imgData.length=${next.imageData?.length || 0}, regions=${next.regions?.length || 0}`);
            setSnapshot(next);
        };

        state.onStateChanged(handleStateChanged);

        const suspendRegister = SteamClient?.User?.RegisterForPrepareForSystemSuspendProgress?.(() => {
            onDismiss();
        });

        return () => {
            state.offStateChanged(handleStateChanged);
            suspendRegister?.unregister?.();
        };
    }, [state, onDismiss]);

    return (
        <TranslatedTextOverlay
            visible={snapshot.visible}
            imageData={snapshot.imageData}
            regions={snapshot.regions}
            loading={snapshot.loading}
            processingStep={snapshot.processingStep}
            processingDetail={snapshot.processingDetail}
            processingIsError={snapshot.processingIsError}
            translationsVisible={snapshot.translationsVisible}
            fontScale={snapshot.fontScale}
            allowLabelGrowth={snapshot.allowLabelGrowth}
            adaptiveOverlayColors={snapshot.adaptiveOverlayColors}
            overlayOpacity={snapshot.overlayOpacity}
            translatedTextAlignment={snapshot.translatedTextAlignment}
            translatedTextFontFamily={snapshot.translatedTextFontFamily}
            translatedTextFontStyle={snapshot.translatedTextFontStyle}
        />
    );
};