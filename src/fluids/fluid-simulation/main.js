/*
 * main.js — Rendering and controls of the fluid-simulation sandbox: draws the
 * container walls and the balls (placed on an adjustable grid), lets the user
 * move and resize the container with the pointer (drag inside to move, drag
 * an edge or corner to resize), rotate it and open or close its lid, runs the
 * physics at a fixed time step decoupled from the display rate (accumulator)
 * with the container interpolated between frames so its walls push the
 * balls, and wires the control panel (play/pause, single step, gravity,
 * coefficient of restitution, ball radius, ball count, grid columns, grid
 * gap, container angle, open/close, and every SPH constant: rest density,
 * viscosity, Tait exponent, speed-of-sound factor, interaction range 2h/d,
 * Courant number, viscosity guard, Verlet skin, Shepard filter interval). Wall buffers are preallocated, theme
 * colours cached, and particles drawn from one pre-rendered disc sprite.
 */
(function () {
    "use strict";

    const { createFluidState, setParticles, createGrid, createWalls, containerWalls, constrainToWalls, stepSimulation } = globalThis.fluid_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause", open: "Ouvrir le cadre", close: "Fermer le cadre" }
    };

    const parameters = {
        radius: 0.06,
        ball_count: 1,
        column_count: 1,
        gap: 0,
        angle: 0,
        gravity: 9.81,
        restitution: 0.8,
        time_step: 1 / 120,
        reference_height: 1.5,
        rest_density: 998.2,
        dynamic_viscosity: 1.002e-3,
        tait_exponent: 7,
        speed_of_sound_factor: 10,
        support_ratio: 2.6,
        courant_number: 0.4,
        viscosity_guard: 0.01,
        verlet_skin_ratio: 0.3,
        shepard_interval: 4
    };

    const VIEW_HEIGHT = parameters.reference_height;
    const MAX_STEPS_PER_FRAME = 10;
    const EDGE_GRAB_PIXELS = 10;
    const CONTAINER_CLEARANCE = 0.02;
    const MAX_ANGLE_PER_CONSTRAINT = 5 * Math.PI / 180;
    const RESIZE_CURSORS = ["ew-resize", "nesw-resize", "ns-resize", "nwse-resize"];

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");
    const open_button = document.getElementById("open-button");

    const container = { center_x: viewWidth() / 2, center_y: 0.75, width: 1, height: 1, angle: 0 };
    let container_at_last_step = { ...container };
    let is_open = false;

    const fluid_state = createFluidState();
    const walls_before = createWalls();
    const walls_after = createWalls();
    const container_before = { ...container };
    const container_after = { ...container };
    const dark_scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const disc_sprite = { canvas: document.createElement("canvas"), size: 0, color: "" };
    let colors = readColors();
    let is_playing = false;
    let accumulated_time = 0;
    let last_frame_time = null;
    let drag = null;

    /* readColors: theme colours from the CSS custom properties, read once per colour-scheme change */
    function readColors() {
        const styles = getComputedStyle(document.body);
        return { ink: styles.getPropertyValue("--ink"), ball: styles.getPropertyValue("--ball") };
    }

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

    /* minimumContainerSize: the container always fits the ball with a small clearance */
    function minimumContainerSize() {
        return 2 * parameters.radius + CONTAINER_CLEARANCE;
    }

    /* wallsOf: write the wall segments of a container state, with the current lid state, into a wall buffer */
    function wallsOf(state, walls) {
        return containerWalls(state, is_open, walls);
    }

    /* interpolateContainer: write into target the container state a fraction of the way from one state to another */
    function interpolateContainer(from, to, fraction, target) {
        for (const key of ["center_x", "center_y", "width", "height", "angle"]) {
            target[key] = from[key] + (to[key] - from[key]) * fraction;
        }
        return target;
    }

    /* wallsBetween: fill walls_before / walls_after with the container a fraction_before / fraction_after of the way from one state to another */
    function wallsBetween(from, to, fraction_before, fraction_after) {
        wallsOf(interpolateContainer(from, to, fraction_before, container_before), walls_before);
        wallsOf(interpolateContainer(from, to, fraction_after, container_after), walls_after);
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

    /* keepContainerInView: limit the container size and keep its rotated bounding box inside the canvas */
    function keepContainerInView() {
        const view_width = viewWidth();
        const minimum_size = minimumContainerSize();
        container.width = clamp(container.width, minimum_size, view_width);
        container.height = clamp(container.height, minimum_size, VIEW_HEIGHT);
        const cos = Math.abs(Math.cos(container.angle));
        const sin = Math.abs(Math.sin(container.angle));
        const extent_x = (container.width * cos + container.height * sin) / 2;
        const extent_y = (container.width * sin + container.height * cos) / 2;
        container.center_x = 2 * extent_x > view_width ? view_width / 2 : clamp(container.center_x, extent_x, view_width - extent_x);
        container.center_y = 2 * extent_y > VIEW_HEIGHT ? VIEW_HEIGHT / 2 : clamp(container.center_y, extent_y, VIEW_HEIGHT - extent_y);
    }

    /* constrainBalls: push the balls out of the walls that moved from previous_state to the current container, without wall velocity, in small angle increments */
    function constrainBalls(previous_state) {
        const substeps = Math.max(1, Math.ceil(Math.abs(container.angle - previous_state.angle) / MAX_ANGLE_PER_CONSTRAINT));
        for (let k = 1; k <= substeps; k++) {
            wallsBetween(previous_state, container, (k - 1) / substeps, k / substeps);
            constrainToWalls(fluid_state, walls_before, walls_after, parameters.radius, parameters.restitution);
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

    /* placeBalls: reset the balls at rest on the grid, centred in the container and aligned with its sides, kept inside it */
    function placeBalls() {
        const half_width = container.width / 2 - parameters.radius;
        const half_height = container.height / 2 - parameters.radius;
        const positions = createGrid(parameters.ball_count, parameters.column_count, parameters.gap, parameters.radius, 0, 0)
            .map((position) => toWorld(clamp(position.x, -half_width, half_width), clamp(position.y, -half_height, half_height)));
        setParticles(fluid_state, positions);
    }

    /* fitContainerToBall: grow the container around its centre when the ball no longer fits */
    function fitContainerToBall() {
        const previous_state = { ...container };
        container.width = Math.max(container.width, minimumContainerSize());
        container.height = Math.max(container.height, minimumContainerSize());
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

    /* hitTest: which container edges (or the interior) lie under a world point, in the container frame, null if outside */
    function hitTest(point) {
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

    /* applyDrag: move the container, or move its dragged edges along its own axes (never smaller than the ball) */
    function applyDrag(point) {
        const previous_state = { ...container };
        const start = drag.start_container;
        const shift_x = point.x - drag.start_point.x;
        const shift_y = point.y - drag.start_point.y;

        if (drag.mode.move) {
            container.center_x = start.center_x + shift_x;
            container.center_y = start.center_y + shift_y;
        } else {
            const minimum_size = minimumContainerSize();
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

    /* updateDiscSprite: pre-render one particle disc at device resolution, redrawn only when its size or colour changes */
    function updateDiscSprite(radius_pixels, pixel_ratio) {
        const size = Math.max(1, Math.ceil(2 * radius_pixels * pixel_ratio));
        if (size === disc_sprite.size && colors.ball === disc_sprite.color) {
            return;
        }
        disc_sprite.canvas.width = size;
        disc_sprite.canvas.height = size;
        const sprite_context = disc_sprite.canvas.getContext("2d");
        sprite_context.clearRect(0, 0, size, size);
        sprite_context.fillStyle = colors.ball;
        sprite_context.beginPath();
        sprite_context.arc(size / 2, size / 2, size / 2, 0, 2 * Math.PI);
        sprite_context.fill();
        disc_sprite.size = size;
        disc_sprite.color = colors.ball;
    }

    /* drawScene: container walls and particles, y axis up */
    function drawScene() {
        resizeCanvas();
        const scale = viewScale();
        const height = canvas.clientHeight;
        const walls = wallsOf(container, walls_after);

        context.clearRect(0, 0, canvas.clientWidth, height);
        context.strokeStyle = colors.ink;
        context.lineWidth = 3;
        context.lineCap = "round";
        context.beginPath();
        for (let w = 0; w < walls.count; w++) {
            const c = walls.coordinates;
            context.moveTo(c[4 * w] * scale, height - c[4 * w + 1] * scale);
            context.lineTo(c[4 * w + 2] * scale, height - c[4 * w + 3] * scale);
        }
        context.stroke();

        const radius_pixels = parameters.radius * scale;
        updateDiscSprite(radius_pixels, window.devicePixelRatio || 1);
        const { x, y } = fluid_state;
        for (let i = 0; i < fluid_state.count; i++) {
            context.drawImage(disc_sprite.canvas, x[i] * scale - radius_pixels, height - y[i] * scale - radius_pixels, 2 * radius_pixels, 2 * radius_pixels);
        }
    }

    /* animate: accumulate real time, consume it in fixed physics steps with the container interpolated across them, redraw */
    function animate(timestamp) {
        const previous_state = { ...container };
        keepContainerInView();
        if (!is_playing) {
            afterContainerChange(previous_state);
        } else if (last_frame_time !== null) {
            accumulated_time += Math.min((timestamp - last_frame_time) / 1000, 0.1);
            const step_count = Math.min(Math.floor(accumulated_time / parameters.time_step), MAX_STEPS_PER_FRAME);
            for (let i = 0; i < step_count; i++) {
                wallsBetween(container_at_last_step, container, i / step_count, (i + 1) / step_count);
                stepSimulation(fluid_state, parameters, walls_before, walls_after);
            }
            if (step_count > 0) {
                accumulated_time = step_count === MAX_STEPS_PER_FRAME ? 0 : accumulated_time - step_count * parameters.time_step;
                container_at_last_step = { ...container };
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
        wallsBetween(container, container, 0, 0);
        stepSimulation(fluid_state, parameters, walls_before, walls_after);
    });
    dark_scheme.addEventListener("change", () => {
        colors = readColors();
    });
    open_button.addEventListener("click", () => setOpen(!is_open));
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    bindSliderPair("restitution-slider", "restitution-number", "restitution");
    bindSliderPair("radius-slider", "radius-number", "radius", fitContainerToBall);
    bindSliderPair("count-slider", "count-number", "ball_count", placeBalls);
    bindSliderPair("columns-slider", "columns-number", "column_count", placeBalls);
    bindSliderPair("gap-slider", "gap-number", "gap", placeBalls);
    bindSliderPair("angle-slider", "angle-number", "angle", rotateContainer);
    bindSliderPair("density-slider", "density-number", "rest_density");
    bindSliderPair("viscosity-slider", "viscosity-number", "dynamic_viscosity");
    bindSliderPair("tait-slider", "tait-number", "tait_exponent");
    bindSliderPair("sound-slider", "sound-number", "speed_of_sound_factor");
    bindSliderPair("support-slider", "support-number", "support_ratio");
    bindSliderPair("courant-slider", "courant-number", "courant_number");
    bindSliderPair("guard-slider", "guard-number", "viscosity_guard");
    bindSliderPair("skin-slider", "skin-number", "verlet_skin_ratio");
    bindSliderPair("shepard-slider", "shepard-number", "shepard_interval");
    placeBalls();
    setPlaying(false);
    setOpen(false);
    requestAnimationFrame(animate);

    globalThis.fluid_main = {
        getBalls: () => Array.from({ length: fluid_state.count }, (_, i) => ({
            x: fluid_state.x[i],
            y: fluid_state.y[i],
            velocity_x: fluid_state.velocity_x[i],
            velocity_y: fluid_state.velocity_y[i]
        })),
        getContainer: () => ({ ...container })
    };
})();
