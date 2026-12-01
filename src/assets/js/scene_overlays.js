/*
 * scene_overlays.js — Shared drawing of the compact exercise scenes (fixed
 * view, no camera): canvas size sync, UI scale and fonts, light/dark ink, the
 * ground band, vertical dimension lines, the translucent cards drawn in the
 * free space of the canvas (free-body diagram with its values, energy bars
 * E_c / E_p / E_m), the vector legend, and a generic layout that fits a world
 * frame beside (wide canvas) or below (tall canvas) the two cards. Visual code
 * only: every physical value is computed by the exercise and passed in.
 * Classic script (works via file://); exposes globalThis.scene_overlays.
 */
(() => {
    const UI_REFERENCE_WIDTH = 1100;
    const UI_REFERENCE_HEIGHT = 560;
    const UI_SCALE_MIN = 1;
    const UI_SCALE_MAX = 1.8;
    const BOX_GAP = 8;
    const LEGEND_BAND = 24;

    /* uiScale: scale of fonts and strokes, growing with the canvas size */
    function uiScale(width, height) {
        return Math.min(Math.max(Math.min(width / UI_REFERENCE_WIDTH, height / UI_REFERENCE_HEIGHT), UI_SCALE_MIN), UI_SCALE_MAX);
    }

    /* font: canvas font scaled with the UI scale */
    function font(ui_scale, size, style = "") {
        return `${style} ${Math.round(size * ui_scale)}px system-ui, sans-serif`.trim();
    }

    /* isDark: current color scheme */
    function isDark() {
        return matchMedia("(prefers-color-scheme: dark)").matches;
    }

    /* inkColor: foreground color matching the light/dark scheme, for canvas strokes */
    function inkColor() {
        return isDark() ? "#e8ecf3" : "#1c2026";
    }

    /* syncCanvasSize: internal resolution of a canvas matched to its displayed size */
    function syncCanvasSize(target) {
        const width = Math.round(target.clientWidth);
        const height = Math.round(target.clientHeight);
        if (width > 0 && height > 0 && (target.width !== width || target.height !== height)) {
            target.width = width;
            target.height = height;
        }
    }

    /* drawGround: floor line at a screen height with a soft fill below */
    function drawGround(context, ground_y) {
        const canvas = context.canvas;
        context.save();
        const gradient = context.createLinearGradient(0, ground_y, 0, canvas.height);
        gradient.addColorStop(0, isDark() ? "rgba(140, 150, 165, 0.22)" : "rgba(120, 130, 145, 0.20)");
        gradient.addColorStop(1, "rgba(120, 130, 145, 0.04)");
        context.fillStyle = gradient;
        context.fillRect(0, ground_y, canvas.width, canvas.height - ground_y);
        context.strokeStyle = "rgba(120, 130, 145, 0.85)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(0, ground_y);
        context.lineTo(canvas.width, ground_y);
        context.stroke();
        context.restore();
    }

    /* drawDimension: vertical double arrow between two screen heights, label
       rotated beside it (label_side −1: left, +1: right) */
    function drawDimension(context, ui_scale, screen_x, bottom, top, label, color, label_side) {
        if (bottom - top < 2) {
            return;
        }
        context.save();
        context.strokeStyle = color;
        context.fillStyle = color;
        context.lineWidth = 1.3;
        context.beginPath();
        context.moveTo(screen_x, bottom);
        context.lineTo(screen_x, top);
        context.moveTo(screen_x - 6, top);
        context.lineTo(screen_x + 6, top);
        context.stroke();
        for (const [tip_y, direction] of [[top, 1], [bottom, -1]]) {
            context.beginPath();
            context.moveTo(screen_x, tip_y);
            context.lineTo(screen_x - 4, tip_y + 7 * direction);
            context.lineTo(screen_x + 4, tip_y + 7 * direction);
            context.closePath();
            context.fill();
        }
        context.translate(screen_x + 10 * label_side, (top + bottom) / 2);
        context.rotate(-Math.PI / 2);
        context.font = font(ui_scale, 12, "italic bold");
        context.textAlign = "center";
        context.textBaseline = label_side < 0 ? "bottom" : "top";
        context.fillText(label, 0, 0);
        context.restore();
    }

    /* panelBox: rounded translucent card drawn on the canvas, with a title */
    function panelBox(context, ui_scale, box, title, ink) {
        context.save();
        context.fillStyle = isDark() ? "rgba(22, 27, 34, 0.9)" : "rgba(255, 255, 255, 0.9)";
        context.strokeStyle = "rgba(120, 130, 145, 0.45)";
        context.lineWidth = 1;
        context.beginPath();
        context.roundRect(box.x, box.y, box.width, box.height, 8 * ui_scale);
        context.fill();
        context.stroke();
        context.fillStyle = ink;
        context.font = font(ui_scale, 11, "bold");
        context.textAlign = "left";
        context.textBaseline = "top";
        context.fillText(title.toUpperCase(), box.x + 9 * ui_scale, box.y + 7 * ui_scale);
        context.restore();
    }

    /* drawFreeBodyCard: the body alone with its arrows and their values;
       drawArrows(center_x, center_y, length) draws the arrows, length being the
       room available for the longest one; lines: [{ content, color }] */
    function drawFreeBodyCard(context, ui_scale, box, { title, lines, ink, body_color, body_stroke, drawArrows }) {
        panelBox(context, ui_scale, box, title, ink);
        const line_height = 13 * ui_scale;
        const side_text = box.width > 1.5 * box.height;
        const area_width = side_text ? box.width * 0.5 : box.width;
        const area_height = box.height - 24 * ui_scale - (side_text ? 6 * ui_scale : lines.length * line_height + 8 * ui_scale);
        const center_x = box.x + area_width / 2;
        const center_y = box.y + 24 * ui_scale + area_height / 2;
        drawArrows(center_x, center_y, 0.34 * Math.min(area_width, area_height));
        context.save();
        context.fillStyle = body_color;
        context.strokeStyle = body_stroke;
        context.beginPath();
        context.arc(center_x, center_y, 6 * ui_scale, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
        context.font = font(ui_scale, 11);
        context.textAlign = side_text ? "left" : "center";
        context.textBaseline = "top";
        const text_x = side_text ? box.x + area_width : center_x;
        const lines_y = side_text ? box.y + box.height / 2 - lines.length * line_height / 2 : box.y + box.height - lines.length * line_height - 6 * ui_scale;
        lines.forEach((line, k) => {
            context.fillStyle = line.color;
            context.fillText(line.content, text_x, lines_y + line_height * k, box.width - (side_text ? 6 : 8) * ui_scale - (side_text ? area_width : 0));
        });
        context.restore();
    }

    /* drawEnergyCard: one bar per energy, heights relative to reference;
       bars: [{ label, value, color }], format(value) gives the value text */
    function drawEnergyCard(context, ui_scale, box, { title, bars, reference, format, ink }) {
        panelBox(context, ui_scale, box, title, ink);
        const top = box.y + 28 * ui_scale;
        const bottom = box.y + box.height - 34 * ui_scale;
        const slot = (box.width - 16 * ui_scale) / bars.length;
        const scale = reference > 0 ? (bottom - top) / reference : 0;
        context.save();
        context.textAlign = "center";
        bars.forEach((bar, k) => {
            const center_x = box.x + 8 * ui_scale + slot * (k + 0.5);
            const bar_height = Math.min(Math.max(bar.value, 0) * scale, bottom - top);
            context.fillStyle = bar.color;
            context.fillRect(center_x - 0.3 * slot, bottom - bar_height, 0.6 * slot, bar_height);
            context.fillStyle = ink;
            context.textBaseline = "top";
            context.font = font(ui_scale, 11, "bold");
            context.fillText(bar.label, center_x, bottom + 3 * ui_scale);
            context.font = font(ui_scale, slot < 60 * ui_scale ? 9 : 10);
            context.fillText(format(bar.value), center_x, bottom + 17 * ui_scale, slot - 2);
        });
        context.strokeStyle = "rgba(120, 130, 145, 0.6)";
        context.beginPath();
        context.moveTo(box.x + 8 * ui_scale, bottom + 0.5);
        context.lineTo(box.x + box.width - 8 * ui_scale, bottom + 0.5);
        context.stroke();
        context.restore();
    }

    /* drawLegend: vector color convention along the bottom edge;
       items: [{ label, short_label, color, dash, width }] */
    function drawLegend(context, ui_scale, items, ink) {
        const canvas = context.canvas;
        const narrow = canvas.width < 700 * ui_scale;
        context.save();
        context.font = font(ui_scale, 11);
        context.textBaseline = "middle";
        context.textAlign = "left";
        let x = 10 * ui_scale;
        const y = canvas.height - 11 * ui_scale;
        for (const item of items) {
            context.strokeStyle = item.color;
            context.lineWidth = item.width * ui_scale;
            context.setLineDash(item.dash);
            context.beginPath();
            context.moveTo(x, y);
            context.lineTo(x + 20 * ui_scale, y);
            context.stroke();
            context.setLineDash([]);
            context.fillStyle = ink;
            const label = narrow ? item.short_label : item.label;
            context.fillText(label, x + 25 * ui_scale, y);
            x += 25 * ui_scale + context.measureText(label).width + 14 * ui_scale;
        }
        context.restore();
    }

    /* columnLayout: the two cards stacked in a column on the right, scene on the left */
    function columnLayout(width, height, ui_scale) {
        const gap = BOX_GAP * ui_scale;
        const legend = LEGEND_BAND * ui_scale;
        const column_width = Math.min(Math.max(0.27 * width, 210 * ui_scale), 300 * ui_scale);
        const box_height = Math.min((height - legend - 3 * gap) / 2, 230 * ui_scale);
        const left = width - column_width - gap;
        return {
            boxes: [0, 1].map((k) => ({ x: left, y: gap + k * (box_height + gap), width: column_width, height: box_height })),
            area: { x: 0, y: 0, width: left - gap, height: height - legend },
        };
    }

    /* bandLayout: the two cards side by side in a band at the top, scene below */
    function bandLayout(width, height, ui_scale) {
        const gap = BOX_GAP * ui_scale;
        const legend = LEGEND_BAND * ui_scale;
        const band = Math.min(Math.max(0.34 * height, 150 * ui_scale), 220 * ui_scale);
        const box_width = Math.min((width - 3 * gap) / 2, 340 * ui_scale);
        const start = (width - 2 * box_width - gap) / 2;
        return {
            boxes: [0, 1].map((k) => ({ x: start + k * (box_width + gap), y: gap, width: box_width, height: band - gap })),
            area: { x: 0, y: band, width, height: height - band - legend },
        };
    }

    /* layoutScene: fixed world→screen transform of a frame { left, right,
       bottom, top } (metres), centred horizontally with its bottom on the
       legend band, and the boxes of the two cards — in a right column or a top
       band, whichever leaves the larger scene (the column needs a wide canvas) */
    function layoutScene(width, height, ui_scale, frame) {
        const frame_width = frame.right - frame.left;
        const frame_height = frame.top - frame.bottom;
        const fit = (area) => Math.max(Math.min(area.width / frame_width, area.height / frame_height), 1e-6);
        const band = bandLayout(width, height, ui_scale);
        const column = width >= 560 * ui_scale ? columnLayout(width, height, ui_scale) : null;
        const { boxes, area } = column !== null && fit(column.area) > fit(band.area) ? column : band;
        const scale = fit(area);
        const offset_x = area.x + (area.width - scale * frame_width) / 2;
        const base_y = area.y + area.height;
        const toScreenX = (x) => offset_x + (x - frame.left) * scale;
        const toScreenY = (y) => base_y - (y - frame.bottom) * scale;
        return {
            transform: {
                toScreenX,
                toScreenY,
                pixels_per_meter: scale,
                bounds: {
                    left: frame.left - offset_x / scale,
                    right: frame.left + (width - offset_x) / scale,
                    bottom: frame.bottom - (height - base_y) / scale,
                    top: frame.bottom + base_y / scale,
                },
            },
            boxes: { free_body: boxes[0], energy: boxes[1] },
        };
    }

    globalThis.scene_overlays = {
        uiScale,
        font,
        isDark,
        inkColor,
        syncCanvasSize,
        drawGround,
        drawDimension,
        panelBox,
        drawFreeBodyCard,
        drawEnergyCard,
        drawLegend,
        layoutScene,
    };
})();
