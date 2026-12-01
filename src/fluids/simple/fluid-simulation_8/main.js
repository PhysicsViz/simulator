/*
 * main.js — Rendering and controls of the fluid-simulation sandbox: draws the
 * container walls and the balls (placed on an adjustable grid with a random
 * placement noise), lets the user move and resize the container with the
 * pointer (drag inside to move, drag an edge or corner to resize), rotate it
 * and open or close its lid, runs the physics at a fixed time step decoupled
 * from the display rate (accumulator) with the container interpolated between
 * frames so its walls push the balls; a shrinking wall stops where the balls
 * can no longer make room for it, whatever the pointer does (while paused, the
 * balls are rearranged without time passing); swings the container like a
 * bucket on a rope (view following the bucket, overview diagram of the hand,
 * rope, circle and bucket in a corner); and wires the control panel
 * (play/pause, single step, gravity, coefficient of restitution, ball radius,
 * ball count, grid columns, grid gap, placement noise, container angle,
 * open/close, rope length, swings before the turns, number of turns, ω² R / g
 * at the top, start/stop the bucket).
 */
(function () {
    "use strict";

    const { createGrid, placementNoise, containerWalls, changeContainer, stepSimulation, relaxPositions, createBucketSwing, stepBucketSwing, bucketPose } = globalThis.fluid_calcul;

    const STRINGS = {
        fr: {
            play: "Lecture",
            pause: "Pause",
            open: "Ouvrir le cadre",
            close: "Fermer le cadre",
            start_bucket: "Faire tourner le seau",
            stop_bucket: "Arrêter le seau",
            overview: "Vue d'ensemble"
        }
    };

    const parameters = {
        radius: 0.06,
        ball_count: 1,
        column_count: 1,
        gap: 0,
        noise: 0.001,
        angle: 0,
        rope_length: 0.6,
        swing_count: 3,
        turn_count: 2,
        top_ratio: 1.5,
        gravity: 9.81,
        restitution: 0.8,
        time_step: 1 / 120
    };

    const VIEW_HEIGHT = 1.5;
    const MAX_STEPS_PER_FRAME = 10;
    const EDGE_GRAB_PIXELS = 10;
    const CONTAINER_CLEARANCE = 0.02;
    const MINIMUM_CONTAINER_SIZE = 0.02;
    const MAX_ANGLE_PER_CONSTRAINT = 5 * Math.PI / 180;
    const RESIZE_CURSORS = ["ew-resize", "nesw-resize", "ns-resize", "nwse-resize"];
    const OVERVIEW_SIZE_PIXELS = 170;
    const OVERVIEW_MARGIN_PIXELS = 10;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");
    const open_button = document.getElementById("open-button");
    const angle_slider = document.getElementById("angle-slider");
    const angle_number = document.getElementById("angle-number");
    const bucket_button = document.getElementById("bucket-button");
    const bucket_inputs = ["angle", "rope-length", "swing-count", "turn-count", "top-ratio"].flatMap((name) => [document.getElementById(`${name}-slider`), document.getElementById(`${name}-number`)]);

    const container = { center_x: viewWidth() / 2, center_y: 0.75, width: 1, height: 1, angle: 0 };
    let container_at_last_step = { ...container };
    let is_open = false;

    let balls = [];
    let is_playing = false;
    let accumulated_time = 0;
    let last_frame_time = null;
    let drag = null;
    let bucket = null;

    /* viewScale: pixels per metre, the canvas height spans VIEW_HEIGHT */
    function viewScale() {
        return canvas.clientHeight / VIEW_HEIGHT;
    }

    /* viewWidth: visible world width in metres */
    function viewWidth() {
        return canvas.clientWidth / viewScale();
    }

    /* clamp: restrict a value to [minimum, maximum] */
    function clamp(value, minimum, maximum) {
        return Math.min(maximum, Math.max(minimum, value));
    }

    /* wallsOf: wall segments of a container state with the current lid state */
    function wallsOf(state) {
        return containerWalls(state, is_open);
    }

    /* interpolateContainer: container state a fraction of the way from one state to another */
    function interpolateContainer(from, to, fraction) {
        const mix = (key) => from[key] + (to[key] - from[key]) * fraction;
        return { center_x: mix("center_x"), center_y: mix("center_y"), width: mix("width"), height: mix("height"), angle: mix("angle") };
    }

    /* toLocal: world point in the container frame (origin at its centre, axes along its sides) */
    function toLocal(point) {
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        const delta_x = point.x - container.center_x;
        const delta_y = point.y - container.center_y;
        return { x: delta_x * cos + delta_y * sin, y: -delta_x * sin + delta_y * cos };
    }

    /* toWorld: container-frame point in world coordinates */
    function toWorld(local_x, local_y) {
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        return {
            x: container.center_x + local_x * cos - local_y * sin,
            y: container.center_y + local_x * sin + local_y * cos
        };
    }

    /* keepContainerInView: limit the container size and keep its rotated bounding box inside the canvas (not while the bucket turns: the view follows it) */
    function keepContainerInView() {
        if (bucket) {
            return;
        }
        const view_width = viewWidth();
        container.width = clamp(container.width, MINIMUM_CONTAINER_SIZE, view_width);
        container.height = clamp(container.height, MINIMUM_CONTAINER_SIZE, VIEW_HEIGHT);
        const cos = Math.abs(Math.cos(container.angle));
        const sin = Math.abs(Math.sin(container.angle));
        const extent_x = (container.width * cos + container.height * sin) / 2;
        const extent_y = (container.width * sin + container.height * cos) / 2;
        container.center_x = 2 * extent_x > view_width ? view_width / 2 : clamp(container.center_x, extent_x, view_width - extent_x);
        container.center_y = 2 * extent_y > VIEW_HEIGHT ? VIEW_HEIGHT / 2 : clamp(container.center_y, extent_y, VIEW_HEIGHT - extent_y);
    }

    /* showAngle: display the container angle in degrees, wrapped to [−180 ; 180] */
    function showAngle() {
        const degrees = Math.round(container.angle * 180 / Math.PI);
        const wrapped_degrees = (((degrees + 180) % 360) + 360) % 360 - 180;
        parameters.angle = wrapped_degrees;
        angle_slider.value = wrapped_degrees;
        angle_number.value = wrapped_degrees;
    }

    /* blockContainer: put the container in the state where a shrinking wall was blocked and show its angle */
    function blockContainer(state) {
        Object.assign(container, state);
        showAngle();
    }

    /* ropePivot: position of the hand holding the rope (length L) tied to the middle of the lid side, the container hanging at its current angle, or the hand of the turning bucket */
    function ropePivot() {
        if (bucket) {
            return { x: bucket.pivot_x, y: bucket.pivot_y };
        }
        const path_radius = parameters.rope_length + container.height / 2;
        return { x: container.center_x - path_radius * Math.sin(container.angle), y: container.center_y + path_radius * Math.cos(container.angle) };
    }

    /* setBucket: start turning the container like a bucket on a rope (and play), or stop it and bring the scene back to where the bucket started */
    function setBucket(turning) {
        if (turning) {
            const path_radius = parameters.rope_length + container.height / 2;
            const pivot = ropePivot();
            bucket = {
                pivot_x: pivot.x,
                pivot_y: pivot.y,
                home_x: container.center_x,
                home_y: container.center_y,
                settings: { gravity: parameters.gravity, path_radius, swing_count: parameters.swing_count, turn_count: parameters.turn_count, top_ratio: parameters.top_ratio },
                swing: createBucketSwing(container.angle)
            };
            if (!is_playing) {
                setPlaying(true);
            }
        } else if (bucket) {
            const shift_x = bucket.home_x - container.center_x;
            const shift_y = bucket.home_y - container.center_y;
            balls = balls.map((ball) => ({ ...ball, x: ball.x + shift_x, y: ball.y + shift_y }));
            container.center_x = bucket.home_x;
            container.center_y = bucket.home_y;
            container.angle -= 2 * Math.PI * Math.round(container.angle / (2 * Math.PI));
            container_at_last_step = { ...container };
            bucket = null;
            showAngle();
        }
        bucket_button.textContent = STRINGS.fr[turning ? "stop_bucket" : "start_bucket"];
        bucket_inputs.forEach((input) => {
            input.disabled = turning;
        });
    }

    /* constrainBalls: rearrange the balls (no time passing) while the container goes from previous_state to its current state, in increments of at most MAX_ANGLE_PER_CONSTRAINT and r/2 in size; stop where a shrinking wall is blocked */
    function constrainBalls(previous_state) {
        const target = { ...container };
        if (["center_x", "center_y", "width", "height", "angle"].every((key) => target[key] === previous_state[key])) {
            return;
        }
        const size_change = Math.max(Math.abs(target.width - previous_state.width), Math.abs(target.height - previous_state.height));
        const substeps = Math.max(1, Math.ceil(Math.abs(target.angle - previous_state.angle) / MAX_ANGLE_PER_CONSTRAINT), Math.ceil(size_change / (parameters.radius / 2)));
        let state = previous_state;
        for (let k = 1; k <= substeps; k++) {
            const change = changeContainer(balls, state, interpolateContainer(previous_state, target, k / substeps), is_open, parameters.radius);
            balls = relaxPositions(balls, parameters, wallsOf(state), wallsOf(change.container));
            state = change.container;
            if (change.is_blocked) {
                blockContainer(state);
                return;
            }
        }
    }

    /* afterContainerChange: keep the container in view; while paused, only push the balls back out of the walls */
    function afterContainerChange(previous_state) {
        keepContainerInView();
        if (!is_playing) {
            constrainBalls(previous_state);
            container_at_last_step = { ...container };
        }
    }

    /* placeBalls: reset the balls at rest on the grid, centred in the container and aligned with its sides, each shifted by the placement noise, kept inside it */
    function placeBalls() {
        const half_width = container.width / 2 - parameters.radius;
        const half_height = container.height / 2 - parameters.radius;
        balls = createGrid(parameters.ball_count, parameters.column_count, parameters.gap, parameters.radius, 0, 0).map((ball) => {
            const local_x = ball.x + placementNoise(parameters.noise, Math.random);
            const local_y = ball.y + placementNoise(parameters.noise, Math.random);
            const position = toWorld(clamp(local_x, -half_width, half_width), clamp(local_y, -half_height, half_height));
            return { ...ball, x: position.x, y: position.y };
        });
    }

    /* fitContainerToBall: grow the container around its centre when one ball no longer fits */
    function fitContainerToBall() {
        const previous_state = { ...container };
        const minimum_size = 2 * parameters.radius + CONTAINER_CLEARANCE;
        container.width = Math.max(container.width, minimum_size);
        container.height = Math.max(container.height, minimum_size);
        afterContainerChange(previous_state);
    }

    /* rotateContainer: apply the angle parameter (degrees, counter-clockwise) to the container */
    function rotateContainer() {
        const previous_state = { ...container };
        container.angle = parameters.angle * Math.PI / 180;
        afterContainerChange(previous_state);
    }

    /* bindSliderPair: keep a range input and a number input in sync with one parameter */
    function bindSliderPair(slider_id, number_id, parameter_name, on_change) {
        const slider = document.getElementById(slider_id);
        const number = document.getElementById(number_id);
        const apply = (source) => {
            const value = clamp(Number(source.value), Number(source.min), Number(source.max));
            if (!Number.isFinite(value)) {
                return;
            }
            parameters[parameter_name] = value;
            slider.value = value;
            number.value = value;
            if (on_change) {
                on_change();
            }
        };
        slider.addEventListener("input", () => apply(slider));
        number.addEventListener("change", () => apply(number));
        slider.value = parameters[parameter_name];
        number.value = parameters[parameter_name];
    }

    /* setPlaying: toggle the animation and refresh the buttons */
    function setPlaying(playing) {
        is_playing = playing;
        accumulated_time = 0;
        container_at_last_step = { ...container };
        play_button.textContent = STRINGS.fr[is_playing ? "pause" : "play"];
        step_button.disabled = is_playing;
    }

    /* setOpen: remove or restore the lid and refresh the button */
    function setOpen(open) {
        is_open = open;
        open_button.textContent = STRINGS.fr[is_open ? "close" : "open"];
    }

    /* pointerToWorld: pointer event position in world coordinates */
    function pointerToWorld(event) {
        const bounds = canvas.getBoundingClientRect();
        const scale = viewScale();
        return {
            x: (event.clientX - bounds.left) / scale,
            y: (bounds.bottom - event.clientY) / scale
        };
    }

    /* hitTest: which container edges (or the interior) lie under a world point, in the container frame, null if outside or while the bucket turns */
    function hitTest(point) {
        if (bucket) {
            return null;
        }
        const tolerance = EDGE_GRAB_PIXELS / viewScale();
        const local = toLocal(point);
        const half_width = container.width / 2;
        const half_height = container.height / 2;
        if (Math.abs(local.x) > half_width + tolerance || Math.abs(local.y) > half_height + tolerance) {
            return null;
        }
        const distance_left = Math.abs(local.x + half_width);
        const distance_right = Math.abs(local.x - half_width);
        const distance_bottom = Math.abs(local.y + half_height);
        const distance_top = Math.abs(local.y - half_height);
        const mode = {
            left: distance_left < tolerance && distance_left <= distance_right,
            right: distance_right < tolerance && distance_right < distance_left,
            bottom: distance_bottom < tolerance && distance_bottom <= distance_top,
            top: distance_top < tolerance && distance_top < distance_bottom
        };
        mode.move = !(mode.left || mode.right || mode.bottom || mode.top);
        return mode;
    }

    /* cursorFor: CSS cursor matching a hit-test result, resize cursors follow the on-screen direction of the dragged edge normal */
    function cursorFor(mode) {
        if (!mode) {
            return "default";
        }
        if (mode.move) {
            return "move";
        }
        const local_x = (mode.right ? 1 : 0) - (mode.left ? 1 : 0);
        const local_y = (mode.top ? 1 : 0) - (mode.bottom ? 1 : 0);
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        const degrees = Math.atan2(local_x * sin + local_y * cos, local_x * cos - local_y * sin) * 180 / Math.PI;
        const half_turn_degrees = ((degrees % 180) + 180) % 180;
        return RESIZE_CURSORS[Math.round(half_turn_degrees / 45) % 4];
    }

    /* applyDrag: move the container, or move its dragged edges along its own axes (the balls then block a shrinking wall) */
    function applyDrag(point) {
        const previous_state = { ...container };
        const start = drag.start_container;
        const shift_x = point.x - drag.start_point.x;
        const shift_y = point.y - drag.start_point.y;

        if (drag.mode.move) {
            container.center_x = start.center_x + shift_x;
            container.center_y = start.center_y + shift_y;
        } else {
            const minimum_size = MINIMUM_CONTAINER_SIZE;
            const cos = Math.cos(start.angle);
            const sin = Math.sin(start.angle);
            const shift_local_x = shift_x * cos + shift_y * sin;
            const shift_local_y = -shift_x * sin + shift_y * cos;
            let left = -start.width / 2;
            let right = start.width / 2;
            let bottom = -start.height / 2;
            let top = start.height / 2;
            if (drag.mode.left) {
                left = Math.min(left + shift_local_x, right - minimum_size);
            }
            if (drag.mode.right) {
                right = Math.max(right + shift_local_x, left + minimum_size);
            }
            if (drag.mode.bottom) {
                bottom = Math.min(bottom + shift_local_y, top - minimum_size);
            }
            if (drag.mode.top) {
                top = Math.max(top + shift_local_y, bottom + minimum_size);
            }
            const local_center_x = (left + right) / 2;
            const local_center_y = (bottom + top) / 2;
            container.center_x = start.center_x + local_center_x * cos - local_center_y * sin;
            container.center_y = start.center_y + local_center_x * sin + local_center_y * cos;
            container.width = right - left;
            container.height = top - bottom;
        }
        afterContainerChange(previous_state);
    }

    /* resizeCanvas: match the internal resolution to the displayed size */
    function resizeCanvas() {
        const pixel_ratio = window.devicePixelRatio || 1;
        const width = Math.round(canvas.clientWidth * pixel_ratio);
        const height = Math.round(canvas.clientHeight * pixel_ratio);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        context.setTransform(pixel_ratio, 0, 0, pixel_ratio, 0, 0);
    }

    /* drawBucket: rope from the hand to the middle of the lid side, container walls and balls, through a world-to-screen mapping */
    function drawBucket(toScreen, length_scale, line_width, styles) {
        const pivot = ropePivot();
        const half_height = container.height / 2;
        const tie_x = container.center_x - half_height * Math.sin(container.angle);
        const tie_y = container.center_y + half_height * Math.cos(container.angle);
        const pivot_point = toScreen(pivot.x, pivot.y);
        const tie_point = toScreen(tie_x, tie_y);
        context.strokeStyle = styles.getPropertyValue("--ink");
        context.lineCap = "round";
        context.lineWidth = line_width / 2;
        context.beginPath();
        context.moveTo(pivot_point.x, pivot_point.y);
        context.lineTo(tie_point.x, tie_point.y);
        context.stroke();
        context.fillStyle = styles.getPropertyValue("--ink");
        context.beginPath();
        context.arc(pivot_point.x, pivot_point.y, 1.5 * line_width, 0, 2 * Math.PI);
        context.fill();

        context.lineWidth = line_width;
        context.beginPath();
        for (const wall of wallsOf(container)) {
            const start = toScreen(wall.start_x, wall.start_y);
            const end = toScreen(wall.end_x, wall.end_y);
            context.moveTo(start.x, start.y);
            context.lineTo(end.x, end.y);
        }
        context.stroke();

        const ball_radius = Math.max(1, parameters.radius * length_scale);
        context.fillStyle = styles.getPropertyValue("--ball");
        context.beginPath();
        for (const ball of balls) {
            const centre = toScreen(ball.x, ball.y);
            context.moveTo(centre.x + ball_radius, centre.y);
            context.arc(centre.x, centre.y, ball_radius, 0, 2 * Math.PI);
        }
        context.fill();
    }

    /* drawOverview: small diagram in the top-right corner — the hand, the circle followed by the bucket centre (dashed), the rope, the bucket and its balls, and the gravity g */
    function drawOverview(styles) {
        const size = Math.min(OVERVIEW_SIZE_PIXELS, 0.35 * Math.min(canvas.clientWidth, canvas.clientHeight));
        const left = canvas.clientWidth - size - OVERVIEW_MARGIN_PIXELS;
        const top = OVERVIEW_MARGIN_PIXELS;
        const pivot = ropePivot();
        const path_radius = bucket ? bucket.settings.path_radius : parameters.rope_length + container.height / 2;
        const extent = Math.hypot(path_radius + container.height / 2, container.width / 2);
        const scale = (size / 2 - 14) / extent;
        const center_x = left + size / 2;
        const center_y = top + size / 2;
        const toScreen = (x, y) => ({ x: center_x + (x - pivot.x) * scale, y: center_y - (y - pivot.y) * scale });

        context.save();
        context.fillStyle = styles.getPropertyValue("--panel");
        context.strokeStyle = styles.getPropertyValue("--border");
        context.lineWidth = 1;
        context.fillRect(left, top, size, size);
        context.strokeRect(left, top, size, size);
        context.beginPath();
        context.rect(left, top, size, size);
        context.clip();

        context.strokeStyle = styles.getPropertyValue("--border");
        context.setLineDash([4, 4]);
        context.beginPath();
        context.arc(center_x, center_y, path_radius * scale, 0, 2 * Math.PI);
        context.stroke();
        context.setLineDash([]);
        drawBucket(toScreen, scale, 1.5, styles);

        const arrow_x = left + 14;
        const arrow_top = top + size - 40;
        const arrow_bottom = top + size - 12;
        context.strokeStyle = styles.getPropertyValue("--gravity");
        context.fillStyle = styles.getPropertyValue("--gravity");
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(arrow_x, arrow_top);
        context.lineTo(arrow_x, arrow_bottom - 5);
        context.stroke();
        context.beginPath();
        context.moveTo(arrow_x - 4, arrow_bottom - 6);
        context.lineTo(arrow_x + 4, arrow_bottom - 6);
        context.lineTo(arrow_x, arrow_bottom);
        context.fill();
        context.font = "11px system-ui, sans-serif";
        context.fillText("g", arrow_x + 6, arrow_top + 12);
        context.fillStyle = styles.getPropertyValue("--ink");
        context.fillText(STRINGS.fr.overview, left + 6, top + 14);
        context.restore();
    }

    /* drawScene: rope, container walls and balls, y axis up — the view follows the bucket while it turns — then the overview diagram */
    function drawScene() {
        resizeCanvas();
        const scale = viewScale();
        const height = canvas.clientHeight;
        const styles = getComputedStyle(document.body);
        const offset_x = bucket ? container.center_x - bucket.home_x : 0;
        const offset_y = bucket ? container.center_y - bucket.home_y : 0;
        const toScreen = (x, y) => ({ x: (x - offset_x) * scale, y: height - (y - offset_y) * scale });

        context.clearRect(0, 0, canvas.clientWidth, height);
        drawBucket(toScreen, scale, 3, styles);
        drawOverview(styles);
    }

    /* animate: accumulate real time, consume it in fixed physics steps with the container interpolated across them (a shrinking wall stops where the balls can no longer make room for it; a turning bucket sets the container pose of each step), redraw */
    function animate(timestamp) {
        const previous_state = { ...container };
        keepContainerInView();
        if (!is_playing) {
            afterContainerChange(previous_state);
        } else if (last_frame_time !== null) {
            accumulated_time += Math.min((timestamp - last_frame_time) / 1000, 0.1);
            const step_count = Math.min(Math.floor(accumulated_time / parameters.time_step), MAX_STEPS_PER_FRAME);
            const frame_target = { ...container };
            let step_state = container_at_last_step;
            let is_blocked = false;
            for (let i = 0; i < step_count; i++) {
                let next_state;
                if (bucket) {
                    bucket.swing = stepBucketSwing(bucket.swing, bucket.settings, parameters.time_step);
                    next_state = { ...step_state, ...bucketPose(bucket.pivot_x, bucket.pivot_y, bucket.settings.path_radius, bucket.swing.angle) };
                } else {
                    const change = changeContainer(balls, step_state, interpolateContainer(container_at_last_step, frame_target, (i + 1) / step_count), is_open, parameters.radius);
                    is_blocked = is_blocked || change.is_blocked;
                    next_state = change.container;
                }
                balls = stepSimulation(balls, parameters, wallsOf(step_state), wallsOf(next_state));
                step_state = next_state;
            }
            if (step_count > 0) {
                accumulated_time -= step_count * parameters.time_step;
                container_at_last_step = { ...step_state };
                if (is_blocked || bucket) {
                    blockContainer(step_state);
                }
                if (bucket && bucket.swing.phase === "done") {
                    setBucket(false);
                }
            }
        }
        last_frame_time = timestamp;
        drawScene();
        requestAnimationFrame(animate);
    }

    canvas.addEventListener("pointerdown", (event) => {
        const point = pointerToWorld(event);
        const mode = hitTest(point);
        if (!mode) {
            return;
        }
        drag = { mode, start_point: point, start_container: { ...container } };
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
        const point = pointerToWorld(event);
        if (drag) {
            applyDrag(point);
        } else {
            canvas.style.cursor = cursorFor(hitTest(point));
        }
    });
    const endDrag = () => {
        drag = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    play_button.addEventListener("click", () => setPlaying(!is_playing));
    step_button.addEventListener("click", () => {
        const walls = wallsOf(container);
        balls = stepSimulation(balls, parameters, walls, walls);
    });
    open_button.addEventListener("click", () => setOpen(!is_open));
    bucket_button.addEventListener("click", () => setBucket(!bucket));
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    bindSliderPair("restitution-slider", "restitution-number", "restitution");
    bindSliderPair("radius-slider", "radius-number", "radius", fitContainerToBall);
    bindSliderPair("count-slider", "count-number", "ball_count", placeBalls);
    bindSliderPair("columns-slider", "columns-number", "column_count", placeBalls);
    bindSliderPair("gap-slider", "gap-number", "gap", placeBalls);
    bindSliderPair("noise-slider", "noise-number", "noise", placeBalls);
    bindSliderPair("angle-slider", "angle-number", "angle", rotateContainer);
    bindSliderPair("rope-length-slider", "rope-length-number", "rope_length");
    bindSliderPair("swing-count-slider", "swing-count-number", "swing_count");
    bindSliderPair("turn-count-slider", "turn-count-number", "turn_count");
    bindSliderPair("top-ratio-slider", "top-ratio-number", "top_ratio");
    placeBalls();
    setPlaying(false);
    setOpen(false);
    setBucket(false);
    requestAnimationFrame(animate);

    globalThis.fluid_main = {
        getBalls: () => balls,
        getContainer: () => ({ ...container }),
        getBucket: () => (bucket ? { ...bucket.swing, pivot_x: bucket.pivot_x, pivot_y: bucket.pivot_y, path_radius: bucket.settings.path_radius } : null)
    };
})();
