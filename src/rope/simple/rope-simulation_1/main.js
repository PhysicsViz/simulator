/*
 * main.js — Rendering and controls of the rope-simulation sandbox, step 1:
 * draws the pivot and the falling bar, runs the physics at a fixed time step
 * decoupled from the display rate (accumulator), and wires the control panel
 * (play/pause, single step, gravity).
 */
(function () {
    "use strict";

    const { createInitialState, stepSimulation, barEndPosition } = globalThis.rope_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause" }
    };

    const parameters = {
        length: 1,
        initial_angle: Math.PI / 2,
        gravity: 9.81,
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

    /* bindSliderPair: keep a range input and a number input in sync with one parameter */
    function bindSliderPair(slider_id, number_id, parameter_name) {
        const slider = document.getElementById(slider_id);
        const number = document.getElementById(number_id);
        const apply = (source) => {
            const value = Math.min(Number(source.max), Math.max(Number(source.min), Number(source.value)));
            if (!Number.isFinite(value)) {
                return;
            }
            parameters[parameter_name] = value;
            slider.value = value;
            number.value = value;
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

    /* drawScene: pivot at the canvas centre, the bar's full sweep (radius L) fits the canvas, y axis up */
    function drawScene() {
        const size = resizeCanvas();
        const scale = Math.min(size.width, size.height) / (2.3 * parameters.length);
        const pivot_x = size.width / 2;
        const pivot_y = size.height / 2;
        const style = getComputedStyle(document.body);
        const end = barEndPosition(bar, parameters);

        context.clearRect(0, 0, size.width, size.height);
        context.strokeStyle = style.getPropertyValue("--rope");
        context.lineWidth = 10;
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(pivot_x, pivot_y);
        context.lineTo(pivot_x + end.x * scale, pivot_y - end.y * scale);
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
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.rope_main = {
        getBar: () => bar
    };
})();
