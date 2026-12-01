/*
 * main.js — Rendering and controls of the fluid-simulation sandbox, step 1:
 * draws the box and the ball, runs the physics at a fixed time step decoupled
 * from the display rate (accumulator), and wires the control panel
 * (play/pause, single step, gravity, coefficient of restitution).
 */
(function () {
    "use strict";

    const { createInitialState, stepSimulation } = globalThis.fluid_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause" }
    };

    const parameters = {
        domain_width: 2,
        domain_height: 1.5,
        radius: 0.06,
        initial_x: 1,
        initial_y: 1.2,
        gravity: 9.81,
        restitution: 0.8,
        time_step: 1 / 120
    };

    const MAX_STEPS_PER_FRAME = 10;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");

    parameters.initial_x = parameters.domain_height / canvas.clientHeight * canvas.clientWidth / 2;
    let ball = createInitialState(parameters);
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

    /* drawScene: the domain is the whole canvas (its height maps to domain_height), y axis up */
    function drawScene() {
        const size = resizeCanvas();
        const scale = size.height / parameters.domain_height;
        parameters.domain_width = size.width / scale;

        context.clearRect(0, 0, size.width, size.height);
        context.fillStyle = getComputedStyle(document.body).getPropertyValue("--ball");
        context.beginPath();
        context.arc(ball.x * scale, size.height - ball.y * scale, parameters.radius * scale, 0, 2 * Math.PI);
        context.fill();
    }

    /* frame: accumulate real time, consume it in fixed physics steps, redraw */
    function frame(timestamp) {
        if (last_frame_time !== null && is_playing) {
            accumulated_time += Math.min((timestamp - last_frame_time) / 1000, 0.1);
            let steps_this_frame = 0;
            while (accumulated_time >= parameters.time_step && steps_this_frame < MAX_STEPS_PER_FRAME) {
                ball = stepSimulation(ball, parameters);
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
        ball = stepSimulation(ball, parameters);
    });
    bindSliderPair("gravity-slider", "gravity-number", "gravity");
    bindSliderPair("restitution-slider", "restitution-number", "restitution");
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.fluid_main = {
        getBall: () => ball
    };
})();
