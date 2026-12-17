/*
 * main.js — Rendering and controls of the rope-simulation sandbox, step 5 (scene of step 4, corrected integration):
 * draws the pivot, the N sections of the inextensible rope with the thickness
 * of their hitbox (2 r) and the hanging mass M as its hitbox disc (radius R),
 * runs the physics at a fixed time step
 * decoupled from the display rate (accumulator), and wires the control panel
 * (play/pause, single step, gravity, number of sections — changing N
 * restarts from the horizontal — bending stiffness B and hanging mass M).
 */
(function () {
    "use strict";

    const { createInitialState, stepSimulation } = globalThis.rope_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause" }
    };

    const parameters = {
        length: 1,
        initial_angle: Math.PI / 2,
        gravity: 9.81,
        section_count: 10,
        rope_mass: 0.2,
        bending_stiffness: 0.02,
        rope_radius: 0.015,
        end_mass: 0.5,
        weight_radius: 0.06,
        time_step: 1 / 120
    };

    const MAX_STEPS_PER_FRAME = 10;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");

    let rope = createInitialState(parameters);
    let is_playing = false;
    let accumulated_time = 0;
    let last_frame_time = null;

    /* bindSliderPair: keep a range input and a number input in sync with one parameter, then run on_change */
    function bindSliderPair(slider_id, number_id, parameter_name, on_change) {
        const slider = document.getElementById(slider_id);
        const number = document.getElementById(number_id);
        const apply = (source) => {
            const clamped = Math.min(Number(source.max), Math.max(Number(source.min), Number(source.value)));
            const value = slider.step === "1" ? Math.round(clamped) : clamped;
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
        play_button.textContent = STRINGS.fr[is_playing ? "pause" : "play"];
        step_button.disabled = is_playing;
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
        return { width: canvas.clientWidth, height: canvas.clientHeight };
    }

    /* drawScene: pivot at the canvas centre, a circle of radius L + R fits the canvas, y axis up; rope stroke = hitbox width 2 r */
    function drawScene() {
        const size = resizeCanvas();
        const scale = Math.min(size.width, size.height) / (2.3 * (parameters.length + parameters.weight_radius));
        const pivot_x = size.width / 2;
        const pivot_y = size.height / 2;
        const style = getComputedStyle(document.body);
        const screen_points = rope.nodes.map((node) => ({ x: pivot_x + node.x * scale, y: pivot_y - node.y * scale }));

        context.clearRect(0, 0, size.width, size.height);
        context.strokeStyle = style.getPropertyValue("--rope");
        context.lineWidth = 2 * parameters.rope_radius * scale;
        context.lineCap = "round";
        context.lineJoin = "round";
        context.beginPath();
        screen_points.forEach((point, i) => (i === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
        context.stroke();

        context.fillStyle = style.getPropertyValue("--ink");
        for (const point of screen_points) {
            context.beginPath();
            context.arc(point.x, point.y, Math.min(3, 0.4 * parameters.rope_radius * scale), 0, 2 * Math.PI);
            context.fill();
        }
        context.beginPath();
        context.arc(pivot_x, pivot_y, 5, 0, 2 * Math.PI);
        context.fill();

        if (parameters.end_mass > 0) {
            const end = screen_points[screen_points.length - 1];
            context.fillStyle = style.getPropertyValue("--weight");
            context.beginPath();
            context.arc(end.x, end.y, parameters.weight_radius * scale, 0, 2 * Math.PI);
            context.fill();
        }
    }

    /* frame: accumulate real time, consume it in fixed physics steps, redraw */
    function frame(timestamp) {
        if (last_frame_time !== null && is_playing) {
            accumulated_time += Math.min((timestamp - last_frame_time) / 1000, 0.1);
            let steps_this_frame = 0;
            while (accumulated_time >= parameters.time_step && steps_this_frame < MAX_STEPS_PER_FRAME) {
                rope = stepSimulation(rope, parameters);
                accumulated_time -= parameters.time_step;
                steps_this_frame += 1;
            }
        }
        last_frame_time = timestamp;
        drawScene();
        requestAnimationFrame(frame);
    }

    play_button.addEventListener("click", () => setPlaying(!is_playing));
    step_button.addEventListener("click", () => {
        rope = stepSimulation(rope, parameters);
    });
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    bindSliderPair("sections-slider", "sections-number", "section_count", () => {
        rope = createInitialState(parameters);
    });
    bindSliderPair("bending-slider", "bending-number", "bending_stiffness");
    bindSliderPair("mass-slider", "mass-number", "end_mass");
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.rope_main = {
        getRope: () => rope
    };
})();
