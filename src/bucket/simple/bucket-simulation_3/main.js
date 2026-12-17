/*
 * main.js — Rendering and controls of the bucket-simulation sandbox, step 3:
 * draws the pivot, the rotating bar, the rope hanging from its tip (drawn
 * with the thickness of its hitbox, 2 r), the bucket with its handle and the
 * water balls, runs the physics at a fixed time step decoupled from the
 * display rate (accumulator), and wires the control panel (play/pause, single
 * step, imposed angular velocity ω_c, gravity, mass M of the filled bucket).
 */
(function () {
    "use strict";

    const { createInitialState, stepSimulation, barTipPosition, bucketPose, handleLength } = globalThis.bucket_calcul;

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
        bucket_mass: 2,
        bucket_width: 0.2,
        bucket_height: 0.25,
        handle_height: 0.1,
        water_radius: 0.012,
        water_ball_count: 42,
        restitution: 0.1,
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

    /* drawScene: pivot at the canvas centre, a circle of radius L_b + L + d + h / 2 fits the canvas, y axis up; rope stroke = hitbox width 2 r */
    function drawScene() {
        const size = resizeCanvas();
        const reach = parameters.bar_length + parameters.length + handleLength(parameters) + parameters.bucket_height / 2;
        const scale = Math.min(size.width, size.height) / (2.1 * reach);
        const pivot_x = size.width / 2;
        const pivot_y = size.height / 2;
        const style = getComputedStyle(document.body);
        const tip = barTipPosition(scene.bar.angle, parameters);
        const toScreen = (point) => ({ x: pivot_x + point.x * scale, y: pivot_y - point.y * scale });
        const screen_points = scene.nodes.slice(0, -1).map(toScreen);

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

        const pose = bucketPose(scene.nodes);
        const cos = Math.cos(pose.angle);
        const sin = Math.sin(pose.angle);
        const corner = (local_x, local_y) => toScreen({
            x: pose.center_x + local_x * cos - local_y * sin,
            y: pose.center_y + local_x * sin + local_y * cos
        });
        const half_width = parameters.bucket_width / 2;
        const half_height = parameters.bucket_height / 2;
        const hinge = screen_points[screen_points.length - 1];
        const rim_left = corner(-half_width, half_height);
        const rim_right = corner(half_width, half_height);
        context.strokeStyle = style.getPropertyValue("--weight");
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(rim_left.x, rim_left.y);
        context.lineTo(hinge.x, hinge.y);
        context.lineTo(rim_right.x, rim_right.y);
        context.stroke();

        context.fillStyle = style.getPropertyValue("--water");
        const ball_radius = Math.max(1, parameters.water_radius * scale);
        for (const ball of scene.balls) {
            const centre = toScreen(ball);
            context.beginPath();
            context.arc(centre.x, centre.y, ball_radius, 0, 2 * Math.PI);
            context.fill();
        }

        const bottom_left = corner(-half_width, -half_height);
        const bottom_right = corner(half_width, -half_height);
        context.lineWidth = 5;
        context.lineJoin = "miter";
        context.beginPath();
        context.moveTo(rim_left.x, rim_left.y);
        context.lineTo(bottom_left.x, bottom_left.y);
        context.lineTo(bottom_right.x, bottom_right.y);
        context.lineTo(rim_right.x, rim_right.y);
        context.stroke();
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
    bindSliderPair("mass-slider", "mass-number", "bucket_mass");
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.bucket_main = {
        getScene: () => scene
    };
})();
