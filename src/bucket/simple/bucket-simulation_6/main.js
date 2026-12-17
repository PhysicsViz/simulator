/*
 * main.js — Rendering and controls of the bucket-simulation sandbox, step 6:
 * draws a close-up that follows the bucket and, in a small inset, the whole
 * scene with a frame showing the close-up area; each view draws the pivot, the rotating bar, the rope hanging from its tip (drawn
 * with the thickness of its hitbox, 2 r), the bucket with its handle, the
 * water balls, the time, the phase of the start (swings, launch, turns) and
 * the turns made since the bucket passed the top; runs the physics at a
 * fixed time step decoupled from the display rate (accumulator) and restarts
 * the scene at the end of every cycle; builds the settings centre (every
 * parameter of the rope and of the bucket, grouped; any change restarts the
 * scene) and wires play/pause and single step.
 */
(function () {
    "use strict";

    const { createInitialState, stepSimulation, barTipPosition, bucketPose, handleLength, cycleIsOver, turnsAtTarget } = globalThis.bucket_calcul;

    const STRINGS = {
        fr: { play: "Lecture", pause: "Pause" }
    };

    const parameters = {
        initial_angle: -Math.PI / 2,
        bar_length: 0.5,
        target_angular_velocity: 8,
        swing_count: 3,
        turns_per_cycle: 5,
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

    const SETTINGS = [
        { title: "Général", items: [
            { name: "gravity", label: "Gravité g", min: 0, max: 30, step: 0.01, unit: "m/s²" }
        ] },
        { title: "Barre", items: [
            { name: "bar_length", label: "Longueur de la barre L<sub>b</sub>", min: 0.1, max: 1.5, step: 0.01, unit: "m" },
            { name: "target_angular_velocity", label: "Vitesse angulaire ω<sub>c</sub>", min: -10, max: 10, step: 0.1, unit: "rad/s" },
            { name: "swing_count", label: "Nombre de balancements n<sub>s</sub>", min: 1, max: 10, step: 1, unit: "—" },
            { name: "turns_per_cycle", label: "Tours avant remise à zéro n<sub>t</sub>", min: 1, max: 20, step: 1, unit: "—" }
        ] },
        { title: "Corde", items: [
            { name: "length", label: "Longueur L", min: 0.5, max: 3, step: 0.01, unit: "m" },
            { name: "rope_mass", label: "Masse m", min: 0.05, max: 2, step: 0.01, unit: "kg" },
            { name: "section_count", label: "Nombre de sections N", min: 1, max: 30, step: 1, unit: "—" },
            { name: "bending_stiffness", label: "Raideur de pliage B", min: 0, max: 0.5, step: 0.001, unit: "N·m²" },
            { name: "rope_radius", label: "Rayon de la hitbox r", min: 0, max: 0.05, step: 0.001, unit: "m" }
        ] },
        { title: "Seau", items: [
            { name: "bucket_mass", label: "Masse du seau rempli M", min: 0.1, max: 10, step: 0.01, unit: "kg" },
            { name: "bucket_width", label: "Largeur w", min: 0.1, max: 0.5, step: 0.01, unit: "m" },
            { name: "bucket_height", label: "Hauteur h", min: 0.1, max: 0.5, step: 0.01, unit: "m" },
            { name: "handle_height", label: "Hauteur de l'anse h<sub>a</sub>", min: 0, max: 0.3, step: 0.01, unit: "m" }
        ] },
        { title: "Eau", items: [
            { name: "water_radius", label: "Rayon des billes r<sub>e</sub>", min: 0.005, max: 0.03, step: 0.001, unit: "m" },
            { name: "water_ball_count", label: "Nombre de billes n<sub>e</sub>", min: 0, max: 150, step: 1, unit: "—" },
            { name: "restitution", label: "Coefficient de restitution e", min: 0, max: 1, step: 0.01, unit: "—" }
        ] }
    ];

    const PHASE_NAMES = { swing: "balancement", launch: "lancement", hold: "rotation" };

    const MAX_STEPS_PER_FRAME = 10;
    const CLOSE_UP_SPAN = 3;
    const INSET_FRACTION = 0.32;
    const INSET_MARGIN = 10;
    const INSET_LINE_FACTOR = 0.4;

    const canvas = document.getElementById("scene");
    const context = canvas.getContext("2d");
    const play_button = document.getElementById("play-button");
    const step_button = document.getElementById("step-button");

    let scene = createInitialState(parameters);
    let is_playing = false;
    let accumulated_time = 0;
    let last_frame_time = null;

    /* restartScene: back to t = 0, bar at rest, rope and bucket hanging, full bucket */
    function restartScene() {
        scene = createInitialState(parameters);
        accumulated_time = 0;
    }

    /* buildSettings: one collapsible group per theme, each parameter as a range + number pair kept in sync; any change restarts the scene */
    function buildSettings(container) {
        for (const group of SETTINGS) {
            const details = document.createElement("details");
            details.open = true;
            const summary = document.createElement("summary");
            summary.textContent = group.title;
            details.append(summary);
            for (const item of group.items) {
                const label = document.createElement("label");
                label.innerHTML = item.label;
                const row = document.createElement("div");
                row.className = "row";
                const slider = document.createElement("input");
                const number = document.createElement("input");
                for (const [input, type] of [[slider, "range"], [number, "number"]]) {
                    input.type = type;
                    input.min = item.min;
                    input.max = item.max;
                    input.step = item.step;
                    input.value = parameters[item.name];
                }
                slider.id = item.name + "-slider";
                number.id = item.name + "-number";
                label.htmlFor = slider.id;
                const unit = document.createElement("span");
                unit.className = "unit";
                unit.textContent = item.unit;
                const apply = (source) => {
                    const clamped = Math.min(item.max, Math.max(item.min, Number(source.value)));
                    const value = item.step === 1 ? Math.round(clamped) : clamped;
                    if (!Number.isFinite(value)) {
                        return;
                    }
                    parameters[item.name] = value;
                    slider.value = value;
                    number.value = value;
                    restartScene();
                };
                slider.addEventListener("input", () => apply(slider));
                number.addEventListener("change", () => apply(number));
                row.append(slider, number, unit);
                details.append(label, row);
            }
            container.append(details);
        }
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

    /* drawWorld: the whole scene in a view (centre_x, centre_y in m, scale in px/m, screen centre, line factor); y axis up; rope stroke = hitbox width 2 r */
    function drawWorld(view, style) {
        const toScreen = (point) => ({
            x: view.screen_x + (point.x - view.centre_x) * view.scale,
            y: view.screen_y - (point.y - view.centre_y) * view.scale
        });
        const line = view.line_factor;
        const pivot = toScreen({ x: 0, y: 0 });
        const tip = toScreen(barTipPosition(scene.bar.angle, parameters));
        const screen_points = scene.nodes.slice(0, -1).map(toScreen);

        context.strokeStyle = style.getPropertyValue("--border");
        context.lineWidth = line;
        context.setLineDash([6 * line, 6 * line]);
        context.beginPath();
        context.arc(pivot.x, pivot.y, parameters.bar_length * view.scale, 0, 2 * Math.PI);
        context.stroke();
        context.setLineDash([]);

        context.strokeStyle = style.getPropertyValue("--bar");
        context.lineWidth = 10 * line;
        context.lineCap = "round";
        context.beginPath();
        context.moveTo(pivot.x, pivot.y);
        context.lineTo(tip.x, tip.y);
        context.stroke();

        context.strokeStyle = style.getPropertyValue("--rope");
        context.lineWidth = 2 * parameters.rope_radius * view.scale;
        context.lineJoin = "round";
        context.beginPath();
        screen_points.forEach((point, i) => (i === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
        context.stroke();

        context.fillStyle = style.getPropertyValue("--ink");
        for (const point of screen_points) {
            context.beginPath();
            context.arc(point.x, point.y, Math.min(3, 0.4 * parameters.rope_radius * view.scale), 0, 2 * Math.PI);
            context.fill();
        }
        context.beginPath();
        context.arc(pivot.x, pivot.y, 5 * line, 0, 2 * Math.PI);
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
        context.lineWidth = 2 * line;
        context.beginPath();
        context.moveTo(rim_left.x, rim_left.y);
        context.lineTo(hinge.x, hinge.y);
        context.lineTo(rim_right.x, rim_right.y);
        context.stroke();

        context.fillStyle = style.getPropertyValue("--water");
        const ball_radius = Math.max(line, parameters.water_radius * view.scale);
        for (const ball of scene.balls) {
            const centre = toScreen(ball);
            context.beginPath();
            context.arc(centre.x, centre.y, ball_radius, 0, 2 * Math.PI);
            context.fill();
        }

        const bottom_left = corner(-half_width, -half_height);
        const bottom_right = corner(half_width, -half_height);
        context.lineWidth = 5 * line;
        context.lineJoin = "miter";
        context.beginPath();
        context.moveTo(rim_left.x, rim_left.y);
        context.lineTo(bottom_left.x, bottom_left.y);
        context.lineTo(bottom_right.x, bottom_right.y);
        context.lineTo(rim_right.x, rim_right.y);
        context.stroke();
        return toScreen;
    }

    /* drawScene: close-up centred on the bucket (a square of side CLOSE_UP_SPAN (h_a + h) fits the canvas), then an overview inset in the lower-right corner (pivot at its centre, a circle of radius L_b + L + d + h / 2 fits it) with a frame showing the close-up area */
    function drawScene() {
        const size = resizeCanvas();
        const style = getComputedStyle(document.body);
        const pose = bucketPose(scene.nodes);
        const close_up_scale = Math.min(size.width, size.height) / (CLOSE_UP_SPAN * (parameters.handle_height + parameters.bucket_height));
        context.clearRect(0, 0, size.width, size.height);
        drawWorld({
            centre_x: pose.center_x,
            centre_y: pose.center_y,
            scale: close_up_scale,
            screen_x: size.width / 2,
            screen_y: size.height / 2,
            line_factor: 2
        }, style);

        const inset_size = INSET_FRACTION * Math.min(size.width, size.height);
        const inset_left = size.width - inset_size - INSET_MARGIN;
        const inset_top = size.height - inset_size - INSET_MARGIN;
        const reach = parameters.bar_length + parameters.length + handleLength(parameters) + parameters.bucket_height / 2;
        context.save();
        context.fillStyle = style.getPropertyValue("--panel");
        context.strokeStyle = style.getPropertyValue("--border");
        context.lineWidth = 1;
        context.fillRect(inset_left, inset_top, inset_size, inset_size);
        context.strokeRect(inset_left, inset_top, inset_size, inset_size);
        context.beginPath();
        context.rect(inset_left, inset_top, inset_size, inset_size);
        context.clip();
        const toInset = drawWorld({
            centre_x: 0,
            centre_y: 0,
            scale: inset_size / (2.1 * reach),
            screen_x: inset_left + inset_size / 2,
            screen_y: inset_top + inset_size / 2,
            line_factor: INSET_LINE_FACTOR
        }, style);
        const half_view_width = size.width / 2 / close_up_scale;
        const half_view_height = size.height / 2 / close_up_scale;
        const frame_corner = toInset({ x: pose.center_x - half_view_width, y: pose.center_y + half_view_height });
        const frame_opposite = toInset({ x: pose.center_x + half_view_width, y: pose.center_y - half_view_height });
        context.strokeStyle = style.getPropertyValue("--accent");
        context.lineWidth = 1.5;
        context.strokeRect(frame_corner.x, frame_corner.y, frame_opposite.x - frame_corner.x, frame_opposite.y - frame_corner.y);
        context.restore();

        context.fillStyle = style.getPropertyValue("--ink");
        context.font = "13px system-ui, sans-serif";
        context.textBaseline = "top";
        const turns = turnsAtTarget(scene).toFixed(1).replace(".", ",");
        context.fillText(`t = ${scene.time.toFixed(1).replace(".", ",")} s   ${PHASE_NAMES[scene.bar.phase]}   tours : ${turns} / ${parameters.turns_per_cycle}`, 12, 12);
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
                if (cycleIsOver(scene, parameters)) {
                    restartScene();
                }
            }
        }
        last_frame_time = timestamp;
        drawScene();
        requestAnimationFrame(frame);
    }

    play_button.addEventListener("click", () => setPlaying(!is_playing));
    step_button.addEventListener("click", () => {
        scene = stepSimulation(scene, parameters);
        if (cycleIsOver(scene, parameters)) {
            restartScene();
        }
    });
    buildSettings(document.getElementById("settings"));
    setPlaying(false);
    requestAnimationFrame(frame);

    globalThis.bucket_main = {
        getScene: () => scene
    };
})();
