/*
 * main.js — Rendering and controls of the bucket-simulation sandbox, step 2:
 * draws the pivot, the rotating bar and the rope hanging from its tip (drawn
 * with the thickness of its hitbox, 2 r), runs the physics at a fixed time
 * step decoupled from the display rate (accumulator), and wires the control
 * panel (play/pause, single step, imposed angular velocity ω_c, gravity).
 */
(function () {
    "use strict";

    const { createInitialState, stepSimulation, barTipPosition } = globalThis.bucket_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause" }
    };

    const parameters = {
        initial_angle: -Math.PI / 2,
        bar_length: 0.5,
        target_angular_velocity: 3,
        max_angular_acceleration: 4,
        length: 1,
        section_count: 10,
        rope_mass: 0.2,
        bending_stiffness: 0.02,
        rope_radius: 0.015,
        gravity: 9.81,
        time_step: 1 / 120
    };

    const MAX_STEPS_PER_FRAME = 10;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");

    let scene = createInitialState(parameters);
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

    /* drawScene: pivot at the canvas centre, a circle of radius L_b + L fits the canvas, y axis up; rope stroke = hitbox width 2 r */
    function drawScene() {
        const size = resizeCanvas();
        const scale = Math.min(size.width, size.height) / (2.2 * (parameters.bar_length + parameters.length));
        const pivot_x = size.width / 2;
        const pivot_y = size.height / 2;
        const style = getComputedStyle(document.body);
        const tip = barTipPosition(scene.bar.angle, parameters);
        const screen_points = scene.nodes.map((node) => ({ x: pivot_x + node.x * scale, y: pivot_y - node.y * scale }));

        context.clearRect(0, 0, size.width, size.height);
        context.strokeStyle = style.getPropertyValue("--border");
        context.lineWidth = 1;
        context.setLineDash([6, 6]);
        context.beginPath();
        context.arc(pivot_x, pivot_y, parameters.bar_length * scale, 0, 2 * Math.PI);
        context.stroke();
        context.setLineDash([]);

        context.strokeStyle = style.getPropertyValue("--bar");
        context.lineWidth = 10;
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(pivot_x, pivot_y);
        context.lineTo(pivot_x + tip.x * scale, pivot_y - tip.y * scale);
        context.stroke();

        context.strokeStyle = style.getPropertyValue("--rope");
        context.lineWidth = 2 * parameters.rope_radius * scale;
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
    }

    /* frame: accumulate real time, consume it in fixed physics steps, redraw */
    function frame(timestamp) {
        if (last_frame_time !== null && is_playing) {
            accumulated_time += Math.min((timestamp - last_frame_time) / 1000, 0.1);
            let steps_this_frame = 0;
            while (accumulated_time >= parameters.time_step && steps_this_frame < MAX_STEPS_PER_FRAME) {
                scene = stepSimulation(scene, parameters);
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
        scene = stepSimulation(scene, parameters);
    });
    bindSliderPair("omega-slider", "omega-number", "target_angular_velocity");
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.bucket_main = {
        getScene: () => scene
    };
})();
