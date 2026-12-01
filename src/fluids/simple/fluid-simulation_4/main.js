/*
 * main.js — Rendering and controls of the fluid-simulation sandbox: draws the
 * container and the balls (placed on an adjustable grid), lets the user move and resize the container with
 * the pointer (drag inside to move, drag an edge or corner to resize), runs
 * the physics at a fixed time step decoupled from the display rate
 * (accumulator) with wall velocities taken from the container's motion, and
 * wires the control panel (play/pause, single step, gravity, coefficient of
 * restitution, ball radius, ball count, grid columns, grid gap).
 */
(function () {
    "use strict";

    const { createGrid, resolveContainer, stepSimulation } = globalThis.fluid_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause" }
    };

    const parameters = {
        radius: 0.06,
        ball_count: 1,
        column_count: 1,
        gap: 0,
        gravity: 9.81,
        restitution: 0.8,
        time_step: 1 / 120
    };

    const VIEW_HEIGHT = 1.5;
    const MAX_STEPS_PER_FRAME = 10;
    const EDGE_GRAB_PIXELS = 10;
    const CONTAINER_CLEARANCE = 0.02;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");

    const container = { left: 0, bottom: 0.25, width: 1, height: 1 };
    container.left = (viewWidth() - container.width) / 2;
    let container_at_last_step = { ...container };

    let balls = [];
    let is_playing = false;
    let accumulated_time = 0;
    let last_frame_time = null;
    let drag = null;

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

    /* staticContainer: the container with motionless walls */
    function staticContainer() {
        return { ...container, velocity_left: 0, velocity_right: 0, velocity_bottom: 0, velocity_top: 0 };
    }

    /* movingContainer: the container with each wall velocity from its displacement over a duration */
    function movingContainer(previous, duration) {
        return {
            ...container,
            velocity_left: (container.left - previous.left) / duration,
            velocity_right: (container.left + container.width - previous.left - previous.width) / duration,
            velocity_bottom: (container.bottom - previous.bottom) / duration,
            velocity_top: (container.bottom + container.height - previous.bottom - previous.height) / duration
        };
    }

    /* keepContainerInView: shrink and shift the container so it stays inside the canvas and fits the ball */
    function keepContainerInView() {
        const view_width = viewWidth();
        const minimum_size = minimumContainerSize();
        container.width = clamp(container.width, minimum_size, view_width);
        container.height = clamp(container.height, minimum_size, VIEW_HEIGHT);
        container.left = clamp(container.left, 0, view_width - container.width);
        container.bottom = clamp(container.bottom, 0, VIEW_HEIGHT - container.height);
    }

    /* constrainBalls: push every ball back inside the motionless container */
    function constrainBalls() {
        const motionless = staticContainer();
        balls = balls.map((ball) => resolveContainer(ball, motionless, parameters.radius, parameters.restitution));
    }

    /* constrainBallWhilePaused: while paused, a container change only pushes the balls back inside */
    function constrainBallWhilePaused() {
        if (!is_playing) {
            constrainBalls();
            container_at_last_step = { ...container };
        }
    }

    /* placeBalls: reset the balls at rest on the grid, centred in the container */
    function placeBalls() {
        balls = createGrid(
            parameters.ball_count,
            parameters.column_count,
            parameters.gap,
            parameters.radius,
            container.left + container.width / 2,
            container.bottom + container.height / 2
        );
        constrainBalls();
    }

    /* fitContainerToBall: grow the container around its centre when the ball no longer fits */
    function fitContainerToBall() {
        const minimum_size = minimumContainerSize();
        if (container.width < minimum_size) {
            container.left -= (minimum_size - container.width) / 2;
            container.width = minimum_size;
        }
        if (container.height < minimum_size) {
            container.bottom -= (minimum_size - container.height) / 2;
            container.height = minimum_size;
        }
        keepContainerInView();
        constrainBallWhilePaused();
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

    /* pointerToWorld: pointer event position in world coordinates */
    function pointerToWorld(event) {
        const bounds = canvas.getBoundingClientRect();
        const scale = viewScale();
        return {
            x: (event.clientX - bounds.left) / scale,
            y: (bounds.bottom - event.clientY) / scale
        };
    }

    /* hitTest: which container edges (or the interior) lie under a world point, null if outside */
    function hitTest(point) {
        const tolerance = EDGE_GRAB_PIXELS / viewScale();
        const right = container.left + container.width;
        const top = container.bottom + container.height;
        if (point.x < container.left - tolerance || point.x > right + tolerance
            || point.y < container.bottom - tolerance || point.y > top + tolerance) {
            return null;
        }
        const distance_left = Math.abs(point.x - container.left);
        const distance_right = Math.abs(point.x - right);
        const distance_bottom = Math.abs(point.y - container.bottom);
        const distance_top = Math.abs(point.y - top);
        const mode = {
            left: distance_left < tolerance && distance_left <= distance_right,
            right: distance_right < tolerance && distance_right < distance_left,
            bottom: distance_bottom < tolerance && distance_bottom <= distance_top,
            top: distance_top < tolerance && distance_top < distance_bottom
        };
        mode.move = !(mode.left || mode.right || mode.bottom || mode.top);
        return mode;
    }

    /* cursorFor: CSS cursor matching a hit-test result */
    function cursorFor(mode) {
        if (!mode) {
            return "default";
        }
        if (mode.move) {
            return "move";
        }
        if ((mode.left && mode.top) || (mode.right && mode.bottom)) {
            return "nwse-resize";
        }
        if ((mode.right && mode.top) || (mode.left && mode.bottom)) {
            return "nesw-resize";
        }
        return mode.left || mode.right ? "ew-resize" : "ns-resize";
    }

    /* applyDrag: move or resize the container from the drag start, inside the view and never smaller than the ball */
    function applyDrag(point) {
        const view_width = viewWidth();
        const minimum_size = minimumContainerSize();
        const start = drag.start_container;
        const shift_x = point.x - drag.start_point.x;
        const shift_y = point.y - drag.start_point.y;

        if (drag.mode.move) {
            container.left = clamp(start.left + shift_x, 0, view_width - start.width);
            container.bottom = clamp(start.bottom + shift_y, 0, VIEW_HEIGHT - start.height);
        } else {
            let left = start.left;
            let right = start.left + start.width;
            let bottom = start.bottom;
            let top = start.bottom + start.height;
            if (drag.mode.left) {
                left = clamp(left + shift_x, 0, right - minimum_size);
            }
            if (drag.mode.right) {
                right = clamp(right + shift_x, left + minimum_size, view_width);
            }
            if (drag.mode.bottom) {
                bottom = clamp(bottom + shift_y, 0, top - minimum_size);
            }
            if (drag.mode.top) {
                top = clamp(top + shift_y, bottom + minimum_size, VIEW_HEIGHT);
            }
            container.left = left;
            container.width = right - left;
            container.bottom = bottom;
            container.height = top - bottom;
        }
        constrainBallWhilePaused();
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

    /* drawScene: container outline and ball, y axis up */
    function drawScene() {
        resizeCanvas();
        const scale = viewScale();
        const height = canvas.clientHeight;
        const styles = getComputedStyle(document.body);

        context.clearRect(0, 0, canvas.clientWidth, height);
        context.strokeStyle = styles.getPropertyValue("--ink");
        context.lineWidth = 3;
        context.strokeRect(container.left * scale, height - (container.bottom + container.height) * scale, container.width * scale, container.height * scale);

        context.fillStyle = styles.getPropertyValue("--ball");
        context.beginPath();
        for (const ball of balls) {
            context.moveTo(ball.x * scale + parameters.radius * scale, height - ball.y * scale);
            context.arc(ball.x * scale, height - ball.y * scale, parameters.radius * scale, 0, 2 * Math.PI);
        }
        context.fill();
    }

    /* animate: accumulate real time, consume it in fixed physics steps with the container's wall velocities, redraw */
    function animate(timestamp) {
        keepContainerInView();
        if (last_frame_time !== null && is_playing) {
            accumulated_time += Math.min((timestamp - last_frame_time) / 1000, 0.1);
            const step_count = Math.min(Math.floor(accumulated_time / parameters.time_step), MAX_STEPS_PER_FRAME);
            if (step_count > 0) {
                const moving = movingContainer(container_at_last_step, step_count * parameters.time_step);
                for (let i = 0; i < step_count; i++) {
                    balls = stepSimulation(balls, parameters, moving);
                }
                accumulated_time -= step_count * parameters.time_step;
                container_at_last_step = { ...container };
            }
        } else {
            constrainBallWhilePaused();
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
        balls = stepSimulation(balls, parameters, staticContainer());
    });
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    bindSliderPair("restitution-slider", "restitution-number", "restitution");
    bindSliderPair("radius-slider", "radius-number", "radius", fitContainerToBall);
    bindSliderPair("count-slider", "count-number", "ball_count", placeBalls);
    bindSliderPair("columns-slider", "columns-number", "column_count", placeBalls);
    bindSliderPair("gap-slider", "gap-number", "gap", placeBalls);
    placeBalls();
    setPlaying(false);
    requestAnimationFrame(animate);

    globalThis.fluid_main = {
        getBalls: () => balls,
        getContainer: () => ({ ...container })
    };
})();
