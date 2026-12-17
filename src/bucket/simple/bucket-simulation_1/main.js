/*
 * main.js — Rendering and controls of the bucket-simulation sandbox, step 1:
 * draws the pivot and the rotating bar, runs the physics at a fixed time step
 * decoupled from the display rate (accumulator), and wires the control panel
 * (play/pause, single step, imposed angular velocity ω_c).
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
        time_step: 1 / 120
    };

    const MAX_STEPS_PER_FRAME = 10;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");

    let bar = createInitialState(parameters);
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

    /* drawScene: pivot at the canvas centre, the circle swept by the bar fits the canvas, y axis up */
    function drawScene() {
        const size = resizeCanvas();
        const scale = Math.min(size.width, size.height) / (2.6 * parameters.bar_length);
        const pivot_x = size.width / 2;
        const pivot_y = size.height / 2;
        const style = getComputedStyle(document.body);
        const tip = barTipPosition(bar, parameters);

        context.clearRect(0, 0, size.width, size.height);
        context.strokeStyle = style.getPropertyValue("--border");
        context.lineWidth = 1;
        context.setLineDash([6, 6]);
        context.beginPath();
        context.arc(pivot_x, pivot_y, parameters.bar_length * scale, 0, 2 * Math.PI);
        context.stroke();
        context.setLineDash([]);

        context.strokeStyle = style.getPropertyValue("--bar");
        context.lineWidth = 12;
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(pivot_x, pivot_y);
        context.lineTo(pivot_x + tip.x * scale, pivot_y - tip.y * scale);
        context.stroke();

        context.fillStyle = style.getPropertyValue("--ink");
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
                bar = stepSimulation(bar, parameters);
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
        bar = stepSimulation(bar, parameters);
    });
    bindSliderPair("omega-slider", "omega-number", "target_angular_velocity");
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.bucket_main = {
        getBar: () => bar
    };
})();
